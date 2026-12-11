"""eGhai One integration seam.

eGhai Books works fully standalone TODAY. These interfaces are the only places where a future central eGhai One
service (shared identity, account/tenant registry, subscription + licensing for several products) would plug in:

* `EntitlementProvider` - "what may this tenant do?". The licensing guard in the API depends on THIS interface, never
  directly on the licence tables. `LocalEntitlementProvider` answers from eGhai Books' own `licenses` table.
* `IdentityProvider`    - maps a local user to a central identity (`users.external_subject`).

There is deliberately NO network call and NO dependency on a non-existent eGhai One backend here. To integrate later,
implement these protocols (e.g. an HTTP client with caching and a local fallback) and register it with
`set_entitlement_provider(...)` at startup - no other code changes are needed.

Product identity is already first-class: plans, subscriptions and licences carry `product_code` ('books').
`subscription_events` is the append-only feed a central system could consume.
"""
from __future__ import annotations

import uuid
from typing import Protocol

from sqlalchemy.orm import Session

from app.models.identity import User
from app.services import licensing


class EntitlementProvider(Protocol):
    def get_entitlements(self, db: Session, tenant_id: uuid.UUID) -> licensing.Entitlements: ...


class IdentityProvider(Protocol):
    def external_subject(self, user: User) -> str | None: ...


class LocalEntitlementProvider:
    """Default: entitlements come from this application's own subscription/licence data."""

    def get_entitlements(self, db: Session, tenant_id: uuid.UUID) -> licensing.Entitlements:
        return licensing.evaluate(db, tenant_id)


class LocalIdentityProvider:
    def external_subject(self, user: User) -> str | None:
        return user.external_subject


_entitlements: EntitlementProvider = LocalEntitlementProvider()
_identity: IdentityProvider = LocalIdentityProvider()


def entitlements() -> EntitlementProvider:
    return _entitlements


def identity() -> IdentityProvider:
    return _identity


def set_entitlement_provider(provider: EntitlementProvider) -> EntitlementProvider:
    """Replace the provider (returns the previous one so tests can restore it)."""
    global _entitlements
    previous, _entitlements = _entitlements, provider
    return previous

"""Server-side licensing engine.

`derive_state` is a PURE function (no I/O) so the whole state machine is unit-testable. `evaluate` loads the data and
calls it. The state is derived from dates and statuses at request time, so correctness never depends on a scheduler
having run; the periodic job in `services/jobs.py` only persists transitions and sends reminders.

Evaluation order: tenant status -> approval -> subscription/licence status -> dates (+grace) -> expiry policy.
Features and limits are then read from the licence's entitlements. The frontend never decides any of this.
"""
from __future__ import annotations

import math
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import FeatureNotEntitled, LicenseError, LicenseExpired, LimitReached, TenantSuspended
from app.domain import enums, features
from app.models.subscriptions import License, LicenseEntitlement, Plan, Subscription
from app.models.tenancy import Branch, Company, Tenant, TenantMember, UserInvitation
from app.services import settings as sysconf
from app.services.common import utcnow

FULL, READ_ONLY, BLOCKED = "full", "read_only", "blocked"


@dataclass(frozen=True)
class DerivedState:
    state: str
    access: str
    reason: str | None = None
    grace_ends_at: datetime | None = None


def derive_state(
    *,
    tenant_status: str,
    approval_status: str,
    sub_status: str | None,
    lic_status: str | None,
    lic_type: str | None,
    starts_at: datetime | None,
    expires_at: datetime | None,
    grace_days: int,
    now: datetime,
    expiry_policy: str = "read_only",
) -> DerivedState:
    if tenant_status in ("terminated", "closed"):
        return DerivedState("terminated", BLOCKED, "This account has been closed.")
    if tenant_status == "suspended":
        return DerivedState("suspended", BLOCKED, "This account is suspended.")
    if tenant_status == "pending_setup":
        return DerivedState("setup_incomplete", BLOCKED, "Workspace setup is not finished.")
    if approval_status == "pending":
        return DerivedState("pending_approval", BLOCKED, "Your account is awaiting approval.")
    if approval_status == "rejected":
        return DerivedState("rejected", BLOCKED, "This registration was not approved.")
    if sub_status is None or starts_at is None:
        return DerivedState("none", BLOCKED, "No active subscription.")
    if sub_status == "suspended" or lic_status == "suspended":
        return DerivedState("suspended", BLOCKED, "This subscription is suspended.")
    if sub_status == "terminated" or lic_status == "revoked":
        return DerivedState("terminated", BLOCKED, "This subscription was terminated.")
    if sub_status == "pending_approval":
        return DerivedState("pending_approval", BLOCKED, "Your subscription is awaiting approval.")
    if sub_status == "pending_payment":
        return DerivedState("pending_payment", BLOCKED, "Payment is required to activate this subscription.")
    if now < starts_at:
        return DerivedState("not_started", BLOCKED, "This subscription has not started yet.")

    if lic_type == "trial":
        live = "trial"
    elif lic_type == "lifetime":
        live = "lifetime"
    elif lic_type == "free" or sub_status == "free_approved":
        live = "free_approved"
    elif sub_status == "cancelled":
        live = "cancelled"
    else:
        live = "active"

    if expires_at is None:  # lifetime / open-ended: no automatic expiry, ever
        return DerivedState(live, FULL)
    if now <= expires_at:
        return DerivedState(live, FULL)

    grace_end = expires_at + timedelta(days=max(grace_days, 0)) if sub_status != "cancelled" else expires_at
    if grace_days > 0 and now <= grace_end:
        return DerivedState("grace_period", FULL, "Your subscription has expired. Renew to avoid restrictions.", grace_end)
    access = READ_ONLY if expiry_policy == "read_only" else BLOCKED
    return DerivedState("expired", access, "Your subscription has expired.", grace_end)


@dataclass
class Entitlements:
    tenant_id: uuid.UUID
    state: str
    access: str
    reason: str | None
    tenant_status: str
    subscription_id: uuid.UUID | None = None
    subscription_status: str | None = None
    plan_id: uuid.UUID | None = None
    plan_code: str | None = None
    plan_name: str | None = None
    license_id: uuid.UUID | None = None
    license_key: str | None = None
    license_type: str | None = None
    license_status: str | None = None
    starts_at: datetime | None = None
    expires_at: datetime | None = None
    grace_ends_at: datetime | None = None
    is_lifetime: bool = False
    days_remaining: int | None = None
    features: dict[str, bool] = field(default_factory=dict)
    limits: dict[str, int | None] = field(default_factory=dict)  # None = unlimited

    def to_dict(self) -> dict:
        d = {k: (str(v) if isinstance(v, uuid.UUID) else v) for k, v in self.__dict__.items()}
        for k in ("starts_at", "expires_at", "grace_ends_at"):
            d[k] = d[k].isoformat() if d[k] else None
        return d


def _load_entitlement_rows(db: Session, license_id: uuid.UUID) -> tuple[dict[str, bool], dict[str, int | None]]:
    rows = db.execute(select(LicenseEntitlement).where(LicenseEntitlement.license_id == license_id)).scalars().all()
    feats = {k: False for k in features.FEATURE_KEYS}
    raw: dict[str, tuple[int | None, bool]] = {}
    for r in rows:
        if features.is_limit(r.key):
            raw[r.key] = (r.value_int, r.unlimited)
        elif r.key in features.FEATURE_KEYS:
            feats[r.key] = bool(r.value_bool)
    for k in features.BASELINE_FEATURES:
        feats[k] = True
    limits: dict[str, int | None] = {}
    for k in features.LIMIT_KEYS:
        val, unl = raw.get(k, (0, False))  # absent limit = not entitled (fail closed)
        if unl:
            limits[k] = None
            continue
        total = val or 0
        for bonus_key, target in features.BONUS_KEYS.items():
            if target == k:
                total += (raw.get(bonus_key, (0, False))[0] or 0)
        limits[k] = total
    return feats, limits


def current_subscription(db: Session, tenant_id: uuid.UUID) -> Subscription | None:
    return db.execute(
        select(Subscription).where(
            Subscription.tenant_id == tenant_id, Subscription.product_code == enums.PRODUCT_CODE,
            Subscription.is_current.is_(True),
        )
    ).scalar_one_or_none()


def evaluate(db: Session, tenant_id: uuid.UUID, now: datetime | None = None) -> Entitlements:
    now = now or utcnow()
    tenant = db.get(Tenant, tenant_id)
    if tenant is None:
        return Entitlements(tenant_id, "none", BLOCKED, "Account not found.", "unknown")
    sub = current_subscription(db, tenant_id)
    lic = None
    plan = None
    if sub is not None:
        lic = db.execute(
            select(License).where(License.subscription_id == sub.id).order_by(License.created_at.desc()).limit(1)
        ).scalar_one_or_none()
        plan = db.get(Plan, sub.plan_id)

    d = derive_state(
        tenant_status=tenant.status,
        approval_status=tenant.approval_status,
        sub_status=sub.status if sub else None,
        lic_status=lic.status if lic else None,
        lic_type=lic.type if lic else None,
        starts_at=(lic.starts_at if lic else (sub.starts_at if sub else None)),
        expires_at=(lic.expires_at if lic else (sub.expires_at if sub else None)),
        grace_days=sub.grace_days if sub else 0,
        now=now,
        expiry_policy=str(sysconf.get(db, "expiry_policy")),
    )
    feats, limits = ({k: (k in features.BASELINE_FEATURES) for k in features.FEATURE_KEYS},
                     {k: 0 for k in features.LIMIT_KEYS})
    if lic is not None:
        feats, limits = _load_entitlement_rows(db, lic.id)
    expires = lic.expires_at if lic else (sub.expires_at if sub else None)
    # whole days left (rounded up); negative once past expiry (e.g. -1 = expired within the last day)
    days_remaining = math.ceil((expires - now).total_seconds() / 86400) if expires is not None else None
    return Entitlements(
        tenant_id=tenant_id, state=d.state, access=d.access, reason=d.reason, tenant_status=tenant.status,
        subscription_id=sub.id if sub else None, subscription_status=sub.status if sub else None,
        plan_id=plan.id if plan else None, plan_code=plan.code if plan else None, plan_name=plan.name if plan else None,
        license_id=lic.id if lic else None, license_key=lic.license_key if lic else None,
        license_type=lic.type if lic else None, license_status=lic.status if lic else None,
        starts_at=lic.starts_at if lic else None, expires_at=expires, grace_ends_at=d.grace_ends_at,
        is_lifetime=bool(lic and lic.type == "lifetime") or bool(lic and lic.expires_at is None),
        days_remaining=days_remaining, features=feats, limits=limits,
    )


# ----------------------------------------------------------------------------------------------- guards
def require_readable(ent: Entitlements, *, allow_restricted: bool = False) -> None:
    """Block access entirely for suspended/closed/unapproved accounts (except explicitly allowed screens)."""
    if ent.access != BLOCKED or allow_restricted:
        return
    raise _restriction_error(ent)


def require_writable(ent: Entitlements, *, allow_restricted: bool = False) -> None:
    """Block creating/changing data unless access is full (billing/support/export routes pass allow_restricted)."""
    if ent.access == FULL or allow_restricted:
        return
    raise _restriction_error(ent)


def _restriction_error(ent: Entitlements) -> LicenseError:
    extra = {"state": ent.state, "expires_at": ent.expires_at.isoformat() if ent.expires_at else None}
    if ent.state in ("suspended", "terminated", "rejected"):
        return TenantSuspended(ent.reason, code=f"account_{ent.state}", extra=extra)
    if ent.state in ("pending_approval", "pending_payment", "none", "setup_incomplete", "not_started"):
        return LicenseError(ent.reason, code=ent.state, extra=extra)
    return LicenseExpired(extra=extra)


def require_feature(ent: Entitlements, key: str) -> None:
    if not ent.features.get(key, False):
        raise FeatureNotEntitled(extra={"feature": key})


def require_capacity(ent: Entitlements, limit_key: str, current: int, adding: int = 1) -> None:
    limit = ent.limits.get(limit_key, 0)
    if limit is not None and current + adding > limit:
        raise LimitReached(
            f"Your plan allows {limit} {features.LIMITS.get(limit_key, 'items').lower()}. Upgrade to add more.",
            extra={"limit": limit_key, "allowed": limit, "current": current},
        )


# ----------------------------------------------------------------------------------------------- usage
def usage(db: Session, tenant_id: uuid.UUID) -> dict:
    users_active = db.execute(
        select(func.count()).select_from(TenantMember).where(
            TenantMember.tenant_id == tenant_id, TenantMember.status == "active"
        )
    ).scalar_one()
    users_pending = db.execute(
        select(func.count()).select_from(UserInvitation).where(
            UserInvitation.tenant_id == tenant_id, UserInvitation.status == "pending"
        )
    ).scalar_one()
    companies = db.execute(
        select(func.count()).select_from(Company).where(Company.tenant_id == tenant_id, Company.status == "active")
    ).scalar_one()
    per_company = db.execute(
        select(func.count()).select_from(Branch).where(Branch.tenant_id == tenant_id, Branch.status == "active")
        .group_by(Branch.company_id)
    ).scalars().all()
    return {
        "users_active": int(users_active),
        "users_pending": int(users_pending),
        "users_total": int(users_active + users_pending),
        "companies": int(companies),
        "branches_max_per_company": int(max(per_company)) if per_company else 0,
        "storage_mb": 0,  # attachments arrive in a later phase; nothing is stored yet
    }

"""API keys for the public API.

A key is `egb_` + 40 random URL-safe characters. Only its SHA-256 hash is stored; the full key is returned once, when it
is created. Resolving a presented key sets `app.api_key_hash` for the lookup, which the `p_resolve` RLS policy uses to
reveal that one row (and nothing else) before the tenant is known.
"""
from __future__ import annotations

import secrets
import uuid
from datetime import timedelta

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.errors import NotFound, ValidationFailed
from app.core.security import sha256_hex
from app.models.identity import User
from app.models.tenancy import ApiKey, Company
from app.services import audit
from app.services.common import Actor, RequestMeta, utcnow

PREFIX = "egb_"
MAX_ACTIVE_KEYS = 20
SCOPES = {"read": "Read only", "read_write": "Read and write"}


def _hash(raw: str) -> str:
    return sha256_hex(raw)


def key_dict(k: ApiKey, *, company_name: str | None = None, creator: str | None = None) -> dict:
    now = utcnow()
    status = "revoked" if k.revoked_at else "expired" if k.expires_at and k.expires_at <= now else "active"
    return {
        "id": str(k.id), "name": k.name, "prefix": k.prefix, "scope": k.scope, "scope_label": SCOPES[k.scope], "status": status,
        "company_id": str(k.company_id), "company": company_name, "created_by": creator,
        "created_at": k.created_at.isoformat() if k.created_at else None,
        "expires_at": k.expires_at.isoformat() if k.expires_at else None,
        "last_used_at": k.last_used_at.isoformat() if k.last_used_at else None,
        "revoked_at": k.revoked_at.isoformat() if k.revoked_at else None,
    }


def list_keys(db: Session, tenant_id: uuid.UUID) -> list[dict]:
    rows = db.execute(
        select(ApiKey, Company.name, User.email).join(Company, Company.id == ApiKey.company_id).join(User, User.id == ApiKey.created_by)
        .where(ApiKey.tenant_id == tenant_id).order_by(ApiKey.revoked_at.is_not(None), ApiKey.created_at.desc())
    ).all()
    return [key_dict(k, company_name=c, creator=e) for k, c, e in rows]


def create_key(db: Session, *, actor: Actor, company: Company, user_id: uuid.UUID, name: str, scope: str, expires_in_days: int | None,
               meta: RequestMeta | None) -> dict:
    name = name.strip()
    if not 2 <= len(name) <= 80:
        raise ValidationFailed(fields={"name": "Give the key a name of 2 to 80 characters, such as the app that will use it."})
    if scope not in SCOPES:
        raise ValidationFailed(fields={"scope": "Choose read only, or read and write."})
    active = db.execute(select(ApiKey.id).where(ApiKey.tenant_id == company.tenant_id, ApiKey.revoked_at.is_(None))).all()
    if len(active) >= MAX_ACTIVE_KEYS:
        raise ValidationFailed(fields={"name": f"You can have at most {MAX_ACTIVE_KEYS} active keys. Revoke one you no longer use."})
    raw = PREFIX + secrets.token_urlsafe(30)
    k = ApiKey(tenant_id=company.tenant_id, company_id=company.id, name=name, prefix=raw[:12], key_hash=_hash(raw), scope=scope,
               created_by=user_id, expires_at=utcnow() + timedelta(days=expires_in_days) if expires_in_days else None)
    db.add(k)
    db.flush()
    audit.append(db, actor=actor, action="api_key.created", tenant_id=company.tenant_id, entity_type="api_key", entity_id=k.id, meta=meta,
                 summary={"name": name, "prefix": k.prefix, "scope": scope, "company": company.name})
    return {**key_dict(k, company_name=company.name, creator=actor.label), "key": raw}


def revoke_key(db: Session, *, actor: Actor, tenant_id: uuid.UUID, key_id: uuid.UUID, meta: RequestMeta | None) -> dict:
    k = db.execute(select(ApiKey).where(ApiKey.id == key_id, ApiKey.tenant_id == tenant_id)).scalar_one_or_none()
    if k is None:
        raise NotFound("API key not found.")
    if k.revoked_at is None:
        k.revoked_at = utcnow()
        db.flush()
        audit.append(db, actor=actor, action="api_key.revoked", tenant_id=tenant_id, entity_type="api_key", entity_id=k.id, meta=meta,
                     summary={"name": k.name, "prefix": k.prefix})
    return key_dict(k)


def resolve(db: Session, raw: str) -> ApiKey | None:
    """The key row for a presented key, or None. Constant-time with respect to the key: the lookup is by hash."""
    if not raw.startswith(PREFIX) or not 20 <= len(raw) <= 80:
        return None
    h = _hash(raw)
    db.execute(text("SELECT set_config('app.api_key_hash', :h, true)"), {"h": h})
    try:
        return db.execute(select(ApiKey).where(ApiKey.key_hash == h)).scalar_one_or_none()
    finally:
        db.execute(text("SELECT set_config('app.api_key_hash', '', true)"))


def touch(db: Session, k: ApiKey, ip: str | None) -> None:
    """Record use, at most once a minute per key (so busy integrations do not write on every call)."""
    now = utcnow()
    if k.last_used_at is None or now - k.last_used_at > timedelta(minutes=1) or k.last_used_ip != ip:
        k.last_used_at, k.last_used_ip = now, (ip or "")[:64] or None

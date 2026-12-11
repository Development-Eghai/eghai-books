"""Tamper-evident audit trail.

Each record's hash covers the previous record's hash in the same chain (chain_key = tenant id or 'platform'), so any
edit, deletion or re-ordering of history is detectable with `verify_chain`. Rows are also append-only at the database
level (privileges + trigger). A per-chain advisory lock prevents forks under concurrency.
"""
from __future__ import annotations

import hashlib
import json
import uuid
from dataclasses import dataclass
from datetime import timezone
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.db import get_context, set_context
from app.models.ops import AuditLog
from app.services.common import Actor, RequestMeta, utcnow

GENESIS = "0" * 64
PLATFORM = "platform"


def _canonical(value: Any) -> Any:
    """Normalise to plain JSON types (Decimals/dates/UUIDs -> strings) so hashing is stable across a JSONB round trip."""
    return json.loads(json.dumps(value, default=str, sort_keys=True))


def compute_hash(prev_hash: str, record: dict) -> str:
    payload = json.dumps(record, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(f"{prev_hash}|{payload}".encode("utf-8")).hexdigest()


def _record_dict(row: AuditLog | dict) -> dict:
    g = (lambda k: row[k]) if isinstance(row, dict) else (lambda k: getattr(row, k))
    created = g("created_at").astimezone(timezone.utc).isoformat()
    return {
        "chain_key": g("chain_key"),
        "tenant_id": str(g("tenant_id")) if g("tenant_id") else None,
        "actor_type": g("actor_type"),
        "actor_id": str(g("actor_id")) if g("actor_id") else None,
        "actor_label": g("actor_label"),
        "action": g("action"),
        "entity_type": g("entity_type"),
        "entity_id": g("entity_id"),
        "summary": _canonical(g("summary")),
        "ip": g("ip"),
        "request_id": g("request_id"),
        "created_at": created,
    }


def append(
    db: Session,
    *,
    actor: Actor,
    action: str,
    tenant_id: uuid.UUID | None = None,
    entity_type: str | None = None,
    entity_id: str | uuid.UUID | None = None,
    summary: dict | None = None,
    meta: RequestMeta | None = None,
) -> AuditLog:
    chain_key = str(tenant_id) if tenant_id else PLATFORM
    # The platform chain (events that belong to no tenant) is append-only and written by trusted service code only,
    # so elevate to platform scope just for this write and restore the caller's context afterwards.
    saved = get_context(db)
    if tenant_id is None and not saved.platform:
        set_context(db, user_id=saved.user_id, tenant_id=saved.tenant_id, platform=True)
    try:
        return _append(db, chain_key, actor, action, tenant_id, entity_type, entity_id, summary, meta)
    finally:
        if tenant_id is None and not saved.platform:
            set_context(db, user_id=saved.user_id, tenant_id=saved.tenant_id, platform=False)


def _append(
    db: Session, chain_key: str, actor: Actor, action: str, tenant_id: uuid.UUID | None, entity_type: str | None,
    entity_id: str | uuid.UUID | None, summary: dict | None, meta: RequestMeta | None,
) -> AuditLog:
    # serialise writers per chain until this transaction ends
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": f"audit:{chain_key}"})
    prev = db.execute(
        select(AuditLog.hash).where(AuditLog.chain_key == chain_key).order_by(AuditLog.id.desc()).limit(1)
    ).scalar_one_or_none() or GENESIS

    meta = meta or RequestMeta()
    row = AuditLog(
        chain_key=chain_key,
        tenant_id=tenant_id,
        actor_type=actor.type,
        actor_id=actor.id,
        actor_label=actor.label,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        summary=_canonical(summary or {}),
        ip=meta.ip,
        user_agent=(meta.user_agent or "")[:300] or None,
        request_id=meta.request_id,
        prev_hash=prev,
        created_at=utcnow(),
        hash="",
    )
    row.hash = compute_hash(prev, _record_dict(row))
    db.add(row)
    db.flush()
    return row


@dataclass
class ChainReport:
    chain_key: str
    ok: bool
    records: int
    first_bad_id: int | None = None
    reason: str | None = None


def verify_chain(db: Session, chain_key: str) -> ChainReport:
    prev = GENESIS
    count = 0
    rows = db.execute(
        select(AuditLog).where(AuditLog.chain_key == chain_key).order_by(AuditLog.id)
    ).scalars()
    for row in rows:
        count += 1
        if row.prev_hash != prev:
            return ChainReport(chain_key, False, count, row.id, "prev_hash does not match previous record")
        if compute_hash(prev, _record_dict(row)) != row.hash:
            return ChainReport(chain_key, False, count, row.id, "record content does not match its hash")
        prev = row.hash
    return ChainReport(chain_key, True, count)


def list_chain_keys(db: Session) -> list[str]:
    return list(db.execute(select(AuditLog.chain_key).distinct()).scalars())

"""Recycle Bin: every delete in eGhai Books is recoverable for RECYCLE_DAYS.

How it works ("soft delete" without a deleted flag on every table):
* `discard()` copies the record's rows (parents first: a customer's ledger before the customer, an invoice before its lines)
  into one `recycle_bin` entry, then removes them from their tables. Nothing else in the product has to know about
  deleted rows, so no list, report, search, GST figure or export can ever include one by mistake.
* `restore()` re-inserts the same rows with the same ids inside a savepoint. If something now clashes (a new customer took
  the name) or is missing (its group or item was deleted too), nothing is restored and the message says what to do.
* After RECYCLE_DAYS an entry is removed for good (by the nightly job, and whenever the bin is opened). The audit log keeps
  the delete / restore / purge events permanently.

What is never in the bin: posted documents and vouchers (they are cancelled, not deleted, and stay on record), users and
invitations (access history), and subscriptions.
"""
from __future__ import annotations

import math
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import Date, DateTime, Numeric, delete, or_, select
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import Conflict, NotFound, PermissionDenied
from app.domain import permissions as perms
from app.models.base import Base
from app.models.books import RecycleBinEntry
from app.services import audit
from app.services.common import Actor, RequestMeta

RECYCLE_DAYS = 30


@dataclass(frozen=True)
class Kind:
    label: str            # what the bin calls it
    view: str             # permission needed to see the entry
    restore: str          # permission needed to restore it
    feature: str | None   # plan feature needed to restore it
    href: str | None      # where the restored record opens ({id} is replaced)


KINDS: dict[str, Kind] = {
    "customer": Kind("Customer", "customer:view", "customer:create", None, "/app/customers/{id}"),
    "supplier": Kind("Supplier", "supplier:view", "supplier:create", None, "/app/suppliers/{id}"),
    "item": Kind("Product or service", "product:view", "product:create", None, "/app/inventory/products/{id}"),
    "ledger": Kind("Ledger", "ledger:view", "ledger:create", None, "/app/accounting/ledgers/{id}"),
    "account_group": Kind("Account group", "ledger:view", "ledger:create", None, "/app/accounting/chart-of-accounts"),
    "stock_group": Kind("Stock group", "product:view", "product:create", "feature.inventory", "/app/inventory/groups"),
    "quotation": Kind("Quotation", "quotation:view", "quotation:create", "feature.sales", "/app/sales/quotations/{id}"),
    "sales_invoice": Kind("Draft sales invoice", "sales_invoice:view", "sales_invoice:create", "feature.sales", "/app/sales/invoices/{id}"),
    "credit_note": Kind("Draft credit note", "credit_note:view", "credit_note:create", "feature.sales", "/app/sales/credit-notes/{id}"),
    "purchase_bill": Kind("Draft purchase bill", "purchase_bill:view", "purchase_bill:create", "feature.purchase", "/app/purchase/bills/{id}"),
    "debit_note": Kind("Draft debit note", "debit_note:view", "debit_note:create", "feature.purchase", "/app/purchase/debit-notes/{id}"),
    "role": Kind("Custom role", "users:view", "roles:create", "feature.custom_roles", "/app/settings/users"),
}


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ----------------------------------------------------------------------------------------------- rows <-> JSON
def _models() -> dict[str, type]:
    return {m.class_.__tablename__: m.class_ for m in Base.registry.mappers}


def _plain(v):
    if isinstance(v, uuid.UUID):
        return str(v)
    if isinstance(v, Decimal):
        return format(v, "f")
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    return v


def snapshot(obj) -> dict:
    """One row, every mapped column, as JSON-safe values."""
    return {"t": obj.__tablename__, "d": {a.key: _plain(getattr(obj, a.key)) for a in sa_inspect(obj).mapper.column_attrs}}


def _rebuild(row: dict):
    model = _models()[row["t"]]
    cols = {a.key: a.columns[0] for a in sa_inspect(model).column_attrs}
    data = {}
    for key, v in row["d"].items():
        col = cols.get(key)
        if col is None:
            continue                       # a column dropped since the delete
        if v is not None:
            t = col.type
            if isinstance(t, PG_UUID) or t.__class__.__name__ == "UUID":
                v = uuid.UUID(v)
            elif isinstance(t, Numeric):
                v = Decimal(v)
            elif isinstance(t, DateTime):
                v = datetime.fromisoformat(v)
            elif isinstance(t, Date):
                v = date.fromisoformat(v)
        data[key] = v
    return model(**data)


# ----------------------------------------------------------------------------------------------- moving to the bin
def discard(db: Session, *, actor: Actor, tenant_id: uuid.UUID, company_id: uuid.UUID | None, entity_type: str, entity_id: uuid.UUID,
            label: str, rows: list, detail: str | None = None) -> RecycleBinEntry:
    """Put `rows` (ORM objects, parents first) in the bin and delete them (children first)."""
    if entity_type not in KINDS:
        raise ValueError(entity_type)
    now = _now()
    entry = RecycleBinEntry(
        tenant_id=tenant_id, company_id=company_id, entity_type=entity_type, entity_id=entity_id, label=label[:300],
        detail=(detail or None) and detail[:300], payload={"rows": [snapshot(r) for r in rows]}, deleted_by=actor.id,
        deleted_by_label=actor.label, deleted_at=now, expires_at=now + timedelta(days=RECYCLE_DAYS))
    db.add(entry)
    db.flush()
    for r in reversed(rows):
        db.delete(r)
        db.flush()
    return entry


# ----------------------------------------------------------------------------------------------- reading
def _scope(stmt, tenant_id: uuid.UUID, company_id: uuid.UUID | None):
    return stmt.where(RecycleBinEntry.tenant_id == tenant_id,
                      or_(RecycleBinEntry.company_id == company_id, RecycleBinEntry.company_id.is_(None)))


def _visible(entry: RecycleBinEntry, granted: frozenset[str] | set[str]) -> bool:
    k = KINDS.get(entry.entity_type)
    return k is not None and perms.has_permission(granted, k.view)


def purge_expired_for(db: Session, tenant_id: uuid.UUID) -> int:
    return db.execute(delete(RecycleBinEntry).where(RecycleBinEntry.tenant_id == tenant_id, RecycleBinEntry.expires_at < _now())).rowcount or 0


def purge_all_expired(db: Session) -> int:
    """Nightly job (platform scope)."""
    return db.execute(delete(RecycleBinEntry).where(RecycleBinEntry.expires_at < _now())).rowcount or 0


def entry_dict(e: RecycleBinEntry, granted, features: dict[str, bool]) -> dict:
    k = KINDS[e.entity_type]
    left = max(0, math.ceil((e.expires_at - _now()).total_seconds() / 86400))   # whole days still kept, rounded up
    return {
        "id": str(e.id), "entity_type": e.entity_type, "type_label": k.label, "entity_id": str(e.entity_id), "label": e.label, "detail": e.detail,
        "deleted_by": e.deleted_by_label, "deleted_at": e.deleted_at.isoformat(), "expires_at": e.expires_at.isoformat(), "days_left": left,
        "can_restore": perms.has_permission(granted, k.restore) and (k.feature is None or features.get(k.feature, False)),
        "rows": len((e.payload or {}).get("rows", [])),
    }


def list_entries(db: Session, *, tenant_id: uuid.UUID, company_id: uuid.UUID | None, granted, features: dict[str, bool],
                 entity_type: str | None = None, q: str | None = None) -> dict:
    purge_expired_for(db, tenant_id)
    stmt = _scope(select(RecycleBinEntry), tenant_id, company_id)
    if entity_type:
        stmt = stmt.where(RecycleBinEntry.entity_type == entity_type)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(RecycleBinEntry.label.ilike(like), RecycleBinEntry.detail.ilike(like)))
    rows = [e for e in db.execute(stmt.order_by(RecycleBinEntry.deleted_at.desc()).limit(500)).scalars() if _visible(e, granted)]
    types = sorted({e.entity_type for e in rows})
    return {"items": [entry_dict(e, granted, features) for e in rows], "total": len(rows), "retention_days": RECYCLE_DAYS,
            "types": [{"value": t, "label": KINDS[t].label} for t in types]}


def _get(db: Session, tenant_id: uuid.UUID, company_id: uuid.UUID | None, entry_id: uuid.UUID, granted) -> RecycleBinEntry:
    e = db.execute(_scope(select(RecycleBinEntry).where(RecycleBinEntry.id == entry_id), tenant_id, company_id).with_for_update()).scalar_one_or_none()
    if e is None or e.expires_at < _now() or not _visible(e, granted):
        raise NotFound("This item is no longer in the Recycle Bin.")
    return e


# ----------------------------------------------------------------------------------------------- restoring / purging
def restore(db: Session, *, actor: Actor, tenant_id: uuid.UUID, company_id: uuid.UUID | None, entry_id: uuid.UUID, granted,
            features: dict[str, bool], meta: RequestMeta | None) -> dict:
    e = _get(db, tenant_id, company_id, entry_id, granted)
    k = KINDS[e.entity_type]
    if not perms.has_permission(granted, k.restore):
        raise PermissionDenied(extra={"permission": k.restore})
    if k.feature and not features.get(k.feature, False):
        raise Conflict(f"Your plan does not include {k.label.lower()}s any more, so this cannot be restored.")
    objs = [_rebuild(r) for r in e.payload.get("rows", [])]
    try:
        with db.begin_nested():
            for o in objs:
                db.add(o)
                db.flush()
    except IntegrityError as exc:
        code = getattr(getattr(exc, "orig", None), "sqlstate", None) or ""
        noun = k.label.lower()
        if code == "23505":
            raise Conflict(f"This {noun} cannot be restored because something with the same name, code or number exists now. "
                           "Rename or delete that one first, then restore this.") from None
        if code == "23503":
            raise Conflict(f"Something this {noun} refers to has been deleted too (for example its customer, item, group or account). "
                           "Restore that first from the Recycle Bin, then restore this.") from None
        raise Conflict(f"This {noun} cannot be restored as it was: it no longer fits the rules of your books.") from None
    entity_type, entity_id, label = e.entity_type, e.entity_id, e.label
    db.delete(e)
    db.flush()
    audit.append(db, actor=actor, action="recycle_bin.restored", tenant_id=tenant_id, entity_type=entity_type, entity_id=entity_id,
                 meta=meta, summary={"type": entity_type, "name": label})
    return {"entity_type": entity_type, "entity_id": str(entity_id), "label": label,
            "href": k.href.replace("{id}", str(entity_id)) if k.href else None}


def purge(db: Session, *, actor: Actor, tenant_id: uuid.UUID, company_id: uuid.UUID | None, entry_id: uuid.UUID, granted,
          meta: RequestMeta | None) -> None:
    e = _get(db, tenant_id, company_id, entry_id, granted)
    entity_type, entity_id, label = e.entity_type, e.entity_id, e.label
    db.delete(e)
    db.flush()
    audit.append(db, actor=actor, action="recycle_bin.purged", tenant_id=tenant_id, entity_type=entity_type, entity_id=entity_id,
                 meta=meta, summary={"type": entity_type, "name": label})


def empty(db: Session, *, actor: Actor, tenant_id: uuid.UUID, company_id: uuid.UUID | None, granted, meta: RequestMeta | None) -> int:
    entries = [e for e in db.execute(_scope(select(RecycleBinEntry), tenant_id, company_id).with_for_update()).scalars() if _visible(e, granted)]
    for e in entries:
        db.delete(e)
    db.flush()
    if entries:
        audit.append(db, actor=actor, action="recycle_bin.emptied", tenant_id=tenant_id, entity_type="recycle_bin", entity_id=None,
                     meta=meta, summary={"count": len(entries), "names": [e.label for e in entries[:50]]})
    return len(entries)

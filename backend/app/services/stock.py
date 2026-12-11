"""Stock: quantities of products, moved only by posted documents, valued at weighted average cost.

* Movements are written in the same transaction that posts or cancels a sales invoice, purchase bill, credit / debit note
  (only when its reason is "Goods returned") or stock adjustment. The table is append-only (database-enforced); a
  cancellation adds opposite movements dated like the original.
* Values are never stored: every report replays the movements of an item in date order (moving weighted average), so a
  back-dated entry can never leave a stale value behind. Purchase cost = taxable value per unit (GST excluded).
* Books use the periodic method: purchases go to Purchase Accounts as before, and the P&L / balance sheet bring in opening
  and closing stock from here. Opening stock entered in eGhai Books counts as stock brought into the business (capital),
  not as profit.
"""
from __future__ import annotations

import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import Conflict, NotFound, ValidationFailed
from app.domain.money import ZERO, money_str, q2
from app.models.accounting import StockGroup
from app.models.books import Invoice, InvoiceLine, Item, StockAdjustment, StockMovement
from app.models.tenancy import Company
from app.services import audit, fiscal
from app.services.common import Actor, RequestMeta, today_for

Q4 = Decimal("0.0001")
Q6 = Decimal("0.000001")


def _qty(x: Decimal) -> str:
    return format(x.quantize(Q4).normalize(), "f") if x else "0"


# ----------------------------------------------------------------------------------------------- writing movements
def _direction(inv: Invoice) -> str | None:
    """'in' / 'out' for the stock effect of a posted document, or None when it does not move goods."""
    if inv.note_kind is None:
        return "out" if inv.direction == "sale" else "in"
    if inv.note_reason != "sales_return":   # shown as "Goods returned"; discounts / price corrections move no goods
        return None
    return "in" if inv.note_kind == "credit_note" else "out"


def record_for_invoice(db: Session, company: Company, inv: Invoice) -> None:
    """Call after the invoice is flushed as posted."""
    way = _direction(inv)
    if way is None:
        return
    rows = db.execute(select(InvoiceLine, Item).join(Item, Item.id == InvoiceLine.item_id)
                      .where(InvoiceLine.invoice_id == inv.id, Item.kind == "product").order_by(InvoiceLine.line_no)).all()
    for line, _item in rows:
        if line.quantity <= 0:
            continue
        cost = None
        if way == "in" and inv.direction == "purchase":
            cost = (line.taxable_value / line.quantity).quantize(Q4)
        db.add(StockMovement(tenant_id=company.tenant_id, company_id=company.id, item_id=line.item_id, movement_date=inv.invoice_date,
                             source=inv.note_kind or inv.direction, invoice_id=inv.id,
                             qty_in=line.quantity if way == "in" else ZERO, qty_out=line.quantity if way == "out" else ZERO,
                             unit_cost=cost))
    db.flush()


def _reverse(db: Session, company: Company, movements: list[StockMovement]) -> None:
    for m in movements:
        db.add(StockMovement(tenant_id=company.tenant_id, company_id=company.id, item_id=m.item_id, movement_date=m.movement_date,
                             source=m.source, invoice_id=m.invoice_id, adjustment_id=m.adjustment_id, qty_in=m.qty_out,
                             qty_out=m.qty_in, unit_cost=m.unit_cost, is_reversal=True))
    db.flush()


def reverse_for_invoice(db: Session, company: Company, inv: Invoice) -> None:
    """Call after the invoice is flushed as cancelled."""
    _reverse(db, company, db.execute(select(StockMovement).where(StockMovement.invoice_id == inv.id,
                                                                  StockMovement.is_reversal.is_(False))).scalars().all())


# ----------------------------------------------------------------------------------------------- valuation
@dataclass
class Running:
    qty: Decimal = ZERO
    avg: Decimal = ZERO

    @property
    def value(self) -> Decimal:
        return q2(self.qty * self.avg)

    def apply(self, m: StockMovement, fallback_cost: Decimal) -> Decimal:
        """Apply one movement; returns the unit cost it was valued at."""
        if m.qty_in > 0:
            cost = m.unit_cost if m.unit_cost is not None else (self.avg if self.avg > 0 else fallback_cost)
            if self.qty <= 0:
                self.avg = cost
            else:
                self.avg = ((self.qty * self.avg + m.qty_in * cost) / (self.qty + m.qty_in)).quantize(Q6)
            self.qty += m.qty_in
            return cost
        cost = self.avg
        left = self.qty - m.qty_out
        if m.unit_cost is not None and left > 0:   # undoing a priced receipt: take it out at its own cost
            self.avg = max(ZERO, ((self.qty * self.avg - m.qty_out * m.unit_cost) / left).quantize(Q6))
            cost = m.unit_cost
        self.qty = left
        return cost


def _movements(db: Session, company: Company, upto: date | None, item_ids: list[uuid.UUID] | None = None) -> list[StockMovement]:
    q = select(StockMovement).where(StockMovement.company_id == company.id)
    if upto is not None:
        q = q.where(StockMovement.movement_date <= upto)
    if item_ids is not None:
        q = q.where(StockMovement.item_id.in_(item_ids))
    return db.execute(q.order_by(StockMovement.movement_date, StockMovement.id)).scalars().all()


def _fallbacks(db: Session, company: Company) -> dict[uuid.UUID, Decimal]:
    return dict(db.execute(select(Item.id, Item.purchase_price).where(Item.company_id == company.id, Item.kind == "product")).all())


def positions(db: Session, company: Company, upto: date | None, item_ids: list[uuid.UUID] | None = None) -> dict[uuid.UUID, Running]:
    fb = _fallbacks(db, company)
    out: dict[uuid.UUID, Running] = defaultdict(Running)
    for m in _movements(db, company, upto, item_ids):
        out[m.item_id].apply(m, fb.get(m.item_id, ZERO))
    return out


def stock_value(db: Session, company: Company, upto: date) -> Decimal:
    return sum((r.value for r in positions(db, company, upto).values()), ZERO)


def opening_entries_value(db: Session, company: Company, date_from: date | None, date_to: date) -> Decimal:
    """Value of opening stock entered (net of cancellations) dated within the range: stock brought in, not profit."""
    q = (select(func.coalesce(func.sum((StockMovement.qty_in - StockMovement.qty_out) * StockMovement.unit_cost), 0))
         .join(StockAdjustment, StockAdjustment.id == StockMovement.adjustment_id)
         .where(StockMovement.company_id == company.id, StockAdjustment.kind == "opening", StockMovement.movement_date <= date_to))
    if date_from is not None:
        q = q.where(StockMovement.movement_date >= date_from)
    return q2(Decimal(db.execute(q).scalar_one()))


def on_hand(db: Session, company: Company, item_ids: list[uuid.UUID]) -> dict[uuid.UUID, Decimal]:
    if not item_ids:
        return {}
    rows = db.execute(select(StockMovement.item_id, func.sum(StockMovement.qty_in - StockMovement.qty_out))
                      .where(StockMovement.company_id == company.id, StockMovement.item_id.in_(item_ids))
                      .group_by(StockMovement.item_id)).all()
    return {i: Decimal(q) for i, q in rows}


# ----------------------------------------------------------------------------------------------- reports
def summary(db: Session, company: Company, as_of: date | None = None, *, q: str | None = None, only: str | None = None,
            group_id: uuid.UUID | None = None) -> dict:
    as_of = as_of or today_for(company)
    stmt = select(Item).where(Item.company_id == company.id, Item.kind == "product")
    groups = _groups(db, company)
    paths = _paths(groups)
    group = None
    if group_id is not None:
        group = _get_group(groups, group_id, field="group_id")
        if not (group.is_system and group.parent_id is None):   # Primary = everything
            stmt = stmt.where(Item.stock_group_id.in_(_subtree(groups, group.id)))
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Item.name.ilike(like), Item.sku.ilike(like)))
    items = db.execute(stmt.order_by(func.lower(Item.name))).scalars().all()
    pos = positions(db, company, as_of, [i.id for i in items])
    rows, total, low_count, negative_count = [], ZERO, 0, 0
    for i in items:
        r = pos.get(i.id, Running())
        low = i.reorder_level is not None and r.qty <= i.reorder_level
        neg = r.qty < 0
        if not i.is_active and r.qty == 0:
            continue
        if only == "low" and not (low or neg):
            continue
        low_count += low
        negative_count += neg
        total += r.value
        rows.append({"item_id": str(i.id), "name": i.name, "sku": i.sku, "unit": i.unit, "quantity": _qty(r.qty),
                     "group_id": str(i.stock_group_id) if i.stock_group_id else None,
                     "group": paths.get(i.stock_group_id) if i.stock_group_id else None,
                     "average_cost": money_str(q2(r.avg)), "value": money_str(r.value),
                     "reorder_level": _qty(i.reorder_level) if i.reorder_level is not None else None,
                     "low": low, "negative": neg, "is_active": i.is_active})
    return {"as_of": as_of.isoformat(), "rows": rows, "total_value": money_str(total), "low_count": low_count,
            "group": {"id": str(group.id), "name": paths.get(group.id) or group.name} if group is not None else None,
            "negative_count": negative_count,
            "notes": ["Valued at weighted average cost of purchases and opening stock, before GST.",
                      "Quantities change only when invoices, bills, returns and stock adjustments are posted."]}


def _doc_labels(db: Session, moves: list[StockMovement]) -> tuple[dict, dict]:
    inv_ids = {m.invoice_id for m in moves if m.invoice_id}
    adj_ids = {m.adjustment_id for m in moves if m.adjustment_id}
    invs = {i.id: i for i in db.execute(select(Invoice).where(Invoice.id.in_(inv_ids))).scalars()} if inv_ids else {}
    adjs = {a.id: a for a in db.execute(select(StockAdjustment).where(StockAdjustment.id.in_(adj_ids))).scalars()} if adj_ids else {}
    return invs, adjs


_LABEL = {"sale": "Sales invoice", "purchase": "Purchase bill", "credit_note": "Sales return (credit note)",
          "debit_note": "Purchase return (debit note)"}


def item_ledger(db: Session, company: Company, item_id: uuid.UUID, date_from: date, date_to: date) -> dict:
    item = db.execute(select(Item).where(Item.id == item_id, Item.company_id == company.id)).scalar_one_or_none()
    if item is None or item.kind != "product":
        raise NotFound("Product not found.")
    if date_to < date_from:
        raise ValidationFailed(fields={"date_to": "The end date is before the start date."})
    moves = _movements(db, company, date_to, [item.id])
    invs, adjs = _doc_labels(db, [m for m in moves if m.movement_date >= date_from])
    run, rows, opening = Running(), [], None
    t_in, t_out = ZERO, ZERO
    for m in moves:
        if m.movement_date >= date_from and opening is None:
            opening = {"quantity": _qty(run.qty), "value": money_str(run.value)}
        cost = run.apply(m, item.purchase_price)
        if m.movement_date < date_from:
            continue
        if m.invoice_id:
            inv = invs[m.invoice_id]
            doc = {"type": "invoice", "id": str(inv.id), "direction": inv.direction, "note_kind": inv.note_kind,
                   "number": inv.number, "party": (inv.party_snapshot or {}).get("name"), "label": _LABEL.get(m.source, m.source)}
        else:
            adj = adjs[m.adjustment_id]
            doc = {"type": "adjustment", "id": str(adj.id), "number": adj.number, "party": None,
                   "label": "Opening stock" if adj.kind == "opening" else "Stock adjustment"}
        if m.is_reversal:
            doc["label"] = f"{doc['label']} - cancelled"
        t_in += m.qty_in
        t_out += m.qty_out
        rows.append({"date": m.movement_date.isoformat(), "document": doc, "qty_in": _qty(m.qty_in), "qty_out": _qty(m.qty_out),
                     "unit_cost": money_str(q2(cost)), "balance_qty": _qty(run.qty), "balance_value": money_str(run.value)})
    if opening is None:
        opening = {"quantity": _qty(run.qty), "value": money_str(run.value)}
    return {"item": {"id": str(item.id), "name": item.name, "sku": item.sku, "unit": item.unit},
            "from": date_from.isoformat(), "to": date_to.isoformat(), "opening": opening, "rows": rows,
            "totals": {"qty_in": _qty(t_in), "qty_out": _qty(t_out)},
            "closing": {"quantity": _qty(run.qty), "value": money_str(run.value), "average_cost": money_str(q2(run.avg))}}


# ----------------------------------------------------------------------------------------------- adjustments
def _adj_dict(db: Session, a: StockAdjustment, *, lines: bool = False) -> dict:
    out = {"id": str(a.id), "number": a.number, "date": a.adjustment_date.isoformat(), "kind": a.kind, "reason": a.reason,
           "status": a.status, "created_at": a.created_at.isoformat() if a.created_at else None,
           "cancelled_at": a.cancelled_at.isoformat() if a.cancelled_at else None, "cancel_reason": a.cancel_reason}
    if lines:
        rows = db.execute(select(StockMovement, Item.name, Item.unit).join(Item, Item.id == StockMovement.item_id)
                          .where(StockMovement.adjustment_id == a.id, StockMovement.is_reversal.is_(False))
                          .order_by(StockMovement.id)).all()
        out["lines"] = [{"item_id": str(m.item_id), "item_name": n, "unit": u, "direction": "in" if m.qty_in > 0 else "out",
                         "quantity": _qty(m.qty_in or m.qty_out),
                         "unit_cost": format(m.unit_cost, "f") if m.unit_cost is not None else None,
                         "value": money_str(q2((m.qty_in or m.qty_out) * m.unit_cost)) if m.unit_cost is not None else None}
                        for m, n, u in rows]
    return out


def list_adjustments(db: Session, company: Company, *, limit: int = 50, offset: int = 0) -> dict:
    base = select(StockAdjustment).where(StockAdjustment.company_id == company.id)
    total = db.execute(select(func.count()).select_from(base.subquery())).scalar_one()
    rows = db.execute(base.order_by(StockAdjustment.adjustment_date.desc(), StockAdjustment.created_at.desc())
                      .limit(limit).offset(offset)).scalars().all()
    counts = dict(db.execute(select(StockMovement.adjustment_id, func.count()).where(
        StockMovement.adjustment_id.in_([a.id for a in rows]), StockMovement.is_reversal.is_(False))
        .group_by(StockMovement.adjustment_id)).all()) if rows else {}
    return {"items": [{**_adj_dict(db, a), "line_count": counts.get(a.id, 0)} for a in rows], "total": total}


def _get_adj(db: Session, company: Company, adj_id: uuid.UUID, *, lock: bool = False) -> StockAdjustment:
    q = select(StockAdjustment).where(StockAdjustment.id == adj_id, StockAdjustment.company_id == company.id)
    a = db.execute(q.with_for_update() if lock else q).scalar_one_or_none()
    if a is None:
        raise NotFound("Stock adjustment not found.")
    return a


def get_adjustment(db: Session, company: Company, adj_id: uuid.UUID) -> dict:
    return _adj_dict(db, _get_adj(db, company, adj_id), lines=True)


def create_adjustment(db: Session, *, actor: Actor, company: Company, data, meta: RequestMeta | None) -> dict:
    fy = fiscal.financial_year_for_date(db, company, data.adjustment_date, field="adjustment_date")
    ids = [ln.item_id for ln in data.lines]
    if len(set(ids)) != len(ids):
        raise ValidationFailed(fields={"lines": "Each product can appear only once in an adjustment."})
    items = {i.id: i for i in db.execute(select(Item).where(Item.company_id == company.id, Item.id.in_(ids))).scalars()}
    for n, ln in enumerate(data.lines):
        it = items.get(ln.item_id)
        if it is None:
            raise ValidationFailed(fields={f"lines.{n}.item_id": "Choose one of your products."})
        if it.kind != "product":
            raise ValidationFailed(fields={f"lines.{n}.item_id": f"{it.name} is a service; services have no stock."})
        if data.kind == "opening":
            if ln.direction != "in":
                raise ValidationFailed(fields={f"lines.{n}.direction": "Opening stock can only add quantity."})
            if ln.unit_cost is None:
                raise ValidationFailed(fields={f"lines.{n}.unit_cost": "Enter the cost per unit of the opening stock."})
        elif ln.direction == "out" and ln.unit_cost is not None:
            raise ValidationFailed(fields={f"lines.{n}.unit_cost": "A reduction is valued at average cost; leave the cost empty."})
    vtype = fiscal.voucher_type(db, company.id, "physical_stock")
    _series, number = fiscal.take_number(db, company, vtype, fy)
    a = StockAdjustment(tenant_id=company.tenant_id, company_id=company.id, number=number, adjustment_date=data.adjustment_date,
                        kind=data.kind, reason=data.reason.strip(), status="posted", created_by=actor.id)
    db.add(a)
    db.flush()
    for ln in data.lines:
        db.add(StockMovement(tenant_id=company.tenant_id, company_id=company.id, item_id=ln.item_id, movement_date=data.adjustment_date,
                             source=data.kind, adjustment_id=a.id, qty_in=ln.quantity if ln.direction == "in" else ZERO,
                             qty_out=ln.quantity if ln.direction == "out" else ZERO, unit_cost=ln.unit_cost))
    db.flush()
    audit.append(db, actor=actor, action="stock_adjustment.posted", tenant_id=company.tenant_id, entity_type="stock_adjustment",
                 entity_id=a.id, meta=meta, summary={"number": number, "kind": data.kind, "date": data.adjustment_date.isoformat(),
                                                     "lines": len(data.lines), "reason": a.reason})
    return get_adjustment(db, company, a.id)


def cancel_adjustment(db: Session, *, actor: Actor, company: Company, adj_id: uuid.UUID, reason: str, meta: RequestMeta | None) -> dict:
    a = _get_adj(db, company, adj_id, lock=True)
    if a.status != "posted":
        raise Conflict("This stock adjustment is already cancelled.")
    fiscal.financial_year_for_date(db, company, a.adjustment_date)   # refuses a closed year
    a.status, a.cancelled_at, a.cancel_reason = "cancelled", datetime.now(timezone.utc), reason.strip()[:300]
    db.flush()
    _reverse(db, company, db.execute(select(StockMovement).where(StockMovement.adjustment_id == a.id,
                                                                  StockMovement.is_reversal.is_(False))).scalars().all())
    audit.append(db, actor=actor, action="stock_adjustment.cancelled", tenant_id=company.tenant_id, entity_type="stock_adjustment",
                 entity_id=a.id, meta=meta, summary={"number": a.number, "reason": a.cancel_reason})
    return get_adjustment(db, company, a.id)


# ----------------------------------------------------------------------------------------------- stock groups
# Like Tally: every company has a system root group "Primary"; a product with no group sits directly under it.
def _groups(db: Session, company: Company) -> list[StockGroup]:
    return db.execute(select(StockGroup).where(StockGroup.company_id == company.id)).scalars().all()


def _primary(groups: list[StockGroup]) -> StockGroup | None:
    return next((g for g in groups if g.is_system and g.parent_id is None), None)


def _paths(groups: list[StockGroup]) -> dict[uuid.UUID, str]:
    """'Electronics › Mobiles' for every group (the Primary root is left out of paths)."""
    by_id = {g.id: g for g in groups}
    out: dict[uuid.UUID, str] = {}
    for g in groups:
        parts, cur = [], g
        for _ in range(50):
            if cur is None or (cur.is_system and cur.parent_id is None):
                break
            parts.append(cur.name)
            cur = by_id.get(cur.parent_id) if cur.parent_id else None
        out[g.id] = " › ".join(reversed(parts))
    return out


def _subtree(groups: list[StockGroup], root: uuid.UUID) -> set[uuid.UUID]:
    kids: dict[uuid.UUID, list[uuid.UUID]] = defaultdict(list)
    for g in groups:
        if g.parent_id:
            kids[g.parent_id].append(g.id)
    out, todo = set(), [root]
    while todo:
        x = todo.pop()
        if x not in out:
            out.add(x)
            todo.extend(kids[x])
    return out


def list_groups(db: Session, company: Company) -> dict:
    groups = _groups(db, company)
    primary = _primary(groups)
    paths = _paths(groups)
    n_items = dict(db.execute(select(Item.stock_group_id, func.count()).where(Item.company_id == company.id, Item.stock_group_id.isnot(None))
                              .group_by(Item.stock_group_id)).all())
    n_kids: dict[uuid.UUID, int] = defaultdict(int)
    for g in groups:
        if g.parent_id:
            n_kids[g.parent_id] += 1
    rows = [{"id": str(g.id), "name": g.name, "path": paths[g.id],
             "parent_id": str(g.parent_id) if g.parent_id and (primary is None or g.parent_id != primary.id) else None,
             "item_count": n_items.get(g.id, 0), "child_count": n_kids[g.id]}
            for g in groups if g is not primary]
    rows.sort(key=lambda r: r["path"].lower())
    return {"items": rows, "ungrouped_count": db.execute(select(func.count()).select_from(Item).where(
        Item.company_id == company.id, Item.kind == "product", Item.stock_group_id.is_(None))).scalar_one()}


def _group_row(db: Session, company: Company, group_id: uuid.UUID) -> dict:
    return next(r for r in list_groups(db, company)["items"] if r["id"] == str(group_id))


def _get_group(groups: list[StockGroup], group_id: uuid.UUID, *, field: str | None = None) -> StockGroup:
    g = next((x for x in groups if x.id == group_id), None)
    if g is None or (g.is_system and g.parent_id is None and field is None):
        if field:
            raise ValidationFailed(fields={field: "Choose one of your stock groups."})
        raise NotFound("Stock group not found.")
    return g


def _name_free(groups: list[StockGroup], name: str, except_id: uuid.UUID | None = None) -> None:
    if any(g.name.lower() == name.lower() and g.id != except_id for g in groups):
        raise ValidationFailed(fields={"name": "A stock group with this name already exists."})


def _parent_for(db: Session, company: Company, groups: list[StockGroup], parent_id: uuid.UUID | None) -> StockGroup:
    if parent_id is not None:
        return _get_group(groups, parent_id, field="parent_id")
    primary = _primary(groups)
    if primary is None:   # very old company created before the root was seeded
        primary = StockGroup(tenant_id=company.tenant_id, company_id=company.id, name="Primary", is_system=True)
        db.add(primary)
        db.flush()
        groups.append(primary)
    return primary


def create_group(db: Session, *, actor: Actor, company: Company, data, meta: RequestMeta | None) -> dict:
    groups = _groups(db, company)
    name = data.name.strip()
    _name_free(groups, name)
    parent = _parent_for(db, company, groups, data.parent_id)
    g = StockGroup(tenant_id=company.tenant_id, company_id=company.id, parent_id=parent.id, name=name, is_system=False)
    db.add(g)
    db.flush()
    audit.append(db, actor=actor, action="stock_group.created", tenant_id=company.tenant_id, entity_type="stock_group", entity_id=g.id,
                 meta=meta, summary={"name": name, "under": parent.name})
    return _group_row(db, company, g.id)


def update_group(db: Session, *, actor: Actor, company: Company, group_id: uuid.UUID, data, meta: RequestMeta | None) -> dict:
    groups = _groups(db, company)
    g = _get_group(groups, group_id)
    name = data.name.strip()
    _name_free(groups, name, except_id=g.id)
    parent = _parent_for(db, company, groups, data.parent_id)
    if parent.id in _subtree(groups, g.id):
        raise ValidationFailed(fields={"parent_id": "A group cannot sit under itself or one of its own sub-groups."})
    before = {"name": g.name, "under": next((x.name for x in groups if x.id == g.parent_id), None)}
    g.name, g.parent_id = name, parent.id
    db.flush()
    after = {"name": g.name, "under": parent.name}
    if before != after:
        audit.append(db, actor=actor, action="stock_group.updated", tenant_id=company.tenant_id, entity_type="stock_group", entity_id=g.id,
                     meta=meta, summary={"from": before, "to": after})
    return _group_row(db, company, g.id)


def delete_group(db: Session, *, actor: Actor, company: Company, group_id: uuid.UUID, meta: RequestMeta | None) -> None:
    groups = _groups(db, company)
    g = _get_group(groups, group_id)
    if any(x.parent_id == g.id for x in groups) or db.execute(select(Item.id).where(Item.stock_group_id == g.id).limit(1)).first():
        raise Conflict("This group still has products or sub-groups. Move them to another group first.")
    name = g.name
    from app.services import recycle_bin
    recycle_bin.discard(db, actor=actor, tenant_id=company.tenant_id, company_id=company.id, entity_type="stock_group", entity_id=g.id,
                        label=name, rows=[g])
    audit.append(db, actor=actor, action="stock_group.deleted", tenant_id=company.tenant_id, entity_type="stock_group", entity_id=group_id,
                 meta=meta, summary={"name": name, "recycle_bin": True})


def group_for_item(db: Session, company: Company, group_id: uuid.UUID | None) -> uuid.UUID | None:
    """Validate an item's stock group; the Primary root is stored as no group."""
    if group_id is None:
        return None
    g = _get_group(_groups(db, company), group_id, field="stock_group_id")
    return None if g.is_system and g.parent_id is None else g.id


def previous_day(d: date) -> date:
    return d - timedelta(days=1)

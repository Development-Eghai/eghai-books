"""Quotations (estimates) to customers.

* A quotation is numbered when it is saved (QTN/26-27/0001, its own series) because it is sent at once. It never touches
  the ledgers, GST returns or stock.
* GST and totals are worked out by the same engine as a sales invoice (invoices.resolve_lines / build_context / compute),
  so a converted invoice shows the same figures unless prices, the party or GST settings changed in between.
* Stored status: open / accepted / declined. Shown status ("stage") adds: converted (a live sales invoice was made from
  it) and expired (still open after its "valid until" date).
* "Convert to invoice" makes a DRAFT sales invoice (invoices.quotation_id); posting it stays a separate, deliberate step.
  If that draft is deleted or the invoice is cancelled, the quotation can be converted again.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import delete, exists, func, not_, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.errors import Conflict, NotFound, ValidationFailed
from app.domain import gst
from app.domain.money import ZERO, money_str
from app.models.accounting import VoucherType
from app.models.books import Invoice, Party, Quotation, QuotationLine
from app.models.tenancy import Company
from app.schemas.books import InvoiceIn, InvoiceLineIn
from app.services import audit, fiscal, invoices
from app.services.common import Actor, RequestMeta, today_for

CODE = "quotation"
STAGES = ("open", "accepted", "declined", "converted", "expired")


def _vtype(db: Session, company: Company) -> VoucherType:
    """The quotation numbering series. New businesses get it at sign-up; older ones get it on their first quotation."""
    db.execute(pg_insert(VoucherType).values(
        tenant_id=company.tenant_id, company_id=company.id, code=CODE, name="Quotation", prefix="QTN",
        affects_inventory=False, affects_accounts=False).on_conflict_do_nothing(index_elements=["company_id", "code"]))
    return db.execute(select(VoucherType).where(VoucherType.company_id == company.id, VoucherType.code == CODE)).scalar_one()


def _check_input(data: InvoiceIn) -> None:
    if data.post:
        raise ValidationFailed(fields={"post": "A quotation is not posted. Convert it to an invoice instead."})
    if data.bill_total is not None or data.original_invoice_id or data.note_reason:
        raise ValidationFailed(fields={"_": "Those fields belong to purchase bills and credit notes, not quotations."})


def _live_invoice(db: Session, q_id: uuid.UUID) -> Invoice | None:
    return db.execute(select(Invoice).where(Invoice.quotation_id == q_id, Invoice.status != "cancelled")
                      .order_by(Invoice.created_at.desc()).limit(1)).scalar_one_or_none()


def _stage(q: Quotation, converted: bool, today: date) -> str:
    if converted:
        return "converted"
    if q.status == "open" and q.valid_until is not None and q.valid_until < today:
        return "expired"
    return q.status


def _fill(db: Session, company: Company, q: Quotation, data: InvoiceIn, party: Party) -> None:
    lines = invoices.resolve_lines(db, company, "sale", data)
    ctx = invoices.build_context(db, company, "sale", party, gst_registration_id=data.gst_registration_id, place_of_supply=data.place_of_supply)
    doc = invoices.compute(lines, ctx)
    q.party_id, q.quote_date, q.valid_until, q.reference_no = party.id, data.invoice_date, data.due_date, data.reference_no
    q.notes, q.terms = data.notes, data.terms
    q.document_type, q.tax_regime, q.seller_gstin, q.seller_state_code = ctx.document_type, ctx.tax_regime, ctx.seller_gstin, ctx.seller_state
    q.place_of_supply, q.gst_registration_id = ctx.place_of_supply, ctx.registration_id
    q.party_snapshot, q.seller_snapshot = invoices._party_snapshot(party), invoices._seller_snapshot(db, company, ctx)
    q.taxable_total, q.discount_total, q.cgst_total, q.sgst_total = doc.taxable, doc.discount, doc.cgst, doc.sgst
    q.utgst_total, q.igst_total, q.round_off, q.grand_total = doc.utgst, doc.igst, doc.round_off, doc.grand_total
    db.flush()
    db.execute(delete(QuotationLine).where(QuotationLine.quotation_id == q.id))
    db.flush()
    for n, (l, r) in enumerate(zip(lines, doc.lines), start=1):
        db.add(QuotationLine(
            tenant_id=company.tenant_id, quotation_id=q.id, line_no=n, item_id=l.item_id, description=l.description, hsn_sac=l.hsn_sac,
            quantity=l.quantity, unit=l.unit, rate=l.rate, price_includes_tax=l.price_includes_tax, discount_percent=l.discount_percent,
            discount_amount=r.discount, gst_rate=r.gst_rate, taxable_value=r.taxable, cgst_amount=r.cgst, sgst_amount=r.sgst,
            utgst_amount=r.utgst, igst_amount=r.igst, line_total=r.total))
    db.flush()


# ----------------------------------------------------------------------------------------------- reading
def _summary(q: Quotation, inv: Invoice | None, today: date) -> dict:
    return {
        "id": str(q.id), "number": q.number, "status": q.status, "stage": _stage(q, inv is not None, today),
        "invoice_date": q.quote_date.isoformat(), "due_date": q.valid_until.isoformat() if q.valid_until else None,
        "reference_no": q.reference_no, "party_id": str(q.party_id), "party_name": (q.party_snapshot or {}).get("name"),
        "document_type": q.document_type, "taxable_total": money_str(q.taxable_total),
        "tax_total": money_str(q.cgst_total + q.sgst_total + q.utgst_total + q.igst_total), "grand_total": money_str(q.grand_total),
        "invoice": ({"id": str(inv.id), "number": inv.number, "status": inv.status} if inv is not None else None),
    }


def detail(db: Session, company: Company, q: Quotation) -> dict:
    lines = db.execute(select(QuotationLine).where(QuotationLine.quotation_id == q.id).order_by(QuotationLine.line_no)).scalars().all()
    out = _summary(q, _live_invoice(db, q.id), today_for(company))
    out.update({
        "direction": "sale", "note_kind": None, "place_of_supply": q.place_of_supply,
        "place_of_supply_name": gst.STATES.get(q.place_of_supply or "", ("", ""))[0] or None,
        "tax_regime": q.tax_regime, "seller_gstin": q.seller_gstin, "seller_state_code": q.seller_state_code,
        "gst_registration_id": str(q.gst_registration_id) if q.gst_registration_id else None,
        "party": q.party_snapshot, "seller": q.seller_snapshot, "notes": q.notes, "terms": q.terms,
        "discount_total": money_str(q.discount_total), "cgst_total": money_str(q.cgst_total), "sgst_total": money_str(q.sgst_total),
        "utgst_total": money_str(q.utgst_total), "igst_total": money_str(q.igst_total), "round_off": money_str(q.round_off),
        "created_at": q.created_at.isoformat() if q.created_at else None,
        "status_changed_at": q.status_changed_at.isoformat() if q.status_changed_at else None,
        "lines": [{
            "line_no": l.line_no, "item_id": str(l.item_id) if l.item_id else None, "description": l.description, "hsn_sac": l.hsn_sac,
            "quantity": format(l.quantity.normalize(), "f"), "unit": l.unit, "rate": format(l.rate.normalize(), "f"),
            "price_includes_tax": l.price_includes_tax, "discount_percent": format(l.discount_percent.normalize(), "f"),
            "discount_amount": money_str(l.discount_amount), "gst_rate": format(l.gst_rate.normalize(), "f"),
            "taxable_value": money_str(l.taxable_value), "cgst_amount": money_str(l.cgst_amount), "sgst_amount": money_str(l.sgst_amount),
            "utgst_amount": money_str(l.utgst_amount), "igst_amount": money_str(l.igst_amount), "line_total": money_str(l.line_total),
        } for l in lines],
    })
    return out


def get(db: Session, company: Company, q_id: uuid.UUID, *, lock: bool = False) -> Quotation:
    stmt = select(Quotation).where(Quotation.id == q_id, Quotation.company_id == company.id)
    q = db.execute(stmt.with_for_update() if lock else stmt).scalar_one_or_none()
    if q is None:
        raise NotFound("Quotation not found.")
    return q


def list_quotations(db: Session, company: Company, *, stage: str | None = None, party_id: uuid.UUID | None = None, q: str | None = None,
                    date_from: date | None = None, date_to: date | None = None, limit: int = 50, offset: int = 0) -> dict:
    today = today_for(company)
    live = exists().where(Invoice.quotation_id == Quotation.id, Invoice.status != "cancelled")
    stmt = select(Quotation).where(Quotation.company_id == company.id)
    if stage == "converted":
        stmt = stmt.where(live)
    elif stage == "expired":
        stmt = stmt.where(not_(live), Quotation.status == "open", Quotation.valid_until < today)
    elif stage == "open":
        stmt = stmt.where(not_(live), Quotation.status == "open", or_(Quotation.valid_until.is_(None), Quotation.valid_until >= today))
    elif stage in ("accepted", "declined"):
        stmt = stmt.where(not_(live), Quotation.status == stage)
    if party_id:
        stmt = stmt.where(Quotation.party_id == party_id)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Quotation.number.ilike(like), Quotation.reference_no.ilike(like), Quotation.party_snapshot["name"].astext.ilike(like)))
    if date_from:
        stmt = stmt.where(Quotation.quote_date >= date_from)
    if date_to:
        stmt = stmt.where(Quotation.quote_date <= date_to)
    total = db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one()
    rows = db.execute(stmt.order_by(Quotation.quote_date.desc(), Quotation.created_at.desc()).limit(limit).offset(offset)).scalars().all()
    invs: dict[uuid.UUID, Invoice] = {}
    if rows:
        for inv in db.execute(select(Invoice).where(Invoice.quotation_id.in_([r.id for r in rows]), Invoice.status != "cancelled")
                              .order_by(Invoice.created_at)).scalars():
            invs[inv.quotation_id] = inv
    return {"items": [_summary(r, invs.get(r.id), today) for r in rows], "total": total}


def preview(db: Session, company: Company, data: InvoiceIn) -> dict:
    _check_input(data)
    return invoices.preview(db, company, "sale", data)


# ----------------------------------------------------------------------------------------------- writing
def create(db: Session, *, actor: Actor, company: Company, data: InvoiceIn, meta: RequestMeta | None) -> dict:
    _check_input(data)
    party = invoices._party_for(db, company, "sale", data.party_id)
    vt = _vtype(db, company)
    fy = fiscal.financial_year_for_date(db, company, data.invoice_date, field="invoice_date")
    _, number = fiscal.take_number(db, company, vt, fy)
    q = Quotation(tenant_id=company.tenant_id, company_id=company.id, number=number, status="open", party_id=party.id,
                  quote_date=data.invoice_date, created_by=actor.id)
    db.add(q)
    _fill(db, company, q, data, party)
    audit.append(db, actor=actor, action="quotation.created", tenant_id=company.tenant_id, entity_type="quotation", entity_id=q.id,
                 meta=meta, summary={"number": number, "party": party.name, "total": money_str(q.grand_total)})
    return detail(db, company, q)


def _not_converted(db: Session, q: Quotation, doing: str) -> None:
    inv = _live_invoice(db, q.id)
    if inv is not None:
        raise Conflict(f"This quotation has been converted to invoice {inv.number or '(draft)'}, so it cannot be {doing}. "
                       "Cancel or delete that invoice first if the quotation must change.")


def update(db: Session, *, actor: Actor, company: Company, q_id: uuid.UUID, data: InvoiceIn, meta: RequestMeta | None) -> dict:
    _check_input(data)
    q = get(db, company, q_id, lock=True)
    _not_converted(db, q, "edited")
    party = invoices._party_for(db, company, "sale", data.party_id)
    _fill(db, company, q, data, party)
    audit.append(db, actor=actor, action="quotation.updated", tenant_id=company.tenant_id, entity_type="quotation", entity_id=q.id,
                 meta=meta, summary={"number": q.number, "party": party.name, "total": money_str(q.grand_total)})
    return detail(db, company, q)


def delete_quotation(db: Session, *, actor: Actor, company: Company, q_id: uuid.UUID, meta: RequestMeta | None) -> None:
    from app.services import recycle_bin
    q = get(db, company, q_id, lock=True)
    inv = db.execute(select(Invoice).where(Invoice.quotation_id == q.id).limit(1)).scalar_one_or_none()
    if inv is not None:
        raise Conflict(f"Invoice {inv.number or '(draft)'} was made from this quotation, so the quotation stays on record. "
                       "Mark it declined if it no longer applies.")
    lines = db.execute(select(QuotationLine).where(QuotationLine.quotation_id == q.id).order_by(QuotationLine.line_no)).scalars().all()
    party = (q.party_snapshot or {}).get("name") or ""
    recycle_bin.discard(db, actor=actor, tenant_id=company.tenant_id, company_id=company.id, entity_type="quotation", entity_id=q.id,
                        label=f"{q.number} · {party}", rows=[q, *lines],
                        detail=" · ".join(x for x in (q.quote_date.strftime("%d %b %Y"), f"₹{money_str(q.grand_total)}", q.reference_no) if x))
    audit.append(db, actor=actor, action="quotation.deleted", tenant_id=company.tenant_id, entity_type="quotation", entity_id=q_id,
                 meta=meta, summary={"number": q.number, "party": party, "recycle_bin": True})


def set_status(db: Session, *, actor: Actor, company: Company, q_id: uuid.UUID, status: str, meta: RequestMeta | None) -> dict:
    q = get(db, company, q_id, lock=True)
    _not_converted(db, q, "marked as " + status)
    if q.status != status:
        before = q.status
        q.status, q.status_changed_at = status, datetime.now(timezone.utc)
        db.flush()
        audit.append(db, actor=actor, action="quotation.status_changed", tenant_id=company.tenant_id, entity_type="quotation",
                     entity_id=q.id, meta=meta, summary={"number": q.number, "from": before, "to": status})
    return detail(db, company, q)


def convert(db: Session, *, actor: Actor, company: Company, q_id: uuid.UUID, meta: RequestMeta | None) -> dict:
    """Make a draft sales invoice dated today from the quotation. Returns the new invoice (as invoices.detail)."""
    q = get(db, company, q_id, lock=True)   # the lock stops two people converting the same quotation at once
    _not_converted(db, q, "converted again")
    if q.status == "declined":
        raise Conflict("This quotation is marked as declined. Mark it as open or accepted first if the customer has agreed after all.")
    party = invoices._party_for(db, company, "sale", q.party_id)
    stored = db.execute(select(QuotationLine).where(QuotationLine.quotation_id == q.id).order_by(QuotationLine.line_no)).scalars().all()
    today = today_for(company)
    due = today + timedelta(days=party.credit_period_days) if party.credit_period_days else None
    data = InvoiceIn(
        party_id=party.id, invoice_date=today, due_date=due, reference_no=q.reference_no, place_of_supply=q.place_of_supply,
        gst_registration_id=q.gst_registration_id, notes=q.notes, terms=q.terms, post=False,
        lines=[InvoiceLineIn(
            item_id=l.item_id, description=l.description, hsn_sac=l.hsn_sac, quantity=l.quantity, unit=l.unit, rate=l.rate,
            price_includes_tax=l.price_includes_tax, discount_percent=l.discount_percent,
            discount_amount=l.discount_amount if not l.discount_percent else ZERO, gst_rate=l.gst_rate) for l in stored],
    )
    out = invoices.create(db, actor=actor, company=company, direction="sale", data=data, meta=meta)
    inv = db.get(Invoice, uuid.UUID(out["id"]))
    inv.quotation_id = q.id
    if q.status != "accepted":
        q.status, q.status_changed_at = "accepted", datetime.now(timezone.utc)
    db.flush()
    audit.append(db, actor=actor, action="quotation.converted", tenant_id=company.tenant_id, entity_type="quotation", entity_id=q.id,
                 meta=meta, summary={"number": q.number, "invoice_id": out["id"], "total": out["grand_total"]})
    out["quotation_id"], out["quotation_number"] = str(q.id), q.number
    return out

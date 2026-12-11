"""Sales invoices and purchase bills: draft -> post -> cancel.

* Drafts are freely editable, carry no number and touch no ledger.
* Posting recomputes everything on the server from the stored inputs (the client never supplies a tax amount), takes the next
  gap-free number, writes the balanced voucher and freezes the document.
* Cancelling adds reversing journal lines; the number stays used. A document with live receipts/payments cannot be cancelled.
"""
from __future__ import annotations

import dataclasses
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import Conflict, NotFound, ValidationFailed
from app.domain import gst, tax
from app.domain.money import ZERO, money_str, round_rupee
from app.models.books import Invoice, InvoiceLine, Item, Party, PaymentAllocation, Quotation, Voucher
from app.models.tenancy import Company, GstRegistration
from app.schemas.books import InvoiceIn
from app.services import audit, fiscal, masters, posting, recycle_bin, settings_books, stock
from app.services.common import Actor, RequestMeta
from app.services.common import today_for

DIRECTION_KIND = {"sale": "customer", "purchase": "supplier"}
DIRECTION_VOUCHER = {"sale": "sales", "purchase": "purchase"}
DIRECTION_SOURCE = {"sale": "sales_invoice", "purchase": "purchase_bill"}
NOTE_DIRECTION = {"credit_note": "sale", "debit_note": "purchase"}
NOTE_REASONS = ("sales_return", "post_sale_discount", "pricing_correction", "other")


def _vcode(direction: str, kind: str | None) -> str:
    return kind or DIRECTION_VOUCHER[direction]


def _source(direction: str, kind: str | None) -> str:
    return kind or DIRECTION_SOURCE[direction]
ROUND_TOLERANCE = Decimal("1.00")


@dataclass(frozen=True)
class Ctx:
    document_type: str
    tax_regime: str            # intra | inter | none
    charge_gst: bool
    seller_gstin: str | None
    seller_state: str | None
    place_of_supply: str | None
    registration_id: uuid.UUID | None
    itc_eligible: bool         # purchases: may the input tax be claimed? (registered regular taxpayer only)
    own_gstin: str | None = None   # the BUSINESS's own GSTIN (for a purchase `seller_gstin` is the supplier's)


# ----------------------------------------------------------------------------------------------- context
def _registrations(db: Session, company: Company) -> list[GstRegistration]:
    return list(db.execute(select(GstRegistration).where(
        GstRegistration.company_id == company.id, GstRegistration.status == "active")
        .order_by(GstRegistration.is_default.desc(), GstRegistration.created_at)).scalars())


def build_context(db: Session, company: Company, direction: str, party: Party, *, gst_registration_id: uuid.UUID | None,
                  place_of_supply: str | None) -> Ctx:
    reg: GstRegistration | None = None
    if company.gst_registered:
        regs = _registrations(db, company)
        if gst_registration_id:
            reg = next((r for r in regs if r.id == gst_registration_id), None)
            if reg is None:
                raise ValidationFailed(fields={"gst_registration_id": "Choose one of your active GST registrations."})
        else:
            reg = regs[0] if regs else None
        if reg is None:
            raise ValidationFailed(fields={"gst_registration_id": "Add your GST registration under Settings > GST before creating documents."})
        if reg.registration_type not in ("regular", "composition"):
            raise ValidationFailed(fields={"gst_registration_id": "Invoicing is only available for Regular and Composition registrations so far."})

    if direction == "sale":
        charge = bool(reg and reg.registration_type == "regular")
        seller_state = reg.state_code if reg else company.state_code
        pos = place_of_supply or party.state_code or seller_state
        if charge and not pos:
            raise ValidationFailed(fields={"place_of_supply": "Choose the place of supply (the buyer's state)."})
        try:
            regime = tax.regime(seller_state, pos) if charge else "none"
        except tax.TaxError as exc:
            raise ValidationFailed(fields={exc.field: str(exc)}) from exc
        return Ctx("tax_invoice" if charge else "bill_of_supply", regime, charge, reg.gstin if reg else None, seller_state, pos,
                   reg.id if reg else None, False, reg.gstin if reg else None)

    # purchase: the supplier charges GST only if it is a registered (regular) business
    recipient_state = reg.state_code if reg else company.state_code
    charge = party.gst_treatment == "registered"
    try:
        regime = tax.regime(party.state_code, recipient_state) if charge else "none"
    except tax.TaxError as exc:
        raise ValidationFailed(fields={"party_id": "Add the supplier's state (or GSTIN) before recording its bill."}) from exc
    return Ctx("tax_invoice" if charge else "bill_of_supply", regime, charge, party.gstin, party.state_code, recipient_state,
               reg.id if reg else None, bool(reg and reg.registration_type == "regular"), reg.gstin if reg else None)


# ----------------------------------------------------------------------------------------------- computing
@dataclass
class ResolvedLine:
    item_id: uuid.UUID | None
    description: str
    hsn_sac: str | None
    unit: str
    quantity: Decimal
    rate: Decimal
    price_includes_tax: bool
    discount_percent: Decimal
    discount_amount: Decimal
    gst_rate: Decimal


def resolve_lines(db: Session, company: Company, direction: str, data: InvoiceIn) -> list[ResolvedLine]:
    ids = {l.item_id for l in data.lines if l.item_id}
    items = {i.id: i for i in db.execute(select(Item).where(Item.company_id == company.id, Item.id.in_(ids))).scalars()} if ids else {}
    out: list[ResolvedLine] = []
    for idx, l in enumerate(data.lines):
        item = items.get(l.item_id) if l.item_id else None
        if l.item_id and item is None:
            raise ValidationFailed(fields={f"lines.{idx}.item_id": "This item no longer exists."})
        if item is not None and not item.is_active:
            raise ValidationFailed(fields={f"lines.{idx}.item_id": f"The item '{item.name}' is inactive."})
        default_rate = (item.sale_price if direction == "sale" else item.purchase_price) if item else None
        rate = l.rate if l.rate is not None else default_rate
        if rate is None:
            raise ValidationFailed(fields={f"lines.{idx}.rate": "Enter the rate."})
        out.append(ResolvedLine(
            item_id=item.id if item else None, description=(l.description or (item.name if item else "")), hsn_sac=l.hsn_sac or (item.hsn_sac if item else None),
            unit=l.unit or (item.unit if item else "Nos"), quantity=l.quantity, rate=rate,
            price_includes_tax=l.price_includes_tax if l.price_includes_tax is not None else (item.price_includes_tax if item else False),
            discount_percent=l.discount_percent, discount_amount=l.discount_amount,
            gst_rate=l.gst_rate if l.gst_rate is not None else (item.gst_rate if item else ZERO)))
    return out


def compute(lines: list[ResolvedLine], ctx: Ctx, *, bill_total: Decimal | None = None) -> tax.DocumentTotals:
    results: list[tax.LineResult] = []
    for idx, l in enumerate(lines):
        try:
            results.append(tax.compute_line(
                tax.LineInput(l.quantity, l.rate, l.gst_rate, l.discount_percent, l.discount_amount, l.price_includes_tax),
                tax_regime=ctx.tax_regime, place_of_supply=ctx.place_of_supply, charge_gst=ctx.charge_gst))
        except tax.TaxError as exc:
            raise ValidationFailed(fields={f"lines.{idx}.{exc.field}": str(exc)}) from exc
    try:
        doc = tax.totals(results)
    except tax.TaxError as exc:
        raise ValidationFailed(fields={exc.field: str(exc)}) from exc
    if bill_total is not None:
        ro = bill_total - doc.exact_total
        if abs(ro) > ROUND_TOLERANCE:
            raise ValidationFailed(fields={"bill_total": f"The total you entered ({money_str(bill_total)}) differs from the computed total "
                                           f"({money_str(doc.exact_total)}) by more than {money_str(ROUND_TOLERANCE)}. Check the rates and tax."})
        doc = dataclasses.replace(doc, round_off=ro, grand_total=bill_total)
    return doc


# ----------------------------------------------------------------------------------------------- snapshots / persistence
def _party_snapshot(p: Party) -> dict:
    return {"name": p.name, "gstin": p.gstin, "gst_treatment": p.gst_treatment, "state_code": p.state_code,
            "state_name": gst.STATES.get(p.state_code or "", ("", ""))[0] or None, "address_line1": p.address_line1,
            "address_line2": p.address_line2, "city": p.city, "pin_code": p.pin_code, "phone": p.phone, "email": p.email}


def _seller_snapshot(db: Session, company: Company, ctx: Ctx) -> dict:
    from app.models.tenancy import LegalEntity
    ent = db.get(LegalEntity, company.legal_entity_id)
    return {"name": company.name, "legal_name": ent.legal_name if ent else None, "trade_name": ent.trade_name if ent else None,
            "pan": ent.pan if ent else None, "gstin": ctx.own_gstin if ctx else None, "address_line1": company.address_line1,
            "address_line2": company.address_line2, "city": company.city, "pin_code": company.pin_code, "state_code": company.state_code,
            "state_name": gst.STATES.get(company.state_code or "", ("", ""))[0] or None, "phone": company.phone, "email": company.email}


def _party_for(db: Session, company: Company, direction: str, party_id: uuid.UUID) -> Party:
    p = db.execute(select(Party).where(Party.id == party_id, Party.company_id == company.id)).scalar_one_or_none()
    if p is None or p.kind != DIRECTION_KIND[direction]:
        raise ValidationFailed(fields={"party_id": f"Choose a {DIRECTION_KIND[direction]}."})
    if not p.is_active:
        raise ValidationFailed(fields={"party_id": f"'{p.name}' is inactive."})
    return p


def _note_basis(db: Session, company: Company, direction: str, kind: str | None, data: InvoiceIn, party: Party,
                inv_id: uuid.UUID | None) -> Invoice | None:
    """For a credit / debit note: load and validate the document it corrects. For a plain invoice: refuse note fields."""
    if kind is None:
        if data.original_invoice_id or data.note_reason:
            raise ValidationFailed(fields={"original_invoice_id": "Only a credit or debit note refers to another document."})
        return None
    if NOTE_DIRECTION[kind] != direction:
        raise ValidationFailed(fields={"_": "A credit note belongs to a sale and a debit note to a purchase."})
    if not data.original_invoice_id:
        raise ValidationFailed(fields={"original_invoice_id": "Choose the invoice or bill this note corrects."})
    try:
        orig = get(db, company, direction, data.original_invoice_id)
    except NotFound:
        raise ValidationFailed(fields={"original_invoice_id": "Choose a posted invoice or bill of this party."}) from None
    if orig.status != "posted" or orig.party_id != party.id:
        raise ValidationFailed(fields={"original_invoice_id": f"Choose a posted document of {party.name}."})
    if data.invoice_date < orig.invoice_date:
        raise ValidationFailed(fields={"invoice_date": f"A note cannot be dated before the document it corrects ({orig.invoice_date.isoformat()})."})
    return orig


def _fill(db: Session, company: Company, inv: Invoice, direction: str, data: InvoiceIn, party: Party, kind: str | None = None) -> None:
    orig = _note_basis(db, company, direction, kind, data, party, inv.id)
    if direction == "purchase" and data.reference_no and kind is None:
        q = select(Invoice.id).where(Invoice.company_id == company.id, Invoice.party_id == party.id, Invoice.direction == "purchase",
                                     Invoice.status != "cancelled", Invoice.note_kind.is_(None), func.lower(Invoice.reference_no) == data.reference_no.lower())
        if inv.id is not None:
            q = q.where(Invoice.id != inv.id)
        if db.execute(q).first():
            raise ValidationFailed(fields={"reference_no": f"A bill numbered '{data.reference_no}' from {party.name} is already recorded."})
    lines = resolve_lines(db, company, direction, data)
    # a note follows the registration and place of supply of the document it corrects, so the tax heads match
    reg_id = orig.gst_registration_id if (orig is not None and direction == "sale") else data.gst_registration_id
    pos = orig.place_of_supply if (orig is not None and direction == "sale") else data.place_of_supply
    ctx = build_context(db, company, direction, party, gst_registration_id=reg_id, place_of_supply=pos)
    doc = compute(lines, ctx, bill_total=data.bill_total if direction == "purchase" else None)
    inv.party_id, inv.invoice_date, inv.due_date, inv.reference_no = party.id, data.invoice_date, data.due_date, data.reference_no
    inv.notes, inv.terms = data.notes, data.terms
    if kind:
        inv.note_kind, inv.original_invoice_id, inv.note_reason = kind, orig.id, data.note_reason or "other"
    _apply(db, company, inv, party, ctx, doc, lines)


def _apply(db: Session, company: Company, inv: Invoice, party: Party, ctx: Ctx, doc: tax.DocumentTotals, lines: list[ResolvedLine]) -> None:
    inv.document_type, inv.tax_regime, inv.seller_gstin, inv.seller_state_code = ctx.document_type, ctx.tax_regime, ctx.seller_gstin, ctx.seller_state
    inv.place_of_supply, inv.gst_registration_id = ctx.place_of_supply, ctx.registration_id
    inv.party_snapshot, inv.seller_snapshot = _party_snapshot(party), _seller_snapshot(db, company, ctx)
    inv.taxable_total, inv.discount_total, inv.cgst_total, inv.sgst_total = doc.taxable, doc.discount, doc.cgst, doc.sgst
    inv.utgst_total, inv.igst_total, inv.round_off, inv.grand_total = doc.utgst, doc.igst, doc.round_off, doc.grand_total
    db.flush()
    db.execute(delete(InvoiceLine).where(InvoiceLine.invoice_id == inv.id))
    db.flush()
    for n, (l, r) in enumerate(zip(lines, doc.lines), start=1):
        db.add(InvoiceLine(
            tenant_id=company.tenant_id, invoice_id=inv.id, line_no=n, item_id=l.item_id, description=l.description, hsn_sac=l.hsn_sac,
            quantity=l.quantity, unit=l.unit, rate=l.rate, price_includes_tax=l.price_includes_tax, discount_percent=l.discount_percent,
            discount_amount=r.discount, gst_rate=r.gst_rate, taxable_value=r.taxable, cgst_amount=r.cgst, sgst_amount=r.sgst,
            utgst_amount=r.utgst, igst_amount=r.igst, line_total=r.total))
    db.flush()


# ----------------------------------------------------------------------------------------------- reading
def applied_amounts(db: Session, invoice_ids: list[uuid.UUID]) -> dict[uuid.UUID, Decimal]:
    if not invoice_ids:
        return {}
    rows = db.execute(select(PaymentAllocation.invoice_id, func.coalesce(func.sum(PaymentAllocation.amount), 0))
                      .join(Voucher, Voucher.id == PaymentAllocation.voucher_id)
                      .where(PaymentAllocation.invoice_id.in_(invoice_ids), Voucher.status == "posted")
                      .group_by(PaymentAllocation.invoice_id)).all()
    return {i: Decimal(a) for i, a in rows}


def _summary(inv: Invoice, applied: Decimal, today: date) -> dict:
    is_note = inv.note_kind is not None
    outstanding = inv.grand_total - applied if (inv.status == "posted" and not is_note) else None
    due = inv.due_date
    return {
        "id": str(inv.id), "direction": inv.direction, "status": inv.status, "document_type": inv.document_type, "number": inv.number,
        "reference_no": inv.reference_no, "invoice_date": inv.invoice_date.isoformat(), "due_date": due.isoformat() if due else None,
        "party_id": str(inv.party_id), "party_name": (inv.party_snapshot or {}).get("name"), "taxable_total": money_str(inv.taxable_total),
        "tax_total": money_str(inv.cgst_total + inv.sgst_total + inv.utgst_total + inv.igst_total), "grand_total": money_str(inv.grand_total),
        "amount_paid": money_str(applied) if (inv.status == "posted" and not is_note) else None,
        "outstanding": money_str(outstanding) if outstanding is not None else None,
        "overdue": bool(inv.status == "posted" and outstanding and outstanding > 0 and due and due < today),
        "payment_status": (None if (inv.status != "posted" or is_note) else "paid" if outstanding == 0 else "partial" if applied > 0 else "unpaid"),
        "note_kind": inv.note_kind, "note_reason": inv.note_reason,
        "original_invoice_id": str(inv.original_invoice_id) if inv.original_invoice_id else None,
    }


def detail(db: Session, company: Company, inv: Invoice) -> dict:
    lines = db.execute(select(InvoiceLine).where(InvoiceLine.invoice_id == inv.id).order_by(InvoiceLine.line_no)).scalars().all()
    applied = applied_amounts(db, [inv.id]).get(inv.id, ZERO)
    out = _summary(inv, applied, today_for(company))
    original_number = db.execute(select(Invoice.number).where(Invoice.id == inv.original_invoice_id)).scalar_one_or_none() if inv.original_invoice_id else None
    notes_issued = []
    if not inv.note_kind and inv.status == "posted":
        notes_issued = [{"id": str(n.id), "number": n.number, "note_kind": n.note_kind, "grand_total": money_str(n.grand_total), "status": n.status,
                         "invoice_date": n.invoice_date.isoformat()} for n in db.execute(
                             select(Invoice).where(Invoice.original_invoice_id == inv.id).order_by(Invoice.invoice_date, Invoice.number)).scalars()]
    saved_exact = inv.taxable_total + inv.cgst_total + inv.sgst_total + inv.utgst_total + inv.igst_total
    out.update({
        # purchases: the total typed from the supplier's bill, when it differs from the auto-rounded total
        "bill_total": money_str(inv.grand_total) if (inv.direction == "purchase" and not inv.note_kind and inv.grand_total != round_rupee(saved_exact)) else None,
        "original_number": original_number, "notes_issued": notes_issued,
        # a sales invoice made from a quotation ("Convert to invoice")
        "quotation_id": str(inv.quotation_id) if inv.quotation_id else None,
        "quotation_number": (db.execute(select(Quotation.number).where(Quotation.id == inv.quotation_id)).scalar_one_or_none()
                             if inv.quotation_id else None),
        "place_of_supply": inv.place_of_supply,
        "place_of_supply_name": gst.STATES.get(inv.place_of_supply or "", ("", ""))[0] or None,
        "tax_regime": inv.tax_regime, "seller_gstin": inv.seller_gstin, "seller_state_code": inv.seller_state_code,
        "gst_registration_id": str(inv.gst_registration_id) if inv.gst_registration_id else None,
        "party": inv.party_snapshot, "seller": inv.seller_snapshot, "notes": inv.notes, "terms": inv.terms,
        "voucher_id": str(inv.voucher_id) if inv.voucher_id else None,
        "discount_total": money_str(inv.discount_total), "cgst_total": money_str(inv.cgst_total), "sgst_total": money_str(inv.sgst_total),
        "utgst_total": money_str(inv.utgst_total), "igst_total": money_str(inv.igst_total), "round_off": money_str(inv.round_off),
        "posted_at": inv.posted_at.isoformat() if inv.posted_at else None, "cancelled_at": inv.cancelled_at.isoformat() if inv.cancelled_at else None,
        "cancel_reason": inv.cancel_reason,
        # sales invoices only: the bank account / UPI ID the business prints under "How to pay" (read live, see settings_books)
        "payment_details": (settings_books.invoice_payment_details(db, company)
                            if inv.direction == "sale" and not inv.note_kind and inv.status != "cancelled" else None),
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


def get(db: Session, company: Company, direction: str, invoice_id: uuid.UUID, *, kind: str | None = None, lock: bool = False) -> Invoice:
    q = select(Invoice).where(Invoice.id == invoice_id, Invoice.company_id == company.id, Invoice.direction == direction)
    q = q.where(Invoice.note_kind == kind) if kind else q.where(Invoice.note_kind.is_(None))
    inv = db.execute(q.with_for_update() if lock else q).scalar_one_or_none()
    if inv is None:
        raise NotFound("Document not found.")
    return inv


def list_documents(
    db: Session, company: Company, direction: str, *, kind: str | None = None, status: str | None = None, party_id: uuid.UUID | None = None,
    q: str | None = None, date_from: date | None = None, date_to: date | None = None, payment: str | None = None, original_id: uuid.UUID | None = None,
    limit: int = 50, offset: int = 0,
) -> dict:
    stmt = select(Invoice).where(Invoice.company_id == company.id, Invoice.direction == direction)
    stmt = stmt.where(Invoice.note_kind == kind) if kind else stmt.where(Invoice.note_kind.is_(None))
    if original_id:
        stmt = stmt.where(Invoice.original_invoice_id == original_id)
    if status:
        stmt = stmt.where(Invoice.status == status)
    if party_id:
        stmt = stmt.where(Invoice.party_id == party_id)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Invoice.number.ilike(like), Invoice.reference_no.ilike(like), Invoice.party_snapshot["name"].astext.ilike(like)))
    if date_from:
        stmt = stmt.where(Invoice.invoice_date >= date_from)
    if date_to:
        stmt = stmt.where(Invoice.invoice_date <= date_to)
    if payment in ("unpaid", "partial", "paid", "overdue") and not kind:
        # filter on the computed outstanding, so it always agrees with what the list shows
        ids = [i for i in db.execute(stmt.where(Invoice.status == "posted").with_only_columns(Invoice.id)).scalars()]
        ap = applied_amounts(db, ids)
        keep: list[uuid.UUID] = []
        for row in db.execute(select(Invoice).where(Invoice.id.in_(ids))).scalars():
            a = ap.get(row.id, ZERO)
            out = row.grand_total - a
            ok = {"paid": out == 0, "partial": a > 0 and out > 0, "unpaid": a == 0 and out > 0,
                  "overdue": out > 0 and row.due_date is not None and row.due_date < today_for(company)}[payment]
            if ok:
                keep.append(row.id)
        stmt = select(Invoice).where(Invoice.id.in_(keep or [uuid.UUID(int=0)]))
    total = db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one()
    rows = db.execute(stmt.order_by(Invoice.invoice_date.desc(), Invoice.created_at.desc()).limit(limit).offset(offset)).scalars().all()
    ap = applied_amounts(db, [r.id for r in rows if r.status == "posted"])
    today = today_for(company)
    orig_ids = {r.original_invoice_id for r in rows if r.original_invoice_id}
    orig_no = dict(db.execute(select(Invoice.id, Invoice.number).where(Invoice.id.in_(orig_ids))).all()) if orig_ids else {}
    items = [{**_summary(r, ap.get(r.id, ZERO), today), "original_number": orig_no.get(r.original_invoice_id)} for r in rows]
    return {"items": items, "total": total}


def creditable(db: Session, company: Company, direction: str, original_id: uuid.UUID) -> dict:
    """What can still be credited / debited against a document, and the lines to start from (the UI prefills a note from this)."""
    orig = get(db, company, direction, original_id)
    if orig.status != "posted":
        raise Conflict("Only a posted document can be corrected with a note.")
    used = db.execute(select(func.coalesce(func.sum(Invoice.grand_total), 0)).where(
        Invoice.original_invoice_id == orig.id, Invoice.status == "posted")).scalar_one()
    return {"original": detail(db, company, orig), "already_noted": money_str(Decimal(used)), "remaining": money_str(orig.grand_total - Decimal(used))}


def preview(db: Session, company: Company, direction: str, data: InvoiceIn, kind: str | None = None) -> dict:
    """Totals exactly as they would be posted, without saving anything. The form calls this so the browser never carries
    its own copy of the tax rules."""
    party = _party_for(db, company, direction, data.party_id)
    orig = _note_basis(db, company, direction, kind, data, party, None)
    lines = resolve_lines(db, company, direction, data)
    reg_id = orig.gst_registration_id if (orig is not None and direction == "sale") else data.gst_registration_id
    pos = orig.place_of_supply if (orig is not None and direction == "sale") else data.place_of_supply
    ctx = build_context(db, company, direction, party, gst_registration_id=reg_id, place_of_supply=pos)
    doc = compute(lines, ctx, bill_total=data.bill_total if direction == "purchase" else None)
    return {
        "document_type": ctx.document_type, "tax_regime": ctx.tax_regime, "charge_gst": ctx.charge_gst, "itc_eligible": ctx.itc_eligible,
        "place_of_supply": ctx.place_of_supply, "place_of_supply_name": gst.STATES.get(ctx.place_of_supply or "", ("", ""))[0] or None,
        "seller_gstin": ctx.seller_gstin, "taxable_total": money_str(doc.taxable), "discount_total": money_str(doc.discount),
        "cgst_total": money_str(doc.cgst), "sgst_total": money_str(doc.sgst), "utgst_total": money_str(doc.utgst), "igst_total": money_str(doc.igst),
        "tax_total": money_str(doc.tax), "round_off": money_str(doc.round_off), "grand_total": money_str(doc.grand_total),
        "lines": [{"description": l.description, "hsn_sac": l.hsn_sac, "unit": l.unit, "quantity": format(l.quantity.normalize(), "f"),
                   "rate": format(l.rate.normalize(), "f"), "gst_rate": format(r.gst_rate.normalize(), "f"), "discount": money_str(r.discount),
                   "taxable_value": money_str(r.taxable), "cgst_amount": money_str(r.cgst), "sgst_amount": money_str(r.sgst),
                   "utgst_amount": money_str(r.utgst), "igst_amount": money_str(r.igst), "line_total": money_str(r.total)}
                  for l, r in zip(lines, doc.lines)],
    }


# ----------------------------------------------------------------------------------------------- writing
def create(db: Session, *, actor: Actor, company: Company, direction: str, data: InvoiceIn, meta: RequestMeta | None,
           kind: str | None = None) -> dict:
    party = _party_for(db, company, direction, data.party_id)
    inv = Invoice(tenant_id=company.tenant_id, company_id=company.id, direction=direction, status="draft", party_id=party.id,
                  invoice_date=data.invoice_date, created_by=actor.id)
    db.add(inv)
    _fill(db, company, inv, direction, data, party, kind)
    audit.append(db, actor=actor, action=f"{_source(direction, kind)}.draft_created", tenant_id=company.tenant_id,
                 entity_type="invoice", entity_id=inv.id, meta=meta, summary={"party": party.name, "total": money_str(inv.grand_total)})
    if data.post:
        post(db, actor=actor, company=company, direction=direction, invoice_id=inv.id, meta=meta, kind=kind)
        db.refresh(inv)
    return detail(db, company, inv)


def update_draft(db: Session, *, actor: Actor, company: Company, direction: str, invoice_id: uuid.UUID, data: InvoiceIn,
                 meta: RequestMeta | None, kind: str | None = None) -> dict:
    inv = get(db, company, direction, invoice_id, kind=kind, lock=True)
    if inv.status != "draft":
        raise Conflict("Only a draft can be edited. A posted document is cancelled, not changed.")
    party = _party_for(db, company, direction, data.party_id)
    _fill(db, company, inv, direction, data, party, kind)
    audit.append(db, actor=actor, action=f"{_source(direction, kind)}.draft_updated", tenant_id=company.tenant_id,
                 entity_type="invoice", entity_id=inv.id, meta=meta, summary={"party": party.name, "total": money_str(inv.grand_total)})
    if data.post:
        post(db, actor=actor, company=company, direction=direction, invoice_id=inv.id, meta=meta, kind=kind)
        db.refresh(inv)
    return detail(db, company, inv)


def delete_draft(db: Session, *, actor: Actor, company: Company, direction: str, invoice_id: uuid.UUID, meta: RequestMeta | None,
                 kind: str | None = None) -> None:
    inv = get(db, company, direction, invoice_id, kind=kind, lock=True)
    if inv.status != "draft":
        raise Conflict("Only a draft can be deleted. A posted document is cancelled instead.")
    lines = db.execute(select(InvoiceLine).where(InvoiceLine.invoice_id == inv.id).order_by(InvoiceLine.line_no)).scalars().all()
    noun = {"credit_note": "credit note", "debit_note": "debit note"}.get(kind or "", "sales invoice" if direction == "sale" else "purchase bill")
    party = (inv.party_snapshot or {}).get("name") or ""
    recycle_bin.discard(db, actor=actor, tenant_id=company.tenant_id, company_id=company.id, entity_type=_source(direction, kind),
                        entity_id=inv.id, label=f"Draft {noun} · {party}", rows=[inv, *lines],
                        detail=" · ".join(x for x in (inv.invoice_date.strftime("%d %b %Y"), f"₹{money_str(inv.grand_total)}", inv.reference_no) if x))
    audit.append(db, actor=actor, action=f"{_source(direction, kind)}.draft_deleted", tenant_id=company.tenant_id,
                 entity_type="invoice", entity_id=invoice_id, meta=meta, summary={"party": party, "total": money_str(inv.grand_total), "recycle_bin": True})


def _journal_lines(db: Session, company: Company, inv: Invoice, party: Party, ctx: Ctx) -> list[posting.Line]:
    sk = lambda key: fiscal.system_ledger(db, company.id, key).id  # noqa: E731
    L = posting.Line
    out: list[posting.Line] = []
    taxes = [("cgst", inv.cgst_total), ("sgst", inv.sgst_total), ("utgst", inv.utgst_total), ("igst", inv.igst_total)]
    tax_total = sum((a for _, a in taxes), ZERO)
    ro = inv.round_off
    if inv.note_kind == "credit_note":        # mirror image of a sale
        out.append(L(party.ledger_id, credit=inv.grand_total, narration=f"Credit note to {party.name}", party_id=party.id))
        out.append(L(sk("sales_return"), debit=inv.taxable_total, narration="Sales return / credit"))
        for head, amt in taxes:
            if amt:
                out.append(L(sk(f"output_{head}"), debit=amt, narration=f"Output {head.upper()} reversed"))
        if ro > 0:
            out.append(L(sk("round_off"), debit=ro, narration="Round off"))
        elif ro < 0:
            out.append(L(sk("round_off"), credit=-ro, narration="Round off"))
        return out
    if inv.note_kind == "debit_note":         # mirror image of a purchase
        out.append(L(party.ledger_id, debit=inv.grand_total, narration=f"Debit note to {party.name}", party_id=party.id))
        out.append(L(sk("purchase_return"), credit=inv.taxable_total + (ZERO if ctx.itc_eligible else tax_total), narration="Purchase return / debit"))
        if ctx.itc_eligible:
            for head, amt in taxes:
                if amt:
                    out.append(L(sk(f"input_{head}"), credit=amt, narration=f"Input {head.upper()} reversed"))
        if ro > 0:
            out.append(L(sk("round_off"), credit=ro, narration="Round off"))
        elif ro < 0:
            out.append(L(sk("round_off"), debit=-ro, narration="Round off"))
        return out
    if inv.direction == "sale":
        out.append(L(party.ledger_id, debit=inv.grand_total, narration=f"Sales to {party.name}", party_id=party.id))
        out.append(L(sk("sales"), credit=inv.taxable_total, narration="Sales"))
        for head, amt in taxes:
            if amt:
                out.append(L(sk(f"output_{head}"), credit=amt, narration=f"Output {head.upper()}"))
        if ro > 0:
            out.append(L(sk("round_off"), credit=ro, narration="Round off"))
        elif ro < 0:
            out.append(L(sk("round_off"), debit=-ro, narration="Round off"))
        return out
    # Input tax is only claimable by a registered (regular) business; otherwise it is part of the cost of the purchase.
    out.append(L(sk("purchase"), debit=inv.taxable_total + (ZERO if ctx.itc_eligible else tax_total), narration="Purchases"))
    if ctx.itc_eligible:
        for head, amt in taxes:
            if amt:
                out.append(L(sk(f"input_{head}"), debit=amt, narration=f"Input {head.upper()}"))
    if ro > 0:
        out.append(L(sk("round_off"), debit=ro, narration="Round off"))
    elif ro < 0:
        out.append(L(sk("round_off"), credit=-ro, narration="Round off"))
    out.append(L(party.ledger_id, credit=inv.grand_total, narration=f"Purchase from {party.name}", party_id=party.id))
    return out


def post(db: Session, *, actor: Actor, company: Company, direction: str, invoice_id: uuid.UUID, meta: RequestMeta | None,
         kind: str | None = None) -> Invoice:
    inv = get(db, company, direction, invoice_id, kind=kind, lock=True)
    if inv.status != "draft":
        raise Conflict("This document is already posted.")
    party = _party_for(db, company, direction, inv.party_id)
    orig: Invoice | None = None
    if kind:
        # lock the corrected document so two notes cannot both use up the same remaining amount
        orig = get(db, company, direction, inv.original_invoice_id, lock=True)
        if orig.status != "posted" or orig.party_id != party.id:
            raise ValidationFailed(fields={"original_invoice_id": "The document this note corrects is not posted any more."})
    # Recompute from the stored inputs against today's party / company settings, so a change made after the draft was
    # saved (a corrected GSTIN, a new registration) is reflected before the numbers are frozen. The place of supply of a
    # sale is fixed when the draft is saved (it may have been chosen explicitly); re-save the draft to re-derive it.
    stored = db.execute(select(InvoiceLine).where(InvoiceLine.invoice_id == inv.id).order_by(InvoiceLine.line_no)).scalars().all()
    if not stored:
        raise ValidationFailed(fields={"lines": "Add at least one line."})
    lines = [ResolvedLine(l.item_id, l.description, l.hsn_sac, l.unit, l.quantity, l.rate, l.price_includes_tax, l.discount_percent,
                          l.discount_amount if not l.discount_percent else ZERO, l.gst_rate) for l in stored]
    ctx = build_context(db, company, direction, party, gst_registration_id=inv.gst_registration_id if direction == "sale" else None,
                        place_of_supply=inv.place_of_supply if direction == "sale" else None)
    bill_total = None
    if direction == "purchase":
        # A purchase bill total that differs from the auto-rounded total was typed from the supplier's bill: keep it
        # (compute() re-checks it is within tolerance of the recomputed figure).
        saved_exact = inv.taxable_total + inv.cgst_total + inv.sgst_total + inv.utgst_total + inv.igst_total
        if inv.grand_total != round_rupee(saved_exact):
            bill_total = inv.grand_total
    doc = compute(lines, ctx, bill_total=bill_total)
    if direction == "purchase" and inv.reference_no and not kind:
        dup = db.execute(select(Invoice.id).where(
            Invoice.company_id == company.id, Invoice.party_id == party.id, Invoice.direction == "purchase", Invoice.status == "posted",
            Invoice.note_kind.is_(None), func.lower(Invoice.reference_no) == inv.reference_no.lower(), Invoice.id != inv.id)).first()
        if dup:
            raise Conflict(f"A bill numbered '{inv.reference_no}' from {party.name} is already recorded.")
    if orig is not None:
        if inv.invoice_date < orig.invoice_date:
            raise ValidationFailed(fields={"invoice_date": f"A note cannot be dated before the document it corrects ({orig.invoice_date.isoformat()})."})
        used = db.execute(select(func.coalesce(func.sum(Invoice.grand_total), 0)).where(
            Invoice.original_invoice_id == orig.id, Invoice.status == "posted", Invoice.id != inv.id)).scalar_one()
        remaining = orig.grand_total - Decimal(used)
        if doc.grand_total > remaining:
            raise ValidationFailed(fields={"lines": f"This note is for {money_str(doc.grand_total)} but only {money_str(remaining)} of "
                                                    f"{orig.number} can still be credited or debited."})
    _apply(db, company, inv, party, ctx, doc, lines)
    jl = _journal_lines(db, company, inv, party, ctx)
    label = {"credit_note": "Credit note", "debit_note": "Debit note"}.get(kind or "", "Sales invoice" if direction == "sale" else "Purchase bill")
    v = posting.post_voucher(
        db, actor=actor, company=company, code=_vcode(direction, kind), voucher_date=inv.invoice_date, lines=jl, party_id=party.id,
        narration=f"{label} - {party.name}" + (f" (against {orig.number})" if orig is not None else ""), reference=inv.reference_no,
        source=_source(direction, kind), meta=meta, summary={"party": party.name, **({"against": orig.number} if orig is not None else {})})
    inv.status, inv.number, inv.voucher_id = "posted", v.number, v.id
    inv.posted_at = datetime.now(timezone.utc)
    db.flush()
    stock.record_for_invoice(db, company, inv)
    if orig is not None:
        # apply the note to the document it corrects (what remains of the note stays as a credit on the party's account)
        open_amt = orig.grand_total - applied_amounts(db, [orig.id]).get(orig.id, ZERO)
        take = min(inv.grand_total, open_amt)
        if take > 0:
            db.add(PaymentAllocation(tenant_id=company.tenant_id, company_id=company.id, voucher_id=v.id, invoice_id=orig.id, amount=take))
            db.flush()
    audit.append(db, actor=actor, action=f"{_source(direction, kind)}.posted", tenant_id=company.tenant_id, entity_type="invoice",
                 entity_id=inv.id, meta=meta, summary={"number": inv.number, "party": party.name, "total": money_str(inv.grand_total),
                                                       "document_type": inv.document_type, **({"against": orig.number} if orig is not None else {})})
    return inv


def cancel(db: Session, *, actor: Actor, company: Company, direction: str, invoice_id: uuid.UUID, reason: str, meta: RequestMeta | None,
           kind: str | None = None) -> dict:
    inv = get(db, company, direction, invoice_id, kind=kind, lock=True)
    if inv.status != "posted":
        raise Conflict("Only a posted document can be cancelled." if inv.status == "draft" else "This document is already cancelled.")
    if applied_amounts(db, [inv.id]).get(inv.id, ZERO) > 0:
        raise Conflict("Receipts, payments or credit / debit notes have been applied to this document. Cancel those first, then cancel the document.")
    if not kind and db.execute(select(Invoice.id).where(Invoice.original_invoice_id == inv.id, Invoice.status == "posted").limit(1)).first():
        raise Conflict("Credit or debit notes have been issued against this document. Cancel those first, then cancel the document.")
    voucher = posting.get_voucher(db, company, inv.voucher_id)
    posting.cancel_voucher(db, actor=actor, company=company, voucher=voucher, reason=reason, meta=meta)
    inv.status, inv.cancelled_at, inv.cancel_reason = "cancelled", datetime.now(timezone.utc), reason.strip()[:300]
    db.flush()
    stock.reverse_for_invoice(db, company, inv)
    audit.append(db, actor=actor, action=f"{_source(direction, kind)}.cancelled", tenant_id=company.tenant_id, entity_type="invoice",
                 entity_id=inv.id, meta=meta, summary={"number": inv.number, "reason": reason.strip()[:300]})
    return detail(db, company, inv)

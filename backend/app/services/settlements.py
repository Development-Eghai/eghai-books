"""Receipts, supplier payments, journal / contra / expense vouchers, and reading vouchers back."""
from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import Conflict, NotFound, ValidationFailed
from app.domain.money import ZERO, money_str
from app.models.accounting import AccountGroup, Ledger
from app.models.books import Invoice, JournalLine, Party, PaymentAllocation, Voucher
from app.models.tenancy import Company
from app.schemas.books import ExpenseIn, JournalIn, SettlementIn
from app.services import audit, invoices, masters, posting
from app.services.common import Actor, RequestMeta

KIND = {"receipt": ("customer", "sale"), "payment": ("supplier", "purchase")}
CANCELLABLE_SOURCES = {"manual", "receipt", "payment"}
MODE_LABEL = {"cash": "Cash", "bank_transfer": "Bank transfer", "upi": "UPI", "cheque": "Cheque", "card": "Card", "other": "Other"}


# ----------------------------------------------------------------------------------------------- receipts / payments
def _plan_allocations(db: Session, company: Company, party: Party, direction: str, data: SettlementIn) -> list[tuple[Invoice, Decimal]]:
    """Choose and LOCK the documents this settlement pays off. Locking serialises two simultaneous payments against the
    same document, so the DB-level cap can never be hit by a race."""
    plan: list[tuple[Invoice, Decimal]] = []
    if data.allocations and data.auto_allocate:
        raise ValidationFailed(fields={"allocations": "Choose the documents yourself or let the system apply the payment, not both."})
    if data.allocations:
        ids = [a.invoice_id for a in data.allocations]
        if len(set(ids)) != len(ids):
            raise ValidationFailed(fields={"allocations": "A document can appear only once."})
        rows = {i.id: i for i in db.execute(select(Invoice).where(Invoice.id.in_(ids), Invoice.company_id == company.id)
                                            .order_by(Invoice.id).with_for_update()).scalars()}
        applied = invoices.applied_amounts(db, list(rows))
        for idx, a in enumerate(data.allocations):
            inv = rows.get(a.invoice_id)
            if inv is None or inv.direction != direction or inv.status != "posted" or inv.party_id != party.id or inv.note_kind is not None:
                raise ValidationFailed(fields={f"allocations.{idx}.invoice_id": f"Choose a posted document of {party.name}."})
            open_amt = inv.grand_total - applied.get(inv.id, ZERO)
            if a.amount > open_amt:
                raise ValidationFailed(fields={f"allocations.{idx}.amount": f"Only {money_str(open_amt)} is still due on {inv.number}."})
            plan.append((inv, a.amount))
    elif data.auto_allocate:
        rows = db.execute(select(Invoice).where(Invoice.company_id == company.id, Invoice.party_id == party.id, Invoice.direction == direction,
                                                Invoice.status == "posted", Invoice.note_kind.is_(None)).order_by(func.coalesce(Invoice.due_date, Invoice.invoice_date),
                                                                                     Invoice.invoice_date, Invoice.number).with_for_update()).scalars().all()
        applied = invoices.applied_amounts(db, [r.id for r in rows])
        left = data.amount
        for inv in rows:
            open_amt = inv.grand_total - applied.get(inv.id, ZERO)
            if open_amt <= 0 or left <= 0:
                continue
            take = min(open_amt, left)
            plan.append((inv, take))
            left -= take
    if sum((a for _, a in plan), ZERO) > data.amount:
        raise ValidationFailed(fields={"allocations": f"The documents add up to more than the amount ({money_str(data.amount)})."})
    return plan


def record_settlement(db: Session, *, actor: Actor, company: Company, kind: str, data: SettlementIn, meta: RequestMeta | None) -> dict:
    party_kind, direction = KIND[kind]
    party = masters.get_party(db, company, data.party_id, kind=party_kind)
    if not party.is_active:
        raise ValidationFailed(fields={"party_id": f"'{party.name}' is inactive."})
    account = masters.cash_bank_ledger(db, company, data.account_ledger_id)
    plan = _plan_allocations(db, company, party, direction, data)
    L = posting.Line
    verb = "Receipt from" if kind == "receipt" else "Payment to"
    narration = data.narration or f"{verb} {party.name} ({MODE_LABEL[data.mode]})"
    if kind == "receipt":
        lines = [L(account.id, debit=data.amount, narration=narration), L(party.ledger_id, credit=data.amount, narration=narration, party_id=party.id)]
    else:
        lines = [L(party.ledger_id, debit=data.amount, narration=narration, party_id=party.id), L(account.id, credit=data.amount, narration=narration)]
    v = posting.post_voucher(db, actor=actor, company=company, code=kind, voucher_date=data.voucher_date, lines=lines, party_id=party.id,
                             narration=narration, reference=data.reference, source=kind, meta=meta,
                             summary={"party": party.name, "mode": data.mode, "applied_to": [i.number for i, _ in plan]})
    for inv, amount in plan:
        db.add(PaymentAllocation(tenant_id=company.tenant_id, company_id=company.id, voucher_id=v.id, invoice_id=inv.id, amount=amount))
    db.flush()
    return voucher_detail(db, company, v)


# ----------------------------------------------------------------------------------------------- manual vouchers
def _party_by_ledger(db: Session, company: Company, ledger_ids: set[uuid.UUID]) -> dict[uuid.UUID, uuid.UUID]:
    return {l: p for l, p in db.execute(select(Party.ledger_id, Party.id).where(Party.company_id == company.id, Party.ledger_id.in_(ledger_ids))).all()}


def post_journal(db: Session, *, actor: Actor, company: Company, data: JournalIn, meta: RequestMeta | None) -> dict:
    ids = {l.ledger_id for l in data.lines}
    by_party = _party_by_ledger(db, company, ids)
    if data.type == "contra":
        groups = {l.id: g.name for l, g in db.execute(select(Ledger, AccountGroup).join(AccountGroup, AccountGroup.id == Ledger.group_id)
                                                       .where(Ledger.company_id == company.id, Ledger.id.in_(ids))).all()}
        if any(groups.get(i) not in masters.CASH_BANK_GROUPS for i in ids):
            raise ValidationFailed(fields={"lines": "A contra entry moves money between cash and bank accounts only."})
    lines = [posting.Line(l.ledger_id, l.debit, l.credit, l.narration or data.narration, by_party.get(l.ledger_id)) for l in data.lines]
    v = posting.post_voucher(db, actor=actor, company=company, code=data.type, voucher_date=data.voucher_date, lines=lines,
                             narration=data.narration, reference=data.reference, source="manual", meta=meta)
    return voucher_detail(db, company, v)


def post_expense(db: Session, *, actor: Actor, company: Company, data: ExpenseIn, meta: RequestMeta | None) -> dict:
    row = db.execute(select(Ledger, AccountGroup).join(AccountGroup, AccountGroup.id == Ledger.group_id)
                     .where(Ledger.id == data.expense_ledger_id, Ledger.company_id == company.id)).first()
    if row is None or row[1].nature != "expense":
        raise ValidationFailed(fields={"expense_ledger_id": "Choose an expense account."})
    paid_from = masters.cash_bank_ledger(db, company, data.paid_from_ledger_id, field="paid_from_ledger_id")
    narration = data.narration or f"Expense - {row[0].name}"
    L = posting.Line
    v = posting.post_voucher(db, actor=actor, company=company, code="expense", voucher_date=data.voucher_date,
                             lines=[L(row[0].id, debit=data.amount, narration=narration), L(paid_from.id, credit=data.amount, narration=narration)],
                             narration=narration, reference=data.reference, source="manual", meta=meta)
    return voucher_detail(db, company, v)


def cancel(db: Session, *, actor: Actor, company: Company, voucher_id: uuid.UUID, reason: str, meta: RequestMeta | None) -> dict:
    v = posting.get_voucher(db, company, voucher_id)
    if v.source not in CANCELLABLE_SOURCES:
        raise Conflict("This entry belongs to an invoice or bill. Cancel the invoice or bill itself instead.")
    posting.cancel_voucher(db, actor=actor, company=company, voucher=v, reason=reason, meta=meta)
    return voucher_detail(db, company, v)


# ----------------------------------------------------------------------------------------------- reading
def _voucher_summary(v: Voucher, party_name: str | None) -> dict:
    return {
        "id": str(v.id), "number": v.number, "type": v.voucher_code, "date": v.voucher_date.isoformat(), "status": v.status,
        "party_id": str(v.party_id) if v.party_id else None, "party_name": party_name, "amount": money_str(v.total_amount),
        "narration": v.narration, "reference": v.reference, "source": v.source,
    }


def list_vouchers(
    db: Session, company: Company, *, codes: list[str] | None = None, party_id: uuid.UUID | None = None, status: str | None = None,
    q: str | None = None, date_from: date | None = None, date_to: date | None = None, limit: int = 50, offset: int = 0,
) -> dict:
    stmt = select(Voucher, Party.name).outerjoin(Party, Party.id == Voucher.party_id).where(Voucher.company_id == company.id)
    if codes:
        stmt = stmt.where(Voucher.voucher_code.in_(codes))
    if party_id:
        stmt = stmt.where(Voucher.party_id == party_id)
    if status:
        stmt = stmt.where(Voucher.status == status)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Voucher.number.ilike(like), Voucher.narration.ilike(like), Voucher.reference.ilike(like), Party.name.ilike(like)))
    if date_from:
        stmt = stmt.where(Voucher.voucher_date >= date_from)
    if date_to:
        stmt = stmt.where(Voucher.voucher_date <= date_to)
    total = db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one()
    rows = db.execute(stmt.order_by(Voucher.voucher_date.desc(), Voucher.posted_at.desc()).limit(limit).offset(offset)).all()
    return {"items": [_voucher_summary(v, n) for v, n in rows], "total": total}


def voucher_detail(db: Session, company: Company, v: Voucher) -> dict:
    party = db.get(Party, v.party_id) if v.party_id else None
    out = _voucher_summary(v, party.name if party else None)
    lines = db.execute(select(JournalLine, Ledger.name).join(Ledger, Ledger.id == JournalLine.ledger_id)
                       .where(JournalLine.voucher_id == v.id).order_by(JournalLine.line_no)).all()
    allocs = db.execute(select(PaymentAllocation, Invoice).join(Invoice, Invoice.id == PaymentAllocation.invoice_id)
                        .where(PaymentAllocation.voucher_id == v.id).order_by(PaymentAllocation.id)).all()
    applied = sum((a.amount for a, _ in allocs), ZERO)
    out.update({
        "lines": [{"line_no": l.line_no, "ledger_id": str(l.ledger_id), "ledger_name": name, "debit": money_str(l.debit),
                   "credit": money_str(l.credit), "narration": l.narration, "is_reversal": l.is_reversal} for l, name in lines],
        "allocations": [{"invoice_id": str(i.id), "number": i.number, "invoice_date": i.invoice_date.isoformat(), "amount": money_str(a.amount),
                         "released": v.status == "cancelled"} for a, i in allocs],
        # a cancelled receipt / payment releases its allocations and holds no money on account
        "unallocated": (money_str(v.total_amount - applied) if (v.voucher_code in ("receipt", "payment") and v.status == "posted") else None),
        "posted_at": v.posted_at.isoformat() if v.posted_at else None, "cancelled_at": v.cancelled_at.isoformat() if v.cancelled_at else None,
        "cancel_reason": v.cancel_reason,
    })
    return out

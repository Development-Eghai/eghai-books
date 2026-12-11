"""The posting engine: the ONLY code that writes vouchers and journal lines.

Everything that touches the books (sales invoices, purchase bills, receipts, payments, journals, ...) builds a list of
`Line`s and calls `post_voucher`. It validates, numbers, writes and audits. The database independently re-checks the
same invariants at commit (migration 0004), so a mistake here can never leave unbalanced or edited books.
"""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import Conflict, NotFound, ValidationFailed
from app.domain.money import ZERO, q2
from app.models.accounting import FinancialYear, Ledger
from app.models.books import JournalLine, Voucher
from app.models.tenancy import Company
from app.services import audit, fiscal
from app.services.common import Actor, RequestMeta

MAX_LINES = 500


@dataclass
class Line:
    ledger_id: uuid.UUID
    debit: Decimal = ZERO
    credit: Decimal = ZERO
    narration: str | None = None
    party_id: uuid.UUID | None = None


def _check_amount(value: Decimal, label: str) -> None:
    if value != q2(value):
        raise ValidationFailed(fields={"lines": f"{label} can have at most two decimal places."})


def validate_lines(db: Session, company: Company, lines: list[Line]) -> None:
    if len(lines) < 2:
        raise ValidationFailed(fields={"lines": "A voucher needs at least two lines."})
    if len(lines) > MAX_LINES:
        raise ValidationFailed(fields={"lines": f"A voucher can have at most {MAX_LINES} lines."})
    dr = cr = ZERO
    for ln in lines:
        _check_amount(ln.debit, "Debit"); _check_amount(ln.credit, "Credit")
        if ln.debit < 0 or ln.credit < 0:
            raise ValidationFailed(fields={"lines": "Amounts cannot be negative."})
        if (ln.debit > 0) == (ln.credit > 0):
            raise ValidationFailed(fields={"lines": "Every line must be either a debit or a credit, with an amount above zero."})
        dr += ln.debit; cr += ln.credit
    if dr != cr:
        raise ValidationFailed(fields={"lines": f"Debits ({dr}) and credits ({cr}) must be equal."})
    ids = {ln.ledger_id for ln in lines}
    found = {r.id: r for r in db.execute(select(Ledger).where(Ledger.company_id == company.id, Ledger.id.in_(ids))).scalars()}
    missing = ids - set(found)
    if missing:
        raise ValidationFailed(fields={"lines": "One of the ledgers does not exist in this business."})
    inactive = [l.name for l in found.values() if not l.is_active]
    if inactive:
        raise ValidationFailed(fields={"lines": f"The ledger '{inactive[0]}' is inactive."})


def post_voucher(
    db: Session, *, actor: Actor, company: Company, code: str, voucher_date: date, lines: list[Line],
    party_id: uuid.UUID | None = None, narration: str | None = None, reference: str | None = None,
    source: str = "manual", meta: RequestMeta | None = None, summary: dict | None = None,
) -> Voucher:
    vtype = fiscal.voucher_type(db, company.id, code)
    if not vtype.affects_accounts:
        raise Conflict(f"The voucher type '{vtype.name}' does not post to the books.")
    validate_lines(db, company, lines)
    fy: FinancialYear = fiscal.financial_year_for_date(db, company, voucher_date)
    series_key, number = fiscal.take_number(db, company, vtype, fy)
    total = sum((ln.debit for ln in lines), ZERO)
    v = Voucher(
        tenant_id=company.tenant_id, company_id=company.id, voucher_type_id=vtype.id, voucher_code=code, financial_year_id=fy.id,
        series_key=series_key, number=number, voucher_date=voucher_date, status="posted", party_id=party_id,
        narration=narration, reference=reference, total_amount=total, source=source, posted_by=actor.id)
    db.add(v)
    db.flush()
    for i, ln in enumerate(lines, start=1):
        db.add(JournalLine(
            tenant_id=company.tenant_id, company_id=company.id, voucher_id=v.id, line_no=i, ledger_id=ln.ledger_id,
            party_id=ln.party_id, entry_date=voucher_date, debit=ln.debit, credit=ln.credit, narration=ln.narration,
            is_reversal=False))
    db.flush()
    audit.append(db, actor=actor, action="voucher.posted", tenant_id=company.tenant_id, entity_type="voucher", entity_id=v.id,
                 meta=meta, summary={"type": code, "number": number, "date": voucher_date.isoformat(), "amount": str(total),
                                     "source": source, **(summary or {})})
    return v


def get_voucher(db: Session, company: Company, voucher_id: uuid.UUID, *, lock: bool = False) -> Voucher:
    q = select(Voucher).where(Voucher.id == voucher_id, Voucher.company_id == company.id)
    v = db.execute(q.with_for_update() if lock else q).scalar_one_or_none()
    if v is None:
        raise NotFound("Voucher not found.")
    return v


def cancel_voucher(
    db: Session, *, actor: Actor, company: Company, voucher: Voucher, reason: str, meta: RequestMeta | None = None,
) -> Voucher:
    """Cancel by adding mirror-image lines (dated on the original voucher date, so the document nets to zero in its own
    period) and marking the voucher cancelled. Nothing is edited or deleted; the number stays used and visible."""
    reason = (reason or "").strip()
    if len(reason) < 5:
        raise ValidationFailed(fields={"reason": "Please give a reason of at least 5 characters."})
    locked = get_voucher(db, company, voucher.id, lock=True)
    if locked.status != "posted":
        raise Conflict("This voucher is already cancelled.")
    fy = db.get(FinancialYear, locked.financial_year_id)
    if fy is not None and fy.status == "closed":
        raise Conflict(f"The financial year {fy.label} is closed, so this cannot be cancelled.")
    originals = db.execute(select(JournalLine).where(JournalLine.voucher_id == locked.id, JournalLine.is_reversal.is_(False))
                           .order_by(JournalLine.line_no)).scalars().all()
    n = len(originals)
    for i, ln in enumerate(originals, start=1):
        db.add(JournalLine(
            tenant_id=company.tenant_id, company_id=company.id, voucher_id=locked.id, line_no=n + i, ledger_id=ln.ledger_id,
            party_id=ln.party_id, entry_date=locked.voucher_date, debit=ln.credit, credit=ln.debit,
            narration=f"Reversal of {locked.number}", is_reversal=True))
    locked.status = "cancelled"
    locked.cancelled_by = actor.id
    locked.cancelled_at = datetime.now(timezone.utc)
    locked.cancel_reason = reason[:300]
    db.flush()
    audit.append(db, actor=actor, action="voucher.cancelled", tenant_id=company.tenant_id, entity_type="voucher",
                 entity_id=locked.id, meta=meta, summary={"number": locked.number, "type": locked.voucher_code, "reason": reason[:300]})
    return locked

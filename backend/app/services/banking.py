"""Manual bank reconciliation.

The books say what *should* be in the bank; the statement says what *is*. A journal line of a bank ledger is "cleared" once it
has appeared on the statement (we record the date it cleared). The user enters the statement's closing balance and the system
reports whether the cleared lines explain it. No bank connection, no statement import: it is a checklist over your own entries.

The ledger's opening balance is treated as already cleared (it is what you started with on the statement).
Un-clearing only deletes the clearing mark; the journal is never touched.
"""
from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import and_, case, delete, exists, func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import NotFound, ValidationFailed
from app.domain.money import ZERO, money_str
from app.models.accounting import AccountGroup, Ledger
from app.models.books import BankClearing, JournalLine, Voucher
from app.models.tenancy import Company
from app.services import audit, balances
from app.services.common import Actor, RequestMeta
from app.services.common import today_for

MAX_ROWS = 1000
MAX_CLEAR_AT_ONCE = 500


def _bank_ledger(db: Session, company: Company, ledger_id: uuid.UUID) -> Ledger:
    row = db.execute(select(Ledger, AccountGroup).join(AccountGroup, AccountGroup.id == Ledger.group_id)
                     .where(Ledger.id == ledger_id, Ledger.company_id == company.id)).first()
    if row is None or row[1].name != "Bank Accounts":
        raise NotFound("Bank account not found.")
    return row[0]


def _visible(ledger_id: uuid.UUID):
    """The entries of a cancelled voucher net to zero, so they are hidden - unless one of them was already cleared (then the whole
    voucher is shown, otherwise the cleared half would look unexplained). Used by BOTH the account list and the reconcile view."""
    jl2 = JournalLine.__table__.alias("jl2")
    any_clearing_on_voucher = exists().where(and_(jl2.c.voucher_id == Voucher.id, jl2.c.ledger_id == ledger_id,
                                                  exists().where(BankClearing.journal_line_id == jl2.c.id)))
    return or_(Voucher.status != "cancelled", any_clearing_on_voucher)


def accounts(db: Session, company: Company) -> list[dict]:
    bank = db.execute(select(Ledger).join(AccountGroup, AccountGroup.id == Ledger.group_id)
                      .where(Ledger.company_id == company.id, AccountGroup.name == "Bank Accounts").order_by(Ledger.name)).scalars().all()
    bal = balances.closing_balances(db, company.id, list(bank))
    out = []
    for l in bank:
        n_unc = db.execute(select(func.count()).select_from(JournalLine).join(Voucher, Voucher.id == JournalLine.voucher_id).where(
            JournalLine.company_id == company.id, JournalLine.ledger_id == l.id, _visible(l.id),
            ~exists().where(BankClearing.journal_line_id == JournalLine.id))).scalar_one()
        last = db.execute(select(func.max(BankClearing.cleared_on)).where(BankClearing.ledger_id == l.id)).scalar_one()
        out.append({"id": str(l.id), "name": l.name, "is_active": l.is_active, "bank_details": l.bank_details or {}, "book_balance": balances.dr_cr(bal[l.id]),
                    "uncleared_entries": n_unc, "last_cleared_on": last.isoformat() if last else None})
    return out


def reconcile_view(db: Session, company: Company, ledger_id: uuid.UUID, as_of: date, *, show: str = "uncleared",
                   statement_balance: Decimal | None = None) -> dict:
    l = _bank_ledger(db, company, ledger_id)
    visible = _visible(l.id)
    base = (select(JournalLine, Voucher, BankClearing.cleared_on)
            .join(Voucher, Voucher.id == JournalLine.voucher_id)
            .outerjoin(BankClearing, BankClearing.journal_line_id == JournalLine.id)
            .where(JournalLine.company_id == company.id, JournalLine.ledger_id == l.id, JournalLine.entry_date <= as_of, visible))

    # totals over ALL visible lines up to as_of (independent of the row limit)
    sums = db.execute(
        select(
            func.coalesce(func.sum(case((BankClearing.id.isnot(None), JournalLine.debit - JournalLine.credit), else_=0)), 0),
            func.coalesce(func.sum(case((BankClearing.id.is_(None), JournalLine.debit), else_=0)), 0),
            func.coalesce(func.sum(case((BankClearing.id.is_(None), JournalLine.credit), else_=0)), 0),
            func.count(),
        ).select_from(JournalLine).join(Voucher, Voucher.id == JournalLine.voucher_id)
        .outerjoin(BankClearing, BankClearing.journal_line_id == JournalLine.id)
        .where(JournalLine.company_id == company.id, JournalLine.ledger_id == l.id, JournalLine.entry_date <= as_of, visible)).one()
    cleared_movement, unc_dr, unc_cr, n_lines = (Decimal(sums[0]), Decimal(sums[1]), Decimal(sums[2]), sums[3])
    opening = balances.signed_opening(l)
    cleared_balance = opening + cleared_movement
    book_balance = cleared_balance + unc_dr - unc_cr

    q = base
    if show == "uncleared":
        q = q.where(BankClearing.id.is_(None))
    elif show == "cleared":
        q = q.where(BankClearing.id.isnot(None))
    rows = db.execute(q.order_by(JournalLine.entry_date, Voucher.number, JournalLine.line_no).limit(MAX_ROWS + 1)).all()
    items = [{
        "line_id": jl.id, "date": jl.entry_date.isoformat(), "voucher_id": str(v.id), "number": v.number, "type": v.voucher_code,
        "narration": jl.narration or v.narration, "reference": v.reference, "debit": money_str(jl.debit), "credit": money_str(jl.credit),
        "cleared_on": cleared.isoformat() if cleared else None, "is_reversal": jl.is_reversal, "voucher_status": v.status,
    } for jl, v, cleared in rows[:MAX_ROWS]]
    out = {
        "ledger": {"id": str(l.id), "name": l.name, "bank_details": l.bank_details or {}}, "as_of": as_of.isoformat(), "show": show,
        "rows": items, "truncated": len(rows) > MAX_ROWS,
        "opening_balance": balances.dr_cr(opening), "cleared_balance": balances.dr_cr(cleared_balance),
        "uncleared_deposits": money_str(unc_dr), "uncleared_payments": money_str(unc_cr), "book_balance": balances.dr_cr(book_balance),
        "notes": ["The opening balance of the account is treated as already cleared.",
                  "Tick the entries that appear on your bank statement and save. Nothing is imported from the bank; this is a checklist over your own entries."],
    }
    if statement_balance is not None:
        # "closing balance as per the statement" is a debit-side figure (money in the bank): compare with the cleared balance
        diff = statement_balance - cleared_balance
        out.update({"statement_balance": money_str(statement_balance), "difference": money_str(diff), "reconciled": diff == 0})
    return out


def clear(db: Session, *, actor: Actor, company: Company, ledger_id: uuid.UUID, items: list[tuple[int, date]], meta: RequestMeta | None) -> dict:
    l = _bank_ledger(db, company, ledger_id)
    if not items:
        raise ValidationFailed(fields={"items": "Select at least one entry."})
    if len(items) > MAX_CLEAR_AT_ONCE:
        raise ValidationFailed(fields={"items": f"Clear at most {MAX_CLEAR_AT_ONCE} entries at a time."})
    ids = [i for i, _ in items]
    if len(set(ids)) != len(ids):
        raise ValidationFailed(fields={"items": "An entry can appear only once."})
    lines = {x.id: x for x in db.execute(select(JournalLine).where(JournalLine.company_id == company.id, JournalLine.ledger_id == l.id,
                                                                    JournalLine.id.in_(ids))).scalars()}
    if set(ids) - set(lines):
        raise ValidationFailed(fields={"items": "One of the entries does not belong to this bank account."})
    already = set(db.execute(select(BankClearing.journal_line_id).where(BankClearing.journal_line_id.in_(ids))).scalars())
    if already:
        raise ValidationFailed(fields={"items": "One of the entries is already marked as cleared."})
    today = today_for(company)
    for line_id, on in items:
        if on > today:
            raise ValidationFailed(fields={"cleared_on": "The date it cleared the bank cannot be in the future."})
        db.add(BankClearing(tenant_id=company.tenant_id, company_id=company.id, ledger_id=l.id, journal_line_id=line_id, cleared_on=on, cleared_by=actor.id))
    db.flush()
    audit.append(db, actor=actor, action="bank.cleared", tenant_id=company.tenant_id, entity_type="ledger", entity_id=l.id, meta=meta,
                 summary={"account": l.name, "entries": len(items)})
    return {"cleared": len(items)}


def unclear(db: Session, *, actor: Actor, company: Company, ledger_id: uuid.UUID, line_ids: list[int], meta: RequestMeta | None) -> dict:
    l = _bank_ledger(db, company, ledger_id)
    if not line_ids:
        raise ValidationFailed(fields={"line_ids": "Select at least one entry."})
    res = db.execute(delete(BankClearing).where(BankClearing.company_id == company.id, BankClearing.ledger_id == l.id,
                                                BankClearing.journal_line_id.in_(line_ids)))
    db.flush()
    if res.rowcount:
        audit.append(db, actor=actor, action="bank.uncleared", tenant_id=company.tenant_id, entity_type="ledger", entity_id=l.id, meta=meta,
                     summary={"account": l.name, "entries": res.rowcount})
    return {"uncleared": res.rowcount}

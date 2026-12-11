"""Ledger balances, computed from the journal. Signed convention everywhere: debit positive, credit negative."""
from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.domain.money import ZERO
from app.models.accounting import Ledger
from app.models.books import JournalLine


def signed_opening(ledger: Ledger) -> Decimal:
    return ledger.opening_balance if ledger.opening_dr_cr == "Dr" else -ledger.opening_balance


def movement(
    db: Session, company_id: uuid.UUID, *, ledger_ids: list[uuid.UUID] | None = None,
    since: date | None = None, upto: date | None = None,
) -> dict[uuid.UUID, tuple[Decimal, Decimal]]:
    """(total debit, total credit) per ledger over [since, upto] inclusive. Reversal lines are included on purpose: a
    cancelled voucher nets to zero because its mirror lines are in the journal."""
    q = select(JournalLine.ledger_id, func.coalesce(func.sum(JournalLine.debit), 0), func.coalesce(func.sum(JournalLine.credit), 0)).where(
        JournalLine.company_id == company_id)
    if ledger_ids is not None:
        q = q.where(JournalLine.ledger_id.in_(ledger_ids))
    if since is not None:
        q = q.where(JournalLine.entry_date >= since)
    if upto is not None:
        q = q.where(JournalLine.entry_date <= upto)
    return {lid: (Decimal(dr), Decimal(cr)) for lid, dr, cr in db.execute(q.group_by(JournalLine.ledger_id))}


def closing_balances(
    db: Session, company_id: uuid.UUID, ledgers: list[Ledger], *, upto: date | None = None,
) -> dict[uuid.UUID, Decimal]:
    """Signed closing balance (opening + all movement up to `upto`) for each given ledger."""
    mv = movement(db, company_id, ledger_ids=[l.id for l in ledgers], upto=upto) if ledgers else {}
    out: dict[uuid.UUID, Decimal] = {}
    for l in ledgers:
        dr, cr = mv.get(l.id, (ZERO, ZERO))
        out[l.id] = signed_opening(l) + dr - cr
    return out


def dr_cr(amount: Decimal) -> dict:
    """{'amount': '123.45', 'side': 'Dr'|'Cr'} for display; zero is reported as Dr."""
    return {"amount": format(abs(amount).quantize(Decimal("0.01")), "f"), "side": "Cr" if amount < 0 else "Dr"}

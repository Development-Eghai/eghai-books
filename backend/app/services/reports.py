"""Reports. Every figure is computed from the journal (`journal_lines`) or from posted documents at request time; nothing
here is stored, estimated or invented. Signed convention: debit positive, credit negative.

Known limits, stated in each payload's `notes`: no closing-stock valuation (inventory arrives in Phase 6), no year-end
closing entries (profit is derived cumulatively), no GST return / set-off logic.
"""
from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.core.errors import NotFound, ValidationFailed
from app.domain.money import ZERO, money_str
from app.models.accounting import AccountGroup, FinancialYear, Ledger
from app.models.books import Invoice, InvoiceLine, JournalLine, Party, Voucher
from app.models.tenancy import Company
from app.services import balances, invoices
from app.services.common import today_for

PL_NATURES = {"income", "expense"}
PL_SECTIONS = [  # (top group, kind) in presentation order
    ("Sales Accounts", "income"), ("Direct Incomes", "income"), ("Purchase Accounts", "expense"), ("Direct Expenses", "expense"),
    ("Indirect Incomes", "income"), ("Indirect Expenses", "expense"),
]


def _dr_cr(x: Decimal) -> dict:
    return balances.dr_cr(x)


def _groups(db: Session, company_id: uuid.UUID) -> dict[uuid.UUID, AccountGroup]:
    return {g.id: g for g in db.execute(select(AccountGroup).where(AccountGroup.company_id == company_id)).scalars()}


def _top(groups: dict[uuid.UUID, AccountGroup], gid: uuid.UUID) -> AccountGroup:
    g = groups[gid]
    for _ in range(20):
        if g.parent_id is None:
            return g
        g = groups[g.parent_id]
    return g


def _range(date_from: date | None, date_to: date | None) -> tuple[date, date]:
    if date_from is None or date_to is None:
        raise ValidationFailed(fields={"from": "Choose a start and an end date."})
    if date_to < date_from:
        raise ValidationFailed(fields={"to": "The end date cannot be before the start date."})
    return date_from, date_to


def current_financial_year(db: Session, company: Company, on: date | None = None) -> FinancialYear | None:
    on = on or today_for(company)
    return db.execute(select(FinancialYear).where(FinancialYear.company_id == company.id, FinancialYear.starts_on <= on,
                                                  FinancialYear.ends_on >= on)).scalar_one_or_none()


def financial_years(db: Session, company: Company) -> list[dict]:
    rows = db.execute(select(FinancialYear).where(FinancialYear.company_id == company.id).order_by(FinancialYear.starts_on.desc())).scalars()
    return [{"id": str(f.id), "label": f.label, "starts_on": f.starts_on.isoformat(), "ends_on": f.ends_on.isoformat(), "status": f.status} for f in rows]


# ----------------------------------------------------------------------------------------------- trial balance
def trial_balance(db: Session, company: Company, date_from: date, date_to: date) -> dict:
    date_from, date_to = _range(date_from, date_to)
    groups = _groups(db, company.id)
    ledgers = db.execute(select(Ledger).where(Ledger.company_id == company.id)).scalars().all()
    before = balances.movement(db, company.id, upto=date_from - timedelta(days=1))
    period = balances.movement(db, company.id, since=date_from, upto=date_to)
    rows: list[dict] = []
    pl_bf = ZERO  # profit/loss of earlier periods, folded into one derived line (there are no year-end closing entries)
    tot_dr = tot_cr = ZERO
    for l in sorted(ledgers, key=lambda x: (groups[x.group_id].name, x.name)):
        g = groups[l.group_id]
        b_dr, b_cr = before.get(l.id, (ZERO, ZERO))
        p_dr, p_cr = period.get(l.id, (ZERO, ZERO))
        if g.nature in PL_NATURES:
            pl_bf += b_dr - b_cr
            opening = ZERO
        else:
            opening = balances.signed_opening(l) + b_dr - b_cr
        closing = opening + p_dr - p_cr
        if not (opening or p_dr or p_cr or closing):
            continue
        rows.append({"ledger_id": str(l.id), "name": l.name, "group": g.name, "nature": g.nature, "opening": _dr_cr(opening),
                     "debit": money_str(p_dr), "credit": money_str(p_cr), "closing": _dr_cr(closing)})
        tot_dr += max(closing, ZERO)
        tot_cr += max(-closing, ZERO)
    if pl_bf:
        rows.append({"ledger_id": None, "name": "Profit & Loss A/c (brought forward, derived)", "group": "Reserves & Surplus", "nature": "equity",
                     "opening": _dr_cr(pl_bf), "debit": "0.00", "credit": "0.00", "closing": _dr_cr(pl_bf), "derived": True})
        tot_dr += max(pl_bf, ZERO)
        tot_cr += max(-pl_bf, ZERO)
    diff = tot_dr - tot_cr
    return {
        "from": date_from.isoformat(), "to": date_to.isoformat(), "rows": rows,
        "totals": {"closing_debit": money_str(tot_dr), "closing_credit": money_str(tot_cr),
                   "period_debit": money_str(sum((Decimal(r["debit"]) for r in rows), ZERO)),
                   "period_credit": money_str(sum((Decimal(r["credit"]) for r in rows), ZERO))},
        "difference": money_str(abs(diff)) if diff else None, "difference_side": ("Dr" if diff > 0 else "Cr") if diff else None,
        "balanced": diff == 0,
        "notes": ["Opening balances are treated as the balances at the start of your books. "
                  "If they do not balance, the difference is shown here instead of being hidden.",
                  "Profit and loss of earlier periods is shown as one derived line; year-end closing entries are not generated."],
    }


# ----------------------------------------------------------------------------------------------- ledger statement
def ledger_statement(db: Session, company: Company, ledger_id: uuid.UUID, date_from: date, date_to: date, *, limit: int = 5000) -> dict:
    date_from, date_to = _range(date_from, date_to)
    l = db.execute(select(Ledger).where(Ledger.id == ledger_id, Ledger.company_id == company.id)).scalar_one_or_none()
    if l is None:
        raise NotFound("Ledger not found.")
    g = db.get(AccountGroup, l.group_id)
    pre = balances.movement(db, company.id, ledger_ids=[l.id], upto=date_from - timedelta(days=1)).get(l.id, (ZERO, ZERO))
    opening = balances.signed_opening(l) + pre[0] - pre[1]
    rows = db.execute(
        select(JournalLine, Voucher.number, Voucher.voucher_code, Voucher.status, Voucher.narration, Voucher.reference)
        .join(Voucher, Voucher.id == JournalLine.voucher_id)
        .where(JournalLine.company_id == company.id, JournalLine.ledger_id == l.id, JournalLine.entry_date >= date_from, JournalLine.entry_date <= date_to)
        .order_by(JournalLine.entry_date, Voucher.number, JournalLine.line_no).limit(limit + 1)).all()
    truncated = len(rows) > limit
    run = opening
    out, tdr, tcr = [], ZERO, ZERO
    for jl, number, code, status, vnar, ref in rows[:limit]:
        run += jl.debit - jl.credit
        tdr += jl.debit
        tcr += jl.credit
        out.append({"date": jl.entry_date.isoformat(), "voucher_id": str(jl.voucher_id), "number": number, "type": code,
                    "narration": jl.narration or vnar, "reference": ref, "debit": money_str(jl.debit), "credit": money_str(jl.credit),
                    "balance": _dr_cr(run), "is_reversal": jl.is_reversal, "voucher_status": status})
    return {"ledger": {"id": str(l.id), "name": l.name, "group": g.name, "nature": g.nature, "is_system": bool(l.is_system or l.system_key)}, "from": date_from.isoformat(), "to": date_to.isoformat(),
            "opening": _dr_cr(opening), "rows": out, "total_debit": money_str(tdr), "total_credit": money_str(tcr), "closing": _dr_cr(run),
            "truncated": truncated,
            "notes": ["A cancelled voucher shows its original entry and a reversal entry on the same date, so it nets to zero."]}


# ----------------------------------------------------------------------------------------------- profit & loss
def profit_and_loss(db: Session, company: Company, date_from: date, date_to: date) -> dict:
    date_from, date_to = _range(date_from, date_to)
    groups = _groups(db, company.id)
    ledgers = [l for l in db.execute(select(Ledger).where(Ledger.company_id == company.id)).scalars() if groups[l.group_id].nature in PL_NATURES]
    mv = balances.movement(db, company.id, since=date_from, upto=date_to)
    sections: dict[str, list[dict]] = defaultdict(list)
    totals: dict[str, Decimal] = defaultdict(lambda: ZERO)
    for l in sorted(ledgers, key=lambda x: x.name):
        dr, cr = mv.get(l.id, (ZERO, ZERO))
        top = _top(groups, l.group_id)
        income = groups[l.group_id].nature == "income"
        amount = (cr - dr) if income else (dr - cr)
        if amount == 0 and not (dr or cr):
            continue
        sections[top.name].append({"ledger_id": str(l.id), "name": l.name, "group": groups[l.group_id].name, "amount": money_str(amount)})
        totals[top.name] += amount
    out_sections = []
    for name, kind in PL_SECTIONS:
        out_sections.append({"name": name, "kind": kind, "rows": sections.get(name, []), "total": money_str(totals[name])})
    from app.services import stock
    opening = stock.stock_value(db, company, stock.previous_day(date_from)) + stock.opening_entries_value(db, company, date_from, date_to)
    closing = stock.stock_value(db, company, date_to)
    gross = (totals["Sales Accounts"] + totals["Direct Incomes"] + closing
             - opening - totals["Purchase Accounts"] - totals["Direct Expenses"])
    net = gross + totals["Indirect Incomes"] - totals["Indirect Expenses"]
    return {
        "from": date_from.isoformat(), "to": date_to.isoformat(), "sections": out_sections,
        "opening_stock": money_str(opening), "closing_stock": money_str(closing),
        "gross_profit": money_str(gross), "net_profit": money_str(net),
        "stock_valuation_included": True,
        "notes": ["Gross profit = sales + closing stock - opening stock - purchases - direct expenses. Stock is valued at weighted "
                  "average cost before GST; opening stock includes opening stock entered during the period.",
                  "Prepared from your posted entries. It has not been audited."],
    }


# ----------------------------------------------------------------------------------------------- balance sheet
def balance_sheet(db: Session, company: Company, as_of: date) -> dict:
    groups = _groups(db, company.id)
    ledgers = db.execute(select(Ledger).where(Ledger.company_id == company.id)).scalars().all()
    bal = balances.closing_balances(db, company.id, ledgers, upto=as_of)
    sections: dict[str, list[dict]] = {"asset": [], "liability": [], "equity": []}
    totals = {"asset": ZERO, "liability": ZERO, "equity": ZERO}
    pl_cumulative = ZERO
    for l in sorted(ledgers, key=lambda x: (groups[x.group_id].name, x.name)):
        g = groups[l.group_id]
        b = bal[l.id]
        if g.nature in PL_NATURES:
            pl_cumulative += -b
            continue
        if b == 0:
            continue
        shown = b if g.nature == "asset" else -b
        sections[g.nature].append({"ledger_id": str(l.id), "name": l.name, "group": g.name, "top_group": _top(groups, l.group_id).name,
                                   "amount": money_str(shown)})
        totals[g.nature] += shown
    from app.services import stock
    closing = stock.stock_value(db, company, as_of)
    brought_in = stock.opening_entries_value(db, company, None, as_of)
    if closing:
        sections["asset"].append({"ledger_id": None, "name": "Closing stock", "group": "Stock-in-Hand", "top_group": "Current Assets",
                                  "amount": money_str(closing)})
        totals["asset"] += closing
    if brought_in:
        sections["equity"].append({"ledger_id": None, "name": "Opening stock brought in", "group": "Capital Account",
                                   "top_group": "Capital Account", "amount": money_str(brought_in)})
        totals["equity"] += brought_in
    pl_cumulative += closing - brought_in
    equity_total = totals["equity"] + pl_cumulative
    diff = totals["asset"] - (totals["liability"] + equity_total)
    return {
        "as_of": as_of.isoformat(), "assets": sections["asset"], "liabilities": sections["liability"], "equity": sections["equity"],
        "profit_and_loss": money_str(pl_cumulative),
        "totals": {"assets": money_str(totals["asset"]), "liabilities": money_str(totals["liability"]), "equity": money_str(equity_total),
                   "liabilities_and_equity": money_str(totals["liability"] + equity_total)},
        "difference": money_str(abs(diff)) if diff else None, "difference_side": ("assets_higher" if diff > 0 else "liabilities_higher") if diff else None,
        "balanced": diff == 0,
        "notes": ["Profit and loss is the cumulative profit of all periods up to this date, derived from your entries (no year-end closing entries).",
                  "Stock-in-hand is not valued automatically in this release, so closing stock is not included.",
                  "If your opening balances do not balance, the difference is shown rather than hidden."],
    }


# ----------------------------------------------------------------------------------------------- GST summary
def gst_summary(db: Session, company: Company, date_from: date, date_to: date) -> dict:
    date_from, date_to = _range(date_from, date_to)
    keys = [f"{d}_{h}" for d in ("output", "input") for h in ("cgst", "sgst", "utgst", "igst")]
    leds = {l.system_key: l for l in db.execute(select(Ledger).where(Ledger.company_id == company.id, Ledger.system_key.in_(keys))).scalars()}
    mv = balances.movement(db, company.id, ledger_ids=[l.id for l in leds.values()], since=date_from, upto=date_to)
    heads = []
    out_t = in_t = ZERO
    for h, label in (("cgst", "CGST"), ("sgst", "SGST"), ("utgst", "UTGST"), ("igst", "IGST")):
        o = leds.get(f"output_{h}"); i = leds.get(f"input_{h}")
        od, oc = mv.get(o.id, (ZERO, ZERO)) if o else (ZERO, ZERO)
        idr, icr = mv.get(i.id, (ZERO, ZERO)) if i else (ZERO, ZERO)
        output, inp = oc - od, idr - icr
        out_t += output; in_t += inp
        heads.append({"head": label, "output_tax": money_str(output), "input_tax": money_str(inp), "net": money_str(output - inp)})

    def docs(direction: str, note: str | None = None):
        q = select(Invoice).where(Invoice.company_id == company.id, Invoice.direction == direction, Invoice.status == "posted",
                                  Invoice.invoice_date >= date_from, Invoice.invoice_date <= date_to)
        return q.where(Invoice.note_kind == note) if note else q.where(Invoice.note_kind.is_(None))
    sales = db.execute(docs("sale")).scalars().all()
    purchases = db.execute(docs("purchase")).scalars().all()
    credit_notes = db.execute(docs("sale", "credit_note")).scalars().all()
    debit_notes = db.execute(docs("purchase", "debit_note")).scalars().all()

    def bucket(rows):
        b = {"count": len(rows), "taxable": ZERO, "tax": ZERO, "total": ZERO}
        for r in rows:
            b["taxable"] += r.taxable_total; b["total"] += r.grand_total
            b["tax"] += r.cgst_total + r.sgst_total + r.utgst_total + r.igst_total
        return {k: (money_str(v) if isinstance(v, Decimal) else v) for k, v in b.items()}

    b2b = [r for r in sales if r.document_type == "tax_invoice" and (r.party_snapshot or {}).get("gstin")]
    b2c = [r for r in sales if r.document_type == "tax_invoice" and not (r.party_snapshot or {}).get("gstin")]
    bos = [r for r in sales if r.document_type == "bill_of_supply"]
    sign = case((Invoice.note_kind == "credit_note", -1), else_=1)   # credit notes reduce the outward supplies of their HSN
    hsn_rows = db.execute(
        select(InvoiceLine.hsn_sac, InvoiceLine.unit, InvoiceLine.gst_rate, func.sum(InvoiceLine.quantity * sign), func.sum(InvoiceLine.taxable_value * sign),
               func.sum(InvoiceLine.cgst_amount * sign), func.sum((InvoiceLine.sgst_amount + InvoiceLine.utgst_amount) * sign),
               func.sum(InvoiceLine.igst_amount * sign))
        .join(Invoice, Invoice.id == InvoiceLine.invoice_id)
        .where(Invoice.company_id == company.id, Invoice.direction == "sale", Invoice.status == "posted", Invoice.document_type == "tax_invoice",
               Invoice.invoice_date >= date_from, Invoice.invoice_date <= date_to)
        .group_by(InvoiceLine.hsn_sac, InvoiceLine.unit, InvoiceLine.gst_rate).order_by(InvoiceLine.hsn_sac, InvoiceLine.gst_rate)).all()
    return {
        "from": date_from.isoformat(), "to": date_to.isoformat(), "heads": heads,
        "totals": {"output_tax": money_str(out_t), "input_tax": money_str(in_t), "net_payable": money_str(out_t - in_t)},
        "sales": {"b2b_tax_invoices": bucket(b2b), "b2c_tax_invoices": bucket(b2c), "bills_of_supply": bucket(bos)},
        "purchases": bucket(purchases),
        "credit_notes": bucket(credit_notes), "debit_notes": bucket(debit_notes),
        "hsn_summary": [{"hsn_sac": h or "(none)", "unit": u, "gst_rate": format(r.normalize(), "f"), "quantity": format(q.normalize(), "f"),
                         "taxable_value": money_str(t), "central_tax": money_str(c), "state_ut_tax": money_str(s), "integrated_tax": money_str(i)}
                        for h, u, r, q, t, c, s, i in hsn_rows],
        "missing_hsn_lines": db.execute(
            select(func.count()).select_from(InvoiceLine).join(Invoice, Invoice.id == InvoiceLine.invoice_id)
            .where(Invoice.company_id == company.id, Invoice.direction == "sale", Invoice.status == "posted", Invoice.document_type == "tax_invoice",
                   Invoice.invoice_date >= date_from, Invoice.invoice_date <= date_to, InvoiceLine.hsn_sac.is_(None))).scalar_one(),
        "notes": ["This is a summary of tax booked in your books, to help you prepare returns. It is NOT a GST return and nothing here is filed with the GST portal.",
                  "Net payable simply subtracts input tax from output tax per head; the legal rules for set-off between IGST, CGST and SGST are not applied.",
                  "Input tax is booked only when your registration is a regular taxpayer; eligibility of each credit (blocked credits, reverse charge) is not evaluated.",
                  "Credit notes reduce the tax and HSN figures above; they are also shown separately. Reverse charge, exports / SEZ supplies and cess are not covered."],
    }


# ----------------------------------------------------------------------------------------------- ageing
BUCKETS = [("not_due", None, 0), ("d1_30", 1, 30), ("d31_60", 31, 60), ("d61_90", 61, 90), ("d90_plus", 91, None)]


def ageing(db: Session, company: Company, direction: str, as_of: date | None = None) -> dict:
    as_of = as_of or today_for(company)
    rows = db.execute(select(Invoice).where(Invoice.company_id == company.id, Invoice.direction == direction, Invoice.status == "posted",
                                            Invoice.note_kind.is_(None))).scalars().all()
    applied = invoices.applied_amounts(db, [r.id for r in rows])
    per_party: dict[uuid.UUID, dict] = {}
    for r in rows:
        out = r.grand_total - applied.get(r.id, ZERO)
        if out <= 0:
            continue
        due = r.due_date or r.invoice_date
        days = (as_of - due).days
        key = "not_due" if days <= 0 else "d1_30" if days <= 30 else "d31_60" if days <= 60 else "d61_90" if days <= 90 else "d90_plus"
        p = per_party.setdefault(r.party_id, {"party_id": str(r.party_id), "party_name": (r.party_snapshot or {}).get("name"),
                                              "buckets": {k: ZERO for k, _, _ in BUCKETS}, "total": ZERO, "documents": []})
        p["buckets"][key] += out
        p["total"] += out
        p["documents"].append({"id": str(r.id), "number": r.number, "reference_no": r.reference_no, "invoice_date": r.invoice_date.isoformat(),
                               "due_date": r.due_date.isoformat() if r.due_date else None, "total": money_str(r.grand_total),
                               "outstanding": money_str(out), "days_overdue": max(days, 0), "bucket": key})
    parties = {p.id: p for p in db.execute(select(Party).where(Party.id.in_(list(per_party)))).scalars()} if per_party else {}
    ledgers = {p.id: db.get(Ledger, p.ledger_id) for p in parties.values()}
    bal = balances.closing_balances(db, company.id, list(ledgers.values()))
    out_rows = []
    grand = {k: ZERO for k, _, _ in BUCKETS}
    for pid, p in sorted(per_party.items(), key=lambda kv: -kv[1]["total"]):
        for k in grand:
            grand[k] += p["buckets"][k]
        ledger_bal = bal[ledgers[pid].id] if pid in ledgers else ZERO
        sign = 1 if direction == "sale" else -1
        out_rows.append({**p, "buckets": {k: money_str(v) for k, v in p["buckets"].items()}, "total": money_str(p["total"]),
                         "ledger_balance": money_str(ledger_bal * sign), "other_balance": money_str(ledger_bal * sign - p["total"])})
    total = sum(grand.values(), ZERO)
    return {"as_of": as_of.isoformat(), "direction": direction, "rows": out_rows, "totals": {**{k: money_str(v) for k, v in grand.items()}, "total": money_str(total)},
            "notes": ["Ageing is counted from the due date (or the document date when no due date was set), using receipts / payments applied to documents.",
                      "'Other balance' is the part of the party's ledger balance that is not tied to a document: opening balance and money received or paid on account."]}


# ----------------------------------------------------------------------------------------------- registers
def register(db: Session, company: Company, direction: str, date_from: date, date_to: date) -> dict:
    """Sales / purchase register. Credit and debit notes are listed with NEGATIVE amounts so the totals are net."""
    date_from, date_to = _range(date_from, date_to)
    rows = db.execute(select(Invoice).where(
        Invoice.company_id == company.id, Invoice.direction == direction, Invoice.status.in_(("posted", "cancelled")),
        Invoice.invoice_date >= date_from, Invoice.invoice_date <= date_to).order_by(Invoice.invoice_date, Invoice.number)).scalars().all()
    tot = {k: ZERO for k in ("taxable", "cgst", "sgst", "utgst", "igst", "round_off", "total")}
    items = []
    for r in rows:
        sign = -1 if r.note_kind else 1
        if r.status == "posted":
            tot["taxable"] += sign * r.taxable_total; tot["cgst"] += sign * r.cgst_total; tot["sgst"] += sign * r.sgst_total
            tot["utgst"] += sign * r.utgst_total; tot["igst"] += sign * r.igst_total; tot["round_off"] += sign * r.round_off
            tot["total"] += sign * r.grand_total
        items.append({"id": str(r.id), "number": r.number, "reference_no": r.reference_no, "date": r.invoice_date.isoformat(), "status": r.status,
                      "note_kind": r.note_kind, "party_name": (r.party_snapshot or {}).get("name"), "gstin": (r.party_snapshot or {}).get("gstin"),
                      "document_type": r.document_type, "taxable": money_str(sign * r.taxable_total), "cgst": money_str(sign * r.cgst_total),
                      "sgst": money_str(sign * r.sgst_total), "utgst": money_str(sign * r.utgst_total), "igst": money_str(sign * r.igst_total),
                      "round_off": money_str(sign * r.round_off), "total": money_str(sign * r.grand_total)})
    return {"from": date_from.isoformat(), "to": date_to.isoformat(), "direction": direction, "rows": items,
            "totals": {k: money_str(v) for k, v in tot.items()},
            "notes": ["Cancelled documents are listed for completeness and are excluded from the totals.",
                      "Credit and debit notes are shown as negative amounts, so the totals are net of them."]}

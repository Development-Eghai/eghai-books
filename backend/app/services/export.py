"""Full export of a company's books as a zip of CSV files (customers, suppliers, items, ledgers, vouchers, journal lines,
invoices, invoice lines, receipt / payment allocations, bank clearings, audit-visible account groups).

This is the user's own data, so everything is exported, including cancelled documents (marked as such). Text cells that a
spreadsheet could interpret as a formula are neutralised (prefixed with an apostrophe); numbers are written exactly as stored.
"""
from __future__ import annotations

import csv
import io
import zipfile
from datetime import date
from decimal import Decimal, InvalidOperation

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.accounting import AccountGroup, FinancialYear, Ledger, StockGroup
from app.models.books import BankClearing, Invoice, InvoiceLine, Item, JournalLine, Party, PaymentAllocation, StockAdjustment, StockMovement, Voucher
from app.models.tenancy import Company
from app.services import audit
from app.services.common import Actor, RequestMeta
from app.services.common import today_for

_FORMULA = ("=", "+", "-", "@", "\t", "\r")


def _cell(v: object) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (Decimal, int)):
        return format(v, "f") if isinstance(v, Decimal) else str(v)
    if isinstance(v, date):
        return v.isoformat()
    s = str(v)
    if s.startswith(_FORMULA):
        try:
            Decimal(s)            # a plain negative number is fine
            return s
        except InvalidOperation:
            return "'" + s
    return s


def _csv(header: list[str], rows) -> str:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\r\n")
    w.writerow(header)
    for r in rows:
        w.writerow([_cell(x) for x in r])
    return buf.getvalue()


def build_zip(db: Session, *, company: Company, actor: Actor, meta: RequestMeta | None) -> tuple[bytes, str]:
    cid = company.id
    groups = {g.id: g for g in db.execute(select(AccountGroup).where(AccountGroup.company_id == cid)).scalars()}
    ledgers = {l.id: l for l in db.execute(select(Ledger).where(Ledger.company_id == cid)).scalars()}
    vouchers = {v.id: v for v in db.execute(select(Voucher).where(Voucher.company_id == cid)).scalars()}
    invoices = {i.id: i for i in db.execute(select(Invoice).where(Invoice.company_id == cid)).scalars()}
    files: dict[str, str] = {}

    files["account_groups.csv"] = _csv(["name", "parent", "nature", "standard"], (
        (g.name, groups[g.parent_id].name if g.parent_id else "", g.nature, g.is_system) for g in sorted(groups.values(), key=lambda x: x.name)))
    files["ledgers.csv"] = _csv(["name", "group", "nature", "opening_balance", "opening_side", "active", "standard"], (
        (l.name, groups[l.group_id].name, groups[l.group_id].nature, l.opening_balance, l.opening_dr_cr, l.is_active, l.is_system)
        for l in sorted(ledgers.values(), key=lambda x: x.name)))
    for kind, fname in (("customer", "customers.csv"), ("supplier", "suppliers.csv")):
        files[fname] = _csv(["name", "gst_treatment", "gstin", "pan", "state_code", "address_line1", "address_line2", "city", "pin_code", "contact_person",
                             "email", "phone", "credit_period_days", "credit_limit", "active", "notes"], (
            (p.name, p.gst_treatment, p.gstin, p.pan, p.state_code, p.address_line1, p.address_line2, p.city, p.pin_code, p.contact_person, p.email, p.phone,
             p.credit_period_days, p.credit_limit, p.is_active, p.notes)
            for p in db.execute(select(Party).where(Party.company_id == cid, Party.kind == kind).order_by(Party.name)).scalars()))
    from app.services import stock as stock_svc
    sg_paths = stock_svc._paths(db.execute(select(StockGroup).where(StockGroup.company_id == cid)).scalars().all())
    files["stock_groups.csv"] = _csv(["group"], ((p,) for p in sorted(x for x in sg_paths.values() if x)))
    files["items.csv"] = _csv(["name", "sku", "barcode", "kind", "hsn_sac", "unit", "gst_rate", "sale_price", "purchase_price", "price_includes_tax", "active", "description", "stock_group"], (
        (i.name, i.sku, i.barcode, i.kind, i.hsn_sac, i.unit, i.gst_rate, i.sale_price, i.purchase_price, i.price_includes_tax, i.is_active, i.description,
         sg_paths.get(i.stock_group_id, "") if i.stock_group_id else "")
        for i in db.execute(select(Item).where(Item.company_id == cid).order_by(Item.name)).scalars()))
    files["vouchers.csv"] = _csv(["number", "type", "date", "status", "party", "amount", "narration", "reference", "source", "posted_at", "cancelled_at", "cancel_reason"], (
        (v.number, v.voucher_code, v.voucher_date, v.status, "", v.total_amount, v.narration, v.reference, v.source, v.posted_at, v.cancelled_at, v.cancel_reason)
        for v in sorted(vouchers.values(), key=lambda x: (x.voucher_date, x.number))))
    files["journal_lines.csv"] = _csv(["voucher_number", "voucher_type", "date", "ledger", "debit", "credit", "narration", "is_reversal"], (
        (vouchers[j.voucher_id].number, vouchers[j.voucher_id].voucher_code, j.entry_date, ledgers[j.ledger_id].name, j.debit, j.credit, j.narration, j.is_reversal)
        for j in db.execute(select(JournalLine).where(JournalLine.company_id == cid).order_by(JournalLine.entry_date, JournalLine.id)).scalars()))
    files["invoices.csv"] = _csv(["number", "kind", "direction", "status", "date", "due_date", "party", "party_gstin", "reference", "against", "place_of_supply",
                                  "tax_regime", "document_type", "taxable", "discount", "cgst", "sgst", "utgst", "igst", "round_off", "total", "cancel_reason"], (
        (i.number or "(draft)", i.note_kind or "invoice", i.direction, i.status, i.invoice_date, i.due_date, (i.party_snapshot or {}).get("name"),
         (i.party_snapshot or {}).get("gstin"), i.reference_no, invoices[i.original_invoice_id].number if i.original_invoice_id in invoices else "",
         i.place_of_supply, i.tax_regime, i.document_type, i.taxable_total, i.discount_total, i.cgst_total, i.sgst_total, i.utgst_total, i.igst_total,
         i.round_off, i.grand_total, i.cancel_reason) for i in sorted(invoices.values(), key=lambda x: (x.invoice_date, x.number or ""))))
    files["invoice_lines.csv"] = _csv(["document_number", "line", "description", "hsn_sac", "quantity", "unit", "rate", "discount_percent", "discount_amount", "gst_rate",
                                       "taxable_value", "cgst", "sgst", "utgst", "igst", "line_total"], (
        (invoices[l.invoice_id].number or "(draft)", l.line_no, l.description, l.hsn_sac, l.quantity, l.unit, l.rate, l.discount_percent, l.discount_amount, l.gst_rate,
         l.taxable_value, l.cgst_amount, l.sgst_amount, l.utgst_amount, l.igst_amount, l.line_total)
        for l in db.execute(select(InvoiceLine).join(Invoice, Invoice.id == InvoiceLine.invoice_id).where(Invoice.company_id == cid)
                            .order_by(Invoice.invoice_date, Invoice.number, InvoiceLine.line_no)).scalars()))
    files["payment_allocations.csv"] = _csv(["voucher_number", "voucher_type", "voucher_status", "document_number", "amount"], (
        (vouchers[a.voucher_id].number, vouchers[a.voucher_id].voucher_code, vouchers[a.voucher_id].status, invoices[a.invoice_id].number, a.amount)
        for a in db.execute(select(PaymentAllocation).where(PaymentAllocation.company_id == cid).order_by(PaymentAllocation.id)).scalars()))
    files["bank_clearings.csv"] = _csv(["bank_account", "voucher_number", "cleared_on"], (
        (ledgers[c.ledger_id].name, vouchers[jl.voucher_id].number, c.cleared_on)
        for c, jl in db.execute(select(BankClearing, JournalLine).join(JournalLine, JournalLine.id == BankClearing.journal_line_id)
                                .where(BankClearing.company_id == cid).order_by(BankClearing.cleared_on)).all()))
    item_names = dict(db.execute(select(Item.id, Item.name).where(Item.company_id == cid)).all())
    adjs = {a.id: a for a in db.execute(select(StockAdjustment).where(StockAdjustment.company_id == cid)).scalars()}
    files["stock_adjustments.csv"] = _csv(["number", "date", "kind", "reason", "status", "cancel_reason"], (
        (a.number, a.adjustment_date, a.kind, a.reason, a.status, a.cancel_reason)
        for a in sorted(adjs.values(), key=lambda x: (x.adjustment_date, x.number))))
    files["stock_movements.csv"] = _csv(["date", "item", "source", "document_number", "qty_in", "qty_out", "unit_cost", "is_reversal"], (
        (m.movement_date, item_names.get(m.item_id), m.source,
         (invoices[m.invoice_id].number if m.invoice_id in invoices else None) if m.invoice_id else adjs[m.adjustment_id].number,
         m.qty_in, m.qty_out, m.unit_cost, m.is_reversal)
        for m in db.execute(select(StockMovement).where(StockMovement.company_id == cid)
                            .order_by(StockMovement.movement_date, StockMovement.id)).scalars()))
    files["financial_years.csv"] = _csv(["label", "starts_on", "ends_on", "status"], (
        (f.label, f.starts_on, f.ends_on, f.status)
        for f in db.execute(select(FinancialYear).where(FinancialYear.company_id == cid).order_by(FinancialYear.starts_on)).scalars()))
    files["README.txt"] = (
        f"eGhai Books export of '{company.name}' on {today_for(company).isoformat()}.\r\n\r\n"
        "Every amount is written exactly as stored (two decimal places, no currency symbol). Cancelled documents are included and marked.\r\n"
        "journal_lines.csv is the double-entry journal: for every voucher the debits equal the credits. A cancelled voucher shows its original\r\n"
        "lines and mirror-image reversal lines (is_reversal = true).\r\n"
        "This file is a copy of your records for your own use or for your accountant. It is not a GST return.\r\n")

    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, content in files.items():
            z.writestr(name, content.encode("utf-8-sig") if name.endswith(".csv") else content.encode("utf-8"))
    audit.append(db, actor=actor, action="data.exported", tenant_id=company.tenant_id, entity_type="company", entity_id=company.id, meta=meta,
                 summary={"files": sorted(files), "vouchers": len(vouchers), "invoices": len(invoices)})
    safe_name = "".join(c if c.isalnum() else "-" for c in company.name).strip("-").lower()[:40] or "company"
    return out.getvalue(), f"eghai-books-{safe_name}-{today_for(company).isoformat()}.zip"

"""Numbering series (voucher types) and financial-year closing."""
from __future__ import annotations

import re
import uuid
from datetime import date

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import Conflict, NotFound, ValidationFailed
from app.models.accounting import FinancialYear, VoucherType
from app.models.books import Invoice, Quotation, Voucher
from app.models.tenancy import Company, CompanySetting
from app.schemas.books import VoucherTypeIn
from app.services import audit, fiscal
from app.services.common import Actor, RequestMeta
from app.services.common import today_for


# ----------------------------------------------------------------------------------------------- numbering series
def _numbered(vt: VoucherType) -> bool:
    """Series shown under Settings > Numbering: everything that posts, plus quotations (numbered, but never posted)."""
    return vt.affects_accounts or vt.code == "quotation"


def _used(db: Session, company_id: uuid.UUID, vt: VoucherType) -> int:
    if vt.code == "quotation":
        return db.execute(select(func.count()).select_from(Quotation).where(Quotation.company_id == company_id)).scalar_one()
    return db.execute(select(func.count()).select_from(Voucher).where(Voucher.company_id == company_id, Voucher.voucher_type_id == vt.id)).scalar_one()


def voucher_type_dict(db: Session, company: Company, vt: VoucherType) -> dict:
    used = _used(db, company.id, vt)
    return {"id": str(vt.id), "code": vt.code, "name": vt.name, "prefix": vt.prefix, "suffix": vt.suffix, "padding": vt.padding,
            "start_number": vt.start_number, "reset_period": vt.reset_period, "affects_accounts": vt.affects_accounts,
            "used_count": used, "next_number": fiscal.next_number_preview(db, company, vt) if _numbered(vt) else None,
            "gst_document": vt.code in fiscal.GST_DOCUMENTS, "max_length": fiscal.GST_NUMBER_MAX if vt.code in fiscal.GST_DOCUMENTS else None}


def list_voucher_types(db: Session, company: Company) -> list[dict]:
    rows = db.execute(select(VoucherType).where(VoucherType.company_id == company.id, or_(VoucherType.affects_accounts.is_(True), VoucherType.code == "quotation")).order_by(VoucherType.name)).scalars()
    return [voucher_type_dict(db, company, v) for v in rows]


def update_voucher_type(db: Session, *, actor: Actor, company: Company, vt_id: uuid.UUID, data: VoucherTypeIn, meta: RequestMeta | None) -> dict:
    vt = db.execute(select(VoucherType).where(VoucherType.id == vt_id, VoucherType.company_id == company.id).with_for_update()).scalar_one_or_none()
    if vt is None or not _numbered(vt):
        raise NotFound("Numbering series not found.")
    used = _used(db, company.id, vt)
    if used and (data.start_number != vt.start_number or data.reset_period != vt.reset_period):
        raise Conflict("The starting number and the yearly restart cannot be changed once documents have been numbered with this series. "
                       "You can still change the prefix, suffix and number of digits for future documents.")
    before = {"prefix": vt.prefix, "suffix": vt.suffix, "padding": vt.padding, "start_number": vt.start_number, "reset_period": vt.reset_period}
    vt.prefix, vt.suffix, vt.padding, vt.start_number, vt.reset_period = data.prefix, data.suffix, data.padding, data.start_number, data.reset_period
    # the longest number this series can produce must still be legal for GST documents
    if vt.code in fiscal.GST_DOCUMENTS:
        worst = fiscal.format_number(vt, "2099-00", int("9" * vt.padding))
        if len(worst) > fiscal.GST_NUMBER_MAX:
            raise ValidationFailed(fields={"prefix": f"Numbers like '{worst}' would be longer than the {fiscal.GST_NUMBER_MAX} characters GST allows. "
                                                     "Use a shorter prefix or fewer digits."})
    db.flush()
    after = {"prefix": vt.prefix, "suffix": vt.suffix, "padding": vt.padding, "start_number": vt.start_number, "reset_period": vt.reset_period}
    if before != after:
        audit.append(db, actor=actor, action="voucher_series.updated", tenant_id=company.tenant_id, entity_type="voucher_type", entity_id=vt.id,
                     meta=meta, summary={"type": vt.code, "before": before, "after": after})
    return voucher_type_dict(db, company, vt)


# ----------------------------------------------------------------------------------------------- financial years
def list_years(db: Session, company: Company) -> list[dict]:
    today = today_for(company)
    out = []
    for f in db.execute(select(FinancialYear).where(FinancialYear.company_id == company.id).order_by(FinancialYear.starts_on.desc())).scalars():
        vouchers = db.execute(select(func.count()).select_from(Voucher).where(Voucher.financial_year_id == f.id)).scalar_one()
        drafts = db.execute(select(func.count()).select_from(Invoice).where(
            Invoice.company_id == company.id, Invoice.status == "draft", Invoice.invoice_date >= f.starts_on, Invoice.invoice_date <= f.ends_on)).scalar_one()
        out.append({"id": str(f.id), "label": f.label, "starts_on": f.starts_on.isoformat(), "ends_on": f.ends_on.isoformat(), "status": f.status,
                    "voucher_count": vouchers, "draft_documents": drafts, "can_close": f.status == "open" and f.ends_on < today,
                    "is_current": f.starts_on <= today <= f.ends_on})
    return out


def _year(db: Session, company: Company, year_id: uuid.UUID) -> FinancialYear:
    f = db.execute(select(FinancialYear).where(FinancialYear.id == year_id, FinancialYear.company_id == company.id).with_for_update()).scalar_one_or_none()
    if f is None:
        raise NotFound("Financial year not found.")
    return f


def close_year(db: Session, *, actor: Actor, company: Company, year_id: uuid.UUID, meta: RequestMeta | None) -> dict:
    f = _year(db, company, year_id)
    if f.status == "closed":
        raise Conflict(f"The financial year {f.label} is already closed.")
    if f.ends_on >= today_for(company):
        raise Conflict(f"The financial year {f.label} has not ended yet ({f.ends_on.isoformat()}), so it cannot be closed.")
    f.status = "closed"
    db.flush()
    audit.append(db, actor=actor, action="financial_year.closed", tenant_id=company.tenant_id, entity_type="financial_year", entity_id=f.id, meta=meta,
                 summary={"label": f.label})
    return next(y for y in list_years(db, company) if y["id"] == str(f.id))


def reopen_year(db: Session, *, actor: Actor, company: Company, year_id: uuid.UUID, reason: str, meta: RequestMeta | None) -> dict:
    f = _year(db, company, year_id)
    if f.status != "closed":
        raise Conflict(f"The financial year {f.label} is not closed.")
    f.status = "open"
    db.flush()
    audit.append(db, actor=actor, action="financial_year.reopened", tenant_id=company.tenant_id, entity_type="financial_year", entity_id=f.id, meta=meta,
                 summary={"label": f.label, "reason": reason.strip()[:300]})
    return next(y for y in list_years(db, company) if y["id"] == str(f.id))


# ----------------------------------------------------------------------------------------------- payment details printed on invoices
# Kept in company_settings.preferences["invoice_payment"]: which bank account to print and an optional UPI ID for the QR code.
# Read live when an invoice is shown or printed (like Tally prints the current bank details), never copied into the invoice.
_UPI = re.compile(r"^[A-Za-z0-9.\-_]{2,256}@[A-Za-z][A-Za-z0-9]{1,64}$")


def _prefs_row(db: Session, company: Company) -> CompanySetting:
    row = db.get(CompanySetting, company.id)
    if row is None:
        row = CompanySetting(company_id=company.id, tenant_id=company.tenant_id, preferences={})
        db.add(row)
        db.flush()
    return row


def invoice_payment_settings(db: Session, company: Company) -> dict:
    row = db.get(CompanySetting, company.id)
    p = ((row.preferences or {}) if row else {}).get("invoice_payment") or {}
    return {"bank_ledger_id": p.get("bank_ledger_id"), "upi_id": p.get("upi_id"), "show_on_invoice": p.get("show_on_invoice", True)}


def set_invoice_payment_settings(db: Session, *, actor: Actor, company: Company, bank_ledger_id: uuid.UUID | None, upi_id: str | None,
                                 show_on_invoice: bool, meta: RequestMeta | None) -> dict:
    from app.services import masters
    if bank_ledger_id is not None:
        led = masters.cash_bank_ledger(db, company, bank_ledger_id, field="bank_ledger_id")
        if not (led.bank_details or {}).get("account_number"):
            raise ValidationFailed(fields={"bank_ledger_id": "This account has no account number saved. Add it on the ledger first."})
    upi = (upi_id or "").strip() or None
    if upi and not _UPI.match(upi):
        raise ValidationFailed(fields={"upi_id": "Enter a UPI ID like yourname@okbank."})
    row = _prefs_row(db, company)
    before = (row.preferences or {}).get("invoice_payment") or {}
    after = {"bank_ledger_id": str(bank_ledger_id) if bank_ledger_id else None, "upi_id": upi, "show_on_invoice": show_on_invoice}
    row.preferences = {**(row.preferences or {}), "invoice_payment": after}
    db.flush()
    if before != after:
        audit.append(db, actor=actor, action="invoice_payment_details.updated", tenant_id=company.tenant_id, entity_type="company",
                     entity_id=company.id, meta=meta, summary={"from": before, "to": after})
    return invoice_payment_settings(db, company)


def invoice_payment_details(db: Session, company: Company) -> dict | None:
    """What a sales invoice prints under 'How to pay', or None when nothing is set up (or it is switched off)."""
    from app.models.accounting import Ledger
    s = invoice_payment_settings(db, company)
    if not s["show_on_invoice"]:
        return None
    bank = None
    if s["bank_ledger_id"]:
        led = db.execute(select(Ledger).where(Ledger.id == uuid.UUID(s["bank_ledger_id"]), Ledger.company_id == company.id)).scalar_one_or_none()
        if led is not None and led.is_active and (led.bank_details or {}).get("account_number"):
            b = led.bank_details
            bank = {"account_name": company.name, "bank_name": b.get("bank_name"), "account_number": b.get("account_number"),
                    "ifsc": b.get("ifsc"), "branch": b.get("branch")}
    if bank is None and not s["upi_id"]:
        return None
    return {"bank": bank, "upi_id": s["upi_id"], "payee_name": company.name}

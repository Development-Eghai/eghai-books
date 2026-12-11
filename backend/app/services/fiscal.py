"""Financial years and gap-free voucher numbering."""
from __future__ import annotations

import re
import uuid
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.errors import Conflict, ValidationFailed
from app.domain import defaults
from app.models.accounting import FinancialYear, Ledger, VoucherType
from app.models.books import VoucherCounter
from app.models.tenancy import Company
from app.services.common import today_for

MAX_YEARS_BACK = 15
GST_NUMBER_MAX = 16  # rule 46 of the CGST Rules: an invoice number has at most 16 characters
GST_DOCUMENTS = {"sales", "credit_note", "debit_note", "sales_return"}


def financial_year_for_date(db: Session, company: Company, on: date, *, field: str = "date") -> FinancialYear:
    """The OPEN financial year containing `on`. Missing years are created (a business that keeps books must be able to
    enter its first transaction of a new year), within sane bounds; a closed year is never written to."""
    fy = db.execute(select(FinancialYear).where(
        FinancialYear.company_id == company.id, FinancialYear.starts_on <= on, FinancialYear.ends_on >= on)).scalar_one_or_none()
    if fy is not None:
        if fy.status == "closed":
            raise Conflict(f"The financial year {fy.label} is closed, so nothing can be posted into it.")
        return fy
    today = today_for(company)
    if on > today + timedelta(days=366):
        raise ValidationFailed(fields={field: "This date is more than a year in the future."})
    if on < date(today.year - MAX_YEARS_BACK, 1, 1):
        raise ValidationFailed(fields={field: f"This date is more than {MAX_YEARS_BACK} years in the past."})
    start, end, label = defaults.financial_year_for(on, company.fy_start_month)
    fy = FinancialYear(tenant_id=company.tenant_id, company_id=company.id, label=label, starts_on=start, ends_on=end)
    db.add(fy)
    db.flush()
    return fy


def _short_label(label: str) -> str:
    m = re.fullmatch(r"(\d{4})-(\d{2})", label)
    return f"{label[2:4]}-{m.group(2)}" if m else label


def voucher_type(db: Session, company_id: uuid.UUID, code: str) -> VoucherType:
    vt = db.execute(select(VoucherType).where(VoucherType.company_id == company_id, VoucherType.code == code)).scalar_one_or_none()
    if vt is None or not vt.is_active:
        raise Conflict(f"The voucher type '{code}' is not available for this business.")
    return vt


def take_number(db: Session, company: Company, vtype: VoucherType, fy: FinancialYear) -> tuple[str, str]:
    """Reserve the next number in the series. Returns (series_key, formatted number).

    The counter row is locked FOR UPDATE until the caller's transaction ends, so concurrent postings queue up, and a
    rolled-back posting gives its number back - the sequence has no gaps."""
    series_key = fy.label if vtype.reset_period == "yearly" else "all"
    db.execute(pg_insert(VoucherCounter).values(
        company_id=company.id, voucher_type_id=vtype.id, series_key=series_key, tenant_id=company.tenant_id,
        next_number=vtype.start_number).on_conflict_do_nothing())
    row = db.execute(select(VoucherCounter).where(
        VoucherCounter.company_id == company.id, VoucherCounter.voucher_type_id == vtype.id,
        VoucherCounter.series_key == series_key).with_for_update()).scalar_one()
    n = row.next_number
    row.next_number = n + 1
    number = format_number(vtype, fy.label, n)
    if vtype.code in GST_DOCUMENTS and len(number) > GST_NUMBER_MAX:
        raise Conflict(f"The document number '{number}' is longer than the {GST_NUMBER_MAX} characters GST allows. "
                       "Shorten the prefix or padding of this numbering series.")
    return series_key, number


def format_number(vtype: VoucherType, fy_label: str, n: int) -> str:
    parts = [vtype.prefix] if vtype.prefix else []
    if vtype.reset_period == "yearly":
        parts.append(_short_label(fy_label))
    parts.append(str(n).zfill(vtype.padding))
    return "/".join(parts) + (f"/{vtype.suffix}" if vtype.suffix else "")


def next_number_preview(db: Session, company: Company, vtype: VoucherType, on: date | None = None) -> str:
    """The number the next posting would get (read-only: no lock, nothing reserved)."""
    from app.domain import defaults
    on = on or today_for(company)
    fy = db.execute(select(FinancialYear).where(FinancialYear.company_id == company.id, FinancialYear.starts_on <= on,
                                                FinancialYear.ends_on >= on)).scalar_one_or_none()
    label = fy.label if fy else defaults.financial_year_for(on, company.fy_start_month)[2]
    series_key = label if vtype.reset_period == "yearly" else "all"
    n = db.execute(select(VoucherCounter.next_number).where(VoucherCounter.company_id == company.id, VoucherCounter.voucher_type_id == vtype.id,
                                                            VoucherCounter.series_key == series_key)).scalar_one_or_none() or vtype.start_number
    return format_number(vtype, label, n)


def system_ledger(db: Session, company_id: uuid.UUID, key: str) -> Ledger:
    led = db.execute(select(Ledger).where(Ledger.company_id == company_id, Ledger.system_key == key)).scalar_one_or_none()
    if led is None:
        raise Conflict(f"The standard ledger '{key}' is missing from this business, so this cannot be posted. Please contact support.")
    return led

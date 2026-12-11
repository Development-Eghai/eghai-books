"""Client dashboard data. Everything here is read from real records; nothing is estimated or invented.

Financial figures are computed from the journal by the same functions the reports use. `has_transactions` tells the UI
whether the books are still empty, so an empty business can be shown a prompt instead of a wall of zeros.
"""
from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.domain import defaults
from app.domain.money import ZERO, money_str
from app.models.accounting import AccountGroup, Ledger, VoucherType
from app.models.books import Invoice, Item, JournalLine, Party
from app.models.tenancy import Branch, Company, GstRegistration, Tenant, TenantMember
from app.services import balances, invoices, licensing, reports, stock
from app.services.common import today_for


def _count(db: Session, model, *where) -> int:
    return db.execute(select(func.count()).select_from(model).where(*where)).scalar_one()


def financial_summary(db: Session, company: Company) -> dict:
    """Every figure is read from the books (the same functions the reports use, so the dashboard can never disagree with
    them). Gross / net profit include opening and closing stock at weighted average cost, as in the P&L."""
    today = today_for(company)
    fy = reports.current_financial_year(db, company, today)
    start, end, label = (fy.starts_on, fy.ends_on, fy.label) if fy else defaults.financial_year_for(today, company.fy_start_month)
    month_start = today.replace(day=1)
    pl_year = reports.profit_and_loss(db, company, start, max(end, today))
    pl_month = reports.profit_and_loss(db, company, max(month_start, start), max(today, month_start))

    def sec(pl: dict, name: str) -> str:
        return next(s["total"] for s in pl["sections"] if s["name"] == name)

    groups = {g.id: g.name for g in db.execute(select(AccountGroup).where(AccountGroup.company_id == company.id)).scalars()}
    ledgers = db.execute(select(Ledger).where(Ledger.company_id == company.id)).scalars().all()
    bal = balances.closing_balances(db, company.id, ledgers)
    party_kind = {l: k for l, k in db.execute(select(Party.ledger_id, Party.kind).where(Party.company_id == company.id)).all()}
    receivables = payables = advances_from = advances_to = cash = bank = ZERO
    bank_accounts: list[dict] = []
    for l in ledgers:
        b = bal[l.id]
        kind = party_kind.get(l.id)
        if kind == "customer":
            receivables += max(b, ZERO); advances_from += max(-b, ZERO)
        elif kind == "supplier":
            payables += max(-b, ZERO); advances_to += max(b, ZERO)
        gname = groups.get(l.group_id)
        if gname == "Cash-in-Hand":
            cash += b
        elif gname == "Bank Accounts":
            bank += b
            bank_accounts.append({"id": str(l.id), "name": l.name, "balance": balances.dr_cr(b)})
    ageing = reports.ageing(db, company, "sale", today)
    overdue = sum((Decimal(ageing["totals"][k]) for k in ("d1_30", "d31_60", "d61_90", "d90_plus")), ZERO)
    overdue_docs = sum(1 for r in ageing["rows"] for d in r["documents"] if d["bucket"] != "not_due")
    gst = reports.gst_summary(db, company, start, max(end, today))
    recent = invoices.list_documents(db, company, "sale", limit=5)["items"]
    return {
        "available": True,
        # "empty books" = no entries AND no opening balances (a business that has only entered opening balances is not empty)
        "has_transactions": _count(db, JournalLine, JournalLine.company_id == company.id) > 0
                            or _count(db, Ledger, Ledger.company_id == company.id, Ledger.opening_balance > 0) > 0,
        "period": {"label": label, "from": start.isoformat(), "to": end.isoformat()},
        "sales": sec(pl_year, "Sales Accounts"), "purchases": sec(pl_year, "Purchase Accounts"),
        "sales_this_month": sec(pl_month, "Sales Accounts"), "purchases_this_month": sec(pl_month, "Purchase Accounts"),
        "receivables": money_str(receivables), "payables": money_str(payables),
        "customer_advances": money_str(advances_from), "supplier_advances": money_str(advances_to),
        "overdue_receivables": money_str(overdue), "overdue_documents": overdue_docs,
        "cash": money_str(cash), "bank": money_str(bank), "bank_accounts": bank_accounts,
        "gross_profit": pl_year["gross_profit"], "net_profit": pl_year["net_profit"], "profit_before_stock_adjustment": False,
        "stock_value": money_str(stock.stock_value(db, company, today)),
        "monthly": monthly_sales_purchases(db, company, start, min(end, today)),
        "gst_net_payable": gst["totals"]["net_payable"], "gst_output_tax": gst["totals"]["output_tax"], "gst_input_tax": gst["totals"]["input_tax"],
        "recent_invoices": recent,
    }


def monthly_sales_purchases(db: Session, company: Company, start: date, upto: date) -> list[dict]:
    """Sales and purchases for each month of the year so far, worked out exactly like the P&L's Sales Accounts and
    Purchase Accounts sections (so the months add up to the yearly figures on the dashboard)."""
    groups = reports._groups(db, company.id)
    top = {l.id: reports._top(groups, l.group_id).name for l in db.execute(select(Ledger).where(Ledger.company_id == company.id)).scalars()}
    out: list[dict] = []
    m = start.replace(day=1)
    while m <= upto:
        nxt = (m.replace(day=28) + timedelta(days=4)).replace(day=1)
        sales = purchases = ZERO
        for lid, (dr, cr) in balances.movement(db, company.id, since=max(m, start), upto=min(nxt - timedelta(days=1), upto)).items():
            name = top.get(lid)
            if name == "Sales Accounts":
                sales += cr - dr
            elif name == "Purchase Accounts":
                purchases += dr - cr
        out.append({"month": m.isoformat()[:7], "sales": money_str(sales), "purchases": money_str(purchases)})
        m = nxt
    return out


def setup_checklist(db: Session, company: Company | None) -> list[dict]:
    items: list[dict] = []
    profile_done = bool(company and company.address_line1 and company.city and company.state_code and company.pin_code)
    items.append({"key": "business_details", "title": "Add business details", "status": "done" if profile_done else "todo",
                  "description": "Name, address and contact details used on your documents.", "href": "/app/settings/business"})
    gst_count = 0
    if company is not None:
        gst_count = db.execute(select(func.count()).select_from(GstRegistration).where(
            GstRegistration.company_id == company.id, GstRegistration.status == "active")).scalar_one()
    gst_done = bool(company and (not company.gst_registered or gst_count > 0))
    items.append({"key": "gst", "title": "Configure GST", "status": "done" if gst_done else "todo",
                  "description": ("Not registered under GST - you can add a registration any time." if company and not company.gst_registered
                                  else "Your GST registration is recorded."),
                  "href": "/app/settings/gst"})
    if company is None:
        return items

    def has(model, *where) -> bool:
        return db.execute(select(model.id).where(model.company_id == company.id, *where).limit(1)).first() is not None

    items.append({"key": "customers", "title": "Add your customers", "description": "Keep customer details, GSTIN and credit terms in one place.",
                  "status": "done" if has(Party, Party.kind == "customer") else "todo", "href": "/app/customers/new"})
    items.append({"key": "suppliers", "title": "Add your suppliers", "description": "Record the businesses you buy from.",
                  "status": "done" if has(Party, Party.kind == "supplier") else "todo", "href": "/app/suppliers/new"})
    items.append({"key": "products", "title": "Add your products and services", "description": "Items with HSN / SAC and GST rate.",
                  "status": "done" if has(Item) else "todo", "href": "/app/inventory/products/new"})
    opening = db.execute(select(Ledger.id).where(Ledger.company_id == company.id, Ledger.opening_balance > 0).limit(1)).first() is not None
    items.append({"key": "opening_balances", "title": "Enter opening balances",
                  "description": "Starting balances for your bank, customers and suppliers, if you already have books.",
                  "status": "done" if opening else "todo", "href": "/app/accounting/ledgers"})
    items.append({"key": "first_invoice", "title": "Create your first invoice", "description": "Issue a GST-ready invoice in a few clicks.",
                  "status": "done" if has(Invoice, Invoice.direction == "sale", Invoice.status == "posted") else "todo", "href": "/app/sales/invoices/new"})
    return items


def dashboard(
    db: Session, *, tenant: Tenant, company: Company | None, ent: licensing.Entitlements, permissions: frozenset[str],
) -> dict:
    from app.domain.permissions import has_permission

    usage = licensing.usage(db, tenant.id)
    counts = {
        "users": usage["users_active"], "companies": usage["companies"],
        "branches": db.execute(select(func.count()).select_from(Branch).where(
            Branch.company_id == company.id, Branch.status == "active")).scalar_one() if company else 0,
        "gst_registrations": db.execute(select(func.count()).select_from(GstRegistration).where(
            GstRegistration.company_id == company.id, GstRegistration.status == "active")).scalar_one() if company else 0,
        "ledgers": db.execute(select(func.count()).select_from(Ledger).where(Ledger.company_id == company.id)).scalar_one() if company else 0,
        "voucher_types": db.execute(select(func.count()).select_from(VoucherType).where(VoucherType.company_id == company.id)).scalar_one() if company else 0,
    }
    alerts: list[dict] = []
    if ent.state == "trial" and ent.days_remaining is not None and ent.days_remaining <= 7:
        alerts.append({"level": "warning", "code": "trial_ending",
                       "message": f"Your free trial ends in {max(ent.days_remaining, 0)} day(s).", "action": {"label": "View plans", "href": "/app/settings/subscription"}})
    if ent.state == "grace_period":
        alerts.append({"level": "warning", "code": "grace_period", "message": "Your subscription has expired. Renew to avoid restrictions.",
                       "action": {"label": "Renew", "href": "/app/settings/subscription"}})
    if ent.state == "expired":
        alerts.append({"level": "error", "code": "expired", "message": "Your subscription has expired. You can view and export your data, but new entries are blocked until you renew.",
                       "action": {"label": "Renew", "href": "/app/settings/subscription"}})
    if ent.state == "pending_approval":
        alerts.append({"level": "info", "code": "pending_approval", "message": "Your account is waiting for approval from the eGhai team."})

    can_see_fin = has_permission(permissions, "dashboard_financials:view")
    return {
        "company": {"id": str(company.id), "name": company.name} if company else None,
        "counts": counts,
        "financials": ((financial_summary(db, company) if company else {"available": False, "reason": "Select a business to see its figures."})
                       if can_see_fin else None),
        "financials_restricted": not can_see_fin,
        "alerts": alerts,
        "checklist": setup_checklist(db, company),
        "license": {"state": ent.state, "access": ent.access, "plan_name": ent.plan_name, "expires_at": ent.expires_at.isoformat() if ent.expires_at else None,
                    "days_remaining": ent.days_remaining, "is_lifetime": ent.is_lifetime},
    }

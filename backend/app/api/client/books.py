"""Client API for the books: masters, sales, purchases, receipts / payments, vouchers and reports.

Every route resolves the tenant and company from the SERVER-SIDE session (never from the request), is permission-checked,
licence-checked (writes are refused once the licence is read-only / expired) and feature-gated by plan.

NOTE: this module deliberately does NOT use `from __future__ import annotations`: the route factories below build their
`Annotated[...]` dependencies from closure variables, which FastAPI can only resolve from real (not string) annotations.
"""
import uuid
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.api.deps import DbSession, TenantAuth, tenant_ctx
from app.core.errors import NotFound, PermissionDenied
from app.domain import permissions as perms
from app.models.tenancy import Company
from app.schemas.books import (
    ClearIn, ExpenseIn, GroupIn, InvoiceIn, ItemIn, JournalIn, LedgerIn, PartyIn, ReasonIn, SettlementIn, StockAdjustmentIn, StockGroupIn, UnclearIn,
    VoucherTypeIn,
)
from app.services import banking, export as export_svc, gst_returns, item_import, search as search_svc, invoices, masters, posting, quotations, recycle_bin, reports, settings_books, settlements, stock
from app.services.common import Actor
from app.services.common import today_for

router = APIRouter(prefix="/app", tags=["books"])

Auth = TenantAuth


def _company(a: Auth) -> Company:
    if a.company is None:
        raise NotFound("No company selected.")
    return a.company


def _actor(a: Auth) -> Actor:
    return Actor("user", a.user.id, a.user.email)


def R(permission: str, feature: str | None = None):
    return Depends(tenant_ctx(permission, feature=feature))


def W(permission: str, feature: str | None = None):
    return Depends(tenant_ctx(permission, write=True, feature=feature))


class ActiveIn(BaseModel):
    is_active: bool


# ----------------------------------------------------------------------------------------------- reference lists
@router.get("/units")
def units(a: Annotated[Auth, R("dashboard:view")], db: DbSession) -> dict:
    return {"items": masters.list_units(db, _company(a))}


@router.get("/account-groups")
def account_groups(a: Annotated[Auth, R("ledger:view")], db: DbSession) -> dict:
    return {"items": masters.list_groups(db, _company(a))}


@router.post("/account-groups", status_code=201)
def account_group_create(body: GroupIn, a: Annotated[Auth, W("ledger:create")], db: DbSession) -> dict:
    return masters.create_group(db, actor=_actor(a), company=_company(a), name=body.name, parent_id=body.parent_id, meta=a.meta)


@router.put("/account-groups/{group_id}")
def account_group_rename(group_id: uuid.UUID, body: GroupIn, a: Annotated[Auth, W("ledger:edit")], db: DbSession) -> dict:
    return masters.rename_group(db, actor=_actor(a), company=_company(a), group_id=group_id, name=body.name, meta=a.meta)


@router.delete("/account-groups/{group_id}", status_code=204)
def account_group_delete(group_id: uuid.UUID, a: Annotated[Auth, W("ledger:edit")], db: DbSession) -> None:
    masters.delete_group(db, actor=_actor(a), company=_company(a), group_id=group_id, meta=a.meta)


# ----------------------------------------------------------------------------------------------- global search (Ctrl+K)
_SEARCH = {  # section -> (permission, plan feature or None)
    "customer": ("customer:view", None), "supplier": ("supplier:view", None), "item": ("product:view", None),
    "ledger": ("ledger:view", None), "sales_invoice": ("sales_invoice:view", "feature.sales"),
    "credit_note": ("credit_note:view", "feature.sales"), "purchase_bill": ("purchase_bill:view", "feature.purchase"),
    "debit_note": ("debit_note:view", "feature.purchase"), "quotation": ("quotation:view", "feature.sales"),
}


@router.get("/search")
def global_search(a: Annotated[Auth, R("dashboard:view")], db: DbSession, q: Annotated[str, Query(max_length=100)] = "") -> dict:
    sections = {k for k, (p, f) in _SEARCH.items() if perms.has_permission(a.permissions, p) and (f is None or a.ent.features.get(f, False))}
    return search_svc.search(db, _company(a), q, sections)


# ----------------------------------------------------------------------------------------------- financial years / numbering series
@router.get("/financial-years")
def financial_years(a: Annotated[Auth, R("dashboard:view")], db: DbSession) -> dict:
    c = _company(a)
    items = settings_books.list_years(db, c)
    cur = next((y["id"] for y in items if y["is_current"]), None)
    return {"items": items, "current": cur}


@router.post("/financial-years/{year_id}/close")
def financial_year_close(year_id: uuid.UUID, a: Annotated[Auth, W("voucher_settings:edit")], db: DbSession) -> dict:
    return settings_books.close_year(db, actor=_actor(a), company=_company(a), year_id=year_id, meta=a.meta)


@router.post("/financial-years/{year_id}/reopen")
def financial_year_reopen(year_id: uuid.UUID, body: ReasonIn, a: Annotated[Auth, W("voucher_settings:edit")], db: DbSession) -> dict:
    return settings_books.reopen_year(db, actor=_actor(a), company=_company(a), year_id=year_id, reason=body.reason, meta=a.meta)


class InvoicePaymentIn(BaseModel):
    bank_ledger_id: uuid.UUID | None = None
    upi_id: str | None = None
    show_on_invoice: bool = True


@router.get("/invoice-payment-settings")
def invoice_payment_settings(a: Annotated[Auth, R("dashboard:view")], db: DbSession) -> dict:
    return settings_books.invoice_payment_settings(db, _company(a))


@router.put("/invoice-payment-settings")
def invoice_payment_settings_update(body: InvoicePaymentIn, a: Annotated[Auth, W("company:edit")], db: DbSession) -> dict:
    return settings_books.set_invoice_payment_settings(db, actor=_actor(a), company=_company(a), bank_ledger_id=body.bank_ledger_id,
                                                       upi_id=body.upi_id, show_on_invoice=body.show_on_invoice, meta=a.meta)


@router.get("/voucher-types")
def voucher_types(a: Annotated[Auth, R("voucher_settings:view")], db: DbSession) -> dict:
    return {"items": settings_books.list_voucher_types(db, _company(a))}


@router.put("/voucher-types/{vt_id}")
def voucher_type_update(vt_id: uuid.UUID, body: VoucherTypeIn, a: Annotated[Auth, W("voucher_settings:edit")], db: DbSession) -> dict:
    return settings_books.update_voucher_type(db, actor=_actor(a), company=_company(a), vt_id=vt_id, data=body, meta=a.meta)


# ----------------------------------------------------------------------------------------------- bank reconciliation
@router.get("/banking/accounts")
def banking_accounts(a: Annotated[Auth, R("banking:view")], db: DbSession) -> dict:
    return {"items": banking.accounts(db, _company(a))}


@router.get("/banking/reconcile")
def banking_reconcile(a: Annotated[Auth, R("banking:view")], db: DbSession, ledger_id: uuid.UUID, as_of: date | None = None,
                      show: Literal["uncleared", "cleared", "all"] = "uncleared", statement_balance: Decimal | None = None) -> dict:
    return banking.reconcile_view(db, _company(a), ledger_id, as_of or today_for(_company(a)), show=show, statement_balance=statement_balance)


@router.post("/banking/clear")
def banking_clear(body: ClearIn, a: Annotated[Auth, W("banking:edit")], db: DbSession) -> dict:
    return banking.clear(db, actor=_actor(a), company=_company(a), ledger_id=body.ledger_id, items=[(i.line_id, i.cleared_on) for i in body.items], meta=a.meta)


@router.post("/banking/unclear")
def banking_unclear(body: UnclearIn, a: Annotated[Auth, W("banking:edit")], db: DbSession) -> dict:
    return banking.unclear(db, actor=_actor(a), company=_company(a), ledger_id=body.ledger_id, line_ids=body.line_ids, meta=a.meta)


# ----------------------------------------------------------------------------------------------- ledgers
@router.get("/ledgers")
def ledgers(
    a: Annotated[Auth, R("ledger:view")], db: DbSession, q: str | None = None, group_id: uuid.UUID | None = None,
    nature: Literal["asset", "liability", "income", "expense", "equity"] | None = None, cash_bank: bool = False,
    active: bool | None = None, include_parties: bool = True, limit: int = Query(200, ge=1, le=500), offset: int = Query(0, ge=0),
) -> dict:
    return masters.list_ledgers(db, _company(a), q=q, group_id=group_id, nature=nature, cash_bank_only=cash_bank, active=active,
                                include_parties=include_parties, limit=limit, offset=offset)


@router.post("/ledgers", status_code=201)
def ledger_create(body: LedgerIn, a: Annotated[Auth, W("ledger:create")], db: DbSession) -> dict:
    return masters.create_ledger(db, actor=_actor(a), company=_company(a), data=body, meta=a.meta)


@router.delete("/ledgers/{ledger_id}", status_code=204)
def ledger_delete(ledger_id: uuid.UUID, a: Annotated[Auth, W("ledger:edit")], db: DbSession) -> None:
    masters.delete_ledger(db, actor=_actor(a), company=_company(a), ledger_id=ledger_id, meta=a.meta)


@router.put("/ledgers/{ledger_id}")
def ledger_update(ledger_id: uuid.UUID, body: LedgerIn, a: Annotated[Auth, W("ledger:edit")], db: DbSession) -> dict:
    return masters.update_ledger(db, actor=_actor(a), company=_company(a), ledger_id=ledger_id, data=body, meta=a.meta)


# ----------------------------------------------------------------------------------------------- parties
def _party_routes(kind: str, resource: str, plural: str) -> None:
    @router.get(f"/{plural}", name=f"list_{plural}")
    def _list(a: Annotated[Auth, R(f"{resource}:view")], db: DbSession, q: str | None = None, active: bool | None = None,
              limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)) -> dict:
        return masters.list_parties(db, _company(a), kind=kind, q=q, active=active, limit=limit, offset=offset)

    @router.post(f"/{plural}", status_code=201, name=f"create_{kind}")
    def _create(body: PartyIn, a: Annotated[Auth, W(f"{resource}:create")], db: DbSession) -> dict:
        if body.kind != kind:
            from app.core.errors import ValidationFailed
            raise ValidationFailed(fields={"kind": f"This page creates {kind}s."})
        return masters.create_party(db, actor=_actor(a), company=_company(a), data=body, meta=a.meta)

    @router.get(f"/{plural}/{{party_id}}", name=f"get_{kind}")
    def _get(party_id: uuid.UUID, a: Annotated[Auth, R(f"{resource}:view")], db: DbSession) -> dict:
        c = _company(a)
        return masters.party_detail(db, c, masters.get_party(db, c, party_id, kind=kind))

    @router.put(f"/{plural}/{{party_id}}", name=f"update_{kind}")
    def _update(party_id: uuid.UUID, body: PartyIn, a: Annotated[Auth, W(f"{resource}:edit")], db: DbSession) -> dict:
        masters.get_party(db, _company(a), party_id, kind=kind)
        return masters.update_party(db, actor=_actor(a), company=_company(a), party_id=party_id, data=body, is_active=None, meta=a.meta)

    @router.post(f"/{plural}/{{party_id}}/active", name=f"set_active_{kind}")
    def _active(party_id: uuid.UUID, body: ActiveIn, a: Annotated[Auth, W(f"{resource}:edit")], db: DbSession) -> dict:
        masters.get_party(db, _company(a), party_id, kind=kind)
        return masters.set_party_active(db, actor=_actor(a), company=_company(a), party_id=party_id, is_active=body.is_active, meta=a.meta)

    @router.delete(f"/{plural}/{{party_id}}", status_code=204, name=f"delete_{kind}")
    def _delete(party_id: uuid.UUID, a: Annotated[Auth, W(f"{resource}:edit")], db: DbSession) -> None:
        masters.get_party(db, _company(a), party_id, kind=kind)
        masters.delete_party(db, actor=_actor(a), company=_company(a), party_id=party_id, meta=a.meta)


_party_routes("customer", "customer", "customers")
_party_routes("supplier", "supplier", "suppliers")


# ----------------------------------------------------------------------------------------------- items
@router.get("/items")
def items_list(a: Annotated[Auth, R("product:view")], db: DbSession, q: str | None = None, kind: Literal["product", "service"] | None = None,
               active: bool | None = None, limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)) -> dict:
    return masters.list_items(db, _company(a), q=q, kind=kind, active=active, limit=limit, offset=offset)


@router.get("/items/by-barcode")
def item_by_barcode(a: Annotated[Auth, R("product:view")], db: DbSession, code: str = Query(min_length=1, max_length=64)) -> dict:
    return masters.item_by_barcode(db, _company(a), code)


@router.post("/items", status_code=201)
def item_create(body: ItemIn, a: Annotated[Auth, W("product:create")], db: DbSession) -> dict:
    return masters.create_item(db, actor=_actor(a), company=_company(a), data=body, meta=a.meta)


class ItemImportIn(BaseModel):
    csv: str = Field(max_length=3_000_000)
    dry_run: bool = True
    skip_existing: bool = False
    opening_date: date | None = None


@router.get("/items/import/sample.csv")
def items_import_sample(a: Annotated[Auth, R("product:view")]) -> Response:
    return Response(item_import.SAMPLE, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="eghai-items-sample.csv"'})


@router.post("/items/import")
def items_import(body: ItemImportIn, a: Annotated[Auth, W("product:create")], db: DbSession) -> dict:
    can_stock = perms.has_permission(a.permissions, "stock:create") and a.ent.features.get("feature.inventory", False)
    return item_import.import_items(db, actor=_actor(a), company=_company(a), text=body.csv, dry_run=body.dry_run,
                                    skip_existing=body.skip_existing, opening_date=body.opening_date, can_post_stock=can_stock, meta=a.meta)


@router.get("/items/{item_id}")
def item_get(item_id: uuid.UUID, a: Annotated[Auth, R("product:view")], db: DbSession) -> dict:
    return masters.item_dict(masters.get_item(db, _company(a), item_id))


@router.put("/items/{item_id}")
def item_update(item_id: uuid.UUID, body: ItemIn, a: Annotated[Auth, W("product:edit")], db: DbSession) -> dict:
    return masters.update_item(db, actor=_actor(a), company=_company(a), item_id=item_id, data=body, is_active=None, meta=a.meta)


@router.delete("/items/{item_id}", status_code=204)
def item_delete(item_id: uuid.UUID, a: Annotated[Auth, W("product:edit")], db: DbSession) -> None:
    masters.delete_item(db, actor=_actor(a), company=_company(a), item_id=item_id, meta=a.meta)


@router.post("/items/{item_id}/active")
def item_active(item_id: uuid.UUID, body: ActiveIn, a: Annotated[Auth, W("product:edit")], db: DbSession) -> dict:
    return masters.set_item_active(db, actor=_actor(a), company=_company(a), item_id=item_id, is_active=body.is_active, meta=a.meta)


# ----------------------------------------------------------------------------------------------- sales invoices / purchase bills
def _document_routes(direction: str, path: str, resource: str, feature: str, kind: str | None = None) -> None:
    D, K = direction, kind

    @router.get(f"/{path}", name=f"list_{path}")
    def _list(a: Annotated[Auth, R(f"{resource}:view", feature)], db: DbSession, status: Literal["draft", "posted", "cancelled"] | None = None,
              party_id: uuid.UUID | None = None, q: str | None = None, date_from: date | None = Query(None, alias="from"),
              date_to: date | None = Query(None, alias="to"), payment: Literal["unpaid", "partial", "paid", "overdue"] | None = None,
              original_id: uuid.UUID | None = None, limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)) -> dict:
        return invoices.list_documents(db, _company(a), D, kind=K, status=status, party_id=party_id, q=q, date_from=date_from, date_to=date_to,
                                       payment=payment, original_id=original_id, limit=limit, offset=offset)

    @router.post(f"/{path}/preview", name=f"preview_{path}")
    def _preview(body: InvoiceIn, a: Annotated[Auth, R(f"{resource}:view", feature)], db: DbSession) -> dict:
        return invoices.preview(db, _company(a), D, body, kind=K)

    @router.post(f"/{path}", status_code=201, name=f"create_{path}")
    def _create(body: InvoiceIn, a: Annotated[Auth, W(f"{resource}:create", feature)], db: DbSession) -> dict:
        return invoices.create(db, actor=_actor(a), company=_company(a), direction=D, data=body, meta=a.meta, kind=K)

    if K:
        @router.get(f"/{path}/creditable/{{original_id}}", name=f"creditable_{path}")
        def _creditable(original_id: uuid.UUID, a: Annotated[Auth, R(f"{resource}:view", feature)], db: DbSession) -> dict:
            return invoices.creditable(db, _company(a), D, original_id)

    @router.get(f"/{path}/{{invoice_id}}", name=f"get_{path}")
    def _get(invoice_id: uuid.UUID, a: Annotated[Auth, R(f"{resource}:view", feature)], db: DbSession) -> dict:
        c = _company(a)
        return invoices.detail(db, c, invoices.get(db, c, D, invoice_id, kind=K))

    @router.put(f"/{path}/{{invoice_id}}", name=f"update_{path}")
    def _update(invoice_id: uuid.UUID, body: InvoiceIn, a: Annotated[Auth, W(f"{resource}:edit", feature)], db: DbSession) -> dict:
        if body.post and not perms.has_permission(a.permissions, f"{resource}:create"):
            raise PermissionDenied(extra={"permission": f"{resource}:create"})
        return invoices.update_draft(db, actor=_actor(a), company=_company(a), direction=D, invoice_id=invoice_id, data=body, meta=a.meta, kind=K)

    @router.post(f"/{path}/{{invoice_id}}/post", name=f"post_{path}")
    def _post(invoice_id: uuid.UUID, a: Annotated[Auth, W(f"{resource}:create", feature)], db: DbSession) -> dict:
        c = _company(a)
        inv = invoices.post(db, actor=_actor(a), company=c, direction=D, invoice_id=invoice_id, meta=a.meta, kind=K)
        return invoices.detail(db, c, inv)

    @router.post(f"/{path}/{{invoice_id}}/cancel", name=f"cancel_{path}")
    def _cancel(invoice_id: uuid.UUID, body: ReasonIn, a: Annotated[Auth, W(f"{resource}:cancel", feature)], db: DbSession) -> dict:
        return invoices.cancel(db, actor=_actor(a), company=_company(a), direction=D, invoice_id=invoice_id, reason=body.reason, meta=a.meta, kind=K)

    @router.delete(f"/{path}/{{invoice_id}}", status_code=204, name=f"delete_{path}")
    def _delete(invoice_id: uuid.UUID, a: Annotated[Auth, W(f"{resource}:delete_draft", feature)], db: DbSession) -> None:
        invoices.delete_draft(db, actor=_actor(a), company=_company(a), direction=D, invoice_id=invoice_id, meta=a.meta, kind=K)


_document_routes("sale", "sales/invoices", "sales_invoice", "feature.sales")
_document_routes("purchase", "purchases/bills", "purchase_bill", "feature.purchase")
_document_routes("sale", "sales/credit-notes", "credit_note", "feature.sales", kind="credit_note")
_document_routes("purchase", "purchases/debit-notes", "debit_note", "feature.purchase", kind="debit_note")


# ----------------------------------------------------------------------------------------------- quotations
class QuotationStatusIn(BaseModel):
    status: Literal["open", "accepted", "declined"]


@router.get("/sales/quotations")
def quotation_list(a: Annotated[Auth, R("quotation:view", "feature.sales")], db: DbSession,
                   stage: Literal["open", "accepted", "declined", "converted", "expired"] | None = None, party_id: uuid.UUID | None = None,
                   q: str | None = None, date_from: date | None = Query(None, alias="from"), date_to: date | None = Query(None, alias="to"),
                   limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)) -> dict:
    return quotations.list_quotations(db, _company(a), stage=stage, party_id=party_id, q=q, date_from=date_from, date_to=date_to,
                                      limit=limit, offset=offset)


@router.post("/sales/quotations/preview")
def quotation_preview(body: InvoiceIn, a: Annotated[Auth, R("quotation:view", "feature.sales")], db: DbSession) -> dict:
    return quotations.preview(db, _company(a), body)


@router.post("/sales/quotations", status_code=201)
def quotation_create(body: InvoiceIn, a: Annotated[Auth, W("quotation:create", "feature.sales")], db: DbSession) -> dict:
    return quotations.create(db, actor=_actor(a), company=_company(a), data=body, meta=a.meta)


@router.get("/sales/quotations/{quotation_id}")
def quotation_get(quotation_id: uuid.UUID, a: Annotated[Auth, R("quotation:view", "feature.sales")], db: DbSession) -> dict:
    c = _company(a)
    return quotations.detail(db, c, quotations.get(db, c, quotation_id))


@router.put("/sales/quotations/{quotation_id}")
def quotation_update(quotation_id: uuid.UUID, body: InvoiceIn, a: Annotated[Auth, W("quotation:edit", "feature.sales")], db: DbSession) -> dict:
    return quotations.update(db, actor=_actor(a), company=_company(a), q_id=quotation_id, data=body, meta=a.meta)


@router.delete("/sales/quotations/{quotation_id}", status_code=204)
def quotation_delete(quotation_id: uuid.UUID, a: Annotated[Auth, W("quotation:edit", "feature.sales")], db: DbSession) -> None:
    quotations.delete_quotation(db, actor=_actor(a), company=_company(a), q_id=quotation_id, meta=a.meta)


@router.post("/sales/quotations/{quotation_id}/status")
def quotation_status(quotation_id: uuid.UUID, body: QuotationStatusIn, a: Annotated[Auth, W("quotation:edit", "feature.sales")], db: DbSession) -> dict:
    return quotations.set_status(db, actor=_actor(a), company=_company(a), q_id=quotation_id, status=body.status, meta=a.meta)


@router.post("/sales/quotations/{quotation_id}/convert", status_code=201)
def quotation_convert(quotation_id: uuid.UUID, a: Annotated[Auth, W("quotation:edit", "feature.sales")], db: DbSession) -> dict:
    if not perms.has_permission(a.permissions, "sales_invoice:create"):
        raise PermissionDenied(extra={"permission": "sales_invoice:create"})
    return quotations.convert(db, actor=_actor(a), company=_company(a), q_id=quotation_id, meta=a.meta)


# ----------------------------------------------------------------------------------------------- receipts / payments
def _settlement_routes(kind: str, path: str, resource: str, feature: str) -> None:
    codes = [kind]

    @router.get(f"/{path}", name=f"list_{path}")
    def _list(a: Annotated[Auth, R(f"{resource}:view", feature)], db: DbSession, party_id: uuid.UUID | None = None, status: Literal["posted", "cancelled"] | None = None,
              q: str | None = None, date_from: date | None = Query(None, alias="from"), date_to: date | None = Query(None, alias="to"),
              limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)) -> dict:
        return settlements.list_vouchers(db, _company(a), codes=codes, party_id=party_id, status=status, q=q, date_from=date_from,
                                         date_to=date_to, limit=limit, offset=offset)

    @router.post(f"/{path}", status_code=201, name=f"record_{kind}")
    def _record(body: SettlementIn, a: Annotated[Auth, W(f"{resource}:create", feature)], db: DbSession) -> dict:
        return settlements.record_settlement(db, actor=_actor(a), company=_company(a), kind=kind, data=body, meta=a.meta)

    @router.get(f"/{path}/{{voucher_id}}", name=f"get_{kind}")
    def _get(voucher_id: uuid.UUID, a: Annotated[Auth, R(f"{resource}:view", feature)], db: DbSession) -> dict:
        c = _company(a)
        v = posting.get_voucher(db, c, voucher_id)
        if v.voucher_code != kind:
            raise NotFound("Voucher not found.")
        return settlements.voucher_detail(db, c, v)

    @router.post(f"/{path}/{{voucher_id}}/cancel", name=f"cancel_{kind}")
    def _cancel(voucher_id: uuid.UUID, body: ReasonIn, a: Annotated[Auth, W(f"{resource}:cancel", feature)], db: DbSession) -> dict:
        c = _company(a)
        if posting.get_voucher(db, c, voucher_id).voucher_code != kind:
            raise NotFound("Voucher not found.")
        return settlements.cancel(db, actor=_actor(a), company=c, voucher_id=voucher_id, reason=body.reason, meta=a.meta)


_settlement_routes("receipt", "receipts", "receipt", "feature.sales")
_settlement_routes("payment", "payments", "payment", "feature.purchase")


# ----------------------------------------------------------------------------------------------- vouchers (day book, journal, contra, expense)
@router.get("/vouchers")
def vouchers_list(
    a: Annotated[Auth, R("voucher:view")], db: DbSession, type: str | None = None, party_id: uuid.UUID | None = None,
    status: Literal["posted", "cancelled"] | None = None, q: str | None = None, date_from: date | None = Query(None, alias="from"),
    date_to: date | None = Query(None, alias="to"), limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
) -> dict:
    codes = [t for t in (type or "").split(",") if t] or None
    return settlements.list_vouchers(db, _company(a), codes=codes, party_id=party_id, status=status, q=q, date_from=date_from,
                                     date_to=date_to, limit=limit, offset=offset)


@router.get("/vouchers/{voucher_id}")
def voucher_get(voucher_id: uuid.UUID, a: Annotated[Auth, R("voucher:view")], db: DbSession) -> dict:
    c = _company(a)
    return settlements.voucher_detail(db, c, posting.get_voucher(db, c, voucher_id))


@router.post("/vouchers/journal", status_code=201)
def journal_post(body: JournalIn, a: Annotated[Auth, W("voucher:create")], db: DbSession) -> dict:
    return settlements.post_journal(db, actor=_actor(a), company=_company(a), data=body, meta=a.meta)


@router.post("/vouchers/expense", status_code=201)
def expense_post(body: ExpenseIn, a: Annotated[Auth, W("expense:create")], db: DbSession) -> dict:
    return settlements.post_expense(db, actor=_actor(a), company=_company(a), data=body, meta=a.meta)


@router.post("/vouchers/{voucher_id}/cancel")
def voucher_cancel(voucher_id: uuid.UUID, body: ReasonIn, a: Annotated[Auth, W("voucher:view")], db: DbSession) -> dict:
    c = _company(a)
    v = posting.get_voucher(db, c, voucher_id)
    resource = {"receipt": "receipt", "payment": "payment", "expense": "expense"}.get(v.voucher_code, "voucher")
    if not perms.has_permission(a.permissions, f"{resource}:cancel"):
        raise PermissionDenied(extra={"permission": f"{resource}:cancel"})
    return settlements.cancel(db, actor=_actor(a), company=c, voucher_id=voucher_id, reason=body.reason, meta=a.meta)


# ----------------------------------------------------------------------------------------------- reports
FROM = Query(..., alias="from")
TO = Query(..., alias="to")


@router.get("/reports/trial-balance")
def r_trial_balance(a: Annotated[Auth, R("report_financial:view")], db: DbSession, date_from: date = FROM, date_to: date = TO) -> dict:
    return reports.trial_balance(db, _company(a), date_from, date_to)


@router.get("/reports/ledger-statement")
def r_ledger_statement(a: Annotated[Auth, R("report_financial:view")], db: DbSession, ledger_id: uuid.UUID, date_from: date = FROM, date_to: date = TO) -> dict:
    return reports.ledger_statement(db, _company(a), ledger_id, date_from, date_to)


@router.get("/reports/profit-loss")
def r_profit_loss(a: Annotated[Auth, R("report_financial:view")], db: DbSession, date_from: date = FROM, date_to: date = TO) -> dict:
    return reports.profit_and_loss(db, _company(a), date_from, date_to)


@router.get("/reports/balance-sheet")
def r_balance_sheet(a: Annotated[Auth, R("report_financial:view")], db: DbSession, as_of: date) -> dict:
    return reports.balance_sheet(db, _company(a), as_of)


@router.get("/reports/gst-summary")
def r_gst_summary(a: Annotated[Auth, R("gst_report:view", "feature.gst")], db: DbSession, date_from: date = FROM, date_to: date = TO) -> dict:
    return reports.gst_summary(db, _company(a), date_from, date_to)


@router.get("/reports/gstr-1")
def r_gstr1(a: Annotated[Auth, R("gst_report:view", "feature.gst")], db: DbSession, period: str | None = None, frequency: str | None = None,
            registration_id: uuid.UUID | None = None) -> dict:
    """GSTR-1 tables and the Offline Tool JSON, prepared from posted sales documents. Nothing is filed."""
    return gst_returns.gstr1(db, _company(a), registration_id=registration_id, period=period, frequency=frequency)


@router.get("/reports/gstr-3b")
def r_gstr3b(a: Annotated[Auth, R("gst_report:view", "feature.gst")], db: DbSession, period: str | None = None, frequency: str | None = None,
             registration_id: uuid.UUID | None = None) -> dict:
    """GSTR-3B figures (boxes 3.1, 3.2, 4 and 5) from the books, to compare with the portal. Nothing is filed."""
    return gst_returns.gstr3b(db, _company(a), registration_id=registration_id, period=period, frequency=frequency)


@router.get("/reports/receivables")
def r_receivables(a: Annotated[Auth, R("report_sales:view", "feature.sales")], db: DbSession, as_of: date | None = None) -> dict:
    return reports.ageing(db, _company(a), "sale", as_of)


@router.get("/reports/payables")
def r_payables(a: Annotated[Auth, R("report_purchase:view", "feature.purchase")], db: DbSession, as_of: date | None = None) -> dict:
    return reports.ageing(db, _company(a), "purchase", as_of)


@router.get("/reports/sales-register")
def r_sales_register(a: Annotated[Auth, R("report_sales:view", "feature.sales")], db: DbSession, date_from: date = FROM, date_to: date = TO) -> dict:
    return reports.register(db, _company(a), "sale", date_from, date_to)


@router.get("/reports/purchase-register")
def r_purchase_register(a: Annotated[Auth, R("report_purchase:view", "feature.purchase")], db: DbSession, date_from: date = FROM, date_to: date = TO) -> dict:
    return reports.register(db, _company(a), "purchase", date_from, date_to)


# ----------------------------------------------------------------------------------------------- data export
@router.get("/export/books")
def export_books(a: Annotated[Auth, Depends(tenant_ctx("voucher:export", allow_restricted=True))], db: DbSession) -> Response:
    """The whole set of books as a zip of CSV files. Stays available when the licence is read-only or expired."""
    data, filename = export_svc.build_zip(db, company=_company(a), actor=_actor(a), meta=a.meta)
    return Response(content=data, media_type="application/zip", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


# ----------------------------------------------------------------------------------------------- stock
INV = "feature.inventory"


@router.get("/stock/summary")
def stock_summary(a: Annotated[Auth, R("report_stock:view", INV)], db: DbSession, as_of: date | None = None,
                  q: Annotated[str | None, Query(max_length=100)] = None, only: Literal["low"] | None = None,
                  group_id: uuid.UUID | None = None) -> dict:
    return stock.summary(db, _company(a), as_of, q=q, only=only, group_id=group_id)


@router.get("/stock/groups")
def stock_groups(a: Annotated[Auth, R("product:view", INV)], db: DbSession) -> dict:
    return stock.list_groups(db, _company(a))


@router.post("/stock/groups", status_code=201)
def stock_group_create(body: StockGroupIn, a: Annotated[Auth, W("product:create", INV)], db: DbSession) -> dict:
    return stock.create_group(db, actor=_actor(a), company=_company(a), data=body, meta=a.meta)


@router.put("/stock/groups/{group_id}")
def stock_group_update(group_id: uuid.UUID, body: StockGroupIn, a: Annotated[Auth, W("product:edit", INV)], db: DbSession) -> dict:
    return stock.update_group(db, actor=_actor(a), company=_company(a), group_id=group_id, data=body, meta=a.meta)


@router.delete("/stock/groups/{group_id}", status_code=204)
def stock_group_delete(group_id: uuid.UUID, a: Annotated[Auth, W("product:edit", INV)], db: DbSession) -> None:
    stock.delete_group(db, actor=_actor(a), company=_company(a), group_id=group_id, meta=a.meta)


@router.get("/stock/items/{item_id}/ledger")
def stock_item_ledger(item_id: uuid.UUID, a: Annotated[Auth, R("report_stock:view", INV)], db: DbSession,
                      date_from: date | None = None, date_to: date | None = None) -> dict:
    c = _company(a)
    today = today_for(c)
    fy = reports.current_financial_year(db, c, today)
    df = date_from or (fy.starts_on if fy else today.replace(month=1, day=1))
    return stock.item_ledger(db, c, item_id, df, date_to or today)


@router.get("/stock/adjustments")
def stock_adjustments(a: Annotated[Auth, R("stock:view", INV)], db: DbSession, limit: Annotated[int, Query(ge=1, le=200)] = 50,
                      offset: Annotated[int, Query(ge=0)] = 0) -> dict:
    return stock.list_adjustments(db, _company(a), limit=limit, offset=offset)


@router.post("/stock/adjustments", status_code=201)
def stock_adjustment_create(body: StockAdjustmentIn, a: Annotated[Auth, W("stock:create", INV)], db: DbSession) -> dict:
    return stock.create_adjustment(db, actor=_actor(a), company=_company(a), data=body, meta=a.meta)


@router.get("/stock/adjustments/{adj_id}")
def stock_adjustment_get(adj_id: uuid.UUID, a: Annotated[Auth, R("stock:view", INV)], db: DbSession) -> dict:
    return stock.get_adjustment(db, _company(a), adj_id)


@router.post("/stock/adjustments/{adj_id}/cancel")
def stock_adjustment_cancel(adj_id: uuid.UUID, body: ReasonIn, a: Annotated[Auth, W("stock:cancel", INV)], db: DbSession) -> dict:
    return stock.cancel_adjustment(db, actor=_actor(a), company=_company(a), adj_id=adj_id, reason=body.reason, meta=a.meta)


# ----------------------------------------------------------------------------------------------- recycle bin
@router.get("/recycle-bin")
def recycle_bin_list(a: Annotated[Auth, R("recycle_bin:view")], db: DbSession, entity_type: str | None = Query(None, alias="type", max_length=30),
                     q: Annotated[str | None, Query(max_length=100)] = None) -> dict:
    out = recycle_bin.list_entries(db, tenant_id=a.tenant_id, company_id=_company(a).id, granted=a.permissions, features=a.ent.features,
                                   entity_type=entity_type, q=q)
    out["can_purge"] = perms.has_permission(a.permissions, "recycle_bin:manage")
    return out


@router.post("/recycle-bin/{entry_id}/restore")
def recycle_bin_restore(entry_id: uuid.UUID, a: Annotated[Auth, W("recycle_bin:view")], db: DbSession) -> dict:
    return recycle_bin.restore(db, actor=_actor(a), tenant_id=a.tenant_id, company_id=_company(a).id, entry_id=entry_id,
                               granted=a.permissions, features=a.ent.features, meta=a.meta)


@router.delete("/recycle-bin/{entry_id}", status_code=204)
def recycle_bin_purge(entry_id: uuid.UUID, a: Annotated[Auth, W("recycle_bin:manage")], db: DbSession) -> None:
    recycle_bin.purge(db, actor=_actor(a), tenant_id=a.tenant_id, company_id=_company(a).id, entry_id=entry_id, granted=a.permissions, meta=a.meta)


@router.post("/recycle-bin/empty")
def recycle_bin_empty(a: Annotated[Auth, W("recycle_bin:manage")], db: DbSession) -> dict:
    return {"removed": recycle_bin.empty(db, actor=_actor(a), tenant_id=a.tenant_id, company_id=_company(a).id, granted=a.permissions, meta=a.meta)}

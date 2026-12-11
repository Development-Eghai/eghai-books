"""Public REST API (v1) for other programs: online stores, POS apps, spreadsheets, automation tools.

Authentication is ONLY `Authorization: Bearer egb_...` (an API key created in Settings -> API keys). Cookies are never
read here, so CSRF does not apply. Each key belongs to one company of one business and acts for the user who created
it: on every request the key's access is that user's CURRENT permissions, cut down to the key's scope (read-only keys
can only call GET). The plan must include API access, the licence must allow it (writes are refused while read-only),
and each key is limited to RATE_PER_MINUTE requests a minute.

Every write accepts an optional `Idempotency-Key` header: repeating a request with the same key returns the first
answer instead of creating a second invoice. The handlers reuse the same services as the web app, so the API applies
exactly the same validation, GST maths, numbering and audit trail.

NOTE: no `from __future__ import annotations` (the route factories build Annotated dependencies from closures).
"""
import hashlib
import json
import uuid
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Annotated, Callable, Literal

from fastapi import APIRouter, Depends, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.openapi.utils import get_openapi
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import DbSession, Meta, _permissions_for
from app.core.db import set_context
from app.core.errors import Conflict, NotFound, PermissionDenied, Unauthenticated, ValidationFailed
from app.core.ratelimit import enforce, record
from app.domain import permissions as perms
from app.integrations import one
from app.models.identity import User
from app.models.tenancy import ApiIdempotency, ApiKey, Company, CompanyUser, Tenant, TenantMember
from app.schemas.books import InvoiceIn, ItemIn, PartyIn, ReasonIn, SettlementIn
from app.services import api_keys, gst_returns, invoices, licensing, masters, posting, settlements, stock
from app.services.common import Actor, RequestMeta, utcnow

RATE_PER_MINUTE = 120
FEATURE = "feature.api_access"

router = APIRouter(prefix="/public/v1", tags=["public API"])


@dataclass
class ApiAuth:
    key: ApiKey
    user: User
    tenant: Tenant
    company: Company
    permissions: frozenset[str]
    ent: licensing.Entitlements
    meta: RequestMeta

    @property
    def actor(self) -> Actor:
        return Actor("user", self.user.id, f"{self.user.email} (API key {self.key.prefix}…)")


def _api_auth(request: Request, db: DbSession, meta: Meta) -> ApiAuth:
    header = request.headers.get("authorization", "")
    if not header.lower().startswith("bearer "):
        raise Unauthenticated("Send your API key in the Authorization header: 'Authorization: Bearer egb_...'.", code="api_key_missing")
    key = api_keys.resolve(db, header[7:].strip())
    if key is None or key.revoked_at is not None or (key.expires_at is not None and key.expires_at <= utcnow()):
        raise Unauthenticated("This API key is not valid. It may be mistyped, expired or revoked.", code="api_key_invalid")
    set_context(db, user_id=key.created_by, tenant_id=key.tenant_id)
    member = db.execute(select(TenantMember).where(TenantMember.tenant_id == key.tenant_id, TenantMember.user_id == key.created_by)).scalar_one_or_none()
    user = db.get(User, key.created_by)
    if member is None or member.status != "active" or user is None or user.status != "active":
        raise Unauthenticated("The person who created this API key no longer has access to this business. Create a new key.",
                              code="api_key_owner_removed")
    company = db.get(Company, key.company_id)
    cu = db.execute(select(CompanyUser).where(CompanyUser.company_id == key.company_id, CompanyUser.user_id == user.id,
                                              CompanyUser.status == "active")).scalar_one_or_none()
    if company is None or not (cu is not None or member.is_owner or member.system_role == "administrator"):
        raise Unauthenticated("The person who created this API key no longer has access to this company.", code="api_key_owner_removed")
    ent = one.entitlements().get_entitlements(db, key.tenant_id)
    licensing.require_readable(ent)
    licensing.require_feature(ent, FEATURE)
    enforce(db, "api_request", limit=RATE_PER_MINUTE, window=timedelta(minutes=1), subject=str(key.id),
            message=f"Too many requests for this API key (the limit is {RATE_PER_MINUTE} a minute). Wait a little and try again.")
    record("api_request", subject=str(key.id), ip=meta.ip, success=True)
    api_keys.touch(db, key, meta.ip)
    return ApiAuth(key=key, user=user, tenant=db.get(Tenant, key.tenant_id), company=company,
                   permissions=_permissions_for(db, member), ent=ent, meta=meta)


def need(permission: str, *, feature: str | None = None):
    """Dependency: the key may do `permission` (GET-only for read keys), with the plan feature and a writable licence."""
    write = not permission.endswith(":view")

    def dep(a: Annotated[ApiAuth, Depends(_api_auth)]) -> ApiAuth:
        if write and a.key.scope != "read_write":
            raise PermissionDenied("This API key is read-only. Create a key with read and write access to make changes.", code="api_key_read_only")
        if not perms.has_permission(a.permissions, permission):
            raise PermissionDenied(f"The user who created this key is not allowed to do this ({permission}).", extra={"permission": permission})
        if write:
            licensing.require_writable(a.ent)
        if feature:
            licensing.require_feature(a.ent, feature)
        return a

    return Depends(dep)


def _idempotent(request: Request, a: ApiAuth, db, body: BaseModel | None, run: Callable[[], dict], status: int = 201) -> JSONResponse:
    """Run a write once per Idempotency-Key: a repeat with the same key and body gets the saved answer back."""
    idem = request.headers.get("idempotency-key")
    if idem is None:
        return JSONResponse(jsonable_encoder(run()), status_code=status)
    idem = idem.strip()
    if not 1 <= len(idem) <= 100 or not idem.isprintable():
        raise ValidationFailed(fields={"Idempotency-Key": "Use 1 to 100 printable characters, for example a UUID."})
    payload = json.dumps(body.model_dump(mode="json") if body is not None else None, sort_keys=True)
    h = hashlib.sha256(f"{request.method} {request.url.path}\n{payload}".encode()).hexdigest()
    db.execute(delete(ApiIdempotency).where(ApiIdempotency.api_key_id == a.key.id, ApiIdempotency.created_at < utcnow() - timedelta(hours=24)))
    saved = db.get(ApiIdempotency, (a.key.id, idem))
    if saved is not None:
        if saved.request_hash != h:
            raise Conflict("This Idempotency-Key was already used for a different request. Use a new key for each new request.",
                           code="idempotency_key_reused")
        return JSONResponse(saved.body, status_code=saved.status_code, headers={"Idempotent-Replayed": "true"})
    result = jsonable_encoder(run())
    try:
        with db.begin_nested():
            db.add(ApiIdempotency(api_key_id=a.key.id, idem_key=idem, tenant_id=a.key.tenant_id, request_hash=h, status_code=status, body=result))
    except IntegrityError:
        raise Conflict("A request with this Idempotency-Key is being processed. Retry in a moment to get its result.",
                       code="idempotency_in_progress") from None
    return JSONResponse(result, status_code=status)


Page = Annotated[int, Query(ge=1, le=200, description="How many records to return (1-200).")]
Offset = Annotated[int, Query(ge=0, description="How many records to skip, for paging.")]


# ----------------------------------------------------------------------------------------------- about the key
@router.get("/me", summary="Check your key", description="The business, company and access of the API key you are using.")
def me(a: Annotated[ApiAuth, Depends(_api_auth)]) -> dict:
    c = a.company
    return {
        "business": {"name": a.tenant.name, "client_code": a.tenant.client_code},
        "company": {"id": str(c.id), "name": c.name, "state_code": c.state_code, "gst_registered": c.gst_registered},
        "key": {"name": a.key.name, "prefix": a.key.prefix, "scope": a.key.scope},
        "acting_as": a.user.email,
        "rate_limit_per_minute": RATE_PER_MINUTE,
    }


@router.get("/units", summary="List units of measure")
def units(a: Annotated[ApiAuth, need("product:view")], db: DbSession) -> dict:
    return {"items": masters.list_units(db, a.company)}


@router.get("/ledgers", summary="List ledgers (accounts)",
            description="Use cash_bank_only=true to get the cash and bank accounts that receipts and payments are recorded in.")
def ledgers(a: Annotated[ApiAuth, need("ledger:view")], db: DbSession, q: str | None = None, cash_bank_only: bool = False,
            limit: Page = 50, offset: Offset = 0) -> dict:
    return masters.list_ledgers(db, a.company, q=q, cash_bank_only=cash_bank_only, include_parties=False, limit=limit, offset=offset)


# ----------------------------------------------------------------------------------------------- products & services
@router.get("/items", summary="List products and services")
def items(a: Annotated[ApiAuth, need("product:view")], db: DbSession, q: str | None = Query(None, description="Name, SKU, HSN or exact barcode."),
          kind: Literal["product", "service"] | None = None, active: bool | None = None, limit: Page = 50, offset: Offset = 0) -> dict:
    return masters.list_items(db, a.company, q=q, kind=kind, active=active, limit=limit, offset=offset)


@router.get("/items/by-barcode", summary="Find a product by barcode")
def item_by_barcode(a: Annotated[ApiAuth, need("product:view")], db: DbSession, code: str = Query(min_length=1, max_length=64)) -> dict:
    return masters.item_by_barcode(db, a.company, code)


@router.get("/items/{item_id}", summary="Get one product or service")
def item_get(item_id: uuid.UUID, a: Annotated[ApiAuth, need("product:view")], db: DbSession) -> dict:
    return masters.item_dict(masters.get_item(db, a.company, item_id))


@router.post("/items", status_code=201, summary="Create a product or service")
def item_create(request: Request, body: ItemIn, a: Annotated[ApiAuth, need("product:create")], db: DbSession) -> JSONResponse:
    return _idempotent(request, a, db, body, lambda: masters.create_item(db, actor=a.actor, company=a.company, data=body, meta=a.meta))


@router.put("/items/{item_id}", summary="Update a product or service", description="Send the full item; fields you leave out go back to their defaults.")
def item_update(item_id: uuid.UUID, body: ItemIn, a: Annotated[ApiAuth, need("product:edit")], db: DbSession) -> dict:
    return masters.update_item(db, actor=a.actor, company=a.company, item_id=item_id, data=body, is_active=None, meta=a.meta)


@router.get("/stock", summary="Stock on hand", description="Quantity, average cost and value of every product on a date (default today).")
def stock_summary(a: Annotated[ApiAuth, need("stock:view", feature="feature.inventory")], db: DbSession,
                  as_of: date | None = Query(None, description="YYYY-MM-DD"), q: str | None = None) -> dict:
    return stock.summary(db, a.company, as_of, q=q)


# ----------------------------------------------------------------------------------------------- customers & suppliers
def _party_routes(kind: str, plural: str) -> None:
    @router.get(f"/{plural}", summary=f"List {plural}", name=f"api_list_{plural}")
    def _list(a: Annotated[ApiAuth, need(f"{kind}:view")], db: DbSession, q: str | None = Query(None, description="Name, GSTIN, phone or email."),
              active: bool | None = None, limit: Page = 50, offset: Offset = 0) -> dict:
        return masters.list_parties(db, a.company, kind=kind, q=q, active=active, limit=limit, offset=offset)

    @router.get(f"/{plural}/{{party_id}}", summary=f"Get one {kind}", name=f"api_get_{kind}")
    def _get(party_id: uuid.UUID, a: Annotated[ApiAuth, need(f"{kind}:view")], db: DbSession) -> dict:
        return masters.party_detail(db, a.company, masters.get_party(db, a.company, party_id, kind=kind))

    @router.post(f"/{plural}", status_code=201, summary=f"Create a {kind}", name=f"api_create_{kind}")
    def _create(request: Request, body: PartyIn, a: Annotated[ApiAuth, need(f"{kind}:create")], db: DbSession) -> JSONResponse:
        if body.kind != kind:
            raise ValidationFailed(fields={"kind": f"Send \"kind\": \"{kind}\" to create a {kind}."})
        return _idempotent(request, a, db, body, lambda: masters.create_party(db, actor=a.actor, company=a.company, data=body, meta=a.meta))

    @router.put(f"/{plural}/{{party_id}}", summary=f"Update a {kind}", name=f"api_update_{kind}")
    def _update(party_id: uuid.UUID, body: PartyIn, a: Annotated[ApiAuth, need(f"{kind}:edit")], db: DbSession) -> dict:
        masters.get_party(db, a.company, party_id, kind=kind)
        return masters.update_party(db, actor=a.actor, company=a.company, party_id=party_id, data=body, is_active=None, meta=a.meta)


_party_routes("customer", "customers")
_party_routes("supplier", "suppliers")


# ----------------------------------------------------------------------------------------------- invoices & bills
def _document_routes(direction: str, path: str, resource: str, feature: str, noun: str) -> None:
    @router.get(f"/{path}", summary=f"List {noun}s", name=f"api_list_{path}")
    def _list(a: Annotated[ApiAuth, need(f"{resource}:view", feature=feature)], db: DbSession,
              status: Literal["draft", "posted", "cancelled"] | None = None, party_id: uuid.UUID | None = None, q: str | None = None,
              date_from: date | None = Query(None, alias="from", description="YYYY-MM-DD"), date_to: date | None = Query(None, alias="to", description="YYYY-MM-DD"),
              payment: Literal["unpaid", "partial", "paid", "overdue"] | None = None, limit: Page = 50, offset: Offset = 0) -> dict:
        return invoices.list_documents(db, a.company, direction, status=status, party_id=party_id, q=q, date_from=date_from, date_to=date_to,
                                       payment=payment, limit=limit, offset=offset)

    @router.get(f"/{path}/{{doc_id}}", summary=f"Get one {noun} with its lines, GST and payments", name=f"api_get_{path}")
    def _get(doc_id: uuid.UUID, a: Annotated[ApiAuth, need(f"{resource}:view", feature=feature)], db: DbSession) -> dict:
        return invoices.detail(db, a.company, invoices.get(db, a.company, direction, doc_id))

    @router.post(f"/{path}", status_code=201, summary=f"Create a {noun}", name=f"api_create_{path}",
                 description=f"Creates a draft {noun}. Send \"post\": true to post it at once (it gets its number and is recorded in the books).")
    def _create(request: Request, body: InvoiceIn, a: Annotated[ApiAuth, need(f"{resource}:create", feature=feature)], db: DbSession) -> JSONResponse:
        return _idempotent(request, a, db, body,
                           lambda: invoices.create(db, actor=a.actor, company=a.company, direction=direction, data=body, meta=a.meta))

    @router.post(f"/{path}/{{doc_id}}/post", summary=f"Post a draft {noun}", name=f"api_post_{path}")
    def _post(request: Request, doc_id: uuid.UUID, a: Annotated[ApiAuth, need(f"{resource}:create", feature=feature)], db: DbSession) -> JSONResponse:
        def run() -> dict:
            inv = invoices.post(db, actor=a.actor, company=a.company, direction=direction, invoice_id=doc_id, meta=a.meta)
            return invoices.detail(db, a.company, inv)
        return _idempotent(request, a, db, None, run, status=200)

    @router.post(f"/{path}/{{doc_id}}/cancel", summary=f"Cancel a posted {noun}", name=f"api_cancel_{path}")
    def _cancel(doc_id: uuid.UUID, body: ReasonIn, a: Annotated[ApiAuth, need(f"{resource}:cancel", feature=feature)], db: DbSession) -> dict:
        return invoices.cancel(db, actor=a.actor, company=a.company, direction=direction, invoice_id=doc_id, reason=body.reason, meta=a.meta)


_document_routes("sale", "sales-invoices", "sales_invoice", "feature.sales", "sales invoice")
_document_routes("purchase", "purchase-bills", "purchase_bill", "feature.purchase", "purchase bill")


# ----------------------------------------------------------------------------------------------- receipts & payments
def _settlement_routes(kind: str, plural: str, feature: str, noun: str) -> None:
    @router.get(f"/{plural}", summary=f"List {noun}s", name=f"api_list_{plural}")
    def _list(a: Annotated[ApiAuth, need(f"{kind}:view", feature=feature)], db: DbSession, party_id: uuid.UUID | None = None,
              status: Literal["posted", "cancelled"] | None = None, date_from: date | None = Query(None, alias="from"),
              date_to: date | None = Query(None, alias="to"), limit: Page = 50, offset: Offset = 0) -> dict:
        return settlements.list_vouchers(db, a.company, codes=[kind], party_id=party_id, status=status, q=None, date_from=date_from,
                                         date_to=date_to, limit=limit, offset=offset)

    @router.get(f"/{plural}/{{voucher_id}}", summary=f"Get one {noun}", name=f"api_get_{kind}")
    def _get(voucher_id: uuid.UUID, a: Annotated[ApiAuth, need(f"{kind}:view", feature=feature)], db: DbSession) -> dict:
        v = posting.get_voucher(db, a.company, voucher_id)
        if v.voucher_code != kind:
            raise NotFound(f"{noun.capitalize()} not found.")
        return settlements.voucher_detail(db, a.company, v)

    @router.post(f"/{plural}", status_code=201, summary=f"Record a {noun}", name=f"api_record_{kind}",
                 description="Allocate the amount to one or more posted documents of the same party, or leave allocations empty to keep it on account.")
    def _record(request: Request, body: SettlementIn, a: Annotated[ApiAuth, need(f"{kind}:create", feature=feature)], db: DbSession) -> JSONResponse:
        return _idempotent(request, a, db, body,
                           lambda: settlements.record_settlement(db, actor=a.actor, company=a.company, kind=kind, data=body, meta=a.meta))


_settlement_routes("receipt", "receipts", "feature.sales", "receipt (money received from a customer)")
_settlement_routes("payment", "payments", "feature.purchase", "payment (money paid to a supplier)")


# ----------------------------------------------------------------------------------------------- GST returns (prepared, never filed)
_GST_PERIOD = Query(None, pattern=r"^\d{4}-\d{2}$", description="YYYY-MM. For a quarterly return, the quarter's last month. "
                                                                  "Default: the last finished month (or quarter).")
_GST_FREQ = Query(None, description="monthly or quarterly. Default: the filing frequency saved for the GSTIN.")
_GST_REG = Query(None, description="Which GSTIN, when the company has more than one. Default: the default registration.")


@router.get("/gst/gstr-1", summary="GSTR-1 prepared from your books",
            description="Tables of the GSTR-1 for a month or quarter, built from posted sales invoices and credit notes, plus `file`: "
                        "the JSON in the GST Returns Offline Tool format and `issues` to fix first. eGhai Books does not file returns: "
                        "check the figures and upload the file on the GST portal yourself.")
def gst_r1(a: Annotated[ApiAuth, need("gst_report:view", feature="feature.gst")], db: DbSession, period: str | None = _GST_PERIOD,
           frequency: Literal["monthly", "quarterly"] | None = _GST_FREQ, registration_id: uuid.UUID | None = _GST_REG) -> dict:
    return gst_returns.gstr1(db, a.company, registration_id=registration_id, period=period, frequency=frequency)


@router.get("/gst/gstr-3b", summary="GSTR-3B figures from your books",
            description="The figure for each GSTR-3B box (3.1, 3.2, 4 and 5) from your books, to compare with what the GST portal "
                        "fills in. Boxes the books cannot work out are marked untracked. Nothing is filed.")
def gst_r3b(a: Annotated[ApiAuth, need("gst_report:view", feature="feature.gst")], db: DbSession, period: str | None = _GST_PERIOD,
            frequency: Literal["monthly", "quarterly"] | None = _GST_FREQ, registration_id: uuid.UUID | None = _GST_REG) -> dict:
    return gst_returns.gstr3b(db, a.company, registration_id=registration_id, period=period, frequency=frequency)


# ----------------------------------------------------------------------------------------------- the API's own description
_SPEC: dict | None = None


@router.get("/openapi.json", include_in_schema=False)
def openapi() -> dict:
    """Machine-readable description of this API (OpenAPI 3), for Postman, Insomnia or code generators. No key needed."""
    global _SPEC
    if _SPEC is None:
        spec = get_openapi(title="eGhai Books public API", version="1.0",
                           description="Read and write your eGhai Books data from other programs. Guide: /developers on the eGhai Books website.",
                           routes=[r for r in router.routes if getattr(r, "include_in_schema", True)])
        spec.setdefault("components", {})["securitySchemes"] = {"apiKey": {"type": "http", "scheme": "bearer", "description": "egb_... key from Settings → API keys"}}
        spec["security"] = [{"apiKey": []}]
        spec["servers"] = [{"url": "/api"}]
        _SPEC = spec
    return _SPEC


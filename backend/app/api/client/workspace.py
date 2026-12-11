"""Client application: workspace context, dashboard, business profile, GST registrations, subscription, audit trail."""
from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func, select

from app.api.deps import DbSession, TenantAuth, request_meta, require_verified_user, tenant_ctx, ClientAuth
from app.core.errors import Conflict, NotFound, ValidationFailed
from app.domain import gst
from app.models.identity import UserSession
from app.models.ops import AuditLog
from app.models.subscriptions import License, Plan, Subscription
from app.models.tenancy import Branch, Company, GstRegistration, LegalEntity
from app.schemas.onboarding import BusinessStep, GstRegistrationInput, GstStep
from app.services import audit, company_logo, dashboard as dash, licensing, workspace
from app.services.common import Actor

router = APIRouter(prefix="/app", tags=["client"])


def _actor(a: TenantAuth) -> Actor:
    return Actor("user", a.user.id, a.user.email)


# ----------------------------------------------------------------------------------------------- context / switcher
@router.get("/context")
def context(auth: Annotated[ClientAuth, Depends(require_verified_user)], db: DbSession) -> dict:
    return workspace.workspace_summary(db, auth.user, auth.session) or {"active": None, "tenants": []}


class SwitchIn(BaseModel):
    tenant_id: uuid.UUID | None = None
    company_id: uuid.UUID | None = None
    branch_id: uuid.UUID | None = None


@router.post("/switch")
def switch(body: SwitchIn, auth: Annotated[ClientAuth, Depends(require_verified_user)], db: DbSession) -> dict:
    workspace.switch(db, auth.user, auth.session, tenant_id=body.tenant_id, company_id=body.company_id, branch_id=body.branch_id)
    return workspace.workspace_summary(db, auth.user, auth.session) or {}


# ----------------------------------------------------------------------------------------------- dashboard
@router.get("/dashboard")
def dashboard(auth: Annotated[TenantAuth, Depends(tenant_ctx("dashboard:view"))], db: DbSession) -> dict:
    return dash.dashboard(db, tenant=auth.tenant, company=auth.company, ent=auth.ent, permissions=auth.permissions)


@router.get("/setup-checklist")
def checklist(auth: Annotated[TenantAuth, Depends(tenant_ctx("dashboard:view"))], db: DbSession) -> dict:
    return {"items": dash.setup_checklist(db, auth.company)}


# ----------------------------------------------------------------------------------------------- business profile
def _company_payload(db, company: Company) -> dict:
    ent = db.get(LegalEntity, company.legal_entity_id)
    return {
        "id": str(company.id), "name": company.name, "legal_name": ent.legal_name if ent else None,
        "trade_name": ent.trade_name if ent else None, "business_type": ent.constitution if ent else None,
        "pan": ent.pan if ent else None, "industry": company.industry, "description": company.description,
        "country": company.country, "state_code": company.state_code,
        "state_name": gst.STATES.get(company.state_code or "", ("", ""))[0], "district": company.district, "city": company.city,
        "address_line1": company.address_line1, "address_line2": company.address_line2, "pin_code": company.pin_code,
        "business_email": company.email, "business_phone": company.phone, "website": company.website,
        "fy_start_month": company.fy_start_month, "base_currency": company.base_currency, "language": company.language,
        "timezone": company.timezone, "gst_registered": company.gst_registered,
    }


def _need_company(auth: TenantAuth) -> Company:
    if auth.company is None:
        raise NotFound("No company selected.")
    return auth.company


class LogoIn(BaseModel):
    data: str = Field(max_length=420_000)    # base64 or a data: URL of the image (300 KB of bytes at most)


@router.get("/company/logo")
def company_logo_get(auth: Annotated[TenantAuth, Depends(tenant_ctx("dashboard:view"))], db: DbSession) -> Response:
    row = company_logo.get(db, _need_company(auth))
    if row is None:
        raise NotFound("This business has no logo.")
    # the URL carries ?v=<version>, so the browser may keep it; private: never stored by shared caches
    return Response(row.data, media_type=row.mime, headers={"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})


@router.put("/company/logo")
def company_logo_put(body: LogoIn, auth: Annotated[TenantAuth, Depends(tenant_ctx("company:edit", write=True))], db: DbSession) -> dict:
    return company_logo.put(db, actor=_actor(auth), company=_need_company(auth), data_b64=body.data, meta=auth.meta)


@router.delete("/company/logo", status_code=204)
def company_logo_delete(auth: Annotated[TenantAuth, Depends(tenant_ctx("company:edit", write=True))], db: DbSession) -> None:
    company_logo.remove(db, actor=_actor(auth), company=_need_company(auth), meta=auth.meta)


@router.get("/company")
def get_company(auth: Annotated[TenantAuth, Depends(tenant_ctx("company:view"))], db: DbSession) -> dict:
    return _company_payload(db, _need_company(auth))


@router.patch("/company")
def patch_company(
    patch: Annotated[dict[str, Any], Body()], auth: Annotated[TenantAuth, Depends(tenant_ctx("company:edit", write=True))],
    db: DbSession,
) -> dict:
    company = _need_company(auth)
    before = _company_payload(db, company)
    immutable = {"fy_start_month", "base_currency", "country"}
    bad = {k: "This cannot be changed after your workspace is created." for k in immutable if k in patch and patch[k] != before[k]}
    if bad:
        raise ValidationFailed(fields=bad)
    allowed = set(BusinessStep.model_fields) - immutable
    merged = {**before, **{k: v for k, v in patch.items() if k in allowed}}
    merged["business_name"] = patch.get("business_name", before["name"])
    try:
        step = BusinessStep.model_validate(merged)
    except ValidationError as exc:
        from app.services.onboarding import _field_errors
        raise ValidationFailed(fields=_field_errors(exc)) from exc
    ent = db.get(LegalEntity, company.legal_entity_id)
    company.name, company.industry, company.description = step.business_name, step.industry, step.description
    company.address_line1, company.address_line2, company.city = step.address_line1, step.address_line2, step.city
    company.district, company.state_code, company.pin_code = step.district, step.state_code, step.pin_code
    company.email, company.phone, company.website = step.business_email, step.business_phone, step.website
    company.language, company.timezone = step.language, step.timezone
    ent.legal_name, ent.trade_name, ent.constitution, ent.pan = step.legal_name, step.trade_name, step.business_type, step.pan
    db.flush()
    after = _company_payload(db, company)
    changed = {k: {"from": before[k], "to": after[k]} for k in after if before.get(k) != after[k]}
    if changed:
        audit.append(db, actor=_actor(auth), action="company.updated", tenant_id=auth.tenant_id, entity_type="company",
                     entity_id=company.id, meta=auth.meta, summary={"changes": changed})
    return after


# ----------------------------------------------------------------------------------------------- GST registrations
def _gst_dict(r: GstRegistration) -> dict:
    return {
        "id": str(r.id), "gstin": r.gstin, "state_code": r.state_code, "state_name": gst.STATES.get(r.state_code, ("", ""))[0],
        "registration_type": r.registration_type, "registration_type_label": gst.REGISTRATION_TYPES.get(r.registration_type),
        "legal_name": r.legal_name, "trade_name": r.trade_name,
        "effective_from": r.effective_from.isoformat() if r.effective_from else None,
        "filing_frequency": r.filing_frequency, "is_composition": r.is_composition, "is_default": r.is_default,
        "status": r.status, "checksum_valid": r.checksum_valid,
        "verification": "format_and_checksum_only",  # never 'verified with GSTN'
    }


@router.get("/gst-registrations")
def list_gst(auth: Annotated[TenantAuth, Depends(tenant_ctx("gst_settings:view"))], db: DbSession) -> dict:
    company = _need_company(auth)
    rows = db.execute(select(GstRegistration).where(GstRegistration.company_id == company.id)
                      .order_by(GstRegistration.is_default.desc(), GstRegistration.created_at)).scalars().all()
    return {"items": [_gst_dict(r) for r in rows], "gst_registered": company.gst_registered,
            "notice": "GSTINs are checked for format and check digit only; they are not verified against the GST portal."}


@router.post("/gst-registrations", status_code=201)
def create_gst(
    body: GstRegistrationInput, auth: Annotated[TenantAuth, Depends(tenant_ctx("gst_settings:create", write=True))], db: DbSession,
) -> dict:
    company = _need_company(auth)
    try:
        checked = GstStep(registered=True, registrations=[body]).registrations[0]
    except ValidationError as exc:
        from app.services.onboarding import _field_errors
        raise ValidationFailed(fields=_field_errors(exc)) from exc
    if db.execute(select(GstRegistration.id).where(GstRegistration.tenant_id == auth.tenant_id, GstRegistration.gstin == checked.gstin)).first():
        raise Conflict("This GSTIN is already added.", fields={"gstin": "This GSTIN is already added."})
    has_any = db.execute(select(func.count()).select_from(GstRegistration).where(GstRegistration.company_id == company.id)).scalar_one()
    reg = GstRegistration(
        tenant_id=auth.tenant_id, legal_entity_id=company.legal_entity_id, company_id=company.id, gstin=checked.gstin,
        state_code=checked.state_code or company.state_code, registration_type=checked.registration_type,
        legal_name=checked.legal_name, trade_name=checked.trade_name, effective_from=checked.effective_from,
        filing_frequency=checked.filing_frequency, is_composition=gst.is_composition(checked.registration_type),
        is_default=has_any == 0,
        checksum_valid=checked.registration_type not in gst.RELAXED_TYPES,
    )
    db.add(reg)
    company.gst_registered = True
    db.flush()
    audit.append(db, actor=_actor(auth), action="gst.registration_added", tenant_id=auth.tenant_id, entity_type="gst_registration",
                 entity_id=reg.id, meta=auth.meta, summary={"gstin": reg.gstin, "type": reg.registration_type, "state": reg.state_code})
    return _gst_dict(reg)


class GstPatch(BaseModel):
    filing_frequency: str | None = None
    effective_from: str | None = None
    status: str | None = None
    is_default: bool | None = None


@router.patch("/gst-registrations/{reg_id}")
def patch_gst(
    reg_id: uuid.UUID, body: GstPatch, auth: Annotated[TenantAuth, Depends(tenant_ctx("gst_settings:edit", write=True))], db: DbSession,
) -> dict:
    reg = db.get(GstRegistration, reg_id)
    if reg is None or reg.tenant_id != auth.tenant_id:  # RLS already hides other tenants; keep an explicit check too
        raise NotFound("GST registration not found.")
    before = _gst_dict(reg)
    if body.filing_frequency is not None:
        if body.filing_frequency not in gst.FILING_FREQUENCIES:
            raise ValidationFailed(fields={"filing_frequency": "Choose monthly or quarterly."})
        reg.filing_frequency = body.filing_frequency
    if body.effective_from is not None:
        from datetime import date
        try:
            d = date.fromisoformat(body.effective_from)
        except ValueError as exc:
            raise ValidationFailed(fields={"effective_from": "Enter a valid date."}) from exc
        if d > date.today():
            raise ValidationFailed(fields={"effective_from": "The effective date cannot be in the future."})
        reg.effective_from = d
    if body.status is not None:
        if body.status not in ("active", "cancelled"):
            raise ValidationFailed(fields={"status": "Invalid status."})
        reg.status = body.status
    if body.is_default:
        for other in db.execute(select(GstRegistration).where(GstRegistration.company_id == reg.company_id, GstRegistration.id != reg.id)).scalars():
            other.is_default = False
        reg.is_default = True
    db.flush()
    after = _gst_dict(reg)
    audit.append(db, actor=_actor(auth), action="gst.registration_updated", tenant_id=auth.tenant_id, entity_type="gst_registration",
                 entity_id=reg.id, meta=auth.meta, summary={"before": before, "after": after})
    return after


# ----------------------------------------------------------------------------------------------- subscription (always reachable)
@router.get("/subscription")
def subscription(auth: Annotated[TenantAuth, Depends(tenant_ctx("subscription:view", allow_restricted=True))], db: DbSession) -> dict:
    ent, tid = auth.ent, auth.tenant_id
    plan = db.get(Plan, ent.plan_id) if ent.plan_id else None
    history = db.execute(select(Subscription, Plan).join(Plan, Plan.id == Subscription.plan_id)
                         .where(Subscription.tenant_id == tid).order_by(Subscription.created_at.desc())).all()
    sub = licensing.current_subscription(db, tid)
    return {
        "entitlements": ent.to_dict(),
        "usage": licensing.usage(db, tid),
        "plan": {"code": plan.code, "name": plan.name, "monthly_price": f"{plan.monthly_price:.2f}" if plan.monthly_price is not None else None,
                 "annual_price": f"{plan.annual_price:.2f}" if plan.annual_price is not None else None,
                 "currency": plan.currency} if plan else None,
        "subscription": ({"status": sub.status, "billing_interval": sub.billing_interval, "source": sub.source, "approval_status": sub.approval_status,
                          "payment_status": sub.payment_status, "starts_at": sub.starts_at.isoformat(),
                          "expires_at": sub.expires_at.isoformat() if sub.expires_at else None,
                          "renewal_at": sub.renewal_at.isoformat() if sub.renewal_at else None, "grace_days": sub.grace_days,
                          "auto_renew": sub.auto_renew, "note": sub.note if sub.source != "admin_grant" else None} if sub else None),
        "history": [{"plan": p.name, "status": s.status, "source": s.source, "starts_at": s.starts_at.isoformat(),
                     "expires_at": s.expires_at.isoformat() if s.expires_at else None, "is_current": s.is_current} for s, p in history],
        "payments_available": False,  # Razorpay checkout arrives in Phase 2
    }


# ----------------------------------------------------------------------------------------------- tenant audit trail
@router.get("/audit-logs")
def audit_logs(
    auth: Annotated[TenantAuth, Depends(tenant_ctx("audit:view"))], db: DbSession,
    page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100), action: str | None = None,
) -> dict:
    q = select(AuditLog).where(AuditLog.chain_key == str(auth.tenant_id))
    if action:
        q = q.where(AuditLog.action.like(action.replace("%", "") + "%"))
    total = db.execute(select(func.count()).select_from(q.subquery())).scalar_one()
    rows = db.execute(q.order_by(AuditLog.id.desc()).offset((page - 1) * page_size).limit(page_size)).scalars().all()
    return {
        "items": [{"id": r.id, "at": r.created_at.isoformat(), "actor": r.actor_label, "actor_type": r.actor_type, "action": r.action,
                   "entity_type": r.entity_type, "entity_id": r.entity_id, "summary": r.summary} for r in rows],
        "total": total, "page": page, "page_size": page_size,
    }

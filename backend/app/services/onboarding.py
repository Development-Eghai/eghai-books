"""Resumable onboarding wizard and ATOMIC workspace provisioning.

Steps are validated and saved one at a time (`OnboardingDraft`). `provision_workspace` then creates everything in a
single database transaction: either the complete workspace exists afterwards or nothing does. The outcome is tracked on
the draft so a user can always resume or retry, and no half-built tenant can be left behind.
"""
from __future__ import annotations

import logging
import uuid
from contextlib import contextmanager
from datetime import datetime
from zoneinfo import ZoneInfo

from pydantic import ValidationError
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_context, session_scope, set_context
from app.core.errors import AppError, Conflict, NotFound, ValidationFailed
from app.domain import defaults, gst
from app.models.accounting import AccountGroup, FinancialYear, Ledger, StockGroup, Unit, VoucherType
from app.models.identity import User, UserSession
from app.models.ops import OnboardingDraft
from app.models.subscriptions import Plan
from app.models.tenancy import (
    Branch, Company, CompanySetting, CompanyUser, GstRegistration, LegalEntity, Tenant, TenantMember,
)
from app.schemas.onboarding import STEP_MODELS, STEP_ORDER, BusinessStep, GstStep, PlanStep, PreferencesStep
from app.services import audit, licensing, subscriptions
from app.services.common import Actor, RequestMeta, utcnow
from app.services.email import queue_email

log = logging.getLogger("eghai.onboarding")


# ----------------------------------------------------------------------------------------------- draft state
def get_draft(db: Session, user: User) -> OnboardingDraft:
    draft = db.execute(select(OnboardingDraft).where(OnboardingDraft.user_id == user.id)).scalar_one_or_none()
    if draft is None:  # defensive: every registered user has one
        draft = OnboardingDraft(user_id=user.id)
        db.add(draft)
        db.flush()
    return draft


def state(db: Session, user: User) -> dict:
    d = get_draft(db, user)
    saved = d.step_data or {}
    completed = [s for s in STEP_ORDER if s in saved]
    nxt = next((s for s in STEP_ORDER if s not in saved), None)
    return {
        "status": d.status,
        "email_verified": user.email_verified_at is not None,
        "current_step": nxt or "review",
        "completed_steps": completed,
        "steps": {s: saved.get(s) for s in STEP_ORDER},
        "ready_to_complete": nxt is None and d.status != "completed",
        "tenant_id": str(d.tenant_id) if d.tenant_id else None,
        "last_error": d.last_error,
    }


def _field_errors(exc: ValidationError) -> dict[str, str]:
    out: dict[str, str] = {}
    for e in exc.errors():
        loc = ".".join(str(p) for p in e.get("loc", ()))
        msg = str(e.get("msg", "Invalid value"))
        if msg.startswith("Value error, "):
            msg = msg[len("Value error, "):]
        out[loc or "_"] = msg
    return out


def save_step(db: Session, user: User, step: str, payload: dict) -> dict:
    if user.email_verified_at is None:
        raise Conflict("Please verify your email before continuing.", code="email_not_verified")
    if step not in STEP_MODELS:
        raise NotFound("Unknown onboarding step.")
    draft = get_draft(db, user)
    if draft.status == "completed":
        raise Conflict("Your workspace is already created.", code="already_completed")
    try:
        model = STEP_MODELS[step].model_validate(payload)
    except ValidationError as exc:
        raise ValidationFailed(fields=_field_errors(exc)) from exc
    if isinstance(model, PlanStep):
        _load_selectable_plan(db, model.plan_id)  # must exist and be offered
    data = dict(draft.step_data or {})
    data[step] = model.model_dump(mode="json")
    draft.step_data = data
    draft.status = "in_progress"
    draft.last_error = None
    db.flush()
    return state(db, user)


def _load_selectable_plan(db: Session, plan_id: uuid.UUID) -> Plan:
    plan = db.get(Plan, plan_id)
    if plan is None or plan.status != "active" or plan.product_code != "books" or plan.code == subscriptions.CUSTOM_PLAN_CODE:
        raise ValidationFailed(fields={"plan_id": "This plan is not available. Please choose another."})
    return plan


# ----------------------------------------------------------------------------------------------- provisioning
@contextmanager
def _platform_scope(db: Session, user_id: uuid.UUID, tenant_id: uuid.UUID):
    """Provisioning is a trusted internal operation: platform scope + the new tenant's context, restored afterwards."""
    saved = get_context(db)
    set_context(db, user_id=user_id, tenant_id=tenant_id, platform=True)
    try:
        yield
    finally:
        set_context(db, user_id=saved.user_id, tenant_id=saved.tenant_id, platform=saved.platform)


def provision_workspace(db: Session, user: User, session: UserSession, meta: RequestMeta) -> dict:
    if user.email_verified_at is None:
        raise Conflict("Please verify your email before creating your workspace.", code="email_not_verified")
    # Lock the draft row: a double-click or two tabs cannot provision twice.
    draft = db.execute(select(OnboardingDraft).where(OnboardingDraft.user_id == user.id).with_for_update()).scalar_one()
    if draft.status == "completed" and draft.tenant_id:
        return _summary(db, draft.tenant_id, user)

    saved = draft.step_data or {}
    missing = [s for s in STEP_ORDER if s not in saved]
    if missing:
        raise ValidationFailed("Please complete all steps first.", code="onboarding_incomplete",
                               fields={s: "This step is not completed yet." for s in missing})
    try:
        business = BusinessStep.model_validate(saved["business"])
        gst_step = GstStep.model_validate(saved["gst"])
        prefs = PreferencesStep.model_validate(saved["preferences"])
        plan_step = PlanStep.model_validate(saved["plan"])
    except ValidationError as exc:  # stored data no longer valid (e.g. rules tightened) - ask the user to re-save
        raise ValidationFailed("Some saved details need to be corrected.", code="onboarding_invalid", fields=_field_errors(exc)) from exc
    plan = _load_selectable_plan(db, plan_step.plan_id)

    tenant_id = uuid.uuid4()
    draft.status = "provisioning"
    db.flush()
    try:
        # SAVEPOINT (inner) so a failure rolls back every partial row first; only then is the scope restored (outer).
        with _platform_scope(db, user.id, tenant_id), db.begin_nested():
            tenant, company = _build(db, user, tenant_id, business, gst_step, prefs, plan, plan_step, meta)
            draft.status, draft.tenant_id, draft.completed_at, draft.last_error = "completed", tenant_id, utcnow(), None
            session.active_tenant_id, session.active_company_id = tenant_id, company.id
            db.flush()
    except AppError:
        raise
    except Exception:
        log.exception("workspace_provisioning_failed", extra={"user_id": str(user.id)})
        # Release this request's row lock on the draft BEFORE the independent write below, otherwise the two
        # transactions would wait on each other forever (self-deadlock).
        db.rollback()
        with session_scope(user_id=user.id) as s:  # recorded independently so it survives the request rollback
            s.execute(update(OnboardingDraft).where(OnboardingDraft.user_id == user.id)
                      .values(status="failed", last_error="provisioning_failed"))
        raise AppError(
            "We couldn't finish creating your workspace. Your details are saved - please try again in a moment.",
            code="provisioning_failed", status_code=500,
        )
    set_context(db, user_id=user.id, tenant_id=tenant_id)
    return _summary(db, tenant_id, user)


def _build(
    db: Session, user: User, tenant_id: uuid.UUID, b: BusinessStep, g: GstStep, prefs: PreferencesStep, plan: Plan,
    plan_step: PlanStep, meta: RequestMeta,
) -> tuple[Tenant, Company]:
    actor = Actor("user", user.id, user.email)
    tenant = Tenant(
        id=tenant_id, name=b.business_name, status="pending_setup", setup_status="provisioning",
        owner_user_id=user.id, industry=b.industry, country=b.country,
    )
    db.add(tenant)
    db.flush()

    pan = b.pan or next((gst.validate_gstin(r.gstin).pan for r in g.registrations if r.gstin and gst.validate_gstin(r.gstin).pan), None)
    entity = LegalEntity(tenant_id=tenant_id, legal_name=b.legal_name, trade_name=b.trade_name, constitution=b.business_type, pan=pan)
    db.add(entity)
    db.flush()

    company = Company(
        tenant_id=tenant_id, legal_entity_id=entity.id, name=b.business_name, industry=b.industry,
        description=b.description, address_line1=b.address_line1, address_line2=b.address_line2, city=b.city,
        district=b.district, state_code=b.state_code, pin_code=b.pin_code, country=b.country, email=b.business_email,
        phone=b.business_phone, website=b.website, base_currency=b.base_currency, fy_start_month=b.fy_start_month,
        language=b.language, timezone=b.timezone, gst_registered=g.registered, is_primary=True,
    )
    db.add(company)
    db.flush()

    head_office = Branch(
        tenant_id=tenant_id, company_id=company.id, name="Head Office", code="HO", address_line1=b.address_line1,
        address_line2=b.address_line2, city=b.city, state_code=b.state_code, pin_code=b.pin_code, is_head_office=True,
    )
    db.add(head_office)
    db.flush()

    for i, r in enumerate(g.registrations):
        reg = GstRegistration(
            tenant_id=tenant_id, legal_entity_id=entity.id, company_id=company.id, gstin=r.gstin,
            state_code=r.state_code or b.state_code, registration_type=r.registration_type,
            legal_name=r.legal_name or b.legal_name, trade_name=r.trade_name or b.trade_name,
            effective_from=r.effective_from, filing_frequency=r.filing_frequency,
            is_composition=gst.is_composition(r.registration_type), is_default=i == 0,
            checksum_valid=gst.validate_registration_gstin(r.gstin or "", r.registration_type).valid
            and r.registration_type not in gst.RELAXED_TYPES,
        )
        db.add(reg)
        db.flush()
        if i == 0:
            head_office.gst_registration_id = reg.id

    db.add(CompanySetting(
        company_id=company.id, tenant_id=tenant_id,
        preferences={**prefs.model_dump(mode="json"), "negative_stock_allowed": False, "costing_method": "weighted_average",
                     "billing_interval_selected": plan_step.billing_interval},
    ))
    db.add(TenantMember(tenant_id=tenant_id, user_id=user.id, system_role="owner", is_owner=True, status="active"))
    db.add(CompanyUser(tenant_id=tenant_id, company_id=company.id, user_id=user.id, all_branches=True))
    db.flush()

    start, end, label = defaults.financial_year_for(datetime.now(ZoneInfo(b.timezone)).date(), b.fy_start_month)
    db.add(FinancialYear(tenant_id=tenant_id, company_id=company.id, label=label, starts_on=start, ends_on=end))
    _seed_masters(db, tenant_id, company.id)

    # ------------------------------------------------------------------ subscription + licence
    note = None
    if plan.kind in ("paid", "enterprise"):
        note = (f"Self-serve signup selected '{plan.name}' ({plan_step.billing_interval}). Trial started with this plan's "
                f"entitlements; payment is arranged directly with eGhai.")
    if plan.kind == "free":
        subscriptions.start_free_plan(db, tenant=tenant, plan=plan, actor=actor, meta=meta)
    else:
        subscriptions.start_trial(db, tenant=tenant, plan=plan, actor=actor, billing_interval="none", note=note, meta=meta)

    tenant.status, tenant.setup_status = "active", "ready"
    db.flush()
    audit.append(db, actor=actor, action="workspace.provisioned", tenant_id=tenant_id, entity_type="tenant",
                 entity_id=tenant_id, meta=meta,
                 summary={"company_id": str(company.id), "plan": plan.code, "gst_registered": g.registered,
                          "registrations": len(g.registrations)})
    sub = licensing.current_subscription(db, tenant_id)
    queue_email(db, to=user.email, template_key="welcome_trial", tenant_id=tenant_id, variables={
        "name": user.full_name.split()[0], "company": tenant.name, "plan": plan.name,
        "validity": ("pending approval" if tenant.approval_status == "pending"
                     else subscriptions.validity_text(sub.expires_at if sub else None, "trial")),
        "link": settings.app_base_url + "/app",
    })
    return tenant, company


def _seed_masters(db: Session, tenant_id: uuid.UUID, company_id: uuid.UUID) -> None:
    ids: dict[str, uuid.UUID] = {}
    for i, (name, parent, nature, gp) in enumerate(defaults.ACCOUNT_GROUPS):
        g = AccountGroup(
            tenant_id=tenant_id, company_id=company_id, parent_id=ids.get(parent) if parent else None, name=name,
            nature=nature, affects_gross_profit=gp, is_system=True, sort_order=i,
        )
        db.add(g)
        db.flush()
        ids[name] = g.id
    for led in defaults.LEDGERS:
        db.add(Ledger(tenant_id=tenant_id, company_id=company_id, group_id=ids[led.group], name=led.name,
                      system_key=led.system_key, is_system=True))
    for vt in defaults.VOUCHER_TYPES:
        db.add(VoucherType(
            tenant_id=tenant_id, company_id=company_id, code=vt.code, name=vt.name, prefix=vt.prefix,
            affects_inventory=vt.affects_inventory, affects_accounts=vt.affects_accounts,
        ))
    for symbol, name, uqc, decimals in defaults.UNITS:
        db.add(Unit(tenant_id=tenant_id, company_id=company_id, symbol=symbol, name=name, uqc=uqc, decimals=decimals))
    db.add(StockGroup(tenant_id=tenant_id, company_id=company_id, name="Primary", is_system=True))
    db.flush()


def _summary(db: Session, tenant_id: uuid.UUID, user: User) -> dict:
    set_context(db, user_id=user.id, tenant_id=tenant_id)
    tenant = db.get(Tenant, tenant_id)
    company = db.execute(select(Company).where(Company.tenant_id == tenant_id, Company.is_primary.is_(True))).scalar_one()
    return {"tenant_id": str(tenant_id), "client_code": tenant.client_code, "company_id": str(company.id),
            "company_name": company.name, "setup_status": tenant.setup_status}

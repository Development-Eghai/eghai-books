"""Admin: plans, licences, platform settings, audit trail and admin staff."""
from __future__ import annotations

import re
import uuid
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Annotated, Any, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, or_, select

from app.api.admin.auth import admin_dict
from app.api.deps import AdminAuth, DbSession, admin_ctx
from app.api.public import plan_dict
from app.core.errors import Conflict, NotFound, ValidationFailed
from app.domain import enums, features
from app.domain.permissions import ADMIN_ROLES
from app.models.identity import AdminUser
from app.models.ops import AuditLog
from app.models.subscriptions import License, Plan, PlanFeature, Subscription
from app.models.tenancy import Tenant
from app.services import admin_clients as clients_svc
from app.services import audit, settings as sysconf, subscriptions
from app.services.common import Actor
from app.services.email import deliver_pending

router = APIRouter(prefix="/admin", tags=["admin-catalog"])


def _actor(a: AdminAuth) -> Actor:
    return Actor("admin", a.admin.id, a.admin.email)


# ----------------------------------------------------------------------------------------------- plans
class PlanIn(BaseModel):
    code: str | None = Field(default=None, max_length=40)
    name: str = Field(min_length=2, max_length=100)
    tagline: str | None = Field(default=None, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    kind: str = "paid"
    monthly_price: str | None = None
    annual_price: str | None = None
    currency: str = "INR"
    trial_days: int | None = Field(default=None, ge=0, le=365)
    gst_treatment: str = "exclusive"
    gst_rate_percent: str = "18"
    max_users: int | None = Field(default=None, ge=1)
    max_companies: int | None = Field(default=None, ge=1)
    max_branches: int | None = Field(default=None, ge=1)
    storage_mb: int | None = Field(default=None, ge=1)
    display_order: int = 100
    status: str = "draft"
    is_featured: bool = False
    features: list[str] = Field(default_factory=list)


def _dec(value: str | None, field: str, *, maximum: Decimal = Decimal("10000000")) -> Decimal | None:
    if value in (None, ""):
        return None
    try:
        d = Decimal(str(value))
    except InvalidOperation as exc:
        raise ValidationFailed(fields={field: "Enter a valid amount."}) from exc
    if d < 0 or d > maximum or d.as_tuple().exponent < -2:
        raise ValidationFailed(fields={field: "Enter an amount of 0 or more with at most 2 decimals."})
    return d


def _apply_plan(plan: Plan, body: PlanIn) -> None:
    if body.kind not in enums.PLAN_KINDS:
        raise ValidationFailed(fields={"kind": "Choose a valid plan type."})
    if body.status not in enums.PLAN_STATUSES:
        raise ValidationFailed(fields={"status": "Choose a valid status."})
    if body.gst_treatment not in enums.GST_TREATMENTS:
        raise ValidationFailed(fields={"gst_treatment": "Choose a valid GST treatment."})
    plan.name, plan.tagline, plan.description, plan.kind = body.name.strip(), body.tagline, body.description, body.kind
    plan.monthly_price, plan.annual_price = _dec(body.monthly_price, "monthly_price"), _dec(body.annual_price, "annual_price")
    plan.currency, plan.trial_days, plan.gst_treatment = body.currency.upper()[:3], body.trial_days, body.gst_treatment
    plan.gst_rate_percent = _dec(body.gst_rate_percent, "gst_rate_percent", maximum=Decimal("100")) or Decimal("0")
    plan.max_users, plan.max_companies, plan.max_branches, plan.storage_mb = body.max_users, body.max_companies, body.max_branches, body.storage_mb
    plan.display_order, plan.status, plan.is_featured = body.display_order, body.status, body.is_featured


def _set_features(db, plan: Plan, keys: list[str]) -> None:
    bad = [k for k in keys if k not in features.FEATURE_KEYS]
    if bad:
        raise ValidationFailed(fields={"features": f"Unknown feature: {bad[0]}"})
    db.execute(delete(PlanFeature).where(PlanFeature.plan_id == plan.id))
    for k in sorted(set(keys) | features.BASELINE_FEATURES):
        db.add(PlanFeature(plan_id=plan.id, feature_key=k, enabled=True))


def _admin_plan_dict(db, p: Plan) -> dict:
    rows = db.execute(select(PlanFeature).where(PlanFeature.plan_id == p.id)).scalars().all()
    subs = db.execute(select(func.count()).select_from(Subscription).where(Subscription.plan_id == p.id, Subscription.is_current.is_(True))).scalar_one()
    return {**plan_dict(p, rows), "subscribers": subs, "feature_keys": sorted(f.feature_key for f in rows if f.enabled)}


@router.get("/plans")
def list_plans(auth: Annotated[AdminAuth, Depends(admin_ctx("plans.read"))], db: DbSession) -> dict:
    plans = db.execute(select(Plan).order_by(Plan.display_order, Plan.name)).scalars().all()
    return {"plans": [_admin_plan_dict(db, p) for p in plans],
            "catalogue": {"features": [{"key": f.key, "label": f.label, "group": f.group} for f in features.BUILT_FEATURES],
                          "limits": features.LIMITS}}


@router.post("/plans", status_code=201)
def create_plan(body: PlanIn, auth: Annotated[AdminAuth, Depends(admin_ctx("plans.manage"))], db: DbSession) -> dict:
    code = (body.code or re.sub(r"[^a-z0-9]+", "-", body.name.lower()).strip("-"))[:40]
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{1,39}", code):
        raise ValidationFailed(fields={"code": "Use lowercase letters, numbers, - or _."})
    if db.execute(select(Plan.id).where(Plan.code == code)).first():
        raise Conflict("A plan with this code already exists.", fields={"code": "Already exists."})
    plan = Plan(code=code, name=body.name)
    _apply_plan(plan, body)
    db.add(plan)
    db.flush()
    _set_features(db, plan, body.features)
    audit.append(db, actor=_actor(auth), action="plan.created", entity_type="plan", entity_id=plan.id, meta=auth.meta,
                 summary={"code": code, "name": plan.name, "status": plan.status})
    return _admin_plan_dict(db, plan)


@router.patch("/plans/{plan_id}")
def update_plan(plan_id: uuid.UUID, body: PlanIn, auth: Annotated[AdminAuth, Depends(admin_ctx("plans.manage"))], db: DbSession) -> dict:
    plan = db.get(Plan, plan_id)
    if plan is None:
        raise NotFound("Plan not found.")
    before = _admin_plan_dict(db, plan)
    _apply_plan(plan, body)
    _set_features(db, plan, body.features)
    db.flush()
    after = _admin_plan_dict(db, plan)
    audit.append(db, actor=_actor(auth), action="plan.updated", entity_type="plan", entity_id=plan.id, meta=auth.meta,
                 summary={"before": before, "after": after, "note": "Existing licences keep their entitlements; changes apply to new subscriptions."})
    return after


class ReorderIn(BaseModel):
    ids: list[uuid.UUID]


@router.post("/plans/reorder")
def reorder_plans(body: ReorderIn, auth: Annotated[AdminAuth, Depends(admin_ctx("plans.manage"))], db: DbSession) -> dict:
    for i, pid in enumerate(body.ids):
        plan = db.get(Plan, pid)
        if plan is None:
            raise NotFound("Plan not found.")
        plan.display_order = (i + 1) * 10
    audit.append(db, actor=_actor(auth), action="plan.reordered", entity_type="plan", meta=auth.meta, summary={"order": [str(i) for i in body.ids]})
    return {"reordered": len(body.ids)}


# ----------------------------------------------------------------------------------------------- licences
@router.get("/licenses")
def list_licenses(
    auth: Annotated[AdminAuth, Depends(admin_ctx("licenses.read"))], db: DbSession, q: str | None = Query(None, max_length=60),
    type: str | None = None, status: str | None = None, tenant_id: uuid.UUID | None = None,
    page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100),
) -> dict:
    query = select(License, Tenant, Plan).join(Tenant, Tenant.id == License.tenant_id).outerjoin(Plan, Plan.id == License.plan_id)
    if q:
        like = "%" + q.replace("%", "").replace("_", "") + "%"
        query = query.where(or_(License.license_key.ilike(like), Tenant.name.ilike(like), Tenant.client_code.ilike(like)))
    if type:
        query = query.where(License.type == type)
    if status:
        query = query.where(License.status == status)
    if tenant_id:
        query = query.where(License.tenant_id == tenant_id)
    total = db.execute(select(func.count()).select_from(query.subquery())).scalar_one()
    rows = db.execute(query.order_by(License.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    iso = lambda d: d.isoformat() if d else None
    return {"items": [{"id": str(l.id), "license_key": l.license_key, "tenant_id": str(t.id), "client_code": t.client_code, "client": t.name,
                       "plan": p.name if p else None, "type": l.type, "status": l.status, "starts_at": iso(l.starts_at),
                       "expires_at": iso(l.expires_at), "is_lifetime": l.expires_at is None, "reason": l.reason} for l, t, p in rows],
            "total": total, "page": page, "page_size": page_size}


class IssueLicenseIn(BaseModel):
    tenant_id: uuid.UUID
    type: str
    plan_id: uuid.UUID
    duration: str
    reason: str = Field(max_length=2000)
    reference: str | None = Field(default=None, max_length=200)
    custom_days: int | None = Field(default=None, ge=1, le=36500)
    expires_on: date | None = None
    billing_interval: Literal["none", "monthly", "annual", "lifetime"] = "none"
    custom_entitlements: dict[str, Any] | None = None


@router.post("/licenses", status_code=201)
def issue_license(body: IssueLicenseIn, auth: Annotated[AdminAuth, Depends(admin_ctx("licenses.manage"))], db: DbSession) -> dict:
    sub, lic = subscriptions.issue_manual_license(
        db, admin=auth.admin, tenant_id=body.tenant_id, license_type=body.type, plan_id=body.plan_id, duration=body.duration,
        reason=body.reason, reference=body.reference, custom_days=body.custom_days, expires_on=body.expires_on,
        billing_interval=body.billing_interval, custom_entitlements=body.custom_entitlements, meta=auth.meta)
    return {"license_key": lic.license_key, "license_id": str(lic.id), "subscription_id": str(sub.id), "type": lic.type,
            "expires_at": lic.expires_at.isoformat() if lic.expires_at else None}


class LicenseActionIn(BaseModel):
    action: str  # suspend | reactivate | revoke
    reason: str = Field(max_length=2000)


@router.post("/licenses/{license_id}/action")
def license_action(license_id: uuid.UUID, body: LicenseActionIn, auth: Annotated[AdminAuth, Depends(admin_ctx("licenses.manage"))], db: DbSession) -> dict:
    lic = db.get(License, license_id)
    if lic is None:
        raise NotFound("Licence not found.")
    sub = db.get(Subscription, lic.subscription_id)
    if not sub.is_current:
        raise Conflict("Only the client's current licence can be changed.")
    mapped = {"suspend": "suspend", "reactivate": "reactivate", "revoke": "terminate"}.get(body.action)
    if mapped is None:
        raise ValidationFailed(fields={"action": "Use suspend, reactivate or revoke."})
    _sub, _lic = subscriptions.set_status(db, admin=auth.admin, tenant_id=lic.tenant_id, action=mapped, reason=body.reason, meta=auth.meta)
    return {"license_key": _lic.license_key, "status": _lic.status, "subscription_status": _sub.status}


# ----------------------------------------------------------------------------------------------- audit trail
@router.get("/audit-logs")
def audit_logs(
    auth: Annotated[AdminAuth, Depends(admin_ctx("audit.read"))], db: DbSession, tenant_id: uuid.UUID | None = None,
    scope: str | None = None, action: str | None = Query(None, max_length=60), actor: str | None = Query(None, max_length=100),
    page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200),
) -> dict:
    q = select(AuditLog)
    if tenant_id:
        q = q.where(AuditLog.chain_key == str(tenant_id))
    elif scope == "platform":
        q = q.where(AuditLog.chain_key == audit.PLATFORM)
    if action:
        q = q.where(AuditLog.action.like(action.replace("%", "") + "%"))
    if actor:
        q = q.where(AuditLog.actor_label.ilike("%" + actor.replace("%", "") + "%"))
    total = db.execute(select(func.count()).select_from(q.subquery())).scalar_one()
    rows = db.execute(q.order_by(AuditLog.id.desc()).offset((page - 1) * page_size).limit(page_size)).scalars().all()
    return {"items": [{"id": r.id, "at": r.created_at.isoformat(), "chain": r.chain_key, "tenant_id": str(r.tenant_id) if r.tenant_id else None,
                       "actor": r.actor_label, "actor_type": r.actor_type, "action": r.action, "entity_type": r.entity_type,
                       "entity_id": r.entity_id, "ip": r.ip, "summary": r.summary, "hash": r.hash[:12]} for r in rows],
            "total": total, "page": page, "page_size": page_size}


@router.get("/audit-logs/verify")
def verify_audit(auth: Annotated[AdminAuth, Depends(admin_ctx("audit.read"))], db: DbSession, chain: str | None = None) -> dict:
    keys = [chain] if chain else audit.list_chain_keys(db)
    reports = [audit.verify_chain(db, k) for k in keys]
    return {"ok": all(r.ok for r in reports), "chains": len(reports), "records": sum(r.records for r in reports),
            "failures": [{"chain": r.chain_key, "first_bad_id": r.first_bad_id, "reason": r.reason} for r in reports if not r.ok]}


# ----------------------------------------------------------------------------------------------- platform settings
class SettingsIn(BaseModel):
    values: dict[str, Any]


@router.get("/settings")
def get_settings(auth: Annotated[AdminAuth, Depends(admin_ctx("settings.manage"))], db: DbSession) -> dict:
    return {"settings": sysconf.all_settings(db)}


@router.put("/settings")
def put_settings(body: SettingsIn, auth: Annotated[AdminAuth, Depends(admin_ctx("settings.manage"))], db: DbSession) -> dict:
    before = sysconf.all_settings(db)
    for k, v in body.values.items():
        try:
            if k in ("default_trial_days", "default_grace_days", "retention_days_after_closure") and (not isinstance(v, int) or isinstance(v, bool) or v < 0 or v > 3650):
                raise ValueError("Enter a whole number of days.")
            if k == "require_account_approval" and not isinstance(v, bool):
                raise ValueError("Use true or false.")
            sysconf.set_value(db, k, v, auth.admin.id)
        except ValueError as exc:
            raise ValidationFailed(fields={k: str(exc)}) from exc
    after = sysconf.all_settings(db)
    audit.append(db, actor=_actor(auth), action="settings.updated", entity_type="system_settings", meta=auth.meta,
                 summary={"changed": {k: {"from": before.get(k), "to": after.get(k)} for k in body.values}})
    return {"settings": after}


# ----------------------------------------------------------------------------------------------- admin staff
class AdminCreateIn(BaseModel):
    email: str = Field(max_length=320)
    full_name: str = Field(min_length=2, max_length=200)
    role: str


class AdminPatchIn(BaseModel):
    role: str | None = None
    status: str | None = None


@router.get("/admin-users")
def list_admins(auth: Annotated[AdminAuth, Depends(admin_ctx("admins.manage"))], db: DbSession) -> dict:
    rows = db.execute(select(AdminUser).order_by(AdminUser.created_at)).scalars().all()
    return {"items": [admin_dict(a) | {"status": a.status} for a in rows], "roles": {k: v["label"] for k, v in ADMIN_ROLES.items()}}


@router.post("/admin-users", status_code=201)
def create_admin(body: AdminCreateIn, auth: Annotated[AdminAuth, Depends(admin_ctx("admins.manage"))], db: DbSession, bg: BackgroundTasks) -> dict:
    a = clients_svc.create_admin_with_invite(db, creator=auth.admin, email=body.email, full_name=body.full_name, role=body.role, meta=auth.meta)
    bg.add_task(deliver_pending)
    return admin_dict(a)


@router.patch("/admin-users/{admin_id}")
def patch_admin(admin_id: uuid.UUID, body: AdminPatchIn, auth: Annotated[AdminAuth, Depends(admin_ctx("admins.manage"))], db: DbSession) -> dict:
    a = clients_svc.update_admin(db, actor=auth.admin, target_id=admin_id, role=body.role, status=body.status, meta=auth.meta)
    return admin_dict(a) | {"status": a.status}

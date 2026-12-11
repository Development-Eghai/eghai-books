"""Public (unauthenticated) endpoints: plans for the pricing page, reference data, GSTIN check, contact form, health."""
from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from zoneinfo import available_timezones

from fastapi import APIRouter
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select, text

from app.api.deps import DbSession, Meta
from app.core import ratelimit
from app.core.db import check_database_role
from app.core.errors import AppError
from app.domain import features, gst
from app.models.ops import ContactMessage
from app.models.subscriptions import Plan, PlanFeature
from app.schemas.onboarding import CURRENCIES, LANGUAGES

router = APIRouter(tags=["public"])

COMMON_TIMEZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York", "UTC"]


def money(v: Decimal | None) -> str | None:
    """Money is always a string in JSON (never a float)."""
    return None if v is None else f"{v:.2f}"


def plan_dict(plan: Plan, feature_rows: list[PlanFeature]) -> dict:
    enabled = {f.feature_key for f in feature_rows if f.enabled}
    labels = {f.key: f for f in features.BUILT_FEATURES}
    return {
        "id": str(plan.id), "code": plan.code, "name": plan.name, "tagline": plan.tagline, "description": plan.description,
        "kind": plan.kind, "monthly_price": money(plan.monthly_price), "annual_price": money(plan.annual_price),
        "currency": plan.currency, "trial_days": plan.trial_days, "gst_treatment": plan.gst_treatment,
        "gst_rate_percent": f"{plan.gst_rate_percent:.2f}",
        "limits": {"users": plan.max_users, "companies": plan.max_companies, "branches": plan.max_branches,
                   "storage_mb": plan.storage_mb},  # null = unlimited
        "features": [{"key": k, "label": labels[k].label, "group": labels[k].group} for k in labels
                     if k in enabled or k in features.BASELINE_FEATURES],
        "display_order": plan.display_order, "is_featured": plan.is_featured, "status": plan.status,
    }


@router.get("/public/plans")
def public_plans(db: DbSession) -> dict:
    plans = db.execute(select(Plan).where(Plan.status == "active", Plan.code != "custom").order_by(Plan.display_order, Plan.name)).scalars().all()
    feats = db.execute(select(PlanFeature).where(PlanFeature.plan_id.in_([p.id for p in plans]))).scalars().all() if plans else []
    by_plan: dict = {}
    for f in feats:
        by_plan.setdefault(f.plan_id, []).append(f)
    return {"plans": [plan_dict(p, by_plan.get(p.id, [])) for p in plans]}


@router.get("/public/reference")
def reference() -> dict:
    return {
        "states": [{"code": c, "name": n, "short_code": s} for c, (n, s) in gst.STATES.items()],
        "constitutions": gst.CONSTITUTIONS,
        "industries": gst.INDUSTRIES,
        "registration_types": [{"value": k, "label": v} for k, v in gst.REGISTRATION_TYPES.items()],
        "filing_frequencies": [{"value": k, "label": v} for k, v in gst.FILING_FREQUENCIES.items()],
        "currencies": list(CURRENCIES),
        "languages": [{"value": "en", "label": "English"}, {"value": "ta", "label": "தமிழ் (Tamil)"},
                      {"value": "hi", "label": "हिन्दी (Hindi)"}, {"value": "te", "label": "తెలుగు (Telugu)"},
                      {"value": "kn", "label": "ಕನ್ನಡ (Kannada)"}, {"value": "ml", "label": "മലയാളം (Malayalam)"},
                      {"value": "mr", "label": "मराठी (Marathi)"}, {"value": "bn", "label": "বাংলা (Bengali)"},
                      {"value": "gu", "label": "ગુજરાતી (Gujarati)"}],
        "timezones": COMMON_TIMEZONES,
        "all_timezones_count": len(available_timezones()),
        "months": ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
                   "November", "December"],
        "countries": [{"code": "IN", "name": "India"}],
    }


class GstinCheck(BaseModel):
    gstin: str = Field(max_length=40)
    registration_type: str = "regular"


@router.post("/public/gstin/check")
def gstin_check(body: GstinCheck, meta: Meta, db: DbSession) -> dict:
    ratelimit.enforce(db, "gstin_check", limit=60, window=timedelta(minutes=10), ip=meta.ip)
    ratelimit.record("gstin_check", ip=meta.ip)
    res = gst.validate_registration_gstin(body.gstin, body.registration_type)
    out = res.as_dict()
    out["notice"] = ("This checks the GSTIN format, state code and check digit only. It does not confirm that the "
                     "registration is active on the GST portal.")
    return out


class ContactIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    email: EmailStr
    phone: str | None = Field(default=None, max_length=32)
    topic: str | None = Field(default=None, max_length=60)
    message: str = Field(min_length=10, max_length=4000)
    website: str | None = Field(default=None, max_length=200)  # honeypot: real users leave this empty


@router.post("/public/contact", status_code=202)
def contact(body: ContactIn, meta: Meta, db: DbSession) -> dict:
    if body.website:  # bots fill hidden fields; pretend success
        return {"received": True}
    ratelimit.enforce(db, "contact", limit=5, window=timedelta(hours=1), ip=meta.ip)
    ratelimit.record("contact", ip=meta.ip)
    db.add(ContactMessage(name=body.name.strip(), email=str(body.email).lower(), phone=(body.phone or "").strip() or None,
                          topic=body.topic, message=body.message.strip(), ip=meta.ip))
    return {"received": True}


health_router = APIRouter(prefix="/health", tags=["health"])


@health_router.get("/live")
def live() -> dict:
    return {"status": "ok"}


@health_router.get("/ready")
def ready(db: DbSession) -> dict:
    db.execute(text("SELECT 1"))
    role = check_database_role()
    head = db.execute(text("SELECT version_num FROM alembic_version")).scalar_one_or_none()
    rls_safe = not role["superuser"] and not role["bypassrls"]
    if not rls_safe:
        raise AppError("Database role can bypass row-level security.", code="unsafe_database_role", status_code=503)
    return {"status": "ok", "migration": head, "database_role": role["user"], "rls_enforced": rls_safe}

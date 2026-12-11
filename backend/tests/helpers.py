"""Reusable test helpers: an HTTP client that handles cookies + CSRF, and flows (register, verify, onboard, admin)."""
from __future__ import annotations

import re
import uuid
from datetime import date, timedelta
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy import select

PASSWORD = "Str0ng!Passw0rd#1"
V1 = "/api/v1"


class Api:
    """TestClient wrapper: separate cookie jar per instance, automatic CSRF header, JSON helpers."""

    def __init__(self, app, admin: bool = False):
        self.client = TestClient(app, base_url="http://testserver", raise_server_exceptions=False)
        self.admin = admin
        self.csrf_cookie = "eghai_admin_csrf" if admin else "eghai_csrf"

    def __enter__(self):
        self.client.__enter__()
        return self

    def __exit__(self, *exc):
        self.client.__exit__(*exc)

    def _headers(self, method: str, extra: dict | None) -> dict:
        h = dict(extra or {})
        if method.upper() in ("POST", "PUT", "PATCH", "DELETE"):
            tok = self.client.cookies.get(self.csrf_cookie)
            if tok and "X-CSRF-Token" not in h:
                h["X-CSRF-Token"] = tok
        return h

    def request(self, method: str, path: str, json=None, headers=None, params=None):
        url = path if path.startswith("/api") else V1 + path
        return self.client.request(method, url, json=json, headers=self._headers(method, headers), params=params)

    def get(self, path, **kw): return self.request("GET", path, **kw)
    def post(self, path, json=None, **kw): return self.request("POST", path, json=json, **kw)
    def put(self, path, json=None, **kw): return self.request("PUT", path, json=json, **kw)
    def patch(self, path, json=None, **kw): return self.request("PATCH", path, json=json, **kw)
    def delete(self, path, **kw): return self.request("DELETE", path, **kw)


def bootstrap_plans() -> dict[str, dict]:
    """Create the example catalogue once per test session (active, so they are selectable). Returns code -> {id,...}."""
    from app.cli import PLANS
    from app.core.db import system_scope
    from app.domain import features
    from app.models.subscriptions import Plan, PlanFeature

    out: dict[str, dict] = {}
    with system_scope() as db:
        for spec in PLANS:
            spec = dict(spec)
            feats = spec.pop("features")
            for k in ("monthly_price", "annual_price"):
                spec[k] = Decimal(spec[k]) if spec.get(k) else None
            plan = db.execute(select(Plan).where(Plan.code == spec["code"])).scalar_one_or_none()
            if plan is None:
                plan = Plan(status="active", **spec)
                db.add(plan)
                db.flush()
                for k in sorted(set(feats) | features.BASELINE_FEATURES):
                    db.add(PlanFeature(plan_id=plan.id, feature_key=k, enabled=True))
            out[plan.code] = {"id": str(plan.id), "code": plan.code}
    return out


def make_plan(code_prefix: str = "t", *, max_users: int | None = 5, features_on: list[str] | None = None, kind: str = "paid",
              trial_days: int = 14, status: str = "active", max_companies: int | None = 1) -> dict:
    """Create an isolated plan for a specific test (so tests never depend on shared plan edits)."""
    from app.core.db import system_scope
    from app.domain import features
    from app.models.subscriptions import Plan, PlanFeature

    code = f"{code_prefix}-{uuid.uuid4().hex[:8]}"
    with system_scope() as db:
        plan = Plan(code=code, name=f"Plan {code}", kind=kind, status=status, trial_days=trial_days, max_users=max_users,
                    max_companies=max_companies, max_branches=3, storage_mb=1024, monthly_price=Decimal("100.00"),
                    annual_price=Decimal("1000.00"), display_order=500)
        db.add(plan)
        db.flush()
        for k in sorted(set(features_on or []) | features.BASELINE_FEATURES):
            db.add(PlanFeature(plan_id=plan.id, feature_key=k, enabled=True))
        return {"id": str(plan.id), "code": code}


# ----------------------------------------------------------------------------------------------- flows
def outbox_for(api: Api, email: str) -> list[dict]:
    r = api.get(f"/api/dev/outbox?to={email}")
    assert r.status_code == 200, r.text
    return r.json()["items"]


def latest_mail(api: Api, email: str, template: str) -> dict:
    for item in outbox_for(api, email):
        if item["template"] == template:
            return item
    raise AssertionError(f"no '{template}' email queued for {email}")


def extract_otp(body: str) -> str:
    return re.search(r"verification code:\s*(\d{6})", body).group(1)


def extract_link_token(body: str) -> str:
    return re.search(r"token=([A-Za-z0-9_\-\.]+)", body).group(1)


def register(api: Api, email: str, *, name: str = "Asha Raman", password: str = PASSWORD, accept_terms: bool = True):
    return api.post("/auth/register", {
        "full_name": name, "email": email, "mobile": "9876543210", "password": password, "confirm_password": password,
        "country": "IN", "accept_terms": accept_terms,
    })


def verify_with_otp(api: Api, email: str) -> None:
    otp = extract_otp(latest_mail(api, email, "verify_email")["body"])
    r = api.post("/auth/verify-email", {"otp": otp})
    assert r.status_code == 200, r.text


def business_payload(**over) -> dict:
    base = {
        "business_name": "ABC CCTV Solutions", "legal_name": "ABC CCTV Solutions", "trade_name": "ABC CCTV",
        "business_type": "Proprietorship", "industry": "CCTV and Security Solutions", "description": "Supply and install CCTV.",
        "country": "IN", "state_code": "33", "district": "Chennai", "city": "Chennai", "address_line1": "12, Anna Salai",
        "address_line2": "T. Nagar", "pin_code": "600017", "business_email": "accounts@abc-cctv.example.com",
        "business_phone": "04412345678", "website": "abc-cctv.example.com", "fy_start_month": 4, "base_currency": "INR",
        "language": "en", "timezone": "Asia/Kolkata",
    }
    base.update(over)
    return base


# Valid GSTINs (structure + Mod-36 check digit) generated for tests; they are NOT real registrations.
def make_gstin(state: str = "33", pan: str = "AAAPL1234C", entity: str = "1") -> str:
    from app.domain.gst import gstin_checksum_char

    first14 = f"{state}{pan}{entity}Z"
    return first14 + gstin_checksum_char(first14)


def gst_payload(registered: bool = True, state: str = "33", pan: str = "AAAPL1234C") -> dict:
    if not registered:
        return {"registered": False, "registrations": []}
    return {"registered": True, "registrations": [{
        "registration_type": "regular", "gstin": make_gstin(state, pan), "state_code": state,
        "effective_from": (date.today() - timedelta(days=400)).isoformat(), "filing_frequency": "monthly"}]}


def prefs_payload(**over) -> dict:
    base = {"maintains_inventory": True, "sells": "both", "uses_barcode": True, "serial_tracking": True, "multi_branch": False,
            "batch_expiry": False, "cost_centres": False, "purchase_management": True, "payroll_separately": False}
    base.update(over)
    return base


def onboard(api: Api, email: str, plan_id: str, *, business: dict | None = None, gst: dict | None = None, prefs: dict | None = None,
            name: str = "Asha Raman") -> dict:
    """Full journey: register -> verify email -> 4 steps -> complete. Returns the /onboarding/complete JSON."""
    r = register(api, email, name=name)
    assert r.status_code == 201, r.text
    verify_with_otp(api, email)
    for step, payload in (("business", business or business_payload()), ("gst", gst or gst_payload()),
                          ("preferences", prefs or prefs_payload()), ("plan", {"plan_id": plan_id, "billing_interval": "monthly"})):
        r = api.put(f"/onboarding/steps/{step}", payload)
        assert r.status_code == 200, f"{step}: {r.text}"
    r = api.post("/onboarding/complete")
    assert r.status_code == 201, r.text
    return r.json()


def create_admin(role: str = "super_admin", password: str = PASSWORD) -> str:
    from app.core.db import system_scope
    from app.services.auth import create_admin_user

    email = f"admin.{uuid.uuid4().hex[:8]}@example.com"
    with system_scope() as db:
        create_admin_user(db, email=email, full_name="Test Admin", password=password, role=role)
    return email


def admin_login(api: Api, email: str, password: str = PASSWORD):
    r = api.post("/admin/auth/login", {"email": email, "password": password})
    assert r.status_code == 200, r.text
    return r.json()


def tenant_id_of(api: Api) -> str:
    return api.get("/app/context").json()["tenant"]["id"]


def db_exec(sql: str, params: dict | None = None, *, platform: bool = True, tenant_id: str | None = None, user_id: str | None = None):
    """Run raw SQL as the application role (subject to RLS) in a given context. Returns the result (rows consumed)."""
    from sqlalchemy import text

    from app.core.db import session_scope

    with session_scope(platform=platform, tenant_id=uuid.UUID(tenant_id) if tenant_id else None,
                       user_id=uuid.UUID(user_id) if user_id else None) as s:
        res = s.execute(text(sql), params or {})
        return res.fetchall() if res.returns_rows else res.rowcount

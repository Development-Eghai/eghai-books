"""Pure-logic units: grant durations, financial year, permissions, password policy."""
from datetime import date, datetime, timedelta, timezone

import pytest

from app.core.errors import ValidationFailed
from app.core.security import hash_password, password_problems, verify_password
from app.domain import defaults, permissions as perms
from app.services.subscriptions import IST, compute_expiry, day_start

T0 = datetime(2026, 12, 10, 0, 0, tzinfo=timezone.utc)


@pytest.mark.parametrize("code,days", [("d7", 7), ("d30", 30), ("d90", 90)])
def test_fixed_day_durations(code, days):
    assert compute_expiry(code, T0) == T0 + timedelta(days=days)


def test_six_months_and_one_year_use_calendar_months():
    assert compute_expiry("m6", T0) == datetime(2027, 6, 10, tzinfo=timezone.utc)
    assert compute_expiry("y1", T0) == datetime(2027, 12, 10, tzinfo=timezone.utc)


def test_month_end_clamps():
    assert compute_expiry("m6", datetime(2026, 8, 31, tzinfo=timezone.utc)) == datetime(2027, 2, 28, tzinfo=timezone.utc)


def test_lifetime_has_no_expiry():
    assert compute_expiry("lifetime", T0) is None


def test_custom_by_days_and_by_inclusive_date():
    assert compute_expiry("custom", T0, custom_days=45) == T0 + timedelta(days=45)
    end = compute_expiry("custom", T0, expires_on=date(2027, 3, 31))
    # inclusive of the whole last day in India: expires at 00:00 IST on 1 April 2027
    assert end.astimezone(IST).date() == date(2027, 4, 1) and end.astimezone(IST).hour == 0


def test_custom_requires_days_or_date():
    with pytest.raises(ValidationFailed):
        compute_expiry("custom", T0)


def test_day_start_is_midnight_ist():
    assert day_start(date(2026, 12, 10)) == datetime(2026, 12, 9, 18, 30, tzinfo=timezone.utc)


def test_financial_year_april_start():
    assert defaults.financial_year_for(date(2026, 12, 9), 4) == (date(2026, 4, 1), date(2027, 3, 31), "2026-27")
    assert defaults.financial_year_for(date(2026, 2, 1), 4) == (date(2025, 4, 1), date(2026, 3, 31), "2025-26")
    assert defaults.financial_year_for(date(2026, 4, 1), 4)[2] == "2026-27"


def test_financial_year_calendar_year_and_other_starts():
    assert defaults.financial_year_for(date(2026, 7, 4), 1) == (date(2026, 1, 1), date(2026, 12, 31), "2026")
    assert defaults.financial_year_for(date(2026, 7, 4), 7) == (date(2026, 7, 1), date(2027, 6, 30), "2026-27")


# ----------------------------------------------------------------------------------------------- permissions (Test K basis)
def test_salesperson_cannot_see_financial_reports_or_profit():
    g = perms.system_role_permissions("salesperson")
    assert perms.has_permission(g, "sales_invoice:create")
    assert not perms.has_permission(g, "report_financial:view")
    assert not perms.has_permission(g, "dashboard_financials:view")
    assert not perms.has_permission(g, "users:view")
    assert not perms.has_permission(g, "voucher_settings:edit")


def test_roles_and_permission_areas_for_unbuilt_modules_are_hidden():
    assert not perms.SYSTEM_ROLES["inventory_manager"].get("hidden")                 # stock exists now, so the role is offered
    visible = perms.visible_resources()
    for hidden in ("warehouse", "barcode", "serial", "sales_order", "purchase_order"):
        assert hidden not in visible and hidden in perms.RESOURCES
    for shown in ("credit_note", "debit_note", "banking", "expense", "voucher_settings", "report_financial", "gst_report",
                  "stock", "report_stock"):
        assert shown in visible


def test_accountant_and_auditor():
    acc, aud = perms.system_role_permissions("accountant"), perms.system_role_permissions("auditor")
    assert perms.has_permission(acc, "report_financial:view") and perms.has_permission(acc, "voucher:create")
    assert perms.has_permission(aud, "report_financial:view") and not perms.has_permission(aud, "voucher:create")
    assert not any(p.endswith((":create", ":edit", ":approve", ":cancel", ":delete_draft")) for p in aud)


def test_owner_has_everything_administrator_lacks_billing():
    assert perms.system_role_permissions("owner") == frozenset(perms.ALL_PERMISSIONS)
    assert not perms.has_permission(perms.system_role_permissions("administrator"), "billing:view")


def test_manage_implies_all_actions_on_a_resource():
    assert perms.has_permission({"voucher:manage"}, "voucher:create")
    assert not perms.has_permission({"voucher:manage"}, "ledger:create")


def test_admin_roles_are_separate_and_least_privilege():
    assert perms.admin_has("super_admin", "subscriptions.grant_lifetime")
    assert perms.admin_has("admin", "subscriptions.grant_free") and not perms.admin_has("admin", "subscriptions.grant_lifetime")
    assert not perms.admin_has("support_admin", "subscriptions.grant_free")
    assert not perms.admin_has("finance_admin", "plans.manage") and perms.admin_has("finance_admin", "payments.refund")
    assert perms.admin_has("auditor", "audit.read") and not perms.admin_has("auditor", "clients.write")
    assert not perms.admin_has("nonexistent", "clients.read")


# ----------------------------------------------------------------------------------------------- passwords
def test_password_policy():
    assert password_problems("Str0ng!Passw0rd#1", email="a@b.co", name="Asha Raman") == []
    assert password_problems("short1A!")
    assert password_problems("alllowercaseletters")
    assert password_problems("Password123")
    assert password_problems("Asha.Raman.2026!", email="x@y.z", name="Asha Raman")  # contains the name
    assert password_problems("Passw0rd!xyz", email="rajesh.kumar@x.in") == []
    assert password_problems("Rajesh.kumar#1", email="rajesh.kumar@x.in")


def test_hashing_is_argon2id_and_verifies():
    h = hash_password("Str0ng!Passw0rd#1")
    assert h.startswith("$argon2id$") and verify_password(h, "Str0ng!Passw0rd#1") and not verify_password(h, "nope")
    assert not verify_password("not-a-hash", "x")


# ----------------------------------------------------------------------------------------------- configuration / hardening
def test_production_refuses_unsafe_configuration():
    from pydantic import ValidationError

    from app.core.config import Settings

    good = dict(app_env="production", secret_key="x" * 48, database_url="postgresql+psycopg://u:p@h/db", cookie_secure=True,
                app_base_url="https://books.eghai.in", email_backend="smtp")
    Settings(**good)  # a safe production config is accepted
    for bad, why in (({"secret_key": "short"}, "SECRET_KEY"), ({"secret_key": "change-me-" + "x" * 40}, "SECRET_KEY"),
                     ({"cookie_secure": False}, "COOKIE_SECURE"), ({"app_base_url": "http://books.eghai.in"}, "https"),
                     ({"email_backend": "console"}, "EMAIL_BACKEND")):
        with pytest.raises(ValidationError) as e:
            Settings(**{**good, **bad})
        assert why in str(e.value)


def test_dev_only_routes_are_not_mounted_outside_development(monkeypatch):
    from fastapi.testclient import TestClient

    from app.core.config import settings
    from app.main import create_app

    monkeypatch.setattr(settings, "app_env", "staging")
    app = create_app()
    paths = {getattr(r, "path", "") for r in app.routes}
    assert "/api/dev/outbox" not in paths
    with TestClient(app) as c:
        assert c.get("/api/dev/outbox").status_code == 404
        assert c.get("/api/docs").status_code in (404, 200)   # docs only if ENABLE_API_DOCS; never leaks dev routes


def test_email_subjects_cannot_inject_headers():
    """A subject (or a name used in one) containing CR/LF must be flattened before it is stored or sent."""
    from sqlalchemy import select

    from app.core.db import system_scope
    from app.models.ops import EmailOutbox
    from app.services.email import queue_email

    with system_scope() as db:
        row = queue_email(db, to="owner@example.com", template_key="admin_message",
                          variables={"subject": "Hello\r\nBcc: victim@example.com", "name": "Eve", "message": "x"})
        rid = row.id
    with system_scope() as db:
        stored = db.execute(select(EmailOutbox.subject).where(EmailOutbox.id == rid)).scalar_one()
    assert "\r" not in stored and "\n" not in stored and stored == "Hello Bcc: victim@example.com"

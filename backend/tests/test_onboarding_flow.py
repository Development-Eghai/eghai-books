"""TEST A - Registration: register -> verify email -> GST/address -> trial -> workspace -> login -> dashboard."""
import re

import pytest

from tests.helpers import (
    PASSWORD, business_payload, db_exec, extract_link_token, gst_payload, latest_mail, make_gstin, onboard, prefs_payload,
    register, verify_with_otp,
)


def test_full_registration_journey_creates_a_working_workspace(api, plans, unique_email):
    email = unique_email("owner")
    done = onboard(api, email, plans["free-trial"]["id"])
    ws = done["workspace"]
    assert ws["client_code"].startswith("EGB-C-") and ws["setup_status"] == "ready"

    ctx = done["context"]
    assert ctx["tenant"]["status"] == "active" and ctx["role"]["key"] == "owner"
    assert ctx["company"]["name"] == "ABC CCTV Solutions" and ctx["company"]["gst_registered"] is True
    assert ctx["license"]["state"] == "trial" and ctx["license"]["license_type"] == "trial"
    assert ctx["license"]["license_key"].startswith("EGB-")
    assert ctx["license"]["limits"]["limit.users"] == 2 and ctx["license"]["usage"]["users_active"] == 1

    # signing out and back in lands in the same workspace
    assert api.post("/auth/logout").status_code == 200
    assert api.get("/auth/me").status_code == 401
    r = api.post("/auth/login", {"email": email, "password": PASSWORD})
    assert r.status_code == 200 and r.json()["workspace"]["tenant"]["id"] == ctx["tenant"]["id"]

    dash = api.get("/app/dashboard")
    assert dash.status_code == 200
    d = dash.json()
    assert d["counts"]["ledgers"] >= 20 and d["counts"]["voucher_types"] == 19 and d["counts"]["gst_registrations"] == 1
    # a brand-new business has empty books: real zeros, flagged so the UI can show a prompt instead of a wall of zeros
    assert d["financials"]["available"] is True and d["financials"]["has_transactions"] is False
    assert d["financials"]["sales"] == "0.00" and d["financials"]["stock_value"] == "0.00"
    items = {i["key"]: i["status"] for i in d["checklist"]}
    assert items["business_details"] == "done" and items["gst"] == "done" and items["first_invoice"] == "todo"


def test_workspace_defaults_are_seeded_correctly(api, plans, unique_email):
    onboard(api, unique_email(), plans["free-trial"]["id"])
    tid = api.get("/app/context").json()["tenant"]["id"]
    groups = {r[0] for r in db_exec("SELECT name FROM account_groups WHERE tenant_id = :t", {"t": tid}, platform=False, tenant_id=tid)}
    for g in ["Capital Account", "Current Assets", "Fixed Assets", "Investments", "Current Liabilities", "Long-term Liabilities",
              "Sales Accounts", "Purchase Accounts", "Direct Expenses", "Indirect Expenses", "Direct Incomes", "Indirect Incomes"]:
        assert g in groups
    keys = {r[0] for r in db_exec("SELECT system_key FROM ledgers WHERE tenant_id = :t AND system_key IS NOT NULL", {"t": tid}, platform=False, tenant_id=tid)}
    assert {"cash", "sales", "purchase", "output_cgst", "output_sgst", "output_igst", "input_cgst", "inventory", "cogs", "round_off"} <= keys
    vt = {r[0] for r in db_exec("SELECT code FROM voucher_types WHERE tenant_id = :t", {"t": tid}, platform=False, tenant_id=tid)}
    assert {"sales", "purchase", "receipt", "payment", "contra", "journal", "debit_note", "credit_note", "stock_journal", "reversing_journal"} <= vt
    fy = db_exec("SELECT label, starts_on, ends_on FROM financial_years WHERE tenant_id = :t", {"t": tid}, platform=False, tenant_id=tid)
    assert len(fy) == 1 and re.fullmatch(r"\d{4}-\d{2}", fy[0][0]) and fy[0][1].month == 4 and fy[0][2].month == 3
    units = db_exec("SELECT count(*) FROM units WHERE tenant_id = :t", {"t": tid}, platform=False, tenant_id=tid)[0][0]
    assert units >= 20
    hq = db_exec("SELECT count(*) FROM branches WHERE tenant_id = :t AND is_head_office", {"t": tid}, platform=False, tenant_id=tid)[0][0]
    assert hq == 1


def test_email_verification_by_link_and_otp_and_gating(api, plans, unique_email):
    email = unique_email()
    assert register(api, email).status_code == 201
    # unverified users cannot do onboarding or reach the app
    assert api.put("/onboarding/steps/business", business_payload()).status_code == 409
    assert api.post("/onboarding/complete").status_code == 403
    assert api.get("/app/dashboard").status_code == 403
    # wrong code is rejected and counted; correct code works
    assert api.post("/auth/verify-email", {"otp": "000000"}).status_code == 422
    verify_with_otp(api, email)
    assert api.put("/onboarding/steps/business", business_payload()).status_code == 200

    # link token path (new user, no session needed)
    email2 = unique_email()
    other = api
    assert register(other, email2).status_code == 201
    token = extract_link_token(latest_mail(api, email2, "verify_email")["body"])
    api.client.cookies.clear()
    r = api.post("/auth/verify-email", {"token": token})
    assert r.status_code == 200 and r.json()["verified"] is True
    # token is single-use
    assert api.post("/auth/verify-email", {"token": token}).status_code == 422


def test_otp_attempts_are_capped(api, unique_email):
    email = unique_email()
    register(api, email)
    for _ in range(5):
        assert api.post("/auth/verify-email", {"otp": "111111"}).status_code == 422
    r = api.post("/auth/verify-email", {"otp": "111111"})
    assert r.status_code == 429 and r.json()["error"]["code"] == "otp_attempts_exceeded"


def test_resend_has_cooldown(api, unique_email):
    email = unique_email()
    register(api, email)
    assert api.post("/auth/resend-verification").status_code == 429


def test_gst_step_validation_messages(api, plans, unique_email):
    register(api, unique_email())
    verify_with_otp(api, api.get("/auth/me").json()["user"]["email"])
    bad_check = gst_payload()
    g = bad_check["registrations"][0]["gstin"]
    bad_check["registrations"][0]["gstin"] = g[:-1] + ("A" if g[-1] != "A" else "B")
    r = api.put("/onboarding/steps/gst", bad_check)
    assert r.status_code == 422 and "check digit" in str(r.json()["error"]["fields"])
    wrong_state = gst_payload(state="33")
    wrong_state["registrations"][0]["state_code"] = "27"
    assert api.put("/onboarding/steps/gst", wrong_state).status_code == 422
    dup = gst_payload()
    dup["registrations"].append(dict(dup["registrations"][0]))
    assert api.put("/onboarding/steps/gst", dup).status_code == 422
    # not registered is valid and stores no registration
    assert api.put("/onboarding/steps/gst", {"registered": False}).status_code == 200


@pytest.mark.parametrize("over,field", [
    ({"pin_code": "12345"}, "pin_code"), ({"state_code": "99x"}, "state_code"), ({"business_email": "nope"}, "business_email"),
    ({"timezone": "Mars/Base"}, "timezone"), ({"business_type": "Cult"}, "business_type"), ({"business_name": "A"}, "business_name"),
    ({"pan": "123"}, "pan"), ({"country": "US"}, "country"), ({"fy_start_month": 13}, "fy_start_month"),
])
def test_business_step_server_side_validation(api, unique_email, over, field):
    email = unique_email()
    register(api, email)
    verify_with_otp(api, email)
    r = api.put("/onboarding/steps/business", business_payload(**over))
    assert r.status_code == 422 and field in r.json()["error"]["fields"]


def test_preferences_must_be_consistent(api, unique_email):
    email = unique_email()
    register(api, email)
    verify_with_otp(api, email)
    r = api.put("/onboarding/steps/preferences", prefs_payload(maintains_inventory=False, uses_barcode=True))
    assert r.status_code == 422


def test_cannot_complete_until_all_steps_saved_and_progress_is_resumable(api, plans, unique_email):
    email = unique_email()
    register(api, email)
    verify_with_otp(api, email)
    api.put("/onboarding/steps/business", business_payload())
    assert api.post("/onboarding/complete").status_code == 422
    st = api.get("/onboarding").json()
    assert st["completed_steps"] == ["business"] and st["current_step"] == "gst"
    # a fresh browser (new login) resumes where the user left off
    api.post("/auth/logout")
    api.post("/auth/login", {"email": email, "password": PASSWORD})
    again = api.get("/onboarding").json()
    assert again["completed_steps"] == ["business"] and again["steps"]["business"]["business_name"] == "ABC CCTV Solutions"


def test_completing_twice_is_idempotent_and_never_creates_two_tenants(api, plans, unique_email):
    email = unique_email()
    first = onboard(api, email, plans["free-trial"]["id"])
    second = api.post("/onboarding/complete")
    assert second.status_code == 201 and second.json()["workspace"]["tenant_id"] == first["workspace"]["tenant_id"]
    n = db_exec("SELECT count(*) FROM tenants WHERE owner_user_id = (SELECT id FROM users WHERE email = :e)", {"e": email})[0][0]
    assert n == 1


def test_plan_must_be_active_and_public(api, plans, unique_email):
    from tests.helpers import make_plan

    draft = make_plan("draft", status="draft")
    email = unique_email()
    register(api, email)
    verify_with_otp(api, email)
    assert api.put("/onboarding/steps/plan", {"plan_id": draft["id"], "billing_interval": "monthly"}).status_code == 422
    assert api.put("/onboarding/steps/plan", {"plan_id": "00000000-0000-0000-0000-000000000000"}).status_code == 422


def test_selecting_a_paid_plan_starts_a_trial_with_that_plans_entitlements(api, plans, unique_email):
    done = onboard(api, unique_email(), plans["professional"]["id"])
    lic = done["context"]["license"]
    assert lic["state"] == "trial" and lic["plan_code"] == "professional"
    assert lic["limits"]["limit.users"] == 10 and lic["features"]["feature.custom_roles"] is True and lic["features"]["feature.banking"] is True
    sub = api.get("/app/subscription").json()
    assert sub["payments_available"] is False and "payment is arranged directly with eGhai" in sub["subscription"]["note"]


def test_unregistered_business_gets_no_gst_registration(api, plans, unique_email):
    done = onboard(api, unique_email(), plans["free-trial"]["id"], gst={"registered": False})
    assert done["context"]["company"]["gst_registered"] is False
    items = {i["key"]: i["status"] for i in api.get("/app/dashboard").json()["checklist"]}
    assert items["gst"] == "done"
    assert api.get("/app/gst-registrations").json()["items"] == []


def test_registration_rejects_weak_password_duplicates_and_missing_terms(api, unique_email):
    email = unique_email()
    r = register(api, email, password="password1")
    assert r.status_code == 422 and "password" in r.json()["error"]["fields"]
    assert register(api, email, accept_terms=False).status_code == 422
    r = api.post("/auth/register", {"full_name": "A B", "email": email, "password": PASSWORD, "confirm_password": PASSWORD + "x", "accept_terms": True})
    assert r.status_code == 422 and "confirm_password" in r.json()["error"]["fields"]
    assert register(api, email).status_code == 201
    dup = register(api, email.upper())
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "email_taken"


def test_failed_provisioning_leaves_nothing_behind_and_is_retryable(api, plans, unique_email, monkeypatch):
    """Atomicity: if workspace creation fails half way, NO tenant/company rows remain and the user can retry."""
    from app.services import onboarding

    email = unique_email()
    register(api, email)
    verify_with_otp(api, email)
    for step, payload in (("business", business_payload()), ("gst", gst_payload()), ("preferences", prefs_payload()),
                          ("plan", {"plan_id": plans["free-trial"]["id"], "billing_interval": "monthly"})):
        assert api.put(f"/onboarding/steps/{step}", payload).status_code == 200

    real = onboarding._seed_masters
    def boom(*a, **k):
        real(*a, **k)           # create the seed rows first ...
        raise RuntimeError("simulated crash after partial work")   # ... then fail
    monkeypatch.setattr(onboarding, "_seed_masters", boom)
    r = api.post("/onboarding/complete")
    assert r.status_code == 500 and r.json()["error"]["code"] == "provisioning_failed"
    assert "RuntimeError" not in r.text and "simulated" not in r.text  # no internals leaked to the client

    uid = db_exec("SELECT id FROM users WHERE email = :e", {"e": email})[0][0]
    assert db_exec("SELECT count(*) FROM tenants WHERE owner_user_id = :u", {"u": uid})[0][0] == 0
    assert db_exec("SELECT count(*) FROM companies c JOIN legal_entities l ON l.id = c.legal_entity_id WHERE l.legal_name = 'ABC CCTV Solutions' AND c.created_at > now() - interval '1 minute' AND NOT EXISTS (SELECT 1 FROM tenants t WHERE t.id = c.tenant_id)")[0][0] == 0
    assert api.get("/onboarding").json()["status"] == "failed"

    monkeypatch.setattr(onboarding, "_seed_masters", real)   # the fault clears
    ok = api.post("/onboarding/complete")
    assert ok.status_code == 201 and ok.json()["workspace"]["setup_status"] == "ready"

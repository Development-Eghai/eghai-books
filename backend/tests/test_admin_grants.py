"""TEST B (admin approval / free grant) and TEST L (admin operations): search, inspect, grant, extend, suspend."""
from datetime import datetime, timedelta, timezone

import pytest

from tests.helpers import admin_login, create_admin, db_exec, make_plan, onboard, tenant_id_of


@pytest.fixture()
def client(api, plans, unique_email):
    """A freshly registered business (on the Free Trial plan) + its owner API session."""
    email = unique_email("client")
    onboard(api, email, plans["free-trial"]["id"])
    return {"api": api, "email": email, "tenant_id": tenant_id_of(api)}


@pytest.fixture()
def adm(admin_api):
    admin_login(admin_api, create_admin("super_admin"))
    return admin_api


def _grant(adm, tid, plan_id, **over):
    body = {"plan_id": plan_id, "duration": "d90", "reason": "Pilot partner approved by sales review"}
    body.update(over)
    return adm.post(f"/admin/clients/{tid}/subscription/grant-free", body)


def _iso(s): return datetime.fromisoformat(s)


def test_grant_90_days_free_without_payment_client_sees_active_access(client, adm, plans):
    api, tid = client["api"], client["tenant_id"]
    assert api.get("/app/context").json()["license"]["state"] == "trial"
    r = _grant(adm, tid, plans["professional"]["id"])
    assert r.status_code == 201, r.text
    j = r.json()
    assert j["subscription"]["status"] == "free_approved" and j["subscription"]["source"] == "admin_grant"
    assert j["subscription"]["payment_status"] == "waived"
    assert j["license"]["type"] == "free" and j["license"]["license_key"].startswith("EGB-")
    span = _iso(j["license"]["expires_at"]) - _iso(j["license"]["starts_at"])
    assert span == timedelta(days=90)

    # the CLIENT's view: active, no payment prompt, plan limits applied
    lic = api.get("/app/context").json()["license"]
    assert lic["state"] == "free_approved" and lic["access"] == "full" and lic["plan_code"] == "professional"
    assert lic["limits"]["limit.users"] == 10
    sub = api.get("/app/subscription").json()
    assert sub["subscription"]["payment_status"] == "waived" and sub["subscription"]["status"] == "free_approved"
    # history kept: the earlier trial row still exists, and is no longer current
    statuses = [(h["status"], h["is_current"]) for h in sub["history"]]
    assert ("free_approved", True) in statuses and ("trial", False) in statuses


@pytest.mark.parametrize("duration,delta", [("d7", timedelta(days=7)), ("d30", timedelta(days=30)), ("m6", None), ("y1", None)])
def test_every_fixed_duration(client, adm, plans, duration, delta):
    r = _grant(adm, client["tenant_id"], plans["starter"]["id"], duration=duration)
    assert r.status_code == 201, r.text
    lic = r.json()["license"]
    start, end = _iso(lic["starts_at"]), _iso(lic["expires_at"])
    if delta:
        assert end - start == delta
    else:
        assert 180 <= (end - start).days <= 186 if duration == "m6" else 365 <= (end - start).days <= 366


def test_lifetime_never_expires_and_survives_the_expiry_job(client, adm, plans):
    tid = client["tenant_id"]
    r = _grant(adm, tid, plans["business"]["id"], duration="lifetime")
    assert r.status_code == 201
    j = r.json()
    assert j["license"]["type"] == "lifetime" and j["license"]["expires_at"] is None and j["subscription"]["expires_at"] is None
    # run the expiry job with the clock set 50 years ahead: a lifetime licence is untouched
    from app.services import jobs
    jobs.persist_expiry_transitions(now=datetime.now(timezone.utc) + timedelta(days=365 * 50))
    ctx = client["api"].get("/app/context").json()["license"]
    assert ctx["state"] == "lifetime" and ctx["access"] == "full" and ctx["is_lifetime"] is True and ctx["expires_at"] is None


def test_custom_duration_by_days_by_date_and_validation(client, adm, plans):
    tid = client["tenant_id"]
    r = _grant(adm, tid, plans["starter"]["id"], duration="custom", custom_days=45)
    assert r.status_code == 201 and _iso(r.json()["license"]["expires_at"]) - _iso(r.json()["license"]["starts_at"]) == timedelta(days=45)
    target = (datetime.now(timezone.utc) + timedelta(days=200)).date()
    r = _grant(adm, tid, plans["starter"]["id"], duration="custom", expires_on=target.isoformat())
    assert r.status_code == 201
    assert _grant(adm, tid, plans["starter"]["id"], duration="custom").status_code == 422     # neither days nor date
    assert _grant(adm, tid, plans["starter"]["id"], duration="forever").status_code == 422


def test_reason_is_mandatory_and_audited(client, adm, plans):
    tid = client["tenant_id"]
    assert _grant(adm, tid, plans["starter"]["id"], reason="short").status_code == 422
    assert _grant(adm, tid, plans["starter"]["id"], reason="").status_code == 422
    r = _grant(adm, tid, plans["starter"]["id"], reason="Goodwill gesture after onboarding delay")
    assert r.status_code == 201
    rows = db_exec("SELECT actor_type, actor_label, summary FROM audit_logs WHERE tenant_id = :t AND action = 'subscription.free_access_granted'",
                   {"t": tid})
    assert len(rows) == 1 and rows[0][0] == "admin"
    assert rows[0][2]["reason"] == "Goodwill gesture after onboarding delay" and rows[0][2]["duration"] == "d90"
    grants = db_exec("SELECT reason, is_lifetime FROM admin_grants WHERE tenant_id = :t", {"t": tid})
    assert grants == [("Goodwill gesture after onboarding delay", False)]


def test_only_super_admin_can_grant_lifetime(client, make_api, plans):
    tid = client["tenant_id"]
    plain = make_api(admin=True)
    admin_login(plain, create_admin("admin"))
    assert _grant(plain, tid, plans["starter"]["id"], duration="d30").status_code == 201         # normal grant allowed
    r = _grant(plain, tid, plans["starter"]["id"], duration="lifetime")
    assert r.status_code == 403 and r.json()["error"]["code"] == "permission_denied"
    support = make_api(admin=True)
    admin_login(support, create_admin("support_admin"))
    assert _grant(support, tid, plans["starter"]["id"], duration="d30").status_code == 403       # no grant permission at all


def test_custom_entitlements_without_a_plan(client, adm):
    tid = client["tenant_id"]
    r = adm.post(f"/admin/clients/{tid}/subscription/grant-free", {
        "duration": "d30", "reason": "Custom pilot terms agreed by email",
        "custom_entitlements": {"limit.users": 7, "limit.companies": 2, "feature.barcode": True, "feature.inventory": True}})
    assert r.status_code == 201 and r.json()["license"]["type"] == "custom"
    lic = client["api"].get("/app/context").json()["license"]
    assert lic["limits"]["limit.users"] == 7 and lic["limits"]["limit.companies"] == 2
    assert lic["features"]["feature.barcode"] is True and lic["features"]["feature.serial_tracking"] is False
    bad = adm.post(f"/admin/clients/{tid}/subscription/grant-free", {
        "duration": "d30", "reason": "Invalid entitlement key test", "custom_entitlements": {"feature.nonsense": True}})
    assert bad.status_code == 422
    assert adm.post(f"/admin/clients/{tid}/subscription/grant-free", {"duration": "d30", "reason": "No plan and nothing custom"}).status_code == 422


def test_extend_change_plan_and_bonus_limits(client, adm, plans):
    tid, api = client["tenant_id"], client["api"]
    before = api.get("/app/context").json()["license"]
    r = adm.post(f"/admin/clients/{tid}/subscription/extend", {"days": 30, "reason": "Support goodwill extension"})
    assert r.status_code == 200
    assert _iso(r.json()["license"]["expires_at"]) - _iso(before["expires_at"]) == timedelta(days=30)
    assert adm.post(f"/admin/clients/{tid}/subscription/extend", {"reason": "nothing to extend with"}).status_code == 422

    assert adm.post(f"/admin/clients/{tid}/subscription/change-plan", {"plan_id": plans["business"]["id"], "reason": "Upgrade agreed on call"}).status_code == 200
    lic = api.get("/app/context").json()["license"]
    assert lic["plan_code"] == "business" and lic["limits"]["limit.users"] == 25
    assert adm.post(f"/admin/clients/{tid}/subscription/change-plan", {"plan_id": plans["business"]["id"], "reason": "Same plan again"}).status_code == 409

    # bonus users / storage are separate, visible, and survive a plan change
    r = adm.post(f"/admin/clients/{tid}/subscription/limits", {"changes": {"bonus.users": 5, "bonus.storage_mb": 2048}, "reason": "Pilot needs extra seats"})
    assert r.status_code == 200
    assert api.get("/app/context").json()["license"]["limits"]["limit.users"] == 30
    adm.post(f"/admin/clients/{tid}/subscription/change-plan", {"plan_id": plans["starter"]["id"], "reason": "Downgrade after review"})
    assert api.get("/app/context").json()["license"]["limits"]["limit.users"] == 3 + 5
    toggle = adm.post(f"/admin/clients/{tid}/subscription/limits", {"changes": {"feature.manufacturing": True}, "reason": "Enable manufacturing pilot"})
    assert toggle.status_code == 200 and api.get("/app/context").json()["license"]["features"]["feature.manufacturing"] is True
    assert adm.post(f"/admin/clients/{tid}/subscription/limits", {"changes": {"feature.accounting": False}, "reason": "Try to disable baseline"}).status_code == 422
    assert adm.post(f"/admin/clients/{tid}/subscription/limits", {"changes": {"limit.users": -1}, "reason": "Negative limit"}).status_code == 422


def test_suspend_blocks_the_client_immediately_and_reactivate_restores(client, adm):
    tid, api = client["tenant_id"], client["api"]
    assert api.get("/app/dashboard").status_code == 200
    assert adm.post(f"/admin/clients/{tid}/suspend", {"reason": "Payment dispute under review"}).status_code == 200
    r = api.get("/app/dashboard")
    assert r.status_code == 403 and r.json()["error"]["code"] == "account_suspended"
    assert api.get("/app/subscription").status_code == 200          # billing/subscription info stays reachable
    assert api.patch("/app/company", {"description": "x" * 10}).status_code == 403
    assert adm.post(f"/admin/clients/{tid}/suspend", {"reason": "Again"}).status_code == 409
    assert adm.post(f"/admin/clients/{tid}/reactivate", {"reason": "Dispute resolved"}).status_code == 200
    assert api.get("/app/dashboard").status_code == 200


def test_subscription_level_suspend_cancel_terminate_keep_history(client, adm):
    tid, api = client["tenant_id"], client["api"]
    assert adm.post(f"/admin/clients/{tid}/subscription/suspend", {"reason": "Compliance hold"}).status_code == 200
    assert api.get("/app/dashboard").status_code == 403
    assert adm.post(f"/admin/clients/{tid}/subscription/reactivate", {"reason": "Cleared"}).status_code == 200
    assert api.get("/app/dashboard").status_code == 200
    assert adm.post(f"/admin/clients/{tid}/subscription/cancel", {"reason": "Customer asked to cancel"}).status_code == 200
    assert api.get("/app/dashboard").status_code == 200              # cancelled keeps access until period end
    assert adm.post(f"/admin/clients/{tid}/subscription/terminate", {"reason": "Terms violation confirmed"}).status_code == 200
    assert api.get("/app/dashboard").status_code == 403
    n = db_exec("SELECT count(*) FROM subscriptions WHERE tenant_id = :t", {"t": tid})[0][0]
    assert n >= 1   # nothing was deleted
    assert adm.post(f"/admin/clients/{tid}/subscription/change-plan", {"plan_id": "00000000-0000-0000-0000-000000000000", "reason": "Plan missing test"}).status_code in (404, 409)


def test_directory_search_filters_and_pagination(adm, client, plans, make_api, unique_email):
    tid = client["tenant_id"]
    found = adm.get("/admin/clients", params={"q": client["email"].split("@")[0]}).json()
    assert found["total"] == 1 and found["items"][0]["id"] == tid
    row = found["items"][0]
    for col in ("client_code", "business_name", "owner_name", "email", "phone", "gstin", "registered_at", "plan", "subscription_status",
                "license_status", "last_login_at", "account_status"):
        assert col in row
    assert row["gstin"] and row["subscription_status"] == "trial" and row["account_status"] == "active"
    assert adm.get("/admin/clients", params={"q": row["client_code"]}).json()["total"] == 1
    assert adm.get("/admin/clients", params={"q": row["gstin"]}).json()["total"] >= 1
    assert adm.get("/admin/clients", params={"q": "100%_nomatch'; DROP TABLE tenants;--"}).json()["total"] == 0   # wildcards/SQLi inert
    for status in ("active", "trial", "free", "paid", "grace", "expired", "suspended", "pending_approval"):
        assert adm.get("/admin/clients", params={"status": status}).status_code == 200
    assert adm.get("/admin/clients", params={"status": "bogus"}).status_code == 422
    trial_ids = {i["id"] for i in adm.get("/admin/clients", params={"status": "trial", "page_size": 100}).json()["items"]}
    assert tid in trial_ids
    _grant(adm, tid, plans["starter"]["id"], duration="d30")
    free_ids = {i["id"] for i in adm.get("/admin/clients", params={"status": "free", "page_size": 100}).json()["items"]}
    assert tid in free_ids
    page = adm.get("/admin/clients", params={"page": 1, "page_size": 1}).json()
    assert len(page["items"]) == 1 and page["total"] >= 1


def test_client_profile_contains_everything_the_brief_requires(client, adm):
    p = adm.get(f"/admin/clients/{client['tenant_id']}").json()
    for key in ("tenant", "owner", "access", "usage", "entitlements", "legal_entities", "companies", "branches", "gst_registrations",
                "users", "subscriptions", "licenses", "grants", "events", "notes", "login_activity", "audit"):
        assert key in p
    assert p["owner"]["email"] == client["email"] and len(p["gst_registrations"]) == 1 and p["companies"][0]["is_primary"]
    assert any(a["action"] == "workspace.provisioned" for a in p["audit"])
    n = adm.post(f"/admin/clients/{client['tenant_id']}/notes", {"note": "Called owner; happy with onboarding."})
    assert n.status_code == 201
    assert adm.get(f"/admin/clients/{client['tenant_id']}").json()["notes"][0]["note"].startswith("Called owner")


def test_admin_cannot_see_the_clients_books_only_metadata(client, adm):
    """Platform scope reads tenant/subscription/profile data but has NO policy on accounting tables."""
    tid = client["tenant_id"]
    for table in ("ledgers", "account_groups", "voucher_types", "financial_years", "units", "stock_groups"):
        assert db_exec(f"SELECT count(*) FROM {table} WHERE tenant_id = :t", {"t": tid}, platform=True)[0][0] == 0, table
        assert db_exec(f"SELECT count(*) FROM {table} WHERE tenant_id = :t", {"t": tid}, platform=False, tenant_id=tid)[0][0] > 0, table


def test_read_only_auditor_cannot_change_anything(client, make_api, plans):
    tid = client["tenant_id"]
    aud = make_api(admin=True)
    admin_login(aud, create_admin("auditor"))
    assert aud.get("/admin/clients").status_code == 200 and aud.get(f"/admin/clients/{tid}").status_code == 200
    assert aud.get("/admin/audit-logs").status_code == 200
    assert aud.post(f"/admin/clients/{tid}/suspend", {"reason": "should not work"}).status_code == 403
    assert _grant(aud, tid, plans["starter"]["id"]).status_code == 403
    assert aud.post(f"/admin/clients/{tid}/notes", {"note": "nope nope"}).status_code == 403
    assert aud.get("/admin/admin-users").status_code == 403 and aud.get("/admin/settings").status_code == 403


def test_registration_waits_for_approval_when_policy_requires_it(api, adm, plans, unique_email):
    adm.put("/admin/settings", {"values": {"require_account_approval": True}})
    try:
        email = unique_email("pending")
        onboard(api, email, plans["free-trial"]["id"])
        ctx = api.get("/app/context").json()
        assert ctx["license"]["state"] == "pending_approval" and ctx["tenant"]["approval_status"] == "pending"
        assert api.get("/app/dashboard").status_code == 403
        tid = ctx["tenant"]["id"]
        assert adm.get("/admin/clients", params={"status": "pending_approval", "page_size": 100}).json()["items"]
        assert adm.post(f"/admin/clients/{tid}/approve", {}).status_code == 200
        ctx = api.get("/app/context").json()
        assert ctx["license"]["state"] == "trial" and ctx["license"]["days_remaining"] in (13, 14)   # trial counts from approval
        assert api.get("/app/dashboard").status_code == 200
    finally:
        adm.put("/admin/settings", {"values": {"require_account_approval": False}})


def test_rejection_is_final_and_audited(api, adm, plans, unique_email):
    adm.put("/admin/settings", {"values": {"require_account_approval": True}})
    try:
        onboard(api, unique_email("rej"), plans["free-trial"]["id"])
        tid = api.get("/app/context").json()["tenant"]["id"]
        assert adm.post(f"/admin/clients/{tid}/reject", {"reason": ""}).status_code == 422
        assert adm.post(f"/admin/clients/{tid}/reject", {"reason": "Could not verify the business"}).status_code == 200
        assert api.get("/app/dashboard").status_code == 403
        assert adm.post(f"/admin/clients/{tid}/approve", {}).status_code == 409
        assert db_exec("SELECT count(*) FROM audit_logs WHERE tenant_id = :t AND action = 'client.rejected'", {"t": tid})[0][0] == 1
    finally:
        adm.put("/admin/settings", {"values": {"require_account_approval": False}})


def test_manual_license_issuance_rules(client, adm, plans):
    tid = client["tenant_id"]
    body = {"tenant_id": tid, "type": "paid", "plan_id": plans["professional"]["id"], "duration": "y1", "reason": "Paid by bank transfer"}
    assert adm.post("/admin/licenses", body).status_code == 422                            # paid needs a payment reference
    ok = adm.post("/admin/licenses", {**body, "reference": "NEFT-2026-000123", "billing_interval": "annual"})
    assert ok.status_code == 201 and ok.json()["type"] == "paid"
    assert adm.post("/admin/licenses", {**body, "type": "lifetime", "duration": "d30"}).status_code == 422
    listing = adm.get("/admin/licenses", params={"tenant_id": tid}).json()
    assert listing["total"] >= 2 and {l["status"] for l in listing["items"]} >= {"active", "superseded"}
    key = ok.json()["license_key"]
    assert adm.get("/admin/licenses", params={"q": key}).json()["total"] == 1
    lic_id = ok.json()["license_id"]
    assert adm.post(f"/admin/licenses/{lic_id}/action", {"action": "suspend", "reason": "Cheque bounced"}).status_code == 200
    assert client["api"].get("/app/dashboard").status_code == 403
    assert adm.post(f"/admin/licenses/{lic_id}/action", {"action": "reactivate", "reason": "Cheque cleared"}).status_code == 200
    assert client["api"].get("/app/dashboard").status_code == 200


def test_plan_management_without_code_changes(adm, api, plans):
    created = adm.post("/admin/plans", {"name": "Pilot Plan", "kind": "paid", "monthly_price": "250.00", "annual_price": "2500.00",
                                         "trial_days": 7, "max_users": 4, "max_companies": 1, "max_branches": 2, "storage_mb": 500,
                                         "status": "draft", "features": ["feature.sales", "feature.gst"]})
    assert created.status_code == 201, created.text
    pid, code = created.json()["id"], created.json()["code"]
    public_codes = lambda: {p["code"] for p in api.get("/public/plans").json()["plans"]}
    assert code not in public_codes()                                     # draft plans are not public
    upd = adm.patch(f"/admin/plans/{pid}", {"name": "Pilot Plan", "kind": "paid", "monthly_price": "300.00", "annual_price": "2999.00",
                                             "trial_days": 7, "max_users": 6, "max_companies": 1, "max_branches": 2, "storage_mb": 500,
                                             "status": "active", "features": ["feature.sales", "feature.gst", "feature.custom_roles"]})
    assert upd.status_code == 200 and upd.json()["monthly_price"] == "300.00"
    shown = next(p for p in api.get("/public/plans").json()["plans"] if p["code"] == code)
    assert shown["monthly_price"] == "300.00" and shown["limits"]["users"] == 6 and {f["key"] for f in shown["features"]} >= {"feature.custom_roles", "feature.accounting", "feature.banking"}
    assert adm.patch(f"/admin/plans/{pid}", {"name": "Pilot Plan", "monthly_price": "-5", "status": "active"}).status_code == 422
    assert adm.patch(f"/admin/plans/{pid}", {"name": "Pilot Plan", "monthly_price": "1.234", "status": "active"}).status_code == 422
    assert adm.post("/admin/plans", {"name": "Dup", "code": code, "features": []}).status_code == 409
    assert adm.post("/admin/plans", {"name": "BadFeat", "features": ["feature.unicorn"]}).status_code == 422
    adm.patch(f"/admin/plans/{pid}", {"name": "Pilot Plan", "status": "inactive", "features": []})
    assert code not in public_codes()
    ids = [p["id"] for p in adm.get("/admin/plans").json()["plans"]]
    assert adm.post("/admin/plans/reorder", {"ids": list(reversed(ids))}).status_code == 200


def test_staff_management_protects_the_last_super_admin(adm, make_api):
    me = adm.get("/admin/auth/me").json()["admin"]["id"]
    inv = adm.post("/admin/admin-users", {"email": f"staff.{me[:8]}@example.com", "full_name": "Sam Support", "role": "support_admin"})
    assert inv.status_code == 201
    assert adm.patch(f"/admin/admin-users/{me}", {"role": "admin"}).status_code == 409       # cannot demote yourself
    mail = db_exec("SELECT count(*) FROM email_outbox WHERE template_key = 'admin_invite' AND to_email = :e", {"e": f"staff.{me[:8]}@example.com"})
    assert mail[0][0] == 1


# ------------------------------------------------------------------ regressions found while building the admin console UI
def test_future_dated_grant_is_refused_while_the_client_has_working_access(client, adm, plans):
    """A grant replaces the current subscription at once; a later start would lock a working client out until then."""
    tid, api = client["tenant_id"], client["api"]
    later = (datetime.now(timezone.utc) + timedelta(days=20)).date().isoformat()
    r = _grant(adm, tid, plans["starter"]["id"], starts_on=later)
    assert r.status_code == 422 and "starts_on" in r.json()["error"]["fields"]
    assert api.get("/app/context").json()["license"]["state"] == "trial"      # nothing changed
    assert api.get("/app/dashboard").status_code == 200
    assert db_exec("SELECT count(*) FROM admin_grants WHERE tenant_id = :t", {"t": tid})[0][0] == 0


def test_future_dated_grant_is_allowed_when_the_client_has_no_working_access(client, adm, plans):
    tid, api = client["tenant_id"], client["api"]
    assert adm.post(f"/admin/clients/{tid}/subscription/suspend", {"reason": "Compliance hold in place"}).status_code == 200
    later = (datetime.now(timezone.utc) + timedelta(days=5)).date().isoformat()
    r = _grant(adm, tid, plans["starter"]["id"], starts_on=later)
    assert r.status_code == 201, r.text
    assert _iso(r.json()["license"]["starts_at"]) > datetime.now(timezone.utc)
    assert api.get("/app/dashboard").status_code == 403                        # not started yet -> blocked, honestly


def test_extend_is_refused_on_a_terminated_subscription(client, adm):
    tid = client["tenant_id"]
    assert adm.post(f"/admin/clients/{tid}/subscription/terminate", {"reason": "Terms violation confirmed"}).status_code == 200
    r = adm.post(f"/admin/clients/{tid}/subscription/extend", {"days": 30, "reason": "Should not be possible"})
    assert r.status_code == 409


def test_invalid_billing_interval_is_a_validation_error_not_a_conflict(client, adm, plans):
    body = {"tenant_id": client["tenant_id"], "type": "paid", "plan_id": plans["starter"]["id"], "duration": "y1",
            "reason": "Paid by bank transfer", "reference": "NEFT-1", "billing_interval": "fortnightly"}
    r = adm.post("/admin/licenses", body)
    assert r.status_code == 422


def test_directory_filters_and_dashboard_tiles_use_the_same_definition(client, adm, plans):
    """Each dashboard tile links to a directory filter; the numbers must agree, including awkward cases (expired trial,
    grace period, suspended, lifetime)."""
    tid = client["tenant_id"]
    # an expired trial: stored status stays 'trial' but the derived state is 'expired' (and must not count as a trial)
    db_exec("UPDATE subscriptions SET starts_at = now() - interval '24 days', expires_at = now() - interval '10 days', "
            "trial_ends_at = now() - interval '10 days' WHERE tenant_id = :t AND is_current", {"t": tid}, platform=True)
    db_exec("UPDATE licenses SET starts_at = now() - interval '24 days', expires_at = now() - interval '10 days' "
            "WHERE tenant_id = :t", {"t": tid}, platform=True)

    def counts():
        d = adm.get("/admin/dashboard").json()["clients"]
        total = lambda s: adm.get("/admin/clients", params={"status": s, "page_size": 1}).json()["total"]
        return d, total

    d, total = counts()
    mapping = {"active": "active", "trial": "trial", "paid": "paid", "free_approved": "free", "grace": "grace", "expired": "expired",
               "suspended": "suspended", "pending_approval": "pending_approval", "lifetime": "lifetime",
               "setup_incomplete": "setup_incomplete"}
    for tile, flt in mapping.items():
        assert d[tile] == total(flt), f"tile '{tile}' ({d[tile]}) != filter '{flt}' ({total(flt)})"
    ids = {i["id"] for i in adm.get("/admin/clients", params={"status": "expired", "page_size": 100}).json()["items"]}
    trial_ids = {i["id"] for i in adm.get("/admin/clients", params={"status": "trial", "page_size": 100}).json()["items"]}
    assert tid in ids and tid not in trial_ids

    _grant(adm, tid, plans["starter"]["id"], duration="lifetime")
    d, total = counts()
    for tile, flt in mapping.items():
        assert d[tile] == total(flt), f"after lifetime grant: tile '{tile}' != filter '{flt}'"
    life = {i["id"] for i in adm.get("/admin/clients", params={"status": "lifetime", "page_size": 100}).json()["items"]}
    free = {i["id"] for i in adm.get("/admin/clients", params={"status": "free", "page_size": 100}).json()["items"]}
    assert tid in life and tid in free

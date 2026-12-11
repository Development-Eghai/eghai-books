"""TEST D (expiration) and the server-side licensing guards: expiry policy, grace, limits, features. Data must stay intact."""
from datetime import datetime, timedelta, timezone

import pytest

from tests.helpers import admin_login, create_admin, db_exec, extract_link_token, latest_mail, make_plan, onboard, register, tenant_id_of, verify_with_otp


@pytest.fixture()
def adm(admin_api):
    admin_login(admin_api, create_admin("super_admin"))
    return admin_api


def _expire(tid: str, *, days_ago: int = 1):
    """Move the licence+subscription into the past (as the admin/system would see time pass)."""
    db_exec("UPDATE licenses SET starts_at = now() - interval '60 days', expires_at = now() - make_interval(days => :d) WHERE tenant_id = :t AND status = 'active'",
            {"t": tid, "d": days_ago})
    db_exec("UPDATE subscriptions SET starts_at = now() - interval '60 days', expires_at = now() - make_interval(days => :d), trial_ends_at = CASE WHEN is_trial THEN now() - make_interval(days => :d) END WHERE tenant_id = :t AND is_current",
            {"t": tid, "d": days_ago})


@pytest.fixture()
def trial(api, plans, unique_email):
    onboard(api, unique_email("trial"), plans["free-trial"]["id"])
    return {"api": api, "tid": tenant_id_of(api)}


def test_expired_trial_is_read_only_data_intact_and_billing_reachable(trial, adm):
    api, tid = trial["api"], trial["tid"]
    before = api.get("/app/dashboard").json()["counts"]
    _expire(tid)

    # reading and exporting still works; the renewal workflow is visible
    dash = api.get("/app/dashboard")
    assert dash.status_code == 200 and dash.json()["counts"] == before        # nothing was deleted
    assert any(a["code"] == "expired" for a in dash.json()["alerts"])
    assert api.get("/app/company").status_code == 200 and api.get("/app/gst-registrations").status_code == 200
    sub = api.get("/app/subscription")
    assert sub.status_code == 200
    ent = sub.json()["entitlements"]
    assert ent["state"] == "expired" and ent["access"] == "read_only" and ent["days_remaining"] <= -1
    ctx = api.get("/app/context").json()["license"]
    assert ctx["state"] == "expired"

    # creating / changing things is blocked server-side with a stable, explainable error
    blocked = api.patch("/app/company", {"description": "should be blocked while expired"})
    assert blocked.status_code == 403 and blocked.json()["error"]["code"] == "license_expired"
    assert api.post("/app/users/invite", {"email": "x@example.com", "role": "accountant"}).status_code == 403
    assert api.post("/app/gst-registrations", {"registration_type": "regular", "gstin": "x"}).status_code == 403

    # an admin extending the licence restores full access immediately
    r = adm.post(f"/admin/clients/{tid}/subscription/extend", {"days": 10, "reason": "Renewal promised, extending 10 days"})
    assert r.status_code == 200
    assert api.get("/app/context").json()["license"]["state"] == "trial"
    assert api.patch("/app/company", {"description": "now allowed again"}).status_code == 200


def test_expiry_policy_block_all_and_it_is_configurable(trial, adm):
    api, tid = trial["api"], trial["tid"]
    _expire(tid)
    adm.put("/admin/settings", {"values": {"expiry_policy": "block_all"}})
    try:
        assert api.get("/app/dashboard").status_code == 403
        assert api.get("/app/dashboard").json()["error"]["code"] == "license_expired"
        assert api.get("/app/subscription").status_code == 200      # owner can still see billing information
        assert api.get("/app/context").status_code == 200
    finally:
        adm.put("/admin/settings", {"values": {"expiry_policy": "read_only"}})
    assert api.get("/app/dashboard").status_code == 200
    assert adm.put("/admin/settings", {"values": {"expiry_policy": "nonsense"}}).status_code == 422


def test_grace_period_keeps_full_access_then_expires(adm, api, plans, unique_email):
    onboard(api, unique_email("grace"), plans["free-trial"]["id"])
    tid = tenant_id_of(api)
    r = adm.post("/admin/licenses", {"tenant_id": tid, "type": "paid", "plan_id": plans["starter"]["id"], "duration": "d30",
                                     "reason": "Annual renewal paid by cheque", "reference": "CHQ-778812", "billing_interval": "monthly"})
    assert r.status_code == 201
    db_exec("UPDATE licenses SET starts_at = now() - interval '40 days', expires_at = now() - interval '2 days' WHERE tenant_id = :t AND status = 'active'", {"t": tid})
    db_exec("UPDATE subscriptions SET starts_at = now() - interval '40 days', expires_at = now() - interval '2 days' WHERE tenant_id = :t AND is_current", {"t": tid})
    ent = api.get("/app/context").json()["license"]
    assert ent["state"] == "grace_period" and ent["access"] == "full"          # default grace = 7 days
    assert api.patch("/app/company", {"description": "writes still allowed during grace"}).status_code == 200
    db_exec("UPDATE licenses SET expires_at = now() - interval '9 days' WHERE tenant_id = :t AND status = 'active'", {"t": tid})
    db_exec("UPDATE subscriptions SET expires_at = now() - interval '9 days' WHERE tenant_id = :t AND is_current", {"t": tid})
    assert api.get("/app/context").json()["license"]["state"] == "expired"


def test_expiry_job_persists_transitions_idempotently_and_never_deletes(trial):
    from app.services import jobs

    tid = trial["tid"]
    _expire(tid)
    first = jobs.persist_expiry_transitions()
    assert first["expired"] >= 1
    second = jobs.persist_expiry_transitions()
    assert second["expired"] == 0 and second["grace"] == 0                       # idempotent
    row = db_exec("SELECT s.status, l.status FROM subscriptions s JOIN licenses l ON l.subscription_id = s.id WHERE s.tenant_id = :t AND s.is_current", {"t": tid})[0]
    assert row == ("expired", "expired")
    events = db_exec("SELECT event_type FROM subscription_events WHERE tenant_id = :t ORDER BY id", {"t": tid})
    assert ("expired",) in events and ("created",) in events                      # history preserved
    assert db_exec("SELECT count(*) FROM ledgers WHERE tenant_id = :t", {"t": tid}, platform=False, tenant_id=tid)[0][0] > 0
    assert trial["api"].get("/app/dashboard").status_code == 200                  # still readable after the job ran


def test_user_limit_is_enforced_server_side_and_seats_are_released(api, adm, plans, unique_email):
    tiny = make_plan("seat", max_users=2, features_on=["feature.sales"])
    onboard(api, unique_email("seat"), tiny["id"])
    tid = tenant_id_of(api)
    assert api.post("/app/users/invite", {"email": unique_email("a"), "role": "accountant"}).status_code == 201   # owner + 1 pending = 2
    over = api.post("/app/users/invite", {"email": unique_email("b"), "role": "salesperson"})
    assert over.status_code == 403 and over.json()["error"]["code"] == "limit_reached"
    assert over.json()["error"]["details"]["allowed"] == 2
    usage = api.get("/app/subscription").json()["usage"]
    assert usage["users_total"] == 2 and usage["users_pending"] == 1
    # revoking the pending invitation frees the seat
    inv_id = api.get("/app/users").json()["invitations"][0]["id"]
    assert api.delete(f"/app/users/invitations/{inv_id}").status_code == 200
    assert api.post("/app/users/invite", {"email": unique_email("c"), "role": "salesperson"}).status_code == 201
    # an admin bonus adds a seat without touching the plan
    assert adm.post(f"/admin/clients/{tid}/subscription/limits", {"changes": {"bonus.users": 1}, "reason": "Pilot team needs one more seat"}).status_code == 200
    assert api.post("/app/users/invite", {"email": unique_email("d"), "role": "manager"}).status_code == 201


def test_features_are_gated_by_the_licence_not_by_the_frontend(api, adm, plans, unique_email):
    onboard(api, unique_email("feat"), plans["free-trial"]["id"])
    tid = tenant_id_of(api)
    role = {"name": "Counter Staff", "description": "Front desk", "permissions": ["dashboard:view", "customer:view"]}
    denied = api.post("/app/roles", role)
    assert denied.status_code == 403 and denied.json()["error"]["code"] == "feature_not_entitled"
    assert denied.json()["error"]["details"]["feature"] == "feature.custom_roles"
    adm.post(f"/admin/clients/{tid}/subscription/limits", {"changes": {"feature.custom_roles": True}, "reason": "Enable custom roles for pilot"})
    assert api.post("/app/roles", role).status_code == 201
    adm.post(f"/admin/clients/{tid}/subscription/limits", {"changes": {"feature.custom_roles": False}, "reason": "Pilot ended, disable again"})
    assert api.post("/app/roles", {**role, "name": "Another Role"}).status_code == 403


def test_company_limit_is_part_of_the_licence(plans):
    from app.services import licensing
    from app.services.licensing import Entitlements

    ent = Entitlements(tenant_id=__import__("uuid").uuid4(), state="active", access="full", reason=None, tenant_status="active",
                       limits={"limit.companies": 1, "limit.users": None})
    with pytest.raises(Exception) as e:
        licensing.require_capacity(ent, "limit.companies", 1, 1)
    assert getattr(e.value, "code", "") == "limit_reached"
    licensing.require_capacity(ent, "limit.users", 10_000, 1)       # None = unlimited
    licensing.require_capacity(ent, "limit.companies", 0, 1)


def test_pending_payment_and_not_started_are_blocked_but_billing_visible(api, plans, unique_email):
    onboard(api, unique_email("pp"), plans["free-trial"]["id"])
    tid = tenant_id_of(api)
    db_exec("UPDATE subscriptions SET status = 'pending_payment' WHERE tenant_id = :t AND is_current", {"t": tid})
    r = api.get("/app/dashboard")
    assert r.status_code == 403 and r.json()["error"]["code"] == "pending_payment"
    assert api.get("/app/subscription").status_code == 200


def test_entitlements_come_through_the_eghai_one_provider_seam(api, plans, unique_email):
    """A future central eGhai One service can replace the local licence lookup without touching any endpoint."""
    from app.integrations import one
    from app.services.licensing import Entitlements

    onboard(api, unique_email("seam"), plans["free-trial"]["id"])
    assert api.get("/app/dashboard").status_code == 200

    class CentralSaysExpired:
        def get_entitlements(self, db, tenant_id):
            return Entitlements(tenant_id=tenant_id, state="expired", access="read_only", reason="central", tenant_status="active",
                                features={"feature.accounting": True}, limits={"limit.users": 1})

    previous = one.set_entitlement_provider(CentralSaysExpired())
    try:
        blocked = api.patch("/app/company", {"description": "blocked by the central provider"})
        assert blocked.status_code == 403 and blocked.json()["error"]["code"] == "license_expired"
        assert api.get("/app/dashboard").status_code == 200          # read-only access as the provider decided
    finally:
        one.set_entitlement_provider(previous)
    assert api.patch("/app/company", {"description": "local provider restored"}).status_code == 200

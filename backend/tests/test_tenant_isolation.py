"""TEST E - Multi-tenancy. Two businesses must never see or change each other's data.

Layer 1 (API): tampered IDs, headers and parameters. Layer 2 (DATABASE): raw SQL as the unprivileged `eghai_app` role,
proving Row-Level Security holds even if application code had a bug.
"""
import uuid

import pytest
from sqlalchemy.exc import DBAPIError, IntegrityError, ProgrammingError

from tests.helpers import (
    PASSWORD, business_payload, create_admin, admin_login, db_exec, extract_link_token, gst_payload, latest_mail, make_gstin,
    onboard, register, verify_with_otp,
)


@pytest.fixture()
def two(make_api, plans, unique_email):
    """Tenant A and tenant B, each with its own owner session, GST registration, pending invite and custom role."""
    def build(label, state, pan):
        a = make_api()
        email = unique_email(label)
        onboard(a, email, plans["professional"]["id"], business=business_payload(business_name=f"{label.upper()} Traders", legal_name=f"{label.upper()} Traders"),
                gst=gst_payload(state=state, pan=pan))
        ctx = a.get("/app/context").json()
        inv = a.post("/app/users/invite", {"email": unique_email(label + "x"), "role": "accountant"}).json()
        role = a.post("/app/roles", {"name": f"{label} role", "permissions": ["dashboard:view"]}).json()
        reg = a.get("/app/gst-registrations").json()["items"][0]
        member = a.get("/app/users").json()["members"][0]
        return {"api": a, "email": email, "tid": ctx["tenant"]["id"], "company": ctx["company"]["id"], "reg": reg["id"], "gstin": reg["gstin"],
                "invite": inv["id"], "role": role["id"], "member": member["id"], "user": member["user_id"], "name": f"{label.upper()} Traders"}
    return build("alpha", "33", "AAAPA1111A"), build("bravo", "27", "BBBPB2222B")


def rls_denied(fn, *, expect="row-level security"):
    """Run fn and require that PostgreSQL refused it for the RIGHT reason (not a typo or constraint)."""
    with pytest.raises((ProgrammingError, DBAPIError)) as e:
        fn()
    assert expect in str(e.value), f"refused, but not by {expect!r}: {str(e.value)[:200]}"


# ---------------------------------------------------------------------------------------------- layer 1: the API
def test_users_only_ever_see_their_own_business(two):
    a, b = two
    assert a["tid"] != b["tid"]
    for who, other in ((a, b), (b, a)):
        api = who["api"]
        ctx = api.get("/app/context").json()
        assert ctx["tenant"]["id"] == who["tid"] and [t["id"] for t in ctx["tenants"]] == [who["tid"]]
        assert ctx["company"]["name"] == who["name"] and [c["id"] for c in ctx["companies"]] == [who["company"]]
        blob = " ".join(str(api.get(p).json()) for p in ("/app/company", "/app/gst-registrations", "/app/users", "/app/roles", "/app/audit-logs",
                                                         "/app/subscription", "/app/dashboard", "/app/context"))
        for secret in (other["tid"], other["company"], other["gstin"], other["email"], other["name"], other["reg"], other["member"]):
            assert secret not in blob, f"leaked {secret}"


def test_switching_to_another_tenants_ids_is_refused_without_revealing_existence(two):
    a, b = two
    api = a["api"]
    for body in ({"tenant_id": b["tid"]}, {"company_id": b["company"]}, {"tenant_id": b["tid"], "company_id": b["company"]},
                 {"company_id": str(uuid.uuid4())}):
        r = api.post("/app/switch", body)
        assert r.status_code == 404, body
    r1 = api.post("/app/switch", {"company_id": b["company"]}).json()["error"]
    r2 = api.post("/app/switch", {"company_id": str(uuid.uuid4())}).json()["error"]
    assert r1["code"] == r2["code"] and r1["message"] == r2["message"]           # same answer: real-but-foreign vs non-existent
    assert api.get("/app/context").json()["tenant"]["id"] == a["tid"]            # session unchanged


def test_foreign_ids_in_urls_return_404_for_every_write(two):
    a, b = two
    api = a["api"]
    assert api.patch(f"/app/gst-registrations/{b['reg']}", {"filing_frequency": "monthly"}).status_code == 404
    assert api.patch(f"/app/gst-registrations/{b['reg']}", {"status": "cancelled"}).status_code == 404
    assert api.patch(f"/app/users/{b['member']}", {"status": "disabled"}).status_code == 404
    assert api.patch(f"/app/users/{b['member']}", {"role": "salesperson"}).status_code == 404
    assert api.delete(f"/app/users/invitations/{b['invite']}").status_code == 404
    assert api.put(f"/app/roles/{b['role']}", {"name": "pwned", "permissions": []}).status_code == 404
    assert api.delete(f"/app/roles/{b['role']}").status_code == 404
    # ... and B's data is untouched
    assert b["api"].get("/app/gst-registrations").json()["items"][0]["status"] == "active"
    assert b["api"].get("/app/users").json()["members"][0]["status"] == "active"
    assert len(b["api"].get("/app/users").json()["invitations"]) == 1
    assert b["api"].get("/app/roles").json()["roles"][-1]["label"] == "bravo role"


def test_client_supplied_tenant_headers_and_parameters_are_ignored(two):
    a, b = two
    api = a["api"]
    for headers in ({"X-Tenant-Id": b["tid"]}, {"X-Company-Id": b["company"]}, {"Tenant-Id": b["tid"]}, {"X-Forwarded-Tenant": b["tid"]}):
        ctx = api.get("/app/context", headers=headers).json()
        assert ctx["tenant"]["id"] == a["tid"]
    got = api.get(f"/app/company?tenant_id={b['tid']}&company_id={b['company']}").json()
    assert got["name"] == a["name"]
    logs = api.get("/app/audit-logs", params={"tenant_id": b["tid"]}).json()["items"]
    assert logs and all(b["tid"] not in str(i) for i in logs)
    # a forged body field is not a way in either
    r = api.patch("/app/company", {"tenant_id": b["tid"], "id": b["company"], "description": "attempted cross-tenant write"})
    assert r.status_code == 200
    assert b["api"].get("/app/company").json()["description"] != "attempted cross-tenant write"


def test_an_admin_or_client_cookie_cannot_cross_between_environments(two, admin_api):
    a, b = two
    admin_login(admin_api, create_admin("super_admin"))
    assert a["api"].get(f"/admin/clients/{b['tid']}").status_code == 401
    assert admin_api.get("/app/company").status_code == 401


def test_removed_member_loses_access_immediately_and_cannot_use_old_session(two, make_api, unique_email):
    a, _b = two
    api = a["api"]
    staff_email = unique_email("staff")
    api.post("/app/users/invite", {"email": staff_email, "role": "accountant"})
    token = extract_link_token(latest_mail(api, staff_email, "user_invitation")["body"])
    staff = make_api()
    register(staff, staff_email)
    verify_with_otp(staff, staff_email)
    assert staff.post("/app/invitations/accept", {"token": token}).status_code == 200
    assert staff.get("/app/dashboard").status_code == 200
    member = next(m for m in api.get("/app/users").json()["members"] if m["email"] == staff_email)
    assert api.patch(f"/app/users/{member['id']}", {"status": "disabled"}).status_code == 200
    r = staff.get("/app/dashboard")                                              # same cookie, no re-login
    assert r.status_code == 403 and r.json()["error"]["code"] == "membership_revoked"
    assert staff.get("/app/company").status_code == 403


def test_invitation_token_is_bound_to_the_invited_email_and_single_use(two, make_api, unique_email):
    a, b = two
    api = a["api"]
    email = unique_email("inv")
    api.post("/app/users/invite", {"email": email, "role": "salesperson"})
    token = extract_link_token(latest_mail(api, email, "user_invitation")["body"])
    intruder = make_api()
    onboard(intruder, unique_email("intruder"), __import__("tests.helpers", fromlist=["x"]).bootstrap_plans()["free-trial"]["id"])
    r = intruder.post("/app/invitations/accept", {"token": token})
    assert r.status_code == 403 and r.json()["error"]["code"] == "invitation_email_mismatch"
    # tampering with the tenant part of the token fails too
    forged = b["tid"].replace("-", "") + "." + token.split(".", 1)[1]
    assert intruder.post("/app/invitations/accept", {"token": forged}).status_code == 422
    invitee = make_api()
    register(invitee, email)
    verify_with_otp(invitee, email)
    assert invitee.post("/app/invitations/accept", {"token": token}).status_code == 200
    assert invitee.post("/app/invitations/accept", {"token": token}).status_code == 422       # single use


# ---------------------------------------------------------------------------------------------- layer 2: the DATABASE (RLS)
TENANT_TABLES = ["companies", "branches", "legal_entities", "gst_registrations", "company_settings", "financial_years", "account_groups",
                 "ledgers", "voucher_types", "units", "stock_groups", "roles", "role_permissions", "user_invitations", "company_users",
                 "company_user_branches", "subscriptions", "licenses", "license_entitlements", "subscription_events", "tenant_members"]


@pytest.mark.parametrize("table", TENANT_TABLES)
def test_rls_context_a_sees_only_a_and_no_context_sees_nothing(two, table):
    a, b = two
    count = lambda **ctx: db_exec(f"SELECT count(*) FROM {table}", platform=False, **ctx)[0][0]
    mine = count(tenant_id=a["tid"])
    theirs = db_exec(f"SELECT count(*) FROM {table} WHERE tenant_id = :t", {"t": b["tid"]}, platform=False, tenant_id=a["tid"])[0][0]
    assert theirs == 0, f"{table}: tenant A can read tenant B rows"
    assert db_exec(f"SELECT count(*) FROM {table} WHERE tenant_id <> :t", {"t": a["tid"]}, platform=False, tenant_id=a["tid"])[0][0] == 0
    assert count() == 0, f"{table}: rows visible with NO context"
    if table != "company_user_branches":          # (no branch-scoped users exist yet)
        assert mine > 0, f"{table}: tenant A cannot see its OWN rows - the test would be vacuous"


def test_rls_tenants_table_only_exposes_own_row(two):
    a, b = two
    rows = db_exec("SELECT id FROM tenants", platform=False, tenant_id=a["tid"])
    assert [str(r[0]) for r in rows] == [a["tid"]]
    assert db_exec("SELECT count(*) FROM tenants", platform=False)[0][0] == 0
    # a user context (no tenant) sees only the tenants they are a member of
    rows = db_exec("SELECT id FROM tenants", platform=False, user_id=a["user"])
    assert [str(r[0]) for r in rows] == [a["tid"]]
    members = db_exec("SELECT tenant_id FROM tenant_members", platform=False, user_id=a["user"])
    assert {str(r[0]) for r in members} == {a["tid"]}


def test_rls_blocks_cross_tenant_updates_and_deletes_silently_affecting_zero_rows(two):
    a, b = two
    for sql in ("UPDATE companies SET name = 'HACKED' WHERE tenant_id = :t", "DELETE FROM branches WHERE tenant_id = :t",
                "UPDATE gst_registrations SET status = 'cancelled' WHERE tenant_id = :t", "DELETE FROM ledgers WHERE tenant_id = :t",
                "UPDATE account_groups SET name = 'x' WHERE tenant_id = :t", "DELETE FROM tenant_members WHERE tenant_id = :t",
                "UPDATE roles SET name = 'x' WHERE tenant_id = :t"):
        assert db_exec(sql, {"t": b["tid"]}, platform=False, tenant_id=a["tid"]) == 0, sql
    assert b["api"].get("/app/company").json()["name"] == b["name"]
    assert db_exec("SELECT count(*) FROM ledgers WHERE tenant_id = :t", {"t": b["tid"]}, platform=False, tenant_id=b["tid"])[0][0] > 20


def test_rls_blocks_cross_tenant_inserts(two):
    a, b = two
    rls_denied(lambda: db_exec("INSERT INTO account_groups (tenant_id, company_id, name, nature) VALUES (:t, :c, 'Injected', 'asset')",
                               {"t": b["tid"], "c": b["company"]}, platform=False, tenant_id=a["tid"]))
    b_entity = db_exec("SELECT id FROM legal_entities WHERE tenant_id = :t", {"t": b["tid"]}, platform=False, tenant_id=b["tid"])[0][0]
    rls_denied(lambda: db_exec("INSERT INTO companies (tenant_id, legal_entity_id, name) VALUES (:t, :e, 'Injected Co')",
                               {"t": b["tid"], "e": str(b_entity)}, platform=False, tenant_id=a["tid"]))
    # no context at all: inserts refused as well, even into the tenant's own id
    rls_denied(lambda: db_exec("INSERT INTO account_groups (tenant_id, company_id, name, nature) VALUES (:t, :c, 'Injected', 'asset')",
                               {"t": a["tid"], "c": a["company"]}, platform=False))


def test_composite_foreign_keys_make_cross_tenant_references_impossible_even_when_rls_is_satisfied(two):
    """RLS is satisfied (we are inside tenant A) but the row would point at tenant B's parent: the FOREIGN KEY refuses."""
    a, b = two
    with pytest.raises((IntegrityError, DBAPIError)) as e:
        db_exec("INSERT INTO branches (tenant_id, company_id, name) VALUES (:t, :c, 'Smuggled branch')",
                {"t": a["tid"], "c": b["company"]}, platform=False, tenant_id=a["tid"])
    assert "foreign key" in str(e.value).lower()
    b_entity = db_exec("SELECT id FROM legal_entities WHERE tenant_id = :t", {"t": b["tid"]}, platform=False, tenant_id=b["tid"])[0][0]
    with pytest.raises((IntegrityError, DBAPIError)) as e:
        db_exec("INSERT INTO gst_registrations (tenant_id, legal_entity_id, gstin, state_code, registration_type) VALUES (:t, :e, :g, '33', 'regular')",
                {"t": a["tid"], "e": str(b_entity), "g": make_gstin("33", "ZZZPZ9999Z")}, platform=False, tenant_id=a["tid"])
    assert "foreign key" in str(e.value).lower()


def test_a_tenant_can_never_write_its_own_entitlements(two):
    """Subscriptions, licences and entitlements are writable only in platform scope (admin console, webhooks, jobs)."""
    a, _b = two
    t = a["tid"]
    assert db_exec("UPDATE subscriptions SET status = 'active', expires_at = NULL WHERE tenant_id = :t", {"t": t}, platform=False, tenant_id=t) == 0
    assert db_exec("UPDATE licenses SET type = 'lifetime', expires_at = NULL WHERE tenant_id = :t", {"t": t}, platform=False, tenant_id=t) == 0
    assert db_exec("UPDATE license_entitlements SET value_int = 999999 WHERE tenant_id = :t AND key = 'limit.users'", {"t": t}, platform=False, tenant_id=t) == 0
    assert db_exec("DELETE FROM subscriptions WHERE tenant_id = :t", {"t": t}, platform=False, tenant_id=t) == 0
    rls_denied(lambda: db_exec("INSERT INTO subscription_events (tenant_id, event_type, actor_type) VALUES (:t, 'forged', 'system')",
                               {"t": t}, platform=False, tenant_id=t))
    rls_denied(lambda: db_exec("INSERT INTO license_entitlements (license_id, key, tenant_id, value_int) "
                               "SELECT id, 'bonus.users', tenant_id, 9999 FROM licenses WHERE tenant_id = :t", {"t": t}, platform=False, tenant_id=t))
    assert a["api"].get("/app/context").json()["license"]["license_type"] == "trial"
    # a tenant cannot approve / reactivate itself either
    assert db_exec("UPDATE tenants SET status = 'active', approval_status = 'approved' WHERE id = :t", {"t": t}, platform=False, tenant_id=t) == 0


def test_platform_scope_can_read_profile_data_but_not_write_it_and_never_touches_books(two):
    a, b = two
    t = a["tid"]
    assert db_exec("SELECT count(*) FROM companies WHERE tenant_id = :t", {"t": t}, platform=True)[0][0] == 1
    assert db_exec("UPDATE companies SET name = 'x' WHERE tenant_id = :t", {"t": t}, platform=True) == 0
    assert db_exec("DELETE FROM gst_registrations WHERE tenant_id = :t", {"t": t}, platform=True) == 0
    for books in ("ledgers", "account_groups", "voucher_types", "financial_years", "units", "stock_groups"):
        assert db_exec(f"SELECT count(*) FROM {books}", platform=True)[0][0] == 0, books
        rls_denied(lambda books=books: db_exec(f"INSERT INTO {books} (tenant_id, company_id) VALUES (:t, :c)", {"t": t, "c": a["company"]}, platform=True))
    # but it CAN manage entitlements
    assert db_exec("UPDATE subscriptions SET note = 'admin note' WHERE tenant_id = :t", {"t": t}, platform=True) == 1


def test_audit_log_is_tenant_scoped_and_append_only_at_the_database(two):
    a, b = two
    assert db_exec("SELECT count(*) FROM audit_logs WHERE tenant_id = :t", {"t": b["tid"]}, platform=False, tenant_id=a["tid"])[0][0] == 0
    assert db_exec("SELECT count(*) FROM audit_logs", platform=False)[0][0] == 0
    rls_denied(lambda: db_exec("INSERT INTO audit_logs (chain_key, tenant_id, actor_type, action, prev_hash, hash, created_at) "
                               "VALUES (CAST(:t AS text), CAST(:t AS uuid), 'user', 'forged', 'x', 'y', now())", {"t": b["tid"]}, platform=False, tenant_id=a["tid"]))
    # the application role has no UPDATE / DELETE / TRUNCATE privilege on the audit log at all, in ANY scope
    for sql in ("UPDATE audit_logs SET action = 'edited' WHERE tenant_id = :t", "DELETE FROM audit_logs WHERE tenant_id = :t", "TRUNCATE audit_logs"):
        for platform in (False, True):
            rls_denied(lambda sql=sql, platform=platform: db_exec(sql, {"t": a["tid"]} if ":t" in sql else {}, platform=platform, tenant_id=a["tid"]),
                       expect="permission denied")
    rls_denied(lambda: db_exec("UPDATE subscription_events SET event_type = 'x'", platform=True), expect="permission denied")
    rls_denied(lambda: db_exec("DELETE FROM subscription_events", platform=True), expect="permission denied")


def test_onboarding_drafts_are_private_to_their_user(two):
    a, b = two
    assert db_exec("SELECT count(*) FROM onboarding_drafts WHERE user_id = :u", {"u": b["user"]}, platform=False, user_id=a["user"])[0][0] == 0
    assert db_exec("SELECT count(*) FROM onboarding_drafts WHERE user_id = :u", {"u": a["user"]}, platform=False, user_id=a["user"])[0][0] == 1
    assert db_exec("UPDATE onboarding_drafts SET step_data = '{}' WHERE user_id = :u", {"u": b["user"]}, platform=False, user_id=a["user"]) == 0


def test_runtime_database_role_cannot_bypass_rls():
    row = db_exec("SELECT r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user", platform=False)[0]
    assert row == (False, False)
    forced = db_exec("SELECT relname FROM pg_class WHERE relkind = 'r' AND relrowsecurity AND NOT relforcerowsecurity AND relnamespace = 'public'::regnamespace", platform=False)
    assert forced == [], f"RLS enabled but not FORCED on: {forced}"
    owner = db_exec("SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename = 'companies' AND tableowner = current_user", platform=False)[0][0]
    assert owner == 0   # the runtime role does not own the tables
    res = {r[0] for r in db_exec("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND rowsecurity", platform=False)}
    assert set(TENANT_TABLES) <= res | {"tenant_members"}
    assert {"tenants", "audit_logs", "onboarding_drafts", "admin_grants", "admin_notes", "ledgers"} <= res

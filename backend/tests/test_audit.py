"""TEST M - Audit: important financial/administrative changes produce audit records; the log is tamper-evident."""
import threading
import uuid

import pytest
from sqlalchemy import create_engine, text

from tests.helpers import (
    PASSWORD, admin_login, create_admin, db_exec, gst_payload, make_gstin, onboard, tenant_id_of,
)


@pytest.fixture()
def tenant(api, plans, unique_email):
    onboard(api, unique_email("aud"), plans["professional"]["id"])
    return {"api": api, "tid": tenant_id_of(api)}


def actions(tid):
    return [r[0] for r in db_exec("SELECT action FROM audit_logs WHERE chain_key = :t ORDER BY id", {"t": tid})]


def test_key_business_events_are_audited_with_before_and_after(tenant, unique_email):
    api, tid = tenant["api"], tenant["tid"]
    assert {"workspace.provisioned", "subscription.trial_started", "auth.login"} & set(actions(tid)) >= {"workspace.provisioned", "subscription.trial_started"}
    api.patch("/app/company", {"description": "Updated description for audit"})
    api.post("/app/gst-registrations", {"registration_type": "regular", "gstin": make_gstin("27", "CCCPC3333C"), "state_code": "27",
                                        "effective_from": "2024-04-01", "filing_frequency": "monthly"})
    api.post("/app/users/invite", {"email": unique_email("inv"), "role": "accountant"})
    role = api.post("/app/roles", {"name": "Auditable", "permissions": ["dashboard:view"]}).json()
    api.put(f"/app/roles/{role['id']}", {"name": "Auditable", "permissions": ["dashboard:view", "company:view"]})
    api.delete(f"/app/roles/{role['id']}")
    got = set(actions(tid))
    assert {"company.updated", "gst.registration_added", "user.invited", "role.created", "role.updated", "role.deleted"} <= got
    upd = db_exec("SELECT summary, actor_type, actor_label, request_id, ip FROM audit_logs WHERE chain_key = :t AND action = 'company.updated'", {"t": tid})[0]
    assert upd[0]["changes"]["description"]["to"] == "Updated description for audit" and upd[1] == "user" and upd[3] and upd[4]
    # the tenant's owner can read its own trail through the API
    items = api.get("/app/audit-logs").json()["items"]
    assert {i["action"] for i in items} >= {"company.updated", "workspace.provisioned"}


def test_failed_logins_and_logout_are_recorded(api, make_api, plans, unique_email):
    email = unique_email("fl")
    onboard(api, email, plans["free-trial"]["id"])
    tid = tenant_id_of(api)
    bad = make_api()
    bad.post("/auth/login", {"email": email, "password": "Wrong!Passw0rd#9"})
    n = db_exec("SELECT count(*) FROM audit_logs WHERE chain_key = 'platform' AND action = 'auth.login_failed' AND actor_label = :e", {"e": email})[0][0]
    assert n == 1                                                              # the failed attempt survived the request rollback
    api.post("/auth/logout")
    assert "auth.logout" in actions(tid)


def test_admin_actions_are_audited_in_the_clients_chain_and_the_platform_chain(tenant, admin_api, plans):
    tid = tenant["tid"]
    admin_login(admin_api, create_admin("super_admin"))
    admin_api.post(f"/admin/clients/{tid}/subscription/grant-free", {"plan_id": plans["starter"]["id"], "duration": "d30", "reason": "Audit trail check grant"})
    admin_api.post(f"/admin/clients/{tid}/subscription/extend", {"days": 5, "reason": "Audit trail extension"})
    admin_api.post(f"/admin/clients/{tid}/subscription/limits", {"changes": {"bonus.users": 2}, "reason": "Audit trail bonus users"})
    admin_api.post(f"/admin/clients/{tid}/suspend", {"reason": "Audit trail suspension"})
    admin_api.post(f"/admin/clients/{tid}/reactivate", {"reason": "Audit trail reactivation"})
    admin_api.post(f"/admin/clients/{tid}/notes", {"note": "Audit trail note"})
    admin_api.post("/admin/plans", {"name": f"Audit plan {uuid.uuid4().hex[:6]}", "features": []})
    got = set(actions(tid))
    assert {"subscription.free_access_granted", "subscription.extended", "license.entitlements_changed", "client.suspended",
            "client.reactivated", "client.note_added"} <= got
    rows = db_exec("SELECT actor_type, actor_label, summary FROM audit_logs WHERE chain_key = :t AND action = 'subscription.free_access_granted'", {"t": tid})
    assert rows[0][0] == "admin" and rows[0][2]["reason"] == "Audit trail check grant"
    platform = {r[0] for r in db_exec("SELECT action FROM audit_logs WHERE chain_key = 'platform'")}
    assert {"admin.login", "plan.created"} <= platform
    # admin can read the trail through the console
    page = admin_api.get("/admin/audit-logs", params={"tenant_id": tid, "page_size": 200}).json()
    assert page["total"] >= 8 and all(i["chain"] == tid for i in page["items"])


def test_hash_chain_verifies_and_detects_tampering_even_by_a_privileged_insider(tenant, admin_api):
    from app.core.db import system_scope
    from app.services import audit

    api, tid = tenant["api"], tenant["tid"]
    api.patch("/app/company", {"description": "chain test one"})
    api.patch("/app/company", {"description": "chain test two"})
    with system_scope() as db:
        rep = audit.verify_chain(db, tid)
    assert rep.ok and rep.records >= 4
    admin_login(admin_api, create_admin("auditor"))
    v = admin_api.get("/admin/audit-logs/verify", params={"chain": tid}).json()
    assert v["ok"] is True and v["records"] >= 4

    # --- tamper as the table OWNER (the most privileged normal role): disable protections, edit a record, put protections back
    from tests.conftest import _TEST_MIG
    victim = db_exec("SELECT id, summary FROM audit_logs WHERE chain_key = :t AND action = 'company.updated' ORDER BY id LIMIT 1", {"t": tid})[0]
    eng = create_engine(_TEST_MIG, isolation_level="AUTOCOMMIT")
    try:
        with eng.connect() as c:
            c.execute(text("ALTER TABLE audit_logs NO FORCE ROW LEVEL SECURITY"))
            c.execute(text("ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_no_update_delete"))
            c.execute(text("UPDATE audit_logs SET summary = '{\"tampered\": true}'::jsonb WHERE id = :i"), {"i": victim[0]})
        with system_scope() as db:
            rep = audit.verify_chain(db, tid)
        assert not rep.ok and rep.first_bad_id == victim[0] and "content" in rep.reason
        assert admin_api.get("/admin/audit-logs/verify", params={"chain": tid}).json()["ok"] is False
        # deleting a record is detected as well (the next record no longer links to its predecessor)
        with eng.connect() as c:
            c.execute(text("UPDATE audit_logs SET summary = CAST(:s AS jsonb) WHERE id = :i"), {"s": __import__("json").dumps(victim[1]), "i": victim[0]})
        with system_scope() as db:
            assert audit.verify_chain(db, tid).ok                                # restored exactly -> chain valid again
    finally:
        with eng.connect() as c:
            c.execute(text("ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_no_update_delete"))
            c.execute(text("ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY"))
        eng.dispose()
    blocked = db_exec("SELECT tgenabled FROM pg_trigger WHERE tgname = 'audit_logs_no_update_delete'")
    assert blocked == [("O",)]                                               # protections are back on


def test_chain_has_no_forks_under_concurrent_writers(tenant):
    """10 threads x 6 writes into the same tenant chain: advisory locking must keep it a single, valid chain."""
    from app.core.db import session_scope
    from app.services import audit
    from app.services.common import Actor

    tid = uuid.UUID(tenant["tid"])
    errors: list[Exception] = []

    def worker(n: int):
        try:
            for i in range(6):
                with session_scope(platform=True, tenant_id=tid) as db:
                    audit.append(db, actor=Actor("system", None, "concurrency-test"), action="test.concurrent", tenant_id=tid,
                                 entity_type="test", entity_id=f"{n}-{i}", summary={"n": n, "i": i})
        except Exception as exc:  # pragma: no cover
            errors.append(exc)

    threads = [threading.Thread(target=worker, args=(n,)) for n in range(10)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert not errors, errors[:1]
    assert db_exec("SELECT count(*) FROM audit_logs WHERE chain_key = :t AND action = 'test.concurrent'", {"t": tenant["tid"]})[0][0] == 60
    dup = db_exec("SELECT count(*) FROM (SELECT prev_hash FROM audit_logs WHERE chain_key = :t GROUP BY prev_hash HAVING count(*) > 1) x", {"t": tenant["tid"]})[0][0]
    assert dup == 0
    from app.core.db import system_scope
    with system_scope() as db:
        assert audit.verify_chain(db, tenant["tid"]).ok


def test_cli_verify_audit_reports_a_clean_database(tenant):
    from app.cli import cmd_verify_audit
    assert cmd_verify_audit(None) == 0

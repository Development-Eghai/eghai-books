"""TEST K - Permissions: roles restrict what users can see and do, enforced by the server."""
import pytest

from tests.helpers import (
    admin_login, create_admin, extract_link_token, latest_mail, onboard, register, tenant_id_of, verify_with_otp,
)


@pytest.fixture()
def business(api, make_api, plans, unique_email):
    """An owner on the Professional plan plus a helper that adds a signed-in member with any role."""
    onboard(api, unique_email("owner"), plans["professional"]["id"])

    def add(role: str):
        email = unique_email(role.replace(":", ""))
        assert api.post("/app/users/invite", {"email": email, "role": role}).status_code == 201
        token = extract_link_token(latest_mail(api, email, "user_invitation")["body"])
        member = make_api()
        register(member, email)
        verify_with_otp(member, email)
        assert member.post("/app/invitations/accept", {"token": token}).status_code == 200
        return member
    return {"owner": api, "add": add}


def test_salesperson_cannot_see_financials_or_restricted_screens(business):
    sales = business["add"]("salesperson")
    d = sales.get("/app/dashboard")
    assert d.status_code == 200
    assert d.json()["financials"] is None and d.json()["financials_restricted"] is True     # no profit/receivable figures for sales staff
    ctx = sales.get("/app/context").json()
    assert ctx["role"]["key"] == "salesperson"
    assert "sales_invoice:create" in ctx["permissions"] and "report_financial:view" not in ctx["permissions"]
    for path in ("/app/audit-logs", "/app/users", "/app/roles", "/app/subscription", "/app/gst-registrations", "/app/company"):
        r = sales.get(path)
        assert r.status_code == 403 and r.json()["error"]["code"] == "permission_denied", path
    assert r.json()["error"]["details"]["permission"]
    assert sales.patch("/app/company", {"description": "nope"}).status_code == 403
    assert sales.post("/app/users/invite", {"email": "x@example.com", "role": "manager"}).status_code == 403
    assert sales.post("/app/gst-registrations", {"registration_type": "regular"}).status_code in (403, 422)


def test_accountant_sees_financials_block_but_cannot_manage_users_or_billing(business):
    acc = business["add"]("accountant")
    d = acc.get("/app/dashboard").json()
    assert d["financials_restricted"] is False and d["financials"]["available"] is True and d["financials"]["has_transactions"] is False   # allowed to see; books are empty
    assert acc.get("/app/company").status_code == 200 and acc.get("/app/gst-registrations").status_code == 200
    assert acc.get("/app/users").status_code == 403 and acc.get("/app/subscription").status_code == 403
    assert acc.get("/app/audit-logs").status_code == 403


def test_auditor_reads_audit_trail_but_cannot_change_anything(business):
    aud = business["add"]("auditor")
    assert aud.get("/app/audit-logs").status_code == 200 and aud.get("/app/company").status_code == 200
    assert aud.patch("/app/company", {"description": "auditors cannot edit"}).status_code == 403
    assert aud.post("/app/users/invite", {"email": "y@example.com", "role": "auditor"}).status_code == 403


def test_the_inventory_manager_role_is_offered_and_unbuilt_areas_are_not(business):
    owner = business["owner"]
    keys = {r["key"] for r in owner.get("/app/roles").json()["roles"] if r["system"]}
    assert {"inventory_manager", "accountant", "salesperson", "auditor"} <= keys
    assert owner.post("/app/users/invite", {"email": "inv.person@example.com", "role": "inventory_manager"}).status_code != 422
    cat = {r["key"] for r in owner.get("/app/permissions-catalogue").json()["resources"]}
    assert not cat & {"warehouse", "barcode", "serial", "sales_order", "purchase_order"} and "quotation" in cat
    assert {"credit_note", "debit_note", "banking", "expense", "stock", "report_stock"} <= cat


def test_custom_role_grants_exactly_what_it_lists(business):
    owner = business["owner"]
    r = owner.post("/app/roles", {"name": "Front Desk", "description": "Counter staff", "permissions": ["dashboard:view", "customer:view"]})
    assert r.status_code == 201
    desk = business["add"](r.json()["key"])
    perms = desk.get("/app/context").json()["permissions"]
    assert sorted(perms) == ["customer:view", "dashboard:view"]
    assert desk.get("/app/dashboard").status_code == 200 and desk.get("/app/company").status_code == 403
    # editing the role takes effect on the next request (permissions are never cached in the session)
    owner.put(f"/app/roles/{r.json()['id']}", {"name": "Front Desk", "permissions": ["dashboard:view", "company:view"]})
    assert desk.get("/app/company").status_code == 200
    # a role in use cannot be deleted; unknown permission codes are rejected
    assert owner.delete(f"/app/roles/{r.json()['id']}").status_code == 409
    assert owner.post("/app/roles", {"name": "Bad", "permissions": ["everything:do"]}).status_code == 422


def test_owner_is_protected_and_nobody_can_assign_owner(business, unique_email):
    owner = business["owner"]
    owner_member = next(m for m in owner.get("/app/users").json()["members"] if m["is_owner"])
    assert owner.patch(f"/app/users/{owner_member['id']}", {"role": "auditor"}).status_code == 403
    assert owner.patch(f"/app/users/{owner_member['id']}", {"status": "disabled"}).status_code == 403
    assert owner.post("/app/users/invite", {"email": unique_email(), "role": "owner"}).status_code == 422
    admin_m = business["add"]("administrator")
    assert admin_m.get("/app/users").status_code == 200                       # administrators manage users ...
    assert admin_m.get("/app/subscription").status_code == 200                # ... may VIEW the subscription ...
    assert not [p for p in admin_m.get("/app/context").json()["permissions"] if p.startswith("billing:")]   # ... but never manage billing
    mem = next(m for m in owner.get("/app/users").json()["members"] if m["role"] == "administrator")
    assert owner.patch(f"/app/users/{mem['id']}", {"role": "owner"}).status_code == 422
    assert admin_m.patch(f"/app/users/{owner_member['id']}", {"role": "auditor"}).status_code == 403


def test_users_cannot_change_their_own_role(business):
    mgr = business["add"]("administrator")
    me = next(m for m in mgr.get("/app/users").json()["members"] if m["role"] == "administrator")
    r = mgr.patch(f"/app/users/{me['id']}", {"role": "owner"})
    assert r.status_code in (403, 422)
    assert mgr.get("/app/context").json()["role"]["key"] == "administrator"


def test_read_endpoints_require_authentication(api):
    for path in ("/app/context", "/app/dashboard", "/app/company", "/app/users", "/app/subscription", "/app/audit-logs", "/onboarding"):
        assert api.get(path).status_code == 401, path


def test_a_role_referenced_by_an_invitation_cannot_be_deleted_and_says_why(business):
    owner = business["owner"]
    role = owner.post("/app/roles", {"name": "Temp Desk", "permissions": ["dashboard:view"]}).json()
    assert owner.post("/app/users/invite", {"email": "pending.person@example.com", "role": role["key"]}).status_code == 201
    r = owner.delete(f"/app/roles/{role['id']}")
    assert r.status_code == 409 and "invitation" in r.json()["error"]["message"].lower()
    assert owner.get("/app/roles").status_code == 200 and any(x["id"] == role["id"] for x in owner.get("/app/roles").json()["roles"] if "id" in x)


def test_global_search_only_covers_what_the_role_may_see(business):
    from tests.test_books_flow import mk_supplier
    mk_supplier(business["owner"], "Zeta Supplies")
    assert any(h["type"] == "supplier" for h in business["owner"].get("/app/search", params={"q": "Zeta"}).json()["results"])
    sales = business["add"]("salesperson")                       # no supplier:view
    r = sales.get("/app/search", params={"q": "Zeta"})
    assert r.status_code == 200 and r.json()["results"] == []

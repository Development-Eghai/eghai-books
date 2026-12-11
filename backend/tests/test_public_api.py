"""Public API (/api/public/v1): plan gating, keys shown once, read vs write scope, safe retries (Idempotency-Key),
revocation, no cookie access, and one business never seeing another's data."""
import uuid

import pytest
from sqlalchemy import select

from tests.helpers import Api, onboard
from tests.test_books_flow import L, biz, mk_customer, mk_item, ok, sale_body  # noqa: F401  (biz is a fixture)

P = "/api/public/v1"


def enable_api(api) -> None:
    """What eGhai staff do in the admin console: switch 'API access' on for this business's licence."""
    from app.core.db import system_scope
    from app.models.subscriptions import LicenseEntitlement
    from app.services import licensing
    tid = uuid.UUID(ok(api.get("/auth/me"))["workspace"]["tenant"]["id"])
    with system_scope() as db:
        lic = licensing.evaluate(db, tid).license_id
        row = db.execute(select(LicenseEntitlement).where(LicenseEntitlement.license_id == lic,
                                                          LicenseEntitlement.key == "feature.api_access")).scalar_one_or_none()
        if row is None:
            db.add(LicenseEntitlement(license_id=lic, tenant_id=tid, key="feature.api_access", value_bool=True))
        else:
            row.value_bool = True


@pytest.fixture()
def ext():
    """Another program: no cookies, only the API key."""
    from app.main import app
    with Api(app) as a:
        yield a


def bearer(key: str, **extra) -> dict:
    return {"Authorization": f"Bearer {key}", **extra}


def new_key(api, scope="read_write", name="Shop sync") -> str:
    return ok(api.post("/app/api-keys", {"name": name, "scope": scope}), 201)["key"]


def test_keys_need_the_plan_feature_and_are_shown_only_once(biz, ext):
    assert biz.post("/app/api-keys", {"name": "Shop sync", "scope": "read"}).status_code == 403          # plan without API access
    assert ok(biz.get("/app/api-keys"))["available"] is False
    enable_api(biz)
    created = ok(biz.post("/app/api-keys", {"name": "Shop sync", "scope": "read"}), 201)
    assert created["key"].startswith("egb_") and created["prefix"] == created["key"][:12] and created["status"] == "active"
    listed = ok(biz.get("/app/api-keys"))["items"]
    assert [k["prefix"] for k in listed] == [created["prefix"]] and "key" not in listed[0]                # never shown again
    me = ok(ext.get(f"{P}/me", headers=bearer(created["key"])))
    assert me["key"]["scope"] == "read" and me["company"]["name"] and me["acting_as"]


def test_read_keys_only_read_and_write_keys_create_invoices_once(biz, ext):
    enable_api(biz)
    read, write = new_key(biz, "read", "Reports"), new_key(biz)
    assert ok(ext.get(f"{P}/items", headers=bearer(read)))["total"] == 0
    r = ext.post(f"{P}/items", {"name": "Tea 250g", "unit": "Nos"}, headers=bearer(read))
    assert r.status_code == 403 and r.json()["error"]["code"] == "api_key_read_only"

    cam = ok(ext.post(f"{P}/items", {"name": "CCTV Camera", "unit": "Nos", "hsn_sac": "85258090", "gst_rate": "18", "sale_price": "1000",
                                    "barcode": "8901234567893"}, headers=bearer(write)), 201)
    assert ok(ext.get(f"{P}/items/by-barcode", params={"code": "8901234567893"}, headers=bearer(write)))["id"] == cam["id"]
    c = mk_customer(biz)
    body = sale_body(c, [L(cam, "2")], post=True)
    first = ext.post(f"{P}/sales-invoices", body, headers=bearer(write, **{"Idempotency-Key": "order-1001"}))
    assert first.status_code == 201 and first.json()["status"] == "posted" and first.json()["grand_total"] == "2360.00"
    again = ext.post(f"{P}/sales-invoices", body, headers=bearer(write, **{"Idempotency-Key": "order-1001"}))
    assert again.status_code == 201 and again.json()["id"] == first.json()["id"] and again.headers["Idempotent-Replayed"] == "true"
    clash = ext.post(f"{P}/sales-invoices", sale_body(c, [L(cam, "3")], post=True), headers=bearer(write, **{"Idempotency-Key": "order-1001"}))
    assert clash.status_code == 409 and clash.json()["error"]["code"] == "idempotency_key_reused"
    assert ok(biz.get("/app/sales/invoices"))["total"] == 1                                              # the retry made no second invoice
    got = ok(ext.get(f"{P}/sales-invoices/{first.json()['id']}", headers=bearer(read)))
    assert got["number"] == first.json()["number"] and len(got["lines"]) == 1
    listed = ok(ext.get(f"{P}/sales-invoices", params={"status": "posted"}, headers=bearer(read)))
    assert [d["id"] for d in listed["items"]] == [first.json()["id"]]


def test_revoked_keys_and_browser_cookies_are_refused(biz, ext):
    enable_api(biz)
    created = ok(biz.post("/app/api-keys", {"name": "Old app", "scope": "read"}), 201)
    assert ext.get(f"{P}/me", headers=bearer(created["key"])).status_code == 200
    assert ok(biz.post(f"/app/api-keys/{created['id']}/revoke"))["status"] == "revoked"
    r = ext.get(f"{P}/me", headers=bearer(created["key"]))
    assert r.status_code == 401 and r.json()["error"]["code"] == "api_key_invalid"
    r = biz.get(f"{P}/me")                                                    # a signed-in browser session is not an API key
    assert r.status_code == 401 and r.json()["error"]["code"] == "api_key_missing"
    assert ext.get(f"{P}/me", headers=bearer("egb_" + "x" * 40)).status_code == 401


def test_a_key_only_ever_sees_its_own_business(biz, ext, plans, unique_email):
    from app.main import app
    enable_api(biz)
    c, cam = mk_customer(biz), mk_item(biz)
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "1")], post=True)), 201)
    with Api(app) as other:
        onboard(other, unique_email("other"), plans["professional"]["id"])
        enable_api(other)
        foreign = new_key(other, "read")
    assert ext.get(f"{P}/sales-invoices/{inv['id']}", headers=bearer(foreign)).status_code == 404
    assert ok(ext.get(f"{P}/customers", headers=bearer(foreign)))["total"] == 0
    assert ok(ext.get(f"{P}/sales-invoices", headers=bearer(foreign)))["total"] == 0


def test_the_api_describes_itself_for_postman(ext):
    spec = ok(ext.get(f"{P}/openapi.json"))
    assert spec["info"]["title"] == "eGhai Books public API" and "/public/v1/sales-invoices" in spec["paths"]
    assert spec["components"]["securitySchemes"]["apiKey"]["scheme"] == "bearer"


def test_gst_returns_are_readable_with_a_read_key(biz, ext):
    from tests.test_books_flow import TODAY
    enable_api(biz)
    read = new_key(biz, "read", "Accountant")
    ok(biz.post("/app/sales/invoices", sale_body(mk_customer(biz), [L(mk_item(biz), "2")], post=True)), 201)
    month = TODAY.strftime("%Y-%m")
    r1 = ok(ext.get(f"{P}/gst/gstr-1", params={"period": month, "frequency": "monthly"}, headers=bearer(read)))
    assert r1["applicable"] and r1["file"]["fp"] == TODAY.strftime("%m%Y") and len(r1["file"]["b2b"]) == 1
    assert r1["file_name"] == f"GSTR1_{r1['registration']['gstin']}_{TODAY.strftime('%m%Y')}.json"
    r3 = ok(ext.get(f"{P}/gst/gstr-3b", params={"period": month, "frequency": "monthly"}, headers=bearer(read)))
    assert r3["outward"][0]["box"] == "3.1(a)" and r3["outward"][0]["taxable"] == "2000.00"
    bad = ext.get(f"{P}/gst/gstr-1", params={"period": "11-2026"}, headers=bearer(read))
    assert bad.status_code == 422

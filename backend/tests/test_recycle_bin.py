"""Recycle Bin: deletes are recoverable for 30 days with the same ids, restores check for clashes and missing parents,
posted documents still cannot be deleted, and only owners / administrators can delete for good."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import update

from tests.helpers import extract_link_token, latest_mail, onboard, register, verify_with_otp
from tests.test_books_flow import L, biz, mk_customer, mk_item, ok, sale_body, tb  # noqa: F401  (biz is a fixture)

BIN = "/app/recycle-bin"


def entry(api, entity_id):
    return next(e for e in ok(api.get(BIN))["items"] if e["entity_id"] == entity_id)


def test_customer_goes_to_the_bin_with_its_ledger_and_comes_back_with_the_same_id(biz):
    c = mk_customer(biz, "Anand Stores")
    assert biz.delete(f"/app/customers/{c['id']}").status_code == 204
    assert biz.get(f"/app/customers/{c['id']}").status_code == 404
    assert not any(x["id"] == c["id"] for x in ok(biz.get("/app/customers"))["items"])
    e = entry(biz, c["id"])
    assert e["type_label"] == "Customer" and e["label"] == "Anand Stores" and e["days_left"] in (29, 30) and e["can_restore"]
    r = ok(biz.post(f"{BIN}/{e['id']}/restore"))
    assert r["entity_id"] == c["id"] and r["href"] == f"/app/customers/{c['id']}"
    assert ok(biz.get(f"/app/customers/{c['id']}"))["name"] == "Anand Stores"
    assert ok(biz.post("/app/sales/invoices", sale_body(c, [L(mk_item(biz))], post=True)), 201)["status"] == "posted"  # its ledger works
    assert not any(x["entity_id"] == c["id"] for x in ok(biz.get(BIN))["items"])
    # a clash: the name was reused while it was in the bin
    d = mk_customer(biz, "Bharat Agencies", registered=False)
    assert biz.delete(f"/app/customers/{d['id']}").status_code == 204
    mk_customer(biz, "Bharat Agencies", registered=False)
    r = biz.post(f"{BIN}/{entry(biz, d['id'])['id']}/restore")
    assert r.status_code == 409 and "same name" in r.json()["error"]["message"]
    # a party with an opening balance is not deleted silently
    o = mk_customer(biz, "Opening Co", registered=False, opening_balance="500.00", opening_type="Dr")
    r = biz.delete(f"/app/customers/{o['id']}")
    assert r.status_code == 409 and "opening balance" in r.json()["error"]["message"]


def test_drafts_and_quotations_come_back_with_their_lines_and_posted_documents_are_never_deleted(biz):
    c, cam = mk_customer(biz), mk_item(biz)
    d = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "3"), L(cam, "1", discount_percent="10")], reference_no="R-9")), 201)
    assert biz.delete(f"/app/sales/invoices/{d['id']}").status_code == 204
    e = entry(biz, d["id"])
    assert e["entity_type"] == "sales_invoice" and e["rows"] == 3 and "R-9" in e["detail"]
    ok(biz.post(f"{BIN}/{e['id']}/restore"))
    back = ok(biz.get(f"/app/sales/invoices/{d['id']}"))
    assert back["status"] == "draft" and back["grand_total"] == d["grand_total"] and [l["quantity"] for l in back["lines"]] == ["3", "1"]
    posted = ok(biz.post(f"/app/sales/invoices/{d['id']}/post"))
    assert biz.delete(f"/app/sales/invoices/{posted['id']}").status_code == 409            # posted: cancel, never delete
    # quotations keep their number; one that became an invoice stays on record
    q = ok(biz.post("/app/sales/quotations", sale_body(c, [L(cam)])), 201)
    assert biz.delete(f"/app/sales/quotations/{q['id']}").status_code == 204
    ok(biz.post(f"{BIN}/{entry(biz, q['id'])['id']}/restore"))
    assert ok(biz.get(f"/app/sales/quotations/{q['id']}"))["number"] == q["number"]
    ok(biz.post(f"/app/sales/quotations/{q['id']}/convert"), 201)
    assert biz.delete(f"/app/sales/quotations/{q['id']}").status_code == 409
    assert tb(biz)["rows"]                                                                     # the posted sale is untouched


def test_items_ledgers_and_groups_follow_the_rules_and_restore_in_order(biz):
    c, cam = mk_customer(biz), mk_item(biz)
    ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam)])), 201)                       # even a draft uses the item
    assert biz.delete(f"/app/items/{cam['id']}").status_code == 409
    spare = mk_item(biz, "Spare Cable", barcode="8901234567893")
    assert biz.delete(f"/app/items/{spare['id']}").status_code == 204
    ok(biz.post(f"{BIN}/{entry(biz, spare['id'])['id']}/restore"))
    assert ok(biz.get("/app/items/by-barcode?code=8901234567893"))["id"] == spare["id"]
    # ledgers: standard ones and ones with entries stay; an empty one goes, with its (then empty) group
    sales = next(l for l in ok(biz.get("/app/ledgers", params={"q": "Sales"}))["items"] if l["name"] == "Sales")
    assert biz.delete(f"/app/ledgers/{sales['id']}").status_code == 409
    groups = ok(biz.get("/app/account-groups"))["items"]
    parent = next(g for g in groups if g["name"] == "Indirect Expenses")
    grp = ok(biz.post("/app/account-groups", {"name": "Promotion", "parent_id": parent["id"]}), 201)
    led = ok(biz.post("/app/ledgers", {"name": "Pamphlets", "group_id": grp["id"]}), 201)
    assert biz.delete(f"/app/account-groups/{grp['id']}").status_code == 409                 # still has a ledger
    assert biz.delete(f"/app/ledgers/{led['id']}").status_code == 204
    assert biz.delete(f"/app/account-groups/{grp['id']}").status_code == 204
    r = biz.post(f"{BIN}/{entry(biz, led['id'])['id']}/restore")
    assert r.status_code == 409 and "Restore that first" in r.json()["error"]["message"]     # its group is in the bin too
    ok(biz.post(f"{BIN}/{entry(biz, grp['id'])['id']}/restore"))
    ok(biz.post(f"{BIN}/{entry(biz, led['id'])['id']}/restore"))
    assert any(l["id"] == led["id"] for l in ok(biz.get("/app/ledgers", params={"q": "Pamphlets"}))["items"])


def test_who_can_see_restore_and_purge_and_expiry(biz, make_api, plans, unique_email):
    email = unique_email("sales")
    assert biz.post("/app/users/invite", {"email": email, "role": "salesperson"}).status_code == 201
    token = extract_link_token(latest_mail(biz, email, "user_invitation")["body"])
    sp = make_api()
    register(sp, email)
    verify_with_otp(sp, email)
    assert sp.post("/app/invitations/accept", {"token": token}).status_code == 200
    assert sp.get(BIN).status_code == 403
    a, b = mk_customer(biz, "First Co", registered=False), mk_customer(biz, "Second Co", registered=False)
    for p in (a, b):
        assert biz.delete(f"/app/customers/{p['id']}").status_code == 204
    other = make_api()
    onboard(other, unique_email("other"), plans["professional"]["id"])
    ea = entry(biz, a["id"])
    assert ok(other.get(BIN))["total"] == 0 and other.post(f"{BIN}/{ea['id']}/restore").status_code == 404
    listing = ok(biz.get(BIN))
    assert listing["can_purge"] and listing["retention_days"] == 30
    assert biz.delete(f"{BIN}/{ea['id']}").status_code == 204                                # deleted for good
    assert biz.post(f"{BIN}/{ea['id']}/restore").status_code == 404
    # an entry past its 30 days disappears
    from app.core.db import system_scope
    from app.models.books import RecycleBinEntry
    eb = entry(biz, b["id"])
    with system_scope() as db:
        db.execute(update(RecycleBinEntry).where(RecycleBinEntry.entity_id == b["id"]).values(expires_at=datetime.now(timezone.utc) - timedelta(minutes=1)))
    assert not any(e["id"] == eb["id"] for e in ok(biz.get(BIN))["items"])
    c = mk_customer(biz, "Third Co", registered=False)
    assert biz.delete(f"/app/customers/{c['id']}").status_code == 204
    assert ok(biz.post(f"{BIN}/empty"))["removed"] >= 1 and ok(biz.get(BIN))["total"] == 0

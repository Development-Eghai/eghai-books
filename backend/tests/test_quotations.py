"""Quotations: numbered on save, same GST maths as an invoice, no effect on the books or stock, and "Convert to invoice"
makes one draft sales invoice (again only after that invoice is deleted or cancelled)."""
from datetime import timedelta

from tests.helpers import extract_link_token, latest_mail, onboard, register, verify_with_otp
from tests.test_books_flow import TODAY, L, biz, mk_customer, mk_item, mk_supplier, ok, sale_body, tb  # noqa: F401  (biz is a fixture)

Q = "/app/sales/quotations"


def test_quotation_is_numbered_priced_like_an_invoice_and_touches_no_books(biz):
    c, cam = mk_customer(biz), mk_item(biz)
    body = sale_body(c, [L(cam, "5", discount_percent="2")], reference_no="ENQ-7", terms="Valid for 15 days")
    q1 = ok(biz.post(Q, body), 201)
    inv_preview = ok(biz.post("/app/sales/invoices/preview", body))
    assert q1["number"].startswith("QTN/") and q1["number"].endswith("/0001") and q1["stage"] == "open" and q1["invoice"] is None
    assert (q1["grand_total"], q1["cgst_total"], q1["taxable_total"]) == (inv_preview["grand_total"], inv_preview["cgst_total"], inv_preview["taxable_total"])
    assert q1["lines"][0]["description"] == "CCTV Camera" and q1["lines"][0]["gst_rate"] == "18"
    assert tb(biz)["rows"] == []                                                     # nothing in the ledgers
    assert ok(biz.get("/app/items", params={"q": "CCTV"}))["items"][0]["stock_qty"] in (None, "0")       # nor in stock
    assert ok(biz.post(Q, body), 201)["number"].endswith("/0002")
    # a quotation is never posted, and only goes to customers
    assert biz.post(Q, {**body, "post": True}).status_code == 422
    assert biz.post(Q, sale_body(mk_supplier(biz), [L(cam)])).status_code == 422
    # edit, then decline / reopen
    q1 = ok(biz.put(f"{Q}/{q1['id']}", sale_body(c, [L(cam, "1")], notes="revised")))
    assert q1["grand_total"] == "1180.00" and q1["notes"] == "revised" and q1["number"].endswith("/0001")
    assert ok(biz.post(f"{Q}/{q1['id']}/status", {"status": "declined"}))["stage"] == "declined"
    assert biz.post(f"{Q}/{q1['id']}/convert").status_code == 409                   # declined: reopen first
    assert ok(biz.post(f"{Q}/{q1['id']}/status", {"status": "open"}))["stage"] == "open"
    # the series is listed (and can be renamed) under Settings > Numbering, and Ctrl+K finds quotations
    series = next(v for v in ok(biz.get("/app/voucher-types"))["items"] if v["code"] == "quotation")
    assert series["used_count"] == 2 and series["next_number"].endswith("/0003")
    assert any(r["type"] == "quotation" and r["id"] == q1["id"] for r in ok(biz.get("/app/search", params={"q": q1["number"]}))["results"])


def test_convert_makes_one_draft_invoice_and_can_be_redone_after_it_is_deleted(biz):
    c, cam = mk_customer(biz, credit_period_days=30), mk_item(biz)
    q = ok(biz.post(Q, sale_body(c, [L(cam, "2"), {"description": "Installation", "hsn_sac": "998734", "quantity": "1", "rate": "500", "gst_rate": "18"}],
                                 reference_no="PO-55")), 201)
    inv = ok(biz.post(f"{Q}/{q['id']}/convert"), 201)
    assert inv["status"] == "draft" and inv["number"] is None and inv["grand_total"] == q["grand_total"] and len(inv["lines"]) == 2
    assert inv["invoice_date"] == TODAY.isoformat() or inv["invoice_date"] == (TODAY + timedelta(days=1)).isoformat()
    assert inv["due_date"] is not None and inv["reference_no"] == "PO-55" and inv["quotation_number"] == q["number"]
    assert tb(biz)["rows"] == []                                                     # the invoice is a draft: still nothing posted
    after = ok(biz.get(f"{Q}/{q['id']}"))
    assert after["stage"] == "converted" and after["status"] == "accepted" and after["invoice"]["id"] == inv["id"]
    assert biz.post(f"{Q}/{q['id']}/convert").status_code == 409                    # only once while that invoice is live
    assert biz.put(f"{Q}/{q['id']}", sale_body(c, [L(cam)])).status_code == 409
    assert [x["id"] for x in ok(biz.get(Q, params={"stage": "converted"}))["items"]] == [q["id"]]
    # deleting the draft invoice frees the quotation; converting again and posting works
    assert biz.delete(f"/app/sales/invoices/{inv['id']}").status_code == 204
    assert ok(biz.get(f"{Q}/{q['id']}"))["stage"] == "accepted"
    inv2 = ok(biz.post(f"{Q}/{q['id']}/convert"), 201)
    posted = ok(biz.post(f"/app/sales/invoices/{inv2['id']}/post"))
    assert posted["status"] == "posted" and posted["grand_total"] == q["grand_total"]
    assert ok(biz.get(f"{Q}/{q['id']}"))["invoice"]["number"] == posted["number"]


def test_expired_quotations_and_filters(biz):
    c, cam = mk_customer(biz), mk_item(biz)
    old = ok(biz.post(Q, sale_body(c, [L(cam)], invoice_date=(TODAY - timedelta(days=10)).isoformat(),
                                   due_date=(TODAY - timedelta(days=3)).isoformat())), 201)
    fresh = ok(biz.post(Q, sale_body(c, [L(cam)], due_date=(TODAY + timedelta(days=15)).isoformat())), 201)
    assert old["stage"] == "expired" and fresh["stage"] == "open"
    assert [x["id"] for x in ok(biz.get(Q, params={"stage": "expired"}))["items"]] == [old["id"]]
    assert [x["id"] for x in ok(biz.get(Q, params={"stage": "open"}))["items"]] == [fresh["id"]]
    assert ok(biz.get(Q))["total"] == 2
    # valid-until before the quotation date is refused
    assert biz.post(Q, sale_body(c, [L(cam)], due_date=(TODAY - timedelta(days=1)).isoformat())).status_code == 422


def test_salesperson_quotes_and_converts_and_other_businesses_cannot_see_it(biz, make_api, plans, unique_email):
    email = unique_email("sales")
    assert biz.post("/app/users/invite", {"email": email, "role": "salesperson"}).status_code == 201
    token = extract_link_token(latest_mail(biz, email, "user_invitation")["body"])
    sp = make_api()
    register(sp, email)
    verify_with_otp(sp, email)
    assert sp.post("/app/invitations/accept", {"token": token}).status_code == 200
    c, cam = mk_customer(biz), mk_item(biz)
    q = ok(sp.post(Q, sale_body(c, [L(cam)])), 201)
    assert ok(sp.post(f"{Q}/{q['id']}/status", {"status": "accepted"}))["stage"] == "accepted"
    assert ok(sp.post(f"{Q}/{q['id']}/convert"), 201)["status"] == "draft"
    other = make_api()
    onboard(other, unique_email("other"), plans["professional"]["id"])
    assert other.get(f"{Q}/{q['id']}").status_code == 404 and ok(other.get(Q))["total"] == 0

"""TEST P - Credit notes (against sales) and debit notes (against purchases).

Worked example used throughout: an invoice for 2 x 1000 at 18% intra-state = taxable 2000 + CGST 180 + SGST 180 = 2360.
A credit note for 1 unit = taxable 1000 + CGST 90 + SGST 90 = 1180.
"""
from datetime import timedelta

import pytest

from tests.test_books_flow import (  # noqa: F401  (biz is a fixture)
    L, TODAY, TOMORROW, Y_AGO, biz, ledger_balance, mk_bank, mk_customer, mk_item, mk_supplier, ok, sale_body, tb,
)


def note_body(inv, lines, **kw):
    return {"party_id": inv["party_id"], "invoice_date": TODAY.isoformat(), "original_invoice_id": inv["id"], "note_reason": "sales_return",
            "lines": lines, **kw}


@pytest.fixture()
def sale(biz):
    c, cam = mk_customer(biz), mk_item(biz)
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "2")], post=True)), 201)
    return {"api": biz, "cust": c, "item": cam, "inv": inv}


def test_credit_note_reverses_the_sale_and_reduces_what_is_owed(sale):
    api, inv, cam = sale["api"], sale["inv"], sale["item"]
    cn = ok(api.post("/app/sales/credit-notes", note_body(inv, [L(cam, "1")], post=True)), 201)
    assert cn["note_kind"] == "credit_note" and cn["number"].startswith("CN/") and cn["original_number"] == inv["number"]
    assert (cn["taxable_total"], cn["cgst_total"], cn["sgst_total"], cn["grand_total"]) == ("1000.00", "90.00", "90.00", "1180.00")
    assert cn["outstanding"] is None and cn["payment_status"] is None             # a note is not itself collectable
    assert ledger_balance(api, "Sharma Traders") == ("1180.00", "Dr")             # 2360 - 1180
    assert ledger_balance(api, "Sales Returns") == ("1000.00", "Dr")
    assert ledger_balance(api, "Output CGST") == ("90.00", "Cr") and ledger_balance(api, "Output SGST") == ("90.00", "Cr")
    after = ok(api.get(f"/app/sales/invoices/{inv['id']}"))
    assert (after["amount_paid"], after["outstanding"], after["payment_status"]) == ("1180.00", "1180.00", "partial")   # the note was applied
    assert [n["number"] for n in after["notes_issued"]] == [cn["number"]]
    assert tb(api)["balanced"] is True
    # lists keep invoices and notes apart
    assert [i["id"] for i in api.get("/app/sales/invoices").json()["items"]] == [inv["id"]]
    assert [i["id"] for i in api.get("/app/sales/credit-notes").json()["items"]] == [cn["id"]]
    assert api.get(f"/app/sales/invoices/{cn['id']}").status_code == 404 and api.get(f"/app/sales/credit-notes/{inv['id']}").status_code == 404


def test_notes_cannot_exceed_what_is_left_to_credit(sale):
    api, inv, cam = sale["api"], sale["inv"], sale["item"]
    r = api.post("/app/sales/credit-notes", note_body(inv, [L(cam, "3")]))
    ok(r, 201)                                                                     # a DRAFT may be anything
    r = api.post("/app/sales/credit-notes", note_body(inv, [L(cam, "3")], post=True))
    assert r.status_code == 422 and "only 2360.00" in r.json()["error"]["fields"]["lines"]
    ok(api.post("/app/sales/credit-notes", note_body(inv, [L(cam, "1")], post=True)), 201)                                   # 1180 used
    c = api.get(f"/app/sales/credit-notes/creditable/{inv['id']}").json()
    assert (c["already_noted"], c["remaining"]) == ("1180.00", "1180.00")
    r = api.post("/app/sales/credit-notes", note_body(inv, [L(cam, "1", rate="1001")], post=True))   # 1001 + 90.09 x 2 = 1181.18 -> 1181
    assert r.status_code == 422 and "only 1180.00" in r.json()["error"]["fields"]["lines"]
    ok(api.post("/app/sales/credit-notes", note_body(inv, [L(cam, "1")], post=True)), 201)                                   # exactly the rest
    r = api.post("/app/sales/credit-notes", note_body(inv, [L(cam, "1")], post=True))
    assert r.status_code == 422                                                    # nothing left


def test_a_credit_note_on_an_invoice_that_is_already_paid_becomes_a_customer_credit(sale):
    api, inv, cam = sale["api"], sale["inv"], sale["item"]
    bank = mk_bank(api)
    ok(api.post("/app/receipts", {"party_id": sale["cust"]["id"], "voucher_date": TODAY.isoformat(), "amount": "2360.00",
                                  "account_ledger_id": bank["id"], "auto_allocate": True}), 201)
    ok(api.post("/app/sales/credit-notes", note_body(inv, [L(cam, "1")], post=True)), 201)
    assert ok(api.get(f"/app/sales/invoices/{inv['id']}"))["outstanding"] == "0.00"            # nothing more to apply to
    assert ledger_balance(api, "Sharma Traders") == ("1180.00", "Cr")                          # money owed back to the customer
    assert tb(api)["balanced"] is True


def test_cancelling_a_note_releases_the_invoice_and_reverses_the_entries(sale):
    api, inv, cam = sale["api"], sale["inv"], sale["item"]
    cn = ok(api.post("/app/sales/credit-notes", note_body(inv, [L(cam, "1")], post=True)), 201)
    assert api.post(f"/app/sales/invoices/{inv['id']}/cancel", {"reason": "cancel the invoice"}).status_code == 409   # a note is applied
    ok(api.post(f"/app/sales/credit-notes/{cn['id']}/cancel", {"reason": "Customer kept the goods"}))
    again = ok(api.get(f"/app/sales/invoices/{inv['id']}"))
    assert (again["outstanding"], again["payment_status"]) == ("2360.00", "unpaid")
    assert ledger_balance(api, "Sharma Traders") == ("2360.00", "Dr") and ledger_balance(api, "Sales Returns") == ("0.00", "Dr")
    assert tb(api)["balanced"] is True
    ok(api.post(f"/app/sales/invoices/{inv['id']}/cancel", {"reason": "now nothing is attached"}))   # allowed again


def test_an_invoice_with_a_posted_note_cannot_be_cancelled_even_when_nothing_was_applied(sale):
    api, inv, cam = sale["api"], sale["inv"], sale["item"]
    bank = mk_bank(api)
    rc = ok(api.post("/app/receipts", {"party_id": sale["cust"]["id"], "voucher_date": TODAY.isoformat(), "amount": "2360.00",
                                       "account_ledger_id": bank["id"], "auto_allocate": True}), 201)       # the invoice is fully paid
    cn = ok(api.post("/app/sales/credit-notes", note_body(inv, [L(cam, "1")], post=True)), 201)             # nothing left to apply it to
    ok(api.post(f"/app/receipts/{rc['id']}/cancel", {"reason": "Cheque bounced"}))                          # now NO allocation is live
    after = ok(api.get(f"/app/sales/invoices/{inv['id']}"))
    assert after["amount_paid"] == "0.00" and after["status"] == "posted"
    r = api.post(f"/app/sales/invoices/{inv['id']}/cancel", {"reason": "try to cancel it"})
    assert r.status_code == 409 and "Credit or debit notes have been issued" in r.json()["error"]["message"]
    assert ok(api.get(f"/app/sales/invoices/{inv['id']}"))["status"] == "posted"
    ok(api.post(f"/app/sales/credit-notes/{cn['id']}/cancel", {"reason": "Raised in error"}))
    ok(api.post(f"/app/sales/invoices/{inv['id']}/cancel", {"reason": "Now nothing is attached"}))          # and once the note is gone it can be


def test_note_validation(sale, biz):
    api, inv, cam = sale["api"], sale["inv"], sale["item"]
    other = mk_customer(api, "Someone Else")
    r = api.post("/app/sales/credit-notes", note_body(inv, [L(cam)], party_id=other["id"]))
    assert r.status_code == 422 and "original_invoice_id" in r.json()["error"]["fields"]          # must be the same customer
    draft = ok(api.post("/app/sales/invoices", sale_body(sale["cust"], [L(cam)])), 201)
    r = api.post("/app/sales/credit-notes", note_body(draft, [L(cam)]))
    assert r.status_code == 422 and "original_invoice_id" in r.json()["error"]["fields"]          # must be posted
    r = api.post("/app/sales/credit-notes", {**note_body(inv, [L(cam)]), "original_invoice_id": None})
    assert r.status_code == 422 and "original_invoice_id" in r.json()["error"]["fields"]          # required
    r = api.post("/app/sales/invoices", {**sale_body(sale["cust"], [L(cam)]), "original_invoice_id": inv["id"]})
    assert r.status_code == 422                                                                    # an ordinary invoice has none
    early = (TODAY - timedelta(days=5)).isoformat()
    inv2 = ok(api.post("/app/sales/invoices", sale_body(sale["cust"], [L(cam)], post=True)), 201)
    r = api.post("/app/sales/credit-notes", note_body(inv2, [L(cam)], invoice_date=early))
    assert r.status_code == 422 and "invoice_date" in r.json()["error"]["fields"]                  # not before the invoice
    r = api.post("/app/sales/credit-notes", note_body(inv, [L(cam)], note_reason="because"))
    assert r.status_code == 422
    # receipts cannot be applied to a note
    bank = mk_bank(api)
    cn = ok(api.post("/app/sales/credit-notes", note_body(inv, [L(cam)], post=True)), 201)
    r = api.post("/app/receipts", {"party_id": sale["cust"]["id"], "voucher_date": TODAY.isoformat(), "amount": "10", "account_ledger_id": bank["id"],
                                   "allocations": [{"invoice_id": cn["id"], "amount": "10"}]})
    assert r.status_code == 422


def test_note_follows_the_original_place_of_supply(biz):
    c, cam = mk_customer(biz, "Pune Buyer", state="27"), mk_item(biz)
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "2")], post=True)), 201)            # IGST 360
    cn = ok(biz.post("/app/sales/credit-notes", note_body(inv, [L(cam, "1")], post=True)), 201)
    assert cn["tax_regime"] == "inter" and (cn["igst_total"], cn["cgst_total"]) == ("180.00", "0.00") and cn["place_of_supply"] == "27"
    assert ledger_balance(biz, "Output IGST") == ("180.00", "Cr")


def test_debit_note_reverses_a_purchase(biz):
    s, cam = mk_supplier(biz), mk_item(biz)
    bill = ok(biz.post("/app/purchases/bills", {"party_id": s["id"], "invoice_date": TODAY.isoformat(), "reference_no": "KW/1", "post": True,
                                                "lines": [{"item_id": cam["id"], "quantity": "4"}]}), 201)         # 2000 + 360 = 2360
    dn = ok(biz.post("/app/purchases/debit-notes", {"party_id": s["id"], "invoice_date": TODAY.isoformat(), "original_invoice_id": bill["id"],
                                                    "note_reason": "sales_return", "lines": [{"item_id": cam["id"], "quantity": "2"}], "post": True}), 201)
    assert dn["note_kind"] == "debit_note" and dn["number"].startswith("DN/") and dn["grand_total"] == "1180.00"
    assert ledger_balance(biz, "Kumar Wholesale") == ("1180.00", "Cr")
    assert ledger_balance(biz, "Purchase Returns") == ("1000.00", "Cr")
    assert ledger_balance(biz, "Input CGST") == ("90.00", "Dr") and ledger_balance(biz, "Input SGST") == ("90.00", "Dr")
    assert ok(biz.get(f"/app/purchases/bills/{bill['id']}"))["outstanding"] == "1180.00"
    assert tb(biz)["balanced"] is True
    r = biz.post("/app/purchases/debit-notes", {"party_id": s["id"], "invoice_date": TODAY.isoformat(), "original_invoice_id": bill["id"],
                                                "lines": [{"item_id": cam["id"], "quantity": "3"}], "post": True})
    assert r.status_code == 422                                                                                # only 1180 left


def test_reports_net_out_credit_notes(sale):
    api, inv, cam = sale["api"], sale["inv"], sale["item"]
    ok(api.post("/app/sales/credit-notes", note_body(inv, [L(cam, "1")], post=True)), 201)
    reg = ok(api.get("/app/reports/sales-register", params={"from": Y_AGO, "to": TOMORROW}))
    by_kind = {r["note_kind"]: r for r in reg["rows"]}
    assert set(by_kind) == {None, "credit_note"} and by_kind["credit_note"]["total"] == "-1180.00" and by_kind[None]["total"] == "2360.00"
    assert reg["totals"]["total"] == "1180.00" and reg["totals"]["taxable"] == "1000.00"
    g = ok(api.get("/app/reports/gst-summary", params={"from": Y_AGO, "to": TOMORROW}))
    heads = {h["head"]: h for h in g["heads"]}
    assert heads["CGST"]["output_tax"] == "90.00" and heads["SGST"]["output_tax"] == "90.00"          # 180 - 90
    assert g["sales"]["b2b_tax_invoices"]["count"] == 1 and g["credit_notes"]["count"] == 1 and g["credit_notes"]["total"] == "1180.00"
    hsn = g["hsn_summary"][0]
    assert hsn["quantity"] == "1" and hsn["taxable_value"] == "1000.00" and hsn["central_tax"] == "90.00"     # 2 sold - 1 returned
    pl = ok(api.get("/app/reports/profit-loss", params={"from": Y_AGO, "to": TOMORROW}))
    assert next(s["total"] for s in pl["sections"] if s["name"] == "Sales Accounts") == "1000.00"            # net of returns
    ag = ok(api.get("/app/reports/receivables"))
    assert ag["totals"]["total"] == "1180.00"
    d = ok(api.get("/app/dashboard"))["financials"]
    assert d["sales"] == "1000.00" and d["receivables"] == "1180.00"

"""TEST N - The books end to end through the real API: masters, sales, purchases, receipts, payments, reports.

Every expected figure is worked out by hand in the comments. Money is compared as exact strings.
"""
import re
from datetime import date, timedelta
from decimal import Decimal

import pytest

from tests.helpers import extract_link_token, gst_payload, latest_mail, make_gstin, onboard, register, verify_with_otp

TODAY = date.today()
Y_AGO = (TODAY - timedelta(days=400)).isoformat()
TOMORROW = (TODAY + timedelta(days=1)).isoformat()


# ----------------------------------------------------------------------------------------------- helpers
@pytest.fixture()
def biz(api, plans, unique_email):
    """A GST-registered (regular) business in Tamil Nadu (state 33) on the Professional plan."""
    onboard(api, unique_email("owner"), plans["professional"]["id"])
    return api


def mk_customer(api, name="Sharma Traders", state="33", registered=True, **kw):
    body = {"kind": "customer", "name": name, "gst_treatment": "registered" if registered else "unregistered", "state_code": state}
    if registered:
        body["gstin"] = make_gstin(state, "BBBPK5678D")
    body.update(kw)
    r = api.post("/app/customers", body)
    assert r.status_code == 201, r.text
    return r.json()


def mk_supplier(api, name="Kumar Wholesale", state="33", registered=True, **kw):
    body = {"kind": "supplier", "name": name, "gst_treatment": "registered" if registered else "unregistered", "state_code": state}
    if registered:
        body["gstin"] = make_gstin(state, "CCCPS4321E")
    body.update(kw)
    r = api.post("/app/suppliers", body)
    assert r.status_code == 201, r.text
    return r.json()


def mk_item(api, name="CCTV Camera", sale="1000", purchase="500", gst="18", **kw):
    body = {"name": name, "kind": "product", "hsn_sac": "85258090", "unit": "Nos", "gst_rate": gst, "sale_price": sale, "purchase_price": purchase}
    body.update(kw)
    r = api.post("/app/items", body)
    assert r.status_code == 201, r.text
    return r.json()


def mk_bank(api, name="HDFC Current A/c", opening=None):
    group = next(g for g in api.get("/app/account-groups").json()["items"] if g["name"] == "Bank Accounts")
    body = {"name": name, "group_id": group["id"], "ifsc": "HDFC0001234", "bank_name": "HDFC Bank", "account_number": "50100123456789"}
    if opening:
        body.update(opening_balance=opening, opening_dr_cr="Dr")
    r = api.post("/app/ledgers", body)
    assert r.status_code == 201, r.text
    return r.json()


def sale_body(party, lines, **kw):
    return {"party_id": party["id"], "invoice_date": TODAY.isoformat(), "lines": lines, **kw}


def L(item, qty="1", **kw):
    return {"item_id": item["id"], "quantity": qty, **kw}


def ledger_balance(api, name):
    items = api.get("/app/ledgers", params={"q": name}).json()["items"]
    led = next(i for i in items if i["name"] == name)
    return led["balance"]["amount"], led["balance"]["side"]


def tb(api, **kw):
    r = api.get("/app/reports/trial-balance", params={"from": Y_AGO, "to": TOMORROW, **kw})
    assert r.status_code == 200, r.text
    return r.json()


def ok(r, code=200):
    assert r.status_code == code, r.text
    return r.json()


# ----------------------------------------------------------------------------------------------- masters
def test_customer_gst_validation_is_format_and_checksum_only(biz):
    good = make_gstin("27", "BBBPK5678D")
    c = ok(biz.post("/app/customers", {"kind": "customer", "name": "Pune Traders", "gst_treatment": "registered", "gstin": good}), 201)
    assert c["state_code"] == "27" and c["state_name"] == "Maharashtra" and c["pan"] == "BBBPK5678D"
    bad = good[:-1] + ("A" if good[-1] != "A" else "B")
    r = biz.post("/app/customers", {"kind": "customer", "name": "Bad GSTIN Co", "gst_treatment": "registered", "gstin": bad})
    assert r.status_code == 422 and "check digit" in r.json()["error"]["fields"]["gstin"]
    r = biz.post("/app/customers", {"kind": "customer", "name": "Mismatch Co", "gst_treatment": "registered", "gstin": good, "state_code": "33"})
    assert r.status_code == 422 and "state_code" in r.json()["error"]["fields"]
    r = biz.post("/app/customers", {"kind": "customer", "name": "Confused Co", "gst_treatment": "unregistered", "gstin": good})
    assert r.status_code == 422 and "gstin" in r.json()["error"]["fields"]
    r = biz.post("/app/customers", {"kind": "customer", "name": "No Gstin Co", "gst_treatment": "registered"})
    assert r.status_code == 422 and "gstin" in r.json()["error"]["fields"]


def test_party_names_are_unique_and_kind_is_enforced_per_endpoint(biz):
    mk_customer(biz, "Acme")
    r = biz.post("/app/customers", {"kind": "customer", "name": "ACME", "gst_treatment": "unregistered"})
    assert r.status_code == 422 and "name" in r.json()["error"]["fields"]
    r = biz.post("/app/suppliers", {"kind": "customer", "name": "Wrong Page", "gst_treatment": "unregistered"})
    assert r.status_code == 422 and "kind" in r.json()["error"]["fields"]


def test_a_party_gets_its_own_ledger_with_the_opening_balance(biz):
    c = mk_customer(biz, "Opening Co", opening_balance="2500.00")
    assert c["opening_balance"] == {"amount": "2500.00", "side": "Dr"} and c["balance"] == {"amount": "2500.00", "side": "Dr"}
    s = mk_supplier(biz, "Opening Supplier", opening_balance="900.50")
    assert s["opening_balance"]["side"] == "Cr" and s["balance"] == {"amount": "900.50", "side": "Cr"}
    t = tb(biz)
    assert t["balanced"] is False and t["difference"] == "1599.50"        # openings do not balance: reported, not hidden


def test_party_with_transactions_cannot_be_deleted_but_can_be_deactivated(biz):
    c = mk_customer(biz, "Used Co")
    it = mk_item(biz)
    ok(biz.post("/app/sales/invoices", sale_body(c, [L(it)], post=True)), 201)
    r = biz.delete(f"/app/customers/{c['id']}")
    assert r.status_code == 409
    assert ok(biz.post(f"/app/customers/{c['id']}/active", {"is_active": False}))["is_active"] is False
    r = biz.post("/app/sales/invoices", sale_body(c, [L(it)]))
    assert r.status_code == 422 and "inactive" in r.json()["error"]["fields"]["party_id"]
    clean = mk_customer(biz, "Unused Co")
    assert biz.delete(f"/app/customers/{clean['id']}").status_code == 204


def test_item_validation(biz):
    r = biz.post("/app/items", {"name": "Bad HSN", "hsn_sac": "12", "unit": "Nos"})
    assert r.status_code == 422 and "hsn_sac" in r.json()["error"]["fields"]
    r = biz.post("/app/items", {"name": "Bad unit", "unit": "Furlong"})
    assert r.status_code == 422 and "unit" in r.json()["error"]["fields"]
    r = biz.post("/app/items", {"name": "Service with HSN", "kind": "service", "hsn_sac": "8525", "unit": "Hrs"})
    assert r.status_code == 422 and "SAC" in r.json()["error"]["fields"]["hsn_sac"]
    r = biz.post("/app/items", {"name": "Too precise", "sale_price": "1.23456", "unit": "Nos"})
    assert r.status_code == 422 and "sale_price" in r.json()["error"]["fields"]
    mk_item(biz, "Dup Item", sku="SKU-1")
    r = biz.post("/app/items", {"name": "Other", "sku": "sku-1", "unit": "Nos"})
    assert r.status_code == 422 and "sku" in r.json()["error"]["fields"]


def test_ledger_rules(biz):
    groups = {g["name"]: g for g in biz.get("/app/account-groups").json()["items"]}
    r = biz.post("/app/ledgers", {"name": "Rent", "group_id": groups["Indirect Expenses"]["id"], "opening_balance": "100.00"})
    assert r.status_code == 422 and "opening_balance" in r.json()["error"]["fields"]       # P&L accounts have no opening balance
    r = biz.post("/app/ledgers", {"name": "Sneaky Debtor", "group_id": groups["Sundry Debtors"]["id"]})
    assert r.status_code == 422 and "group_id" in r.json()["error"]["fields"]               # parties come from the party pages
    bank = mk_bank(biz)
    assert bank["bank_details"]["ifsc"] == "HDFC0001234" and bank["group"]["name"] == "Bank Accounts"
    r = biz.post("/app/ledgers", {"name": "Bad Bank", "group_id": groups["Bank Accounts"]["id"], "ifsc": "NOPE"})
    assert r.status_code == 422 and "ifsc" in r.json()["error"]["fields"]
    sales = next(l for l in biz.get("/app/ledgers", params={"q": "Sales"}).json()["items"] if l["system_key"] == "sales")
    r = biz.put(f"/app/ledgers/{sales['id']}", {"name": "Sales", "group_id": groups["Indirect Incomes"]["id"]})
    assert r.status_code == 409                                                             # standard ledgers cannot be moved


# ----------------------------------------------------------------------------------------------- sales
def test_intra_state_sale_posts_the_exact_balanced_entries(biz):
    c = mk_customer(biz)
    cam = mk_item(biz)
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "2")], post=True)), 201)
    # 2 x 1000 = 2000 taxable; 18% -> CGST 180 + SGST 180; total 2360 (no round-off needed)
    assert inv["status"] == "posted" and inv["document_type"] == "tax_invoice" and inv["tax_regime"] == "intra"
    assert re.fullmatch(r"INV/\d{2}-\d{2}/0001", inv["number"])
    assert (inv["taxable_total"], inv["cgst_total"], inv["sgst_total"], inv["igst_total"], inv["round_off"], inv["grand_total"]) == \
           ("2000.00", "180.00", "180.00", "0.00", "0.00", "2360.00")
    assert inv["seller_gstin"] and inv["place_of_supply"] == "33" and inv["party"]["name"] == "Sharma Traders"
    assert inv["outstanding"] == "2360.00" and inv["payment_status"] == "unpaid"
    assert ledger_balance(biz, "Sharma Traders") == ("2360.00", "Dr")
    assert ledger_balance(biz, "Sales") == ("2000.00", "Cr")
    assert ledger_balance(biz, "Output CGST") == ("180.00", "Cr") and ledger_balance(biz, "Output SGST") == ("180.00", "Cr")
    assert ledger_balance(biz, "Output IGST") == ("0.00", "Dr")
    t = tb(biz)
    assert t["balanced"] is True and t["totals"]["closing_debit"] == t["totals"]["closing_credit"] == "2360.00"


def test_inter_state_sale_charges_igst(biz):
    c = mk_customer(biz, "Pune Buyer", state="27")
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(mk_item(biz), "2")], post=True)), 201)
    assert inv["tax_regime"] == "inter" and (inv["cgst_total"], inv["sgst_total"], inv["igst_total"]) == ("0.00", "0.00", "360.00")
    assert ledger_balance(biz, "Output IGST") == ("360.00", "Cr") and inv["grand_total"] == "2360.00"


def test_place_of_supply_can_be_chosen_explicitly(biz):
    c = mk_customer(biz)                                           # TN buyer
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(mk_item(biz))], place_of_supply="27", post=True)), 201)
    assert inv["tax_regime"] == "inter" and inv["igst_total"] == "180.00"


def test_unregistered_consumer_sale_defaults_to_the_business_state(biz):
    c = mk_customer(biz, "Walk-in Customer", registered=False, state_code=None)
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(mk_item(biz))], post=True)), 201)
    assert inv["place_of_supply"] == "33" and inv["tax_regime"] == "intra" and inv["cgst_total"] == "90.00"


def test_rounding_difference_is_posted_to_the_round_off_ledger(biz):
    c = mk_customer(biz)
    it = mk_item(biz, "Odd Priced", sale="100.10")
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(it)], post=True)), 201)
    # taxable 100.10; CGST = SGST = 100.10 x 9% = 9.009 -> 9.01 each; exact 118.12 -> rounds to 118.00, round-off -0.12
    assert (inv["cgst_total"], inv["sgst_total"], inv["round_off"], inv["grand_total"]) == ("9.01", "9.01", "-0.12", "118.00")
    assert ledger_balance(biz, "Round Off") == ("0.12", "Dr")
    assert ledger_balance(biz, "Sharma Traders") == ("118.00", "Dr")
    assert tb(biz)["balanced"] is True


def test_item_defaults_can_be_overridden_per_line_and_discounts_apply(biz):
    c = mk_customer(biz)
    cam = mk_item(biz)
    body = sale_body(c, [L(cam, "3", rate="900", discount_percent="10", gst_rate="12"),
                         {"description": "Installation charges", "quantity": "1", "rate": "500", "gst_rate": "18", "hsn_sac": "998719"}])
    pv = ok(biz.post("/app/sales/invoices/preview", body))
    # line 1: 3 x 900 = 2700, less 10% (270) = 2430 taxable; 12% -> 6% each = 145.80 CGST + 145.80 SGST
    # line 2: 500 taxable; 18% -> 9% each = 45.00 + 45.00
    # taxable 2930; CGST 190.80; SGST 190.80; exact 3311.60 -> rounds up to 3312.00 (round-off +0.40)
    assert (pv["lines"][0]["taxable_value"], pv["lines"][0]["cgst_amount"], pv["lines"][0]["gst_rate"]) == ("2430.00", "145.80", "12")
    assert (pv["lines"][1]["taxable_value"], pv["lines"][1]["sgst_amount"]) == ("500.00", "45.00")
    assert pv["taxable_total"] == "2930.00" and pv["discount_total"] == "270.00"
    assert pv["cgst_total"] == "190.80" and pv["sgst_total"] == "190.80"
    assert pv["round_off"] == "0.40" and pv["grand_total"] == "3312.00"
    assert ledger_balance(biz, "Sales") == ("0.00", "Dr")          # a preview never posts anything


def test_business_that_is_not_gst_registered_issues_a_bill_of_supply_with_no_tax(api, make_api, plans, unique_email):
    seller = make_api()
    onboard(seller, unique_email("unreg"), plans["professional"]["id"], gst=gst_payload(registered=False))
    c = mk_customer(seller, registered=False, state_code="33")
    inv = ok(seller.post("/app/sales/invoices", sale_body(c, [L(mk_item(seller, gst="28"))], post=True)), 201)
    assert inv["document_type"] == "bill_of_supply" and inv["tax_regime"] == "none"
    assert inv["taxable_total"] == inv["grand_total"] == "1000.00" and inv["cgst_total"] == inv["igst_total"] == "0.00"
    assert inv["lines"][0]["gst_rate"] == "0"                       # the item's 28% is ignored, not silently charged
    assert ledger_balance(seller, "Output CGST") == ("0.00", "Dr")


def test_draft_lifecycle_and_immutability(biz):
    c = mk_customer(biz)
    cam = mk_item(biz)
    d = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam)])), 201)
    assert d["status"] == "draft" and d["number"] is None and d["outstanding"] is None
    assert ledger_balance(biz, "Sales") == ("0.00", "Dr") and tb(biz)["rows"] == []        # drafts touch no ledger
    d2 = ok(biz.put(f"/app/sales/invoices/{d['id']}", sale_body(c, [L(cam, "5")], notes="edited")))
    assert d2["grand_total"] == "5900.00" and d2["notes"] == "edited" and len(d2["lines"]) == 1
    p = ok(biz.post(f"/app/sales/invoices/{d['id']}/post"))
    assert p["status"] == "posted" and p["number"].endswith("/0001") and p["grand_total"] == "5900.00"
    assert biz.put(f"/app/sales/invoices/{d['id']}", sale_body(c, [L(cam)])).status_code == 409
    assert biz.delete(f"/app/sales/invoices/{d['id']}").status_code == 409
    assert biz.post(f"/app/sales/invoices/{d['id']}/post").status_code == 409
    other = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam)])), 201)
    assert biz.delete(f"/app/sales/invoices/{other['id']}").status_code == 204
    assert biz.get(f"/app/sales/invoices/{other['id']}").status_code == 404


def test_cancel_reverses_the_entries_keeps_the_number_and_the_sequence_has_no_gaps(biz):
    c = mk_customer(biz)
    cam = mk_item(biz)
    first = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam)], post=True)), 201)
    assert biz.post(f"/app/sales/invoices/{first['id']}/cancel", {"reason": "no"}).status_code == 422     # a real reason is required
    gone = ok(biz.post(f"/app/sales/invoices/{first['id']}/cancel", {"reason": "Customer changed the order"}))
    assert gone["status"] == "cancelled" and gone["number"] == first["number"] and gone["cancel_reason"]
    assert ledger_balance(biz, "Sharma Traders") == ("0.00", "Dr") and ledger_balance(biz, "Sales") == ("0.00", "Dr")
    assert tb(biz)["balanced"] is True
    stmt = ok(biz.get("/app/reports/ledger-statement", params={"ledger_id": _ledger_id(biz, "Sales"), "from": Y_AGO, "to": TOMORROW}))
    assert [r["is_reversal"] for r in stmt["rows"]] == [False, True] and stmt["closing"]["amount"] == "0.00"
    assert biz.post(f"/app/sales/invoices/{first['id']}/cancel", {"reason": "twice over"}).status_code == 409
    second = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam)], post=True)), 201)
    assert second["number"].endswith("/0002")                                                  # the cancelled number is not reused
    reg = ok(biz.get("/app/reports/sales-register", params={"from": Y_AGO, "to": TOMORROW}))
    assert [r["status"] for r in reg["rows"]] == ["cancelled", "posted"] and reg["totals"]["total"] == "1180.00"


def _ledger_id(api, name):
    return next(i for i in api.get("/app/ledgers", params={"q": name}).json()["items"] if i["name"] == name)["id"]


# ----------------------------------------------------------------------------------------------- receipts
def test_receipts_apply_to_documents_and_track_what_is_outstanding(biz):
    c = mk_customer(biz)
    cam = mk_item(biz)
    bank = mk_bank(biz)
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "2")], due_date=(TODAY + timedelta(days=15)).isoformat(), post=True)), 201)
    r1 = ok(biz.post("/app/receipts", {"party_id": c["id"], "voucher_date": TODAY.isoformat(), "amount": "1000.00", "account_ledger_id": bank["id"],
                                       "mode": "upi", "reference": "UPI123", "allocations": [{"invoice_id": inv["id"], "amount": "1000.00"}]}), 201)
    assert r1["number"].startswith("RCT/") and r1["unallocated"] == "0.00"
    after = ok(biz.get(f"/app/sales/invoices/{inv['id']}"))
    assert (after["amount_paid"], after["outstanding"], after["payment_status"]) == ("1000.00", "1360.00", "partial")
    assert ledger_balance(biz, "HDFC Current A/c") == ("1000.00", "Dr") and ledger_balance(biz, "Sharma Traders") == ("1360.00", "Dr")
    # more than what is still due is refused
    r = biz.post("/app/receipts", {"party_id": c["id"], "voucher_date": TODAY.isoformat(), "amount": "2000", "account_ledger_id": bank["id"],
                                   "allocations": [{"invoice_id": inv["id"], "amount": "1360.01"}]})
    assert r.status_code == 422 and "1360.00" in r.json()["error"]["fields"]["allocations.0.amount"]
    # the oldest open documents are paid first; money beyond them stays on account
    r2 = ok(biz.post("/app/receipts", {"party_id": c["id"], "voucher_date": TODAY.isoformat(), "amount": "2000.00", "account_ledger_id": bank["id"],
                                       "auto_allocate": True}), 201)
    assert r2["allocations"][0]["amount"] == "1360.00" and r2["unallocated"] == "640.00"
    paid = ok(biz.get(f"/app/sales/invoices/{inv['id']}"))
    assert (paid["outstanding"], paid["payment_status"]) == ("0.00", "paid")
    assert ledger_balance(biz, "Sharma Traders") == ("640.00", "Cr")                        # an advance
    # a paid document cannot be cancelled until the receipts are
    assert biz.post(f"/app/sales/invoices/{inv['id']}/cancel", {"reason": "mistake here"}).status_code == 409
    ok(biz.post(f"/app/receipts/{r2['id']}/cancel", {"reason": "Cheque bounced"}))
    again = ok(biz.get(f"/app/sales/invoices/{inv['id']}"))
    assert (again["outstanding"], again["payment_status"]) == ("1360.00", "partial")        # cancelling released the allocation
    assert ledger_balance(biz, "Sharma Traders") == ("1360.00", "Dr")
    assert tb(biz)["balanced"] is True


def test_receipt_validation(biz):
    c = mk_customer(biz)
    other = mk_customer(biz, "Other Buyer")
    cam = mk_item(biz)
    bank = mk_bank(biz)
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam)], post=True)), 201)
    base = {"party_id": c["id"], "voucher_date": TODAY.isoformat(), "amount": "100", "account_ledger_id": bank["id"]}
    sales_ledger = _ledger_id(biz, "Sales")
    assert biz.post("/app/receipts", {**base, "account_ledger_id": sales_ledger}).status_code == 422          # not a cash/bank account
    assert biz.post("/app/receipts", {**base, "party_id": other["id"], "allocations": [{"invoice_id": inv["id"], "amount": "10"}]}).status_code == 422
    assert biz.post("/app/receipts", {**base, "amount": "0"}).status_code == 422
    assert biz.post("/app/receipts", {**base, "amount": "10.001"}).status_code == 422
    assert biz.post("/app/receipts", {**base, "allocations": [{"invoice_id": inv["id"], "amount": "5"}] * 2}).status_code == 422
    assert biz.post("/app/receipts", {**base, "amount": "10", "allocations": [{"invoice_id": inv["id"], "amount": "20"}]}).status_code == 422
    assert biz.post("/app/receipts", {**base, "allocations": [{"invoice_id": inv["id"], "amount": "5"}], "auto_allocate": True}).status_code == 422
    sup = mk_supplier(biz)
    assert biz.post("/app/receipts", {**base, "party_id": sup["id"]}).status_code == 404                # a supplier is not a customer


def test_receivables_ageing_buckets(biz):
    c = mk_customer(biz)
    cam = mk_item(biz)
    def d(days_ago):
        return (TODAY - timedelta(days=days_ago)).isoformat()
    ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam)], post=True, invoice_date=d(5))), 201)
    ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam)], post=True, invoice_date=d(60))), 201)
    ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam)], post=True, invoice_date=d(200), due_date=d(170))), 201)
    ag = ok(biz.get("/app/reports/receivables"))
    row = ag["rows"][0]
    # no due date -> counted from the invoice date: 5 days -> 1-30, 60 days -> 31-60; the third was due 170 days ago -> 90+
    assert (row["buckets"]["d1_30"], row["buckets"]["d31_60"], row["buckets"]["d61_90"], row["buckets"]["d90_plus"]) == ("1180.00", "1180.00", "0.00", "1180.00")
    assert ag["totals"]["total"] == "3540.00" and row["other_balance"] == "0.00"


# ----------------------------------------------------------------------------------------------- purchases
def test_purchase_bill_books_input_tax_and_the_supplier_payable(biz):
    s = mk_supplier(biz)
    cam = mk_item(biz)
    bill = ok(biz.post("/app/purchases/bills", {"party_id": s["id"], "invoice_date": TODAY.isoformat(), "reference_no": "KW/2026/881",
                                                "lines": [{"item_id": cam["id"], "quantity": "4"}], "post": True}), 201)
    # 4 x 500 = 2000; 18% intra -> 180 + 180; payable 2360
    assert bill["grand_total"] == "2360.00" and bill["number"].startswith("PUR/") and bill["reference_no"] == "KW/2026/881"
    assert ledger_balance(biz, "Purchases") == ("2000.00", "Dr")
    assert ledger_balance(biz, "Input CGST") == ("180.00", "Dr") and ledger_balance(biz, "Input SGST") == ("180.00", "Dr")
    assert ledger_balance(biz, "Kumar Wholesale") == ("2360.00", "Cr")
    r = biz.post("/app/purchases/bills", {"party_id": s["id"], "invoice_date": TODAY.isoformat(), "reference_no": "kw/2026/881",
                                          "lines": [{"item_id": cam["id"], "quantity": "1"}]})
    assert r.status_code == 422 and "reference_no" in r.json()["error"]["fields"]            # same supplier bill number twice
    bank = mk_bank(biz)
    pay = ok(biz.post("/app/payments", {"party_id": s["id"], "voucher_date": TODAY.isoformat(), "amount": "2360.00", "account_ledger_id": bank["id"],
                                        "mode": "bank_transfer", "reference": "NEFT998", "auto_allocate": True}), 201)
    assert pay["number"].startswith("PAY/") and pay["unallocated"] == "0.00"
    assert ledger_balance(biz, "Kumar Wholesale") == ("0.00", "Dr") and ledger_balance(biz, "HDFC Current A/c") == ("2360.00", "Cr")
    paid = ok(biz.get(f"/app/purchases/bills/{bill['id']}"))
    assert paid["payment_status"] == "paid"
    assert tb(biz)["balanced"] is True
    ap = ok(biz.get("/app/reports/payables"))
    assert ap["rows"] == [] and ap["totals"]["total"] == "0.00"


def test_bill_total_from_the_supplier_invoice_is_accepted_within_a_rupee_only(biz):
    s = mk_supplier(biz)
    it = mk_item(biz, purchase="100.10")
    body = {"party_id": s["id"], "invoice_date": TODAY.isoformat(), "reference_no": "S-1", "lines": [{"item_id": it["id"], "quantity": "1"}]}
    assert ok(biz.post("/app/purchases/bills/preview", body))["grand_total"] == "118.00"
    exact = ok(biz.post("/app/purchases/bills", {**body, "bill_total": "118.12", "post": True}), 201)
    assert exact["grand_total"] == "118.12" and exact["round_off"] == "0.00"                  # keeps the supplier's printed total
    r = biz.post("/app/purchases/bills", {**body, "reference_no": "S-2", "bill_total": "125.00"})
    assert r.status_code == 422 and "bill_total" in r.json()["error"]["fields"]
    assert tb(biz)["balanced"] is True


def test_purchase_from_an_unregistered_supplier_carries_no_gst(biz):
    s = mk_supplier(biz, "Village Vendor", registered=False, state_code="33")
    bill = ok(biz.post("/app/purchases/bills", {"party_id": s["id"], "invoice_date": TODAY.isoformat(), "post": True,
                                                "lines": [{"item_id": mk_item(biz)["id"], "quantity": "2"}]}), 201)
    assert bill["document_type"] == "bill_of_supply" and bill["grand_total"] == "1000.00" and bill["cgst_total"] == "0.00"
    assert ledger_balance(biz, "Input CGST") == ("0.00", "Dr")


def test_cancel_purchase_bill(biz):
    s = mk_supplier(biz)
    bill = ok(biz.post("/app/purchases/bills", {"party_id": s["id"], "invoice_date": TODAY.isoformat(), "reference_no": "X1", "post": True,
                                                "lines": [{"item_id": mk_item(biz)["id"], "quantity": "1"}]}), 201)
    ok(biz.post(f"/app/purchases/bills/{bill['id']}/cancel", {"reason": "Supplier cancelled"}))
    assert ledger_balance(biz, "Kumar Wholesale") == ("0.00", "Dr") and ledger_balance(biz, "Purchases") == ("0.00", "Dr")
    # the supplier's number can be recorded again once the first bill is cancelled
    ok(biz.post("/app/purchases/bills", {"party_id": s["id"], "invoice_date": TODAY.isoformat(), "reference_no": "X1",
                                         "lines": [{"item_id": mk_item(biz, "Another")["id"], "quantity": "1"}]}), 201)


# ----------------------------------------------------------------------------------------------- manual vouchers
def test_expense_journal_and_contra_vouchers(biz):
    bank = mk_bank(biz, opening="10000.00")
    cash = next(l for l in biz.get("/app/ledgers", params={"q": "Cash"}).json()["items"] if l["system_key"] == "cash")
    rent = mk_ledger(biz, "Office Rent", "Indirect Expenses")
    e = ok(biz.post("/app/vouchers/expense", {"voucher_date": TODAY.isoformat(), "expense_ledger_id": rent["id"], "paid_from_ledger_id": bank["id"],
                                              "amount": "1500.00", "narration": "December rent"}), 201)
    assert e["number"].startswith("EXP/") and ledger_balance(biz, "Office Rent") == ("1500.00", "Dr") and ledger_balance(biz, "HDFC Current A/c") == ("8500.00", "Dr")
    c = ok(biz.post("/app/vouchers/journal", {"type": "contra", "voucher_date": TODAY.isoformat(), "lines": [
        {"ledger_id": cash["id"], "debit": "500.00"}, {"ledger_id": bank["id"], "credit": "500.00"}]}), 201)
    assert c["number"].startswith("CTR/") and ledger_balance(biz, "Cash") == ("500.00", "Dr")
    bad = biz.post("/app/vouchers/journal", {"type": "contra", "voucher_date": TODAY.isoformat(), "lines": [
        {"ledger_id": rent["id"], "debit": "5.00"}, {"ledger_id": bank["id"], "credit": "5.00"}]})
    assert bad.status_code == 422                                                              # contra is cash/bank only
    for lines in ([{"ledger_id": rent["id"], "debit": "10.00"}, {"ledger_id": bank["id"], "credit": "9.99"}],      # unbalanced
                  [{"ledger_id": rent["id"], "debit": "10.00", "credit": "10.00"}, {"ledger_id": bank["id"], "credit": "0"}],
                  [{"ledger_id": rent["id"], "debit": "10.00"}]):                              # one line
        assert biz.post("/app/vouchers/journal", {"voucher_date": TODAY.isoformat(), "lines": lines}).status_code == 422
    j = ok(biz.post("/app/vouchers/journal", {"voucher_date": TODAY.isoformat(), "narration": "Depreciation", "lines": [
        {"ledger_id": rent["id"], "debit": "250.00"}, {"ledger_id": bank["id"], "credit": "250.00"}]}), 201)
    ok(biz.post(f"/app/vouchers/{j['id']}/cancel", {"reason": "Posted twice by mistake"}))
    assert ledger_balance(biz, "Office Rent") == ("1500.00", "Dr")
    day = ok(biz.get("/app/vouchers", params={"from": TODAY.isoformat(), "to": TODAY.isoformat()}))
    assert day["total"] == 3 and {v["type"] for v in day["items"]} == {"expense", "contra", "journal"}
    # invoice-owned vouchers can only be cancelled through the invoice
    inv = ok(biz.post("/app/sales/invoices", sale_body(mk_customer(biz), [L(mk_item(biz))], post=True)), 201)
    assert biz.post(f"/app/vouchers/{inv['voucher_id']}/cancel", {"reason": "sneaky cancel"}).status_code == 409


def mk_ledger(api, name, group):
    g = next(x for x in api.get("/app/account-groups").json()["items"] if x["name"] == group)
    r = api.post("/app/ledgers", {"name": name, "group_id": g["id"]})
    assert r.status_code == 201, r.text
    return r.json()


# ----------------------------------------------------------------------------------------------- reports
def test_profit_and_loss_and_balance_sheet_agree_with_the_entries(biz):
    bank = mk_bank(biz, opening="10000.00")
    capital = mk_ledger(biz, "Owner Capital", "Capital Account")
    biz.put(f"/app/ledgers/{capital['id']}", {"name": "Owner Capital", "group_id": capital["group"]["id"], "opening_balance": "10000.00", "opening_dr_cr": "Cr"})
    c, s, cam = mk_customer(biz), mk_supplier(biz), mk_item(biz)
    ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "5")], post=True)), 201)                                         # 5000 + 900 tax = 5900
    ok(biz.post("/app/purchases/bills", {"party_id": s["id"], "invoice_date": TODAY.isoformat(), "reference_no": "P1", "post": True,
                                         "lines": [{"item_id": cam["id"], "quantity": "4"}]}), 201)                          # 2000 + 360 = 2360
    rent = mk_ledger(biz, "Office Rent", "Indirect Expenses")
    ok(biz.post("/app/vouchers/expense", {"voucher_date": TODAY.isoformat(), "expense_ledger_id": rent["id"], "paid_from_ledger_id": bank["id"], "amount": "700"}), 201)
    pl = ok(biz.get("/app/reports/profit-loss", params={"from": Y_AGO, "to": TOMORROW}))
    sec = {s_["name"]: s_["total"] for s_ in pl["sections"]}
    assert sec["Sales Accounts"] == "5000.00" and sec["Purchase Accounts"] == "2000.00" and sec["Indirect Expenses"] == "700.00"
    # 5 sold, 4 bought at 500: one unit short, so closing stock is -1 x 500 = -500 and the cost of the 5 sold is 2500
    assert (pl["opening_stock"], pl["closing_stock"]) == ("0.00", "-500.00") and pl["stock_valuation_included"] is True
    assert pl["gross_profit"] == "2500.00" and pl["net_profit"] == "1800.00"
    bs = ok(biz.get("/app/reports/balance-sheet", params={"as_of": TOMORROW}))
    assert bs["balanced"] is True and bs["profit_and_loss"] == "1800.00"
    # assets: bank 10000 - 700 = 9300 + customer 5900 + closing stock -500 = 14700
    # liabilities: Duties & Taxes (output 900 less input 360 = 540 net) + supplier 2360 = 2900; equity: capital 10000 + profit 1800 = 11800
    assert bs["totals"]["assets"] == "14700.00" and bs["totals"]["liabilities"] == "2900.00" and bs["totals"]["equity"] == "11800.00"
    assert bs["totals"]["liabilities_and_equity"] == "14700.00"
    t = tb(biz)
    assert t["balanced"] is True and t["totals"]["closing_debit"] == t["totals"]["closing_credit"]


def test_gst_summary_is_a_summary_not_a_return(biz):
    c, s, cam = mk_customer(biz), mk_supplier(biz), mk_item(biz)
    ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "2")], post=True)), 201)                              # CGST 180 SGST 180
    ok(biz.post("/app/sales/invoices", sale_body(mk_customer(biz, "Pune", state="27"), [L(cam)], post=True)), 201)  # IGST 180
    ok(biz.post("/app/sales/invoices", sale_body(mk_customer(biz, "Walkin", registered=False, state_code=None), [L(cam)], post=True)), 201)  # B2C 90+90
    ok(biz.post("/app/purchases/bills", {"party_id": s["id"], "invoice_date": TODAY.isoformat(), "reference_no": "G1", "post": True,
                                         "lines": [{"item_id": cam["id"], "quantity": "2"}]}), 201)                # input CGST 90 SGST 90
    g = ok(biz.get("/app/reports/gst-summary", params={"from": Y_AGO, "to": TOMORROW}))
    heads = {h["head"]: h for h in g["heads"]}
    assert (heads["CGST"]["output_tax"], heads["SGST"]["output_tax"], heads["IGST"]["output_tax"]) == ("270.00", "270.00", "180.00")
    assert (heads["CGST"]["input_tax"], heads["SGST"]["input_tax"]) == ("90.00", "90.00")
    assert g["totals"] == {"output_tax": "720.00", "input_tax": "180.00", "net_payable": "540.00"}
    assert g["sales"]["b2b_tax_invoices"]["count"] == 2 and g["sales"]["b2c_tax_invoices"]["count"] == 1
    hsn = g["hsn_summary"][0]
    assert hsn["hsn_sac"] == "85258090" and hsn["quantity"] == "4" and hsn["taxable_value"] == "4000.00" and hsn["integrated_tax"] == "180.00"
    assert any("NOT a GST return" in n for n in g["notes"])


def test_reports_validate_their_date_range(biz):
    assert biz.get("/app/reports/trial-balance", params={"from": "2026-05-01", "to": "2026-04-01"}).status_code == 422
    assert biz.get("/app/reports/trial-balance").status_code == 422


def test_dates_outside_the_allowed_window_are_refused(biz):
    c, cam = mk_customer(biz), mk_item(biz)
    far = (TODAY + timedelta(days=500)).isoformat()
    r = biz.post("/app/sales/invoices", sale_body(c, [L(cam)], invoice_date=far, post=True))
    assert r.status_code == 422
    assert biz.post("/app/sales/invoices", sale_body(c, [L(cam)], due_date=(TODAY - timedelta(days=1)).isoformat())).status_code == 422


def test_invalid_invoice_lines_name_the_offending_field(biz):
    c, cam = mk_customer(biz), mk_item(biz)
    r = biz.post("/app/sales/invoices", sale_body(c, [L(cam), L(cam, "1", discount_percent="10", discount_amount="5")]))
    assert r.status_code == 422 and "lines.1.discount_percent" in r.json()["error"]["fields"]
    r = biz.post("/app/sales/invoices", sale_body(c, [{"description": "Thing", "quantity": "1"}]))
    assert r.status_code == 422 and "lines.0.rate" in r.json()["error"]["fields"]
    r = biz.post("/app/sales/invoices", sale_body(c, [{"quantity": "1", "rate": "5"}]))
    assert r.status_code == 422
    r = biz.post("/app/sales/invoices", sale_body(c, []))
    assert r.status_code == 422
    r = biz.post("/app/sales/invoices", {**sale_body(c, [L(cam)]), "tax_amount": "1.00"})        # the client never supplies tax
    assert r.status_code == 422


# ----------------------------------------------------------------------------------------------- permissions
def test_salesperson_can_invoice_but_not_see_the_books(biz, make_api, unique_email):
    email = unique_email("sales")
    assert biz.post("/app/users/invite", {"email": email, "role": "salesperson"}).status_code == 201
    token = extract_link_token(latest_mail(biz, email, "user_invitation")["body"])
    sp = make_api()
    register(sp, email)
    verify_with_otp(sp, email)
    assert sp.post("/app/invitations/accept", {"token": token}).status_code == 200
    c, cam = mk_customer(biz), mk_item(biz)
    inv = ok(sp.post("/app/sales/invoices", sale_body(c, [L(cam)], post=True)), 201)
    assert inv["status"] == "posted"
    assert sp.get("/app/reports/trial-balance", params={"from": Y_AGO, "to": TOMORROW}).status_code == 403
    assert sp.get("/app/reports/profit-loss", params={"from": Y_AGO, "to": TOMORROW}).status_code == 403
    assert sp.get("/app/reports/gst-summary", params={"from": Y_AGO, "to": TOMORROW}).status_code == 403
    assert sp.get("/app/ledgers").status_code == 403
    assert sp.post("/app/vouchers/journal", {"voucher_date": TODAY.isoformat(), "lines": []}).status_code in (403, 422)
    assert sp.post(f"/app/sales/invoices/{inv['id']}/cancel", {"reason": "should not be allowed"}).status_code == 403
    assert sp.get("/app/purchases/bills").status_code == 403
    assert sp.post("/app/suppliers", {"kind": "supplier", "name": "Nope", "gst_treatment": "unregistered"}).status_code == 403
    assert sp.get("/app/sales/invoices").status_code == 200 and sp.get("/app/customers").status_code == 200


# ----------------------------------------------------------------------------------------------- dashboard
def test_dashboard_figures_come_from_the_books_and_match_the_reports(biz):
    d = ok(biz.get("/app/dashboard"))
    assert d["financials"]["available"] is True and d["financials"]["has_transactions"] is False
    assert d["financials"]["sales"] == "0.00" and d["financials"]["stock_value"] == "0.00"
    todo = {i["key"]: i["status"] for i in d["checklist"]}
    assert todo["customers"] == todo["products"] == todo["first_invoice"] == "todo" and "opening_stock" not in todo   # no stock module, so no stock step

    c, s, cam, bank = mk_customer(biz), mk_supplier(biz), mk_item(biz), mk_bank(biz)
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "5")], post=True)), 201)   # 5900
    ok(biz.post("/app/purchases/bills", {"party_id": s["id"], "invoice_date": TODAY.isoformat(), "reference_no": "D1", "post": True,
                                         "lines": [{"item_id": cam["id"], "quantity": "4"}]}), 201)                                       # 2360
    ok(biz.post("/app/receipts", {"party_id": c["id"], "voucher_date": TODAY.isoformat(), "amount": "1000.00", "account_ledger_id": bank["id"],
                                  "allocations": [{"invoice_id": inv["id"], "amount": "1000.00"}]}), 201)
    f = ok(biz.get("/app/dashboard"))["financials"]
    assert f["has_transactions"] is True
    assert (f["sales"], f["purchases"], f["sales_this_month"]) == ("5000.00", "2000.00", "5000.00")
    assert (f["receivables"], f["payables"], f["bank"], f["cash"]) == ("4900.00", "2360.00", "1000.00", "0.00")
    assert (f["overdue_receivables"], f["overdue_documents"]) == ("0.00", 0)          # dated today, nothing is overdue yet
    assert (f["gross_profit"], f["net_profit"], f["gst_net_payable"]) == ("2500.00", "2500.00", "540.00")     # closing stock -1 x 500
    assert f["recent_invoices"][0]["number"] == inv["number"] and f["profit_before_stock_adjustment"] is False
    assert f["stock_value"] == "-500.00"                                                                     # sold 5, bought 4 at 500
    assert sum(Decimal(m["sales"]) for m in f["monthly"]) == Decimal(f["sales"])                              # the months add up to the year
    assert sum(Decimal(m["purchases"]) for m in f["monthly"]) == Decimal(f["purchases"])
    assert f["monthly"][0]["month"] == f["period"]["from"][:7] and f["monthly"][-1]["month"] == TODAY.isoformat()[:7]
    pl = ok(biz.get("/app/reports/profit-loss", params={"from": f["period"]["from"], "to": TOMORROW}))
    assert pl["gross_profit"] == f["gross_profit"]                                                          # dashboard and report agree
    done = {i["key"]: i["status"] for i in ok(biz.get("/app/dashboard"))["checklist"]}
    assert done["customers"] == done["suppliers"] == done["products"] == done["first_invoice"] == "done"

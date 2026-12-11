"""Bulk item import from CSV (all or nothing, with opening stock), and the payment details printed on sales invoices."""
from tests.test_books_flow import L, TODAY, biz, mk_bank, mk_customer, mk_item, ok, sale_body  # noqa: F401  (biz is a fixture)


def imp(api, text, **kw):
    return api.post("/app/items/import", {"csv": text, "opening_date": TODAY.isoformat(), **kw})


def test_sample_file_imports_items_groups_and_opening_stock(biz):
    sample = biz.get("/app/items/import/sample.csv")
    assert sample.status_code == 200 and sample.text.startswith("name,kind,sku")
    check = ok(imp(biz, sample.text))                                                    # dry run by default: nothing saved
    assert (check["ready"], check["errors"], check["imported"]) == (4, [], 0)
    assert check["new_groups"] == ["Accessories", "Electronics › Cameras", "Electronics › Recorders"]
    assert check["with_opening_stock"] == 3 and check["opening_value"] == "54200.00"
    assert ok(biz.get("/app/items"))["total"] == 0
    done = ok(imp(biz, sample.text, dry_run=False))
    assert done["imported"] == 4
    items = {i["name"]: i for i in ok(biz.get("/app/items"))["items"]}
    assert items["CCTV Camera 2MP"]["stock_group"] == "Electronics › Cameras" and items["CCTV Camera 2MP"]["stock_qty"] == "20"
    assert items["Installation charges"]["kind"] == "service" and items["Installation charges"]["stock_group"] is None
    assert ok(biz.get("/app/stock/summary"))["total_value"] == "54200.00"
    # importing the same file again: refused row by row, or skipped on request
    again = ok(imp(biz, sample.text, dry_run=False))
    assert again["imported"] == 0 and len(again["errors"]) == 4
    assert len(ok(imp(biz, sample.text, dry_run=False, skip_existing=True))["skipped"]) == 4


def test_a_bad_row_stops_the_whole_import_and_says_why(biz):
    text = "Item Name,HSN,UOM,GST %,Selling Price\nGood Item,8525,Nos,18,100\nBad Item,12,Litres,abc,10\n"
    r = ok(imp(biz, text, dry_run=False))
    assert r["imported"] == 0 and [e["row"] for e in r["errors"]] == [3]
    msgs = " ".join(r["errors"][0]["problems"])
    assert "Unit 'Litres'" in msgs and "not a number" in msgs
    assert ok(biz.get("/app/items"))["total"] == 0                                       # all or nothing
    r = biz.post("/app/items/import", {"csv": "sku,price\nA,1\n"})
    assert r.status_code == 422 and "file" in r.json()["error"]["fields"]


def test_invoices_show_the_bank_account_and_upi_id_chosen_in_settings(biz):
    c, cam = mk_customer(biz), mk_item(biz)
    bank = mk_bank(biz)
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "1")], post=True)), 201)
    assert ok(biz.get(f"/app/sales/invoices/{inv['id']}"))["payment_details"] is None      # nothing set up yet
    r = biz.put("/app/invoice-payment-settings", {"bank_ledger_id": bank["id"], "upi_id": "not a upi"})
    assert r.status_code == 422 and "upi_id" in r.json()["error"]["fields"]
    ok(biz.put("/app/invoice-payment-settings", {"bank_ledger_id": bank["id"], "upi_id": "demotraders@okhdfc"}))
    pd = ok(biz.get(f"/app/sales/invoices/{inv['id']}"))["payment_details"]
    assert pd["upi_id"] == "demotraders@okhdfc" and pd["bank"]["account_number"] == "50100123456789" and pd["bank"]["ifsc"] == "HDFC0001234"
    ok(biz.put("/app/invoice-payment-settings", {"bank_ledger_id": bank["id"], "upi_id": None, "show_on_invoice": False}))
    assert ok(biz.get(f"/app/sales/invoices/{inv['id']}"))["payment_details"] is None

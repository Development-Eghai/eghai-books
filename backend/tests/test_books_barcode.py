"""Barcodes: one per item within a company, found by an exact scan, imported from CSV, and searchable."""
from decimal import Decimal

from tests.test_books_flow import biz, mk_item, ok  # noqa: F401  (biz is a fixture)
from tests.test_books_import import imp


def test_scanning_a_barcode_finds_the_item_and_duplicates_are_refused(biz):
    cam = mk_item(biz)
    upd = {k: cam[k] for k in ("name", "kind", "unit", "gst_rate", "sale_price", "purchase_price", "price_includes_tax")}
    assert ok(biz.put(f"/app/items/{cam['id']}", {**upd, "barcode": "8901234567893"}))["barcode"] == "8901234567893"
    hit = ok(biz.get("/app/items/by-barcode?code=8901234567893"))
    assert hit["id"] == cam["id"] and Decimal(hit["sale_price"]) == Decimal(cam["sale_price"]) and "stock_qty" in hit
    assert biz.get("/app/items/by-barcode?code=0000").status_code == 404
    # the same barcode on a second item is refused, and spaces are not a barcode
    r = biz.post("/app/items", {"name": "Other camera", "unit": "Nos", "barcode": "8901234567893"})
    assert r.status_code == 422 and "already used" in r.json()["error"]["fields"]["barcode"]
    r = biz.post("/app/items", {"name": "Other camera", "unit": "Nos", "barcode": "890 123"})
    assert r.status_code == 422 and "barcode" in r.json()["error"]["fields"]
    # the item list and the global search both find it by its barcode
    assert [i["id"] for i in ok(biz.get("/app/items?q=8901234567893"))["items"]] == [cam["id"]]
    assert [(r["type"], r["id"]) for r in ok(biz.get("/app/search?q=8901234567893"))["results"]] == [("item", cam["id"])]


def test_csv_import_takes_barcodes_and_catches_spreadsheet_mangling(biz):
    text = "name,barcode,unit\nTea 250g,8901063010236,Nos\nSugar 1kg,8.90106E+12,Nos\nSalt 1kg,8901063010236,Nos\n"
    r = ok(imp(biz, text))
    msgs = {e["row"]: " ".join(e["problems"]) for e in r["errors"]}
    assert set(msgs) == {3, 4} and "scientific notation" in msgs[3] and "already used" in msgs[4]
    ok(imp(biz, "name,EAN,unit\nTea 250g,8901063010236,Nos\n", dry_run=False))
    assert ok(biz.get("/app/items/by-barcode?code=8901063010236"))["name"] == "Tea 250g"

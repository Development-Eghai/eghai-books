"""Global search (Ctrl+K): finds customers, items and documents of the current business, only in sections the user may see."""
from tests.test_books_flow import L, biz, mk_customer, mk_item, ok, sale_body  # noqa: F401  (biz is a fixture)


def test_search_finds_parties_items_and_documents(biz):
    c, cam = mk_customer(biz), mk_item(biz)
    inv = ok(biz.post("/app/sales/invoices", sale_body(c, [L(cam, "1")], post=True)), 201)
    assert ok(biz.get("/app/search", params={"q": "s"}))["results"] == []                   # at least 2 characters
    hits = ok(biz.get("/app/search", params={"q": c["name"][:5]}))["results"]
    assert {"customer", "sales_invoice"} <= {h["type"] for h in hits}
    doc = next(h for h in hits if h["type"] == "sales_invoice")
    assert doc["href"] == f"/app/sales/invoices/{inv['id']}" and inv["number"] in doc["label"]
    hits = ok(biz.get("/app/search", params={"q": "cctv"}))["results"]
    assert [h["href"] for h in hits if h["type"] == "item"] == [f"/app/inventory/products/{cam['id']}"]
    assert any(h["type"] == "sales_invoice" for h in ok(biz.get("/app/search", params={"q": inv["number"]}))["results"])
    assert ok(biz.get("/app/search", params={"q": "no-such-thing-xyz"}))["results"] == []

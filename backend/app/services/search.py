"""Global search (the Ctrl+K box): customers, suppliers, items, ledgers and documents of the current company.

The caller passes the sections the user may see (permission + plan feature are checked in the route), so a section the
user cannot open is never searched. Each section returns at most a few matches; nothing here writes.
"""
from __future__ import annotations

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.domain.money import money_str
from app.models.accounting import Ledger
from app.models.books import Invoice, Item, Party, Quotation
from app.models.tenancy import Company

PER_SECTION = 5

# (direction, note_kind) -> section key, label, UI path
DOCS = {
    ("sale", None): ("sales_invoice", "Sales invoice", "/app/sales/invoices"),
    ("purchase", None): ("purchase_bill", "Purchase bill", "/app/purchase/bills"),
    ("sale", "credit_note"): ("credit_note", "Credit note", "/app/sales/credit-notes"),
    ("purchase", "debit_note"): ("debit_note", "Debit note", "/app/purchase/debit-notes"),
}


def search(db: Session, company: Company, q: str, sections: set[str]) -> dict:
    q = q.strip()
    if len(q) < 2:
        return {"q": q, "results": []}
    like = f"%{q}%"
    out: list[dict] = []

    for kind, path in (("customer", "/app/customers"), ("supplier", "/app/suppliers")):
        if kind not in sections:
            continue
        rows = db.execute(select(Party).where(Party.company_id == company.id, Party.kind == kind,
                                              or_(Party.name.ilike(like), Party.gstin.ilike(like), Party.phone.ilike(like), Party.email.ilike(like)))
                          .order_by(Party.is_active.desc(), func.lower(Party.name)).limit(PER_SECTION)).scalars().all()
        out += [{"type": kind, "id": str(p.id), "label": p.name, "sub": " · ".join(x for x in (p.gstin, p.phone, p.city) if x) or None,
                 "href": f"{path}/{p.id}"} for p in rows]

    if "item" in sections:
        rows = db.execute(select(Item).where(Item.company_id == company.id, or_(Item.name.ilike(like), Item.sku.ilike(like), Item.hsn_sac.ilike(like), Item.barcode == q.strip()))
                          .order_by(Item.is_active.desc(), func.lower(Item.name)).limit(PER_SECTION)).scalars().all()
        out += [{"type": "item", "id": str(i.id), "label": i.name,
                 "sub": " · ".join(x for x in ("Service" if i.kind == "service" else "Product", i.sku and f"SKU {i.sku}",
                                               i.hsn_sac and f"{'SAC' if i.kind == 'service' else 'HSN'} {i.hsn_sac}") if x),
                 "href": f"/app/inventory/products/{i.id}"} for i in rows]

    if "ledger" in sections:
        party_ledgers = select(Party.ledger_id).where(Party.company_id == company.id)
        rows = db.execute(select(Ledger).where(Ledger.company_id == company.id, Ledger.name.ilike(like), Ledger.id.not_in(party_ledgers))
                          .order_by(func.lower(Ledger.name)).limit(PER_SECTION)).scalars().all()
        out += [{"type": "ledger", "id": str(l.id), "label": l.name, "sub": "Ledger", "href": f"/app/accounting/ledgers/{l.id}"} for l in rows]

    wanted = [(k, v) for k, v in DOCS.items() if v[0] in sections]
    if wanted:
        conds = [(Invoice.direction == d) & (Invoice.note_kind.is_(None) if n is None else Invoice.note_kind == n) for (d, n), _ in wanted]
        rows = db.execute(select(Invoice).where(Invoice.company_id == company.id, or_(*conds),
                                                or_(Invoice.number.ilike(like), Invoice.reference_no.ilike(like),
                                                    Invoice.party_snapshot["name"].astext.ilike(like)))
                          .order_by(Invoice.invoice_date.desc(), Invoice.created_at.desc()).limit(PER_SECTION * 2)).scalars().all()
        for inv in rows:
            key, label, path = DOCS[(inv.direction, inv.note_kind)]
            name = (inv.party_snapshot or {}).get("name")
            status = {"draft": "Draft", "cancelled": "Cancelled"}.get(inv.status)
            out.append({"type": key, "id": str(inv.id), "label": f"{label} {inv.number or '(draft)'}",
                        "sub": " · ".join(x for x in (name, inv.invoice_date.strftime("%d %b %Y"), f"₹{money_str(inv.grand_total)}", status) if x),
                        "href": f"{path}/{inv.id}"})

    if "quotation" in sections:
        rows = db.execute(select(Quotation).where(Quotation.company_id == company.id,
                                                  or_(Quotation.number.ilike(like), Quotation.reference_no.ilike(like),
                                                      Quotation.party_snapshot["name"].astext.ilike(like)))
                          .order_by(Quotation.quote_date.desc(), Quotation.created_at.desc()).limit(PER_SECTION)).scalars().all()
        out += [{"type": "quotation", "id": str(x.id), "label": f"Quotation {x.number}",
                 "sub": " · ".join(v for v in ((x.party_snapshot or {}).get("name"), x.quote_date.strftime("%d %b %Y"), f"₹{money_str(x.grand_total)}") if v),
                 "href": f"/app/sales/quotations/{x.id}"} for x in rows]
    return {"q": q, "results": out}

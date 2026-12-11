"""Ledgers, parties (customers / suppliers) and items."""
from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import Conflict, NotFound, ValidationFailed
from app.domain import gst
from app.domain.money import ZERO, money_str
from app.models.accounting import AccountGroup, Ledger, Unit
from app.models.books import BankClearing, Invoice, InvoiceLine, Item, JournalLine, Party, QuotationLine, StockMovement
from app.models.tenancy import Company
from app.schemas.books import ItemIn, LedgerIn, PartyIn
from app.services import audit, balances, recycle_bin
from app.services.common import Actor, RequestMeta

BALANCE_SHEET_NATURES = {"asset", "liability", "equity"}
CASH_BANK_GROUPS = ("Cash-in-Hand", "Bank Accounts")
PARTY_GROUP = {"customer": "Sundry Debtors", "supplier": "Sundry Creditors"}


# ----------------------------------------------------------------------------------------------- groups & ledgers
def group_by_name(db: Session, company_id: uuid.UUID, name: str) -> AccountGroup:
    g = db.execute(select(AccountGroup).where(AccountGroup.company_id == company_id, func.lower(AccountGroup.name) == name.lower())).scalar_one_or_none()
    if g is None:
        raise Conflict(f"The standard account group '{name}' is missing from this business. Please contact support.")
    return g


def list_groups(db: Session, company: Company) -> list[dict]:
    rows = db.execute(select(AccountGroup).where(AccountGroup.company_id == company.id).order_by(AccountGroup.sort_order, AccountGroup.name)).scalars().all()
    n_ledgers = dict(db.execute(select(Ledger.group_id, func.count()).where(Ledger.company_id == company.id).group_by(Ledger.group_id)).all())
    n_children = dict(db.execute(select(AccountGroup.parent_id, func.count()).where(AccountGroup.company_id == company.id,
                                                                                    AccountGroup.parent_id.isnot(None)).group_by(AccountGroup.parent_id)).all())
    return [{"id": str(g.id), "name": g.name, "parent_id": str(g.parent_id) if g.parent_id else None, "nature": g.nature,
             "affects_gross_profit": g.affects_gross_profit, "is_system": g.is_system, "ledger_count": n_ledgers.get(g.id, 0),
             "child_count": n_children.get(g.id, 0)} for g in rows]


def _group(db: Session, company: Company, group_id: uuid.UUID) -> AccountGroup:
    g = db.execute(select(AccountGroup).where(AccountGroup.id == group_id, AccountGroup.company_id == company.id)).scalar_one_or_none()
    if g is None:
        raise NotFound("Account group not found.")
    return g


def _under_party_group(db: Session, g: AccountGroup) -> bool:
    cur: AccountGroup | None = g
    for _ in range(20):
        if cur is None:
            return False
        if cur.name in PARTY_GROUP.values():
            return True
        cur = db.get(AccountGroup, cur.parent_id) if cur.parent_id else None
    return False


def _group_name_free(db: Session, company_id: uuid.UUID, name: str, except_id: uuid.UUID | None = None) -> None:
    q = select(AccountGroup.id).where(AccountGroup.company_id == company_id, func.lower(AccountGroup.name) == name.lower())
    if except_id:
        q = q.where(AccountGroup.id != except_id)
    if db.execute(q).first():
        raise ValidationFailed(fields={"name": "An account group with this name already exists."})


def create_group(db: Session, *, actor: Actor, company: Company, name: str, parent_id: uuid.UUID, meta: RequestMeta | None) -> dict:
    parent = _group(db, company, parent_id) if parent_id else None
    if parent is None:
        raise ValidationFailed(fields={"parent_id": "Choose the group this one belongs under."})
    if _under_party_group(db, parent):
        raise ValidationFailed(fields={"parent_id": "Customers and suppliers are kept in Sundry Debtors and Sundry Creditors; add them from their own pages."})
    _group_name_free(db, company.id, name)
    g = AccountGroup(tenant_id=company.tenant_id, company_id=company.id, parent_id=parent.id, name=name, nature=parent.nature,
                     affects_gross_profit=parent.affects_gross_profit, is_system=False)
    db.add(g)
    db.flush()
    audit.append(db, actor=actor, action="account_group.created", tenant_id=company.tenant_id, entity_type="account_group", entity_id=g.id, meta=meta,
                 summary={"name": name, "under": parent.name})
    return next(x for x in list_groups(db, company) if x["id"] == str(g.id))


def rename_group(db: Session, *, actor: Actor, company: Company, group_id: uuid.UUID, name: str, meta: RequestMeta | None) -> dict:
    g = _group(db, company, group_id)
    if g.is_system:
        raise Conflict("A standard account group cannot be renamed; the books rely on it.")
    _group_name_free(db, company.id, name, except_id=g.id)
    old, g.name = g.name, name
    db.flush()
    audit.append(db, actor=actor, action="account_group.renamed", tenant_id=company.tenant_id, entity_type="account_group", entity_id=g.id, meta=meta,
                 summary={"from": old, "to": name})
    return next(x for x in list_groups(db, company) if x["id"] == str(g.id))


def delete_group(db: Session, *, actor: Actor, company: Company, group_id: uuid.UUID, meta: RequestMeta | None) -> None:
    g = _group(db, company, group_id)
    if g.is_system:
        raise Conflict("A standard account group cannot be deleted.")
    if db.execute(select(Ledger.id).where(Ledger.group_id == g.id).limit(1)).first() or db.execute(select(AccountGroup.id).where(AccountGroup.parent_id == g.id).limit(1)).first():
        raise Conflict("This group still has ledgers or sub-groups. Move or delete them first.")
    name = g.name
    recycle_bin.discard(db, actor=actor, tenant_id=company.tenant_id, company_id=company.id, entity_type="account_group", entity_id=g.id,
                        label=name, rows=[g])
    audit.append(db, actor=actor, action="account_group.deleted", tenant_id=company.tenant_id, entity_type="account_group", entity_id=group_id, meta=meta,
                 summary={"name": name, "recycle_bin": True})


def _party_ledger_ids(db: Session, company_id: uuid.UUID) -> dict[uuid.UUID, tuple[uuid.UUID, str]]:
    """ledger id -> (party id, 'customer' | 'supplier') for every ledger that belongs to a party."""
    return {l: (p, k) for l, p, k in db.execute(select(Party.ledger_id, Party.id, Party.kind).where(Party.company_id == company_id)).all()}


def ledger_dict(l: Ledger, group: AccountGroup, bal: Decimal | None, *, is_party: bool, party: tuple[uuid.UUID, str] | None = None) -> dict:
    return {
        "id": str(l.id), "name": l.name, "group": {"id": str(group.id), "name": group.name, "nature": group.nature},
        "party_id": str(party[0]) if party else None, "party_kind": party[1] if party else None,
        "system_key": l.system_key, "is_system": l.is_system, "is_party_ledger": is_party, "is_active": l.is_active,
        "opening_balance": money_str(l.opening_balance), "opening_dr_cr": l.opening_dr_cr,
        "bank_details": l.bank_details or {}, "balance": balances.dr_cr(bal) if bal is not None else None,
    }


def list_ledgers(
    db: Session, company: Company, *, q: str | None = None, group_id: uuid.UUID | None = None, nature: str | None = None,
    cash_bank_only: bool = False, active: bool | None = None, include_parties: bool = True, limit: int = 200, offset: int = 0,
) -> dict:
    stmt = select(Ledger, AccountGroup).join(AccountGroup, AccountGroup.id == Ledger.group_id).where(Ledger.company_id == company.id)
    if q:
        stmt = stmt.where(Ledger.name.ilike(f"%{q.strip()}%"))
    if group_id:
        stmt = stmt.where(Ledger.group_id == group_id)
    if nature:
        stmt = stmt.where(AccountGroup.nature == nature)
    if cash_bank_only:
        stmt = stmt.where(AccountGroup.name.in_(CASH_BANK_GROUPS))
    if active is not None:
        stmt = stmt.where(Ledger.is_active == active)
    party_ids = _party_ledger_ids(db, company.id)
    if not include_parties and party_ids:
        stmt = stmt.where(Ledger.id.notin_(list(party_ids)))
    total = db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one()
    rows = db.execute(stmt.order_by(AccountGroup.name, Ledger.name).limit(limit).offset(offset)).all()
    bal = balances.closing_balances(db, company.id, [l for l, _ in rows])
    return {"items": [ledger_dict(l, g, bal[l.id], is_party=l.id in party_ids, party=party_ids.get(l.id)) for l, g in rows], "total": total}


def _ledger(db: Session, company: Company, ledger_id: uuid.UUID) -> Ledger:
    l = db.execute(select(Ledger).where(Ledger.id == ledger_id, Ledger.company_id == company.id)).scalar_one_or_none()
    if l is None:
        raise NotFound("Ledger not found.")
    return l


def _check_opening(group: AccountGroup, amount: Decimal) -> None:
    if amount and group.nature not in BALANCE_SHEET_NATURES:
        raise ValidationFailed(fields={"opening_balance": "Opening balances apply to asset, liability and capital accounts only. "
                                       "Income and expense accounts start the year at zero."})


def _bank_details(data: LedgerIn) -> dict:
    return {k: v for k, v in {"bank_name": data.bank_name, "account_number": data.account_number, "ifsc": data.ifsc, "branch": data.branch}.items() if v}


def _name_free(db: Session, company_id: uuid.UUID, name: str, *, except_id: uuid.UUID | None = None, field: str = "name") -> None:
    q = select(Ledger.id).where(Ledger.company_id == company_id, func.lower(Ledger.name) == name.lower())
    if except_id:
        q = q.where(Ledger.id != except_id)
    if db.execute(q).first():
        raise ValidationFailed(fields={field: "A ledger with this name already exists. Names must be unique within your business."})


def create_ledger(db: Session, *, actor: Actor, company: Company, data: LedgerIn, meta: RequestMeta | None) -> dict:
    group = db.execute(select(AccountGroup).where(AccountGroup.id == data.group_id, AccountGroup.company_id == company.id)).scalar_one_or_none()
    if group is None:
        raise ValidationFailed(fields={"group_id": "Choose an account group."})
    if group.name in PARTY_GROUP.values():
        raise ValidationFailed(fields={"group_id": "Customers and suppliers are created from the Customers and Suppliers pages."})
    _check_opening(group, data.opening_balance)
    _name_free(db, company.id, data.name)
    l = Ledger(tenant_id=company.tenant_id, company_id=company.id, group_id=group.id, name=data.name, opening_balance=data.opening_balance,
               opening_dr_cr=data.opening_dr_cr, bank_details=_bank_details(data), is_active=data.is_active, is_system=False)
    db.add(l)
    db.flush()
    audit.append(db, actor=actor, action="ledger.created", tenant_id=company.tenant_id, entity_type="ledger", entity_id=l.id, meta=meta,
                 summary={"name": l.name, "group": group.name, "opening": f"{l.opening_balance} {l.opening_dr_cr}"})
    return ledger_dict(l, group, balances.closing_balances(db, company.id, [l])[l.id], is_party=False)


def update_ledger(db: Session, *, actor: Actor, company: Company, ledger_id: uuid.UUID, data: LedgerIn, meta: RequestMeta | None) -> dict:
    l = _ledger(db, company, ledger_id)
    party = db.execute(select(Party).where(Party.ledger_id == l.id)).scalar_one_or_none()
    if party is not None:
        raise Conflict("This ledger belongs to a customer or supplier. Edit it from that party's page.")
    group = db.execute(select(AccountGroup).where(AccountGroup.id == data.group_id, AccountGroup.company_id == company.id)).scalar_one_or_none()
    if group is None:
        raise ValidationFailed(fields={"group_id": "Choose an account group."})
    if l.is_system and (group.id != l.group_id or not data.is_active):
        raise Conflict("A standard ledger cannot be moved to another group or deactivated; the books rely on it.")
    if group.name in PARTY_GROUP.values() and group.id != l.group_id:
        raise ValidationFailed(fields={"group_id": "Customers and suppliers are created from the Customers and Suppliers pages."})
    _check_opening(group, data.opening_balance)
    _name_free(db, company.id, data.name, except_id=l.id)
    before = {"name": l.name, "opening": f"{l.opening_balance} {l.opening_dr_cr}", "group": str(l.group_id), "active": l.is_active}
    l.name, l.group_id, l.is_active = data.name, group.id, data.is_active
    l.opening_balance, l.opening_dr_cr, l.bank_details = data.opening_balance, data.opening_dr_cr, _bank_details(data)
    db.flush()
    after = {"name": l.name, "opening": f"{l.opening_balance} {l.opening_dr_cr}", "group": str(l.group_id), "active": l.is_active}
    if before != after:
        audit.append(db, actor=actor, action="ledger.updated", tenant_id=company.tenant_id, entity_type="ledger", entity_id=l.id, meta=meta,
                     summary={"before": before, "after": after})
    return ledger_dict(l, group, balances.closing_balances(db, company.id, [l])[l.id], is_party=False)


def cash_bank_ledger(db: Session, company: Company, ledger_id: uuid.UUID, *, field: str = "account_ledger_id") -> Ledger:
    """A ledger that holds money: Cash-in-Hand or Bank Accounts."""
    row = db.execute(select(Ledger, AccountGroup).join(AccountGroup, AccountGroup.id == Ledger.group_id)
                     .where(Ledger.id == ledger_id, Ledger.company_id == company.id)).first()
    if row is None or row[1].name not in CASH_BANK_GROUPS:
        raise ValidationFailed(fields={field: "Choose a cash or bank account."})
    if not row[0].is_active:
        raise ValidationFailed(fields={field: "This account is inactive."})
    return row[0]


# ----------------------------------------------------------------------------------------------- parties
def party_dict(p: Party, bal: Decimal | None = None) -> dict:
    return {
        "id": str(p.id), "kind": p.kind, "name": p.name, "ledger_id": str(p.ledger_id), "gst_treatment": p.gst_treatment,
        "gstin": p.gstin, "pan": p.pan, "state_code": p.state_code,
        "state_name": gst.STATES.get(p.state_code or "", ("", ""))[0] or None,
        "address_line1": p.address_line1, "address_line2": p.address_line2, "city": p.city, "pin_code": p.pin_code,
        "contact_person": p.contact_person, "email": p.email, "phone": p.phone, "credit_period_days": p.credit_period_days,
        "credit_limit": money_str(p.credit_limit) if p.credit_limit is not None else None, "notes": p.notes, "is_active": p.is_active,
        "balance": balances.dr_cr(bal) if bal is not None else None,
    }


def _clean_party(data: PartyIn) -> dict:
    """Normalise and validate the GST fields. Returns the column values. GSTIN checks are format + checksum only."""
    out: dict = {"gstin": None, "pan": None, "state_code": data.state_code}
    if data.state_code and data.state_code not in gst.STATES:
        raise ValidationFailed(fields={"state_code": "Unknown state."})
    if data.pan:
        pan = gst.normalize_pan(data.pan)
        if not gst.validate_pan(pan):
            raise ValidationFailed(fields={"pan": "A PAN has 5 letters, 4 digits and 1 letter."})
        out["pan"] = pan
    if data.gst_treatment in ("registered", "composition"):
        if not data.gstin:
            raise ValidationFailed(fields={"gstin": "Enter the GSTIN, or choose 'Unregistered' if there is none."})
        res = gst.validate_gstin(data.gstin)
        if not res.valid:
            raise ValidationFailed(fields={"gstin": " ".join(res.errors)})
        out["gstin"] = res.gstin
        if data.state_code and data.state_code != res.state_code:
            raise ValidationFailed(fields={"state_code": "The state does not match the first two digits of the GSTIN."})
        out["state_code"] = res.state_code
        out["pan"] = out["pan"] or res.pan
        if out["pan"] != res.pan:
            raise ValidationFailed(fields={"pan": "The PAN does not match the PAN inside the GSTIN."})
    elif data.gstin:
        raise ValidationFailed(fields={"gstin": "A GSTIN was entered, so choose 'Registered' (or remove the GSTIN)."})
    return out


def list_parties(
    db: Session, company: Company, *, kind: str, q: str | None = None, active: bool | None = None, limit: int = 50, offset: int = 0,
) -> dict:
    stmt = select(Party).where(Party.company_id == company.id, Party.kind == kind)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Party.name.ilike(like), Party.gstin.ilike(like), Party.phone.ilike(like), Party.email.ilike(like)))
    if active is not None:
        stmt = stmt.where(Party.is_active == active)
    total = db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one()
    rows = db.execute(stmt.order_by(func.lower(Party.name)).limit(limit).offset(offset)).scalars().all()
    ledgers = {l.id: l for l in db.execute(select(Ledger).where(Ledger.id.in_([p.ledger_id for p in rows]))).scalars()} if rows else {}
    bal = balances.closing_balances(db, company.id, list(ledgers.values()))
    return {"items": [party_dict(p, bal.get(p.ledger_id)) for p in rows], "total": total}


def get_party(db: Session, company: Company, party_id: uuid.UUID, *, kind: str | None = None) -> Party:
    p = db.execute(select(Party).where(Party.id == party_id, Party.company_id == company.id)).scalar_one_or_none()
    if p is None or (kind and p.kind != kind):
        raise NotFound("Party not found.")
    return p


def party_detail(db: Session, company: Company, p: Party) -> dict:
    l = db.get(Ledger, p.ledger_id)
    out = party_dict(p, balances.closing_balances(db, company.id, [l])[l.id])
    out["opening_balance"] = {"amount": money_str(l.opening_balance), "side": l.opening_dr_cr}
    return out


def create_party(db: Session, *, actor: Actor, company: Company, data: PartyIn, meta: RequestMeta | None) -> dict:
    cols = _clean_party(data)
    group = group_by_name(db, company.id, PARTY_GROUP[data.kind])
    _name_free(db, company.id, data.name)
    side = data.opening_type or ("Dr" if data.kind == "customer" else "Cr")
    ledger = Ledger(tenant_id=company.tenant_id, company_id=company.id, group_id=group.id, name=data.name,
                    opening_balance=data.opening_balance, opening_dr_cr=side, is_system=False)
    db.add(ledger)
    db.flush()
    p = Party(tenant_id=company.tenant_id, company_id=company.id, kind=data.kind, name=data.name, ledger_id=ledger.id,
              gst_treatment=data.gst_treatment, address_line1=data.address_line1, address_line2=data.address_line2, city=data.city,
              pin_code=data.pin_code, contact_person=data.contact_person, email=data.email, phone=data.phone,
              credit_period_days=data.credit_period_days, credit_limit=data.credit_limit, notes=data.notes, **cols)
    db.add(p)
    db.flush()
    audit.append(db, actor=actor, action=f"{data.kind}.created", tenant_id=company.tenant_id, entity_type="party", entity_id=p.id, meta=meta,
                 summary={"name": p.name, "gst_treatment": p.gst_treatment, "gstin": p.gstin,
                          "opening": f"{data.opening_balance} {side}" if data.opening_balance else None})
    return party_detail(db, company, p)


def update_party(db: Session, *, actor: Actor, company: Company, party_id: uuid.UUID, data: PartyIn, is_active: bool | None,
                 meta: RequestMeta | None) -> dict:
    p = get_party(db, company, party_id)
    if data.kind != p.kind:
        raise ValidationFailed(fields={"kind": "A customer cannot be turned into a supplier. Create a new party instead."})
    cols = _clean_party(data)
    ledger = db.get(Ledger, p.ledger_id)
    _name_free(db, company.id, data.name, except_id=ledger.id)
    side = data.opening_type or ledger.opening_dr_cr
    before = {"name": p.name, "gstin": p.gstin, "gst_treatment": p.gst_treatment, "state": p.state_code,
              "opening": f"{ledger.opening_balance} {ledger.opening_dr_cr}", "active": p.is_active}
    p.name = ledger.name = data.name
    p.gst_treatment = data.gst_treatment
    for k, v in cols.items():
        setattr(p, k, v)
    for k in ("address_line1", "address_line2", "city", "pin_code", "contact_person", "email", "phone", "credit_period_days", "credit_limit", "notes"):
        setattr(p, k, getattr(data, k))
    ledger.opening_balance, ledger.opening_dr_cr = data.opening_balance, side
    if is_active is not None:
        p.is_active = ledger.is_active = is_active
    db.flush()
    after = {"name": p.name, "gstin": p.gstin, "gst_treatment": p.gst_treatment, "state": p.state_code,
             "opening": f"{ledger.opening_balance} {ledger.opening_dr_cr}", "active": p.is_active}
    if before != after:
        audit.append(db, actor=actor, action=f"{p.kind}.updated", tenant_id=company.tenant_id, entity_type="party", entity_id=p.id, meta=meta,
                     summary={"before": before, "after": after})
    return party_detail(db, company, p)


def set_party_active(db: Session, *, actor: Actor, company: Company, party_id: uuid.UUID, is_active: bool, meta: RequestMeta | None) -> dict:
    p = get_party(db, company, party_id)
    if p.is_active != is_active:
        p.is_active = is_active
        db.get(Ledger, p.ledger_id).is_active = is_active
        db.flush()
        audit.append(db, actor=actor, action=f"{p.kind}.{'activated' if is_active else 'deactivated'}", tenant_id=company.tenant_id,
                     entity_type="party", entity_id=p.id, meta=meta, summary={"name": p.name})
    return party_detail(db, company, p)


def set_item_active(db: Session, *, actor: Actor, company: Company, item_id: uuid.UUID, is_active: bool, meta: RequestMeta | None) -> dict:
    i = get_item(db, company, item_id)
    if i.is_active != is_active:
        i.is_active = is_active
        db.flush()
        audit.append(db, actor=actor, action=f"item.{'activated' if is_active else 'deactivated'}", tenant_id=company.tenant_id,
                     entity_type="item", entity_id=i.id, meta=meta, summary={"name": i.name})
    return item_dict(i)


def delete_party(db: Session, *, actor: Actor, company: Company, party_id: uuid.UUID, meta: RequestMeta | None) -> None:
    p = get_party(db, company, party_id)
    used = db.execute(select(func.count()).select_from(JournalLine).where(JournalLine.ledger_id == p.ledger_id)).scalar_one() \
        or db.execute(select(func.count()).select_from(Invoice).where(Invoice.party_id == p.id)).scalar_one()
    if used:
        raise Conflict("This party has transactions, so it cannot be deleted. Mark it inactive instead.")
    ledger = db.get(Ledger, p.ledger_id)
    _no_opening(ledger, "customer" if p.kind == "customer" else "supplier")
    from app.models.books import Quotation
    if p.kind == "customer" and db.execute(select(Quotation.id).where(Quotation.party_id == p.id).limit(1)).first():
        raise Conflict("This customer has quotations. Delete those first, or mark the customer inactive instead.")
    name, kind, pid = p.name, p.kind, p.id
    recycle_bin.discard(db, actor=actor, tenant_id=company.tenant_id, company_id=company.id, entity_type=kind, entity_id=pid, label=name,
                        detail=" · ".join(x for x in (p.gstin, p.phone, p.city) if x) or None, rows=[ledger, p])
    audit.append(db, actor=actor, action=f"{kind}.deleted", tenant_id=company.tenant_id, entity_type="party", entity_id=pid, meta=meta,
                 summary={"name": name, "recycle_bin": True})


def _no_opening(ledger: Ledger, noun: str) -> None:
    """Deleting a record with an opening balance would silently change the business's opening figures."""
    if ledger.opening_balance and ledger.opening_balance != 0:
        raise Conflict(f"This {noun} has an opening balance of {money_str(ledger.opening_balance)} {ledger.opening_dr_cr}. "
                       "Set the opening balance to zero first (this changes your opening figures), then delete it.")


def delete_ledger(db: Session, *, actor: Actor, company: Company, ledger_id: uuid.UUID, meta: RequestMeta | None) -> None:
    l = _ledger(db, company, ledger_id)
    if l.is_system or l.system_key:
        raise Conflict("A standard ledger cannot be deleted; the books rely on it.")
    owner = db.execute(select(Party).where(Party.ledger_id == l.id)).scalar_one_or_none()
    if owner is not None:
        raise Conflict(f"This is the account of {owner.kind} '{owner.name}'. Delete the {owner.kind} instead.")
    if db.execute(select(JournalLine.id).where(JournalLine.ledger_id == l.id).limit(1)).first() or \
            db.execute(select(BankClearing.id).where(BankClearing.ledger_id == l.id).limit(1)).first():
        raise Conflict("This ledger has entries, so it cannot be deleted. It stays on record with its history.")
    _no_opening(l, "ledger")
    from app.services import settings_books
    if settings_books.invoice_payment_settings(db, company).get("bank_ledger_id") == str(l.id):
        raise Conflict("This bank account is printed under \"How to pay\" on your invoices. Choose another account under Settings first.")
    group = db.get(AccountGroup, l.group_id)
    recycle_bin.discard(db, actor=actor, tenant_id=company.tenant_id, company_id=company.id, entity_type="ledger", entity_id=l.id, label=l.name,
                        detail=f"Under {group.name}" if group else None, rows=[l])
    audit.append(db, actor=actor, action="ledger.deleted", tenant_id=company.tenant_id, entity_type="ledger", entity_id=ledger_id, meta=meta,
                 summary={"name": l.name, "recycle_bin": True})


def delete_item(db: Session, *, actor: Actor, company: Company, item_id: uuid.UUID, meta: RequestMeta | None) -> None:
    i = get_item(db, company, item_id)
    used = (db.execute(select(InvoiceLine.id).where(InvoiceLine.item_id == i.id).limit(1)).first()
            or db.execute(select(QuotationLine.id).where(QuotationLine.item_id == i.id).limit(1)).first()
            or db.execute(select(StockMovement.id).where(StockMovement.item_id == i.id).limit(1)).first())
    if used:
        raise Conflict("This item is used in invoices, bills, quotations or stock entries (drafts included), so it cannot be deleted. "
                       "Mark it inactive instead.")
    recycle_bin.discard(db, actor=actor, tenant_id=company.tenant_id, company_id=company.id, entity_type="item", entity_id=i.id, label=i.name,
                        detail=" · ".join(x for x in ("Service" if i.kind == "service" else "Product", i.sku and f"SKU {i.sku}", i.barcode) if x),
                        rows=[i])
    audit.append(db, actor=actor, action="item.deleted", tenant_id=company.tenant_id, entity_type="item", entity_id=item_id, meta=meta,
                 summary={"name": i.name, "recycle_bin": True})


# ----------------------------------------------------------------------------------------------- items
def item_dict(i: Item) -> dict:
    return {
        "id": str(i.id), "name": i.name, "sku": i.sku, "barcode": i.barcode, "kind": i.kind, "hsn_sac": i.hsn_sac, "unit": i.unit,
        "gst_rate": format(i.gst_rate.normalize(), "f") if i.gst_rate else "0",
        "sale_price": format(i.sale_price, "f"), "purchase_price": format(i.purchase_price, "f"),
        "price_includes_tax": i.price_includes_tax, "description": i.description, "is_active": i.is_active,
        "reorder_level": format(i.reorder_level.normalize(), "f") if i.reorder_level is not None else None,
        "stock_group_id": str(i.stock_group_id) if i.stock_group_id else None,
    }


def _check_item(db: Session, company: Company, data: ItemIn, *, except_id: uuid.UUID | None = None) -> None:
    if not db.execute(select(Unit.id).where(Unit.company_id == company.id, Unit.symbol == data.unit)).first():
        raise ValidationFailed(fields={"unit": "Choose one of your units of measure."})
    q = select(Item.id).where(Item.company_id == company.id, func.lower(Item.name) == data.name.lower())
    if except_id:
        q = q.where(Item.id != except_id)
    if db.execute(q).first():
        raise ValidationFailed(fields={"name": "An item with this name already exists."})
    if data.sku:
        q = select(Item.id).where(Item.company_id == company.id, func.lower(Item.sku) == data.sku.lower())
        if except_id:
            q = q.where(Item.id != except_id)
        if db.execute(q).first():
            raise ValidationFailed(fields={"sku": "An item with this SKU already exists."})
    if data.barcode:
        q = select(Item.name).where(Item.company_id == company.id, Item.barcode == data.barcode)
        if except_id:
            q = q.where(Item.id != except_id)
        other = db.execute(q).scalar_one_or_none()
        if other:
            raise ValidationFailed(fields={"barcode": f"This barcode is already used by '{other}'."})
    if data.kind == "service" and data.hsn_sac and not data.hsn_sac.startswith("99"):
        raise ValidationFailed(fields={"hsn_sac": "Services use SAC codes, which start with 99."})


def _item_group(db: Session, company: Company, data: ItemIn) -> uuid.UUID | None:
    from app.services import stock
    return stock.group_for_item(db, company, data.stock_group_id) if data.kind == "product" else None


def list_items(db: Session, company: Company, *, q: str | None = None, kind: str | None = None, active: bool | None = None,
               limit: int = 50, offset: int = 0) -> dict:
    stmt = select(Item).where(Item.company_id == company.id)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Item.name.ilike(like), Item.sku.ilike(like), Item.hsn_sac.ilike(like), Item.barcode == q.strip()))
    if kind:
        stmt = stmt.where(Item.kind == kind)
    if active is not None:
        stmt = stmt.where(Item.is_active == active)
    total = db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one()
    rows = db.execute(stmt.order_by(func.lower(Item.name)).limit(limit).offset(offset)).scalars().all()
    from app.services import stock
    qty = stock.on_hand(db, company, [i.id for i in rows if i.kind == "product"])
    paths = stock._paths(stock._groups(db, company))
    return {"items": [{**item_dict(i), "stock_qty": stock._qty(qty.get(i.id, ZERO)) if i.kind == "product" else None,
                       "stock_group": paths.get(i.stock_group_id) if i.stock_group_id else None} for i in rows],
            "total": total}


def item_by_barcode(db: Session, company: Company, code: str) -> dict:
    """The active item whose barcode is exactly `code` (what a scanner typed), with its stock on hand."""
    i = db.execute(select(Item).where(Item.company_id == company.id, Item.barcode == code.strip())).scalar_one_or_none()
    if i is None:
        raise NotFound(f"No item has the barcode {code.strip()}.")
    if not i.is_active:
        raise NotFound(f"{i.name} (barcode {i.barcode}) is inactive.")
    from app.services import stock
    qty = stock.on_hand(db, company, [i.id]) if i.kind == "product" else {}
    return {**item_dict(i), "stock_qty": stock._qty(qty.get(i.id, ZERO)) if i.kind == "product" else None}


def get_item(db: Session, company: Company, item_id: uuid.UUID) -> Item:
    i = db.execute(select(Item).where(Item.id == item_id, Item.company_id == company.id)).scalar_one_or_none()
    if i is None:
        raise NotFound("Item not found.")
    return i


def create_item(db: Session, *, actor: Actor, company: Company, data: ItemIn, meta: RequestMeta | None) -> dict:
    _check_item(db, company, data)
    group_id = _item_group(db, company, data)
    i = Item(stock_group_id=group_id, tenant_id=company.tenant_id, company_id=company.id, name=data.name, sku=data.sku, barcode=data.barcode, kind=data.kind, hsn_sac=data.hsn_sac,
             unit=data.unit, gst_rate=data.gst_rate, sale_price=data.sale_price, purchase_price=data.purchase_price,
             reorder_level=data.reorder_level if data.kind == "product" else None,
             price_includes_tax=data.price_includes_tax, description=data.description)
    db.add(i)
    db.flush()
    audit.append(db, actor=actor, action="item.created", tenant_id=company.tenant_id, entity_type="item", entity_id=i.id, meta=meta,
                 summary={"name": i.name, "hsn_sac": i.hsn_sac, "gst_rate": str(i.gst_rate)})
    return item_dict(i)


def update_item(db: Session, *, actor: Actor, company: Company, item_id: uuid.UUID, data: ItemIn, is_active: bool | None,
                meta: RequestMeta | None) -> dict:
    i = get_item(db, company, item_id)
    _check_item(db, company, data, except_id=i.id)
    if i.kind == "product" and data.kind == "service":
        from app.models.books import StockMovement
        if db.execute(select(StockMovement.id).where(StockMovement.item_id == i.id).limit(1)).first():
            raise ValidationFailed(fields={"kind": "This product has stock entries, so it cannot become a service."})
    if data.kind == "service":
        data = data.model_copy(update={"reorder_level": None})
    group_id = _item_group(db, company, data)
    before = item_dict(i)
    for k in ("name", "sku", "barcode", "kind", "hsn_sac", "unit", "gst_rate", "sale_price", "purchase_price", "price_includes_tax", "description", "reorder_level"):
        setattr(i, k, getattr(data, k))
    i.stock_group_id = group_id
    if is_active is not None:
        i.is_active = is_active
    db.flush()
    after = item_dict(i)
    if before != after:
        audit.append(db, actor=actor, action="item.updated", tenant_id=company.tenant_id, entity_type="item", entity_id=i.id, meta=meta,
                     summary={"changes": {k: {"from": before[k], "to": after[k]} for k in after if before[k] != after[k]}})
    return after


def list_units(db: Session, company: Company) -> list[dict]:
    rows = db.execute(select(Unit).where(Unit.company_id == company.id).order_by(Unit.symbol)).scalars().all()
    return [{"symbol": u.symbol, "name": u.name, "uqc": u.uqc, "decimals": u.decimals} for u in rows]

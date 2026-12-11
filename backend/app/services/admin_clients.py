"""eGhai Books Admin: client directory, profile, dashboard statistics and account-level actions.

The admin console runs in PLATFORM scope. By policy (see RLS matrix) that scope can read tenant/subscription/profile
tables but has NO access to accounting data (ledgers, vouchers, stock...). Viewing a client's books requires a
client-authorised support session (Phase 2) - there is no hidden impersonation.
"""
from __future__ import annotations

import uuid
from datetime import timedelta

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import Conflict, NotFound, ValidationFailed
from app.domain import enums, permissions as perms
from app.models.identity import AdminUser, User, UserSession
from app.models.ops import AdminNote, AuditLog
from app.models.subscriptions import AdminGrant, License, LicenseEntitlement, Plan, Subscription, SubscriptionEvent
from app.models.tenancy import Branch, Company, CompanyUser, GstRegistration, LegalEntity, Tenant, TenantMember
from app.services import audit, auth as auth_svc, licensing, subscriptions
from app.services.common import Actor, RequestMeta, utcnow
from app.services.email import queue_email
from app.services import settings as sysconf


def _admin_actor(admin: AdminUser) -> Actor:
    return Actor("admin", admin.id, admin.email)


def _like(term: str) -> str:
    return "%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def _latest_license():
    return (
        select(License.subscription_id, License.type.label("lic_type"), License.status.label("lic_status"),
               License.starts_at.label("lic_starts"), License.expires_at.label("lic_expires"), License.license_key)
        .distinct(License.subscription_id).order_by(License.subscription_id, License.created_at.desc()).subquery()
    )


def _base_query():
    ll = _latest_license()
    default_gstin = (select(GstRegistration.gstin).where(GstRegistration.tenant_id == Tenant.id, GstRegistration.is_default.is_(True))
                     .limit(1).scalar_subquery())
    q = (
        select(Tenant, User, Subscription, Plan, ll.c.lic_type, ll.c.lic_status, ll.c.lic_starts, ll.c.lic_expires, ll.c.license_key,
               default_gstin.label("gstin"))
        .join(User, User.id == Tenant.owner_user_id)
        .outerjoin(Subscription, and_(Subscription.tenant_id == Tenant.id, Subscription.is_current.is_(True)))
        .outerjoin(Plan, Plan.id == Subscription.plan_id)
        .outerjoin(ll, ll.c.subscription_id == Subscription.id)
    )
    return q, ll, default_gstin


def derive_row_state(db: Session, tenant: Tenant, sub: Subscription | None, lic_type, lic_status, lic_starts, lic_expires,
                     policy: str) -> licensing.DerivedState:
    return licensing.derive_state(
        tenant_status=tenant.status, approval_status=tenant.approval_status, sub_status=sub.status if sub else None,
        lic_status=lic_status, lic_type=lic_type, starts_at=lic_starts or (sub.starts_at if sub else None),
        expires_at=lic_expires if lic_starts else (sub.expires_at if sub else None), grace_days=sub.grace_days if sub else 0,
        now=utcnow(), expiry_policy=policy,
    )


STATUS_FILTERS = ("active", "trial", "paid", "free", "lifetime", "grace", "expired", "suspended", "pending_approval",
                  "setup_incomplete")


def _matches_status(status: str, d: licensing.DerivedState, lic_type: str | None) -> bool:
    """Directory filter semantics == dashboard tile semantics (both derived from `derive_state`)."""
    full = d.access == licensing.FULL
    if status == "active":
        return full
    if status == "trial":
        return full and lic_type == "trial"
    if status == "paid":
        return full and lic_type in ("paid", "enterprise")
    if status == "free":  # admin-granted access, including lifetime
        return full and lic_type in ("free", "custom", "lifetime")
    if status == "lifetime":
        return full and lic_type == "lifetime"
    if status == "grace":
        return d.state == "grace_period"
    return d.state == status  # expired, suspended, pending_approval, setup_incomplete


def list_clients(
    db: Session, *, search: str | None, status: str | None, plan_id: uuid.UUID | None, industry: str | None,
    registered_from=None, registered_to=None, sort: str = "created_desc", page: int = 1, page_size: int = 25,
) -> dict:
    q, ll, default_gstin = _base_query()
    now = utcnow()
    if search:
        t = _like(search.strip())
        q = q.where(or_(Tenant.name.ilike(t, escape="\\"), Tenant.client_code.ilike(t, escape="\\"), User.email.ilike(t, escape="\\"),
                        User.full_name.ilike(t, escape="\\"), User.mobile.ilike(t, escape="\\"),
                        select(GstRegistration.id).where(GstRegistration.tenant_id == Tenant.id, GstRegistration.gstin.ilike(t, escape="\\")).exists()))
    if plan_id:
        q = q.where(Subscription.plan_id == plan_id)
    if industry:
        q = q.where(Tenant.industry == industry)
    if registered_from:
        q = q.where(Tenant.created_at >= registered_from)
    if registered_to:
        q = q.where(Tenant.created_at < registered_to)
    if status and status not in STATUS_FILTERS:
        raise ValidationFailed(fields={"status": "Unknown status filter."})

    order = {"created_desc": Tenant.created_at.desc(), "created_asc": Tenant.created_at.asc(), "name": Tenant.name.asc(),
            "client_code": Tenant.client_code.asc(), "last_login": User.last_login_at.desc().nulls_last(),
            "expiry": ll.c.lic_expires.asc().nulls_last()}.get(sort, Tenant.created_at.desc())
    q = q.order_by(order, Tenant.id)
    policy = str(sysconf.get(db, "expiry_policy"))
    if status:
        # The status filters are defined on the *derived* access state - the same definition the dashboard counts use -
        # so a tile and the list it links to always agree. Deriving needs the dates, so it is evaluated here rather than
        # approximated in SQL. (Linear in the number of clients, like dashboard_stats; revisit with a materialised
        # column if the directory grows past a few thousand clients.)
        matched = []
        for row in db.execute(q).all():
            tenant, owner, sub, plan, lic_type, lic_status, lic_starts, lic_expires, lic_key, gstin = row
            d = derive_row_state(db, tenant, sub, lic_type, lic_status, lic_starts, lic_expires, policy)
            if _matches_status(status, d, lic_type):
                matched.append(row)
        total = len(matched)
        rows = matched[(page - 1) * page_size: page * page_size]
    else:
        total = db.execute(select(func.count()).select_from(q.order_by(None).subquery())).scalar_one()
        rows = db.execute(q.offset((page - 1) * page_size).limit(page_size)).all()
    items = []
    for tenant, owner, sub, plan, lic_type, lic_status, lic_starts, lic_expires, lic_key, gstin in rows:
        d = derive_row_state(db, tenant, sub, lic_type, lic_status, lic_starts, lic_expires, policy)
        items.append({
            "id": str(tenant.id), "client_code": tenant.client_code, "business_name": tenant.name, "owner_name": owner.full_name,
            "email": owner.email, "phone": owner.mobile, "gstin": gstin, "registered_at": tenant.created_at.isoformat(),
            "industry": tenant.industry, "plan": plan.name if plan else None, "plan_code": plan.code if plan else None,
            "subscription_status": sub.status if sub else None, "license_status": lic_status, "license_type": lic_type,
            "license_key": lic_key, "expires_at": lic_expires.isoformat() if lic_expires else (sub.expires_at.isoformat() if sub and sub.expires_at else None),
            "is_lifetime": bool(lic_type == "lifetime"), "access_state": d.state, "access": d.access,
            "last_login_at": owner.last_login_at.isoformat() if owner.last_login_at else None,
            "account_status": tenant.status, "approval_status": tenant.approval_status, "setup_status": tenant.setup_status,
        })
    return {"items": items, "total": total, "page": page, "page_size": page_size}


def dashboard_stats(db: Session) -> dict:
    q, *_ = _base_query()
    policy = str(sysconf.get(db, "expiry_policy"))
    now = utcnow()
    counts = {"registered": 0, "active": 0, "trial": 0, "paid": 0, "free_approved": 0, "grace": 0, "expired": 0,
              "suspended": 0, "pending_approval": 0, "lifetime": 0, "setup_incomplete": 0}
    expiring_soon = 0
    for tenant, owner, sub, plan, lic_type, lic_status, lic_starts, lic_expires, _k, _g in db.execute(q).all():
        counts["registered"] += 1
        d = derive_row_state(db, tenant, sub, lic_type, lic_status, lic_starts, lic_expires, policy)
        if d.state == "suspended":
            counts["suspended"] += 1
        elif d.state == "pending_approval":
            counts["pending_approval"] += 1
        elif d.state == "setup_incomplete":
            counts["setup_incomplete"] += 1
        elif d.state == "expired":
            counts["expired"] += 1
        elif d.state == "grace_period":
            counts["grace"] += 1
        if d.access == licensing.FULL:
            counts["active"] += 1
            if lic_type == "trial":
                counts["trial"] += 1
            elif lic_type in ("paid", "enterprise"):
                counts["paid"] += 1
            elif lic_type == "lifetime":
                counts["lifetime"] += 1
                counts["free_approved"] += 1
            elif lic_type in ("free", "custom"):
                counts["free_approved"] += 1
            if lic_expires and now <= lic_expires <= now + timedelta(days=14):
                expiring_soon += 1
    since = lambda days: db.execute(select(func.count()).select_from(Tenant).where(Tenant.created_at >= now - timedelta(days=days))).scalar_one()
    return {
        "clients": counts,
        "new_registrations": {"last_7_days": since(7), "last_30_days": since(30)},
        "renewals_due_14_days": expiring_soon,
        "revenue": {"available": False, "reason": "Revenue, collections and MRR appear once payments are recorded (Phase 2: Razorpay and offline payments)."},
    }


def client_detail(db: Session, tenant_id: uuid.UUID) -> dict:
    tenant = db.get(Tenant, tenant_id)
    if tenant is None:
        raise NotFound("Client not found.")
    owner = db.get(User, tenant.owner_user_id)
    ent = licensing.evaluate(db, tenant_id)
    legal = db.execute(select(LegalEntity).where(LegalEntity.tenant_id == tenant_id)).scalars().all()
    companies = db.execute(select(Company).where(Company.tenant_id == tenant_id).order_by(Company.created_at)).scalars().all()
    branches = db.execute(select(Branch).where(Branch.tenant_id == tenant_id).order_by(Branch.created_at)).scalars().all()
    gsts = db.execute(select(GstRegistration).where(GstRegistration.tenant_id == tenant_id).order_by(GstRegistration.created_at)).scalars().all()
    mem = db.execute(select(TenantMember, User).join(User, User.id == TenantMember.user_id).where(TenantMember.tenant_id == tenant_id)
                     .order_by(TenantMember.is_owner.desc(), User.full_name)).all()
    subs = db.execute(select(Subscription, Plan).join(Plan, Plan.id == Subscription.plan_id).where(Subscription.tenant_id == tenant_id)
                      .order_by(Subscription.created_at.desc())).all()
    lics = db.execute(select(License).where(License.tenant_id == tenant_id).order_by(License.created_at.desc())).scalars().all()
    grants = db.execute(select(AdminGrant, AdminUser).join(AdminUser, AdminUser.id == AdminGrant.admin_user_id)
                        .where(AdminGrant.tenant_id == tenant_id).order_by(AdminGrant.created_at.desc())).all()
    notes = db.execute(select(AdminNote, AdminUser).join(AdminUser, AdminUser.id == AdminNote.admin_user_id)
                       .where(AdminNote.tenant_id == tenant_id).order_by(AdminNote.created_at.desc()).limit(100)).all()
    member_ids = [u.id for _m, u in mem]
    sessions = db.execute(select(UserSession, User).join(User, User.id == UserSession.user_id).where(UserSession.user_id.in_(member_ids))
                          .order_by(UserSession.created_at.desc()).limit(20)).all() if member_ids else []
    logs = db.execute(select(AuditLog).where(AuditLog.chain_key == str(tenant_id)).order_by(AuditLog.id.desc()).limit(60)).scalars().all()
    events = db.execute(select(SubscriptionEvent).where(SubscriptionEvent.tenant_id == tenant_id).order_by(SubscriptionEvent.id.desc()).limit(50)).scalars().all()
    plan_names = {p.id: p.name for p in db.execute(select(Plan)).scalars()}
    ent_rows = {}
    for lic in lics[:1]:
        ent_rows = subscriptions.read_entitlement_values(db, lic.id)

    iso = lambda d: d.isoformat() if d else None
    return {
        "tenant": {"id": str(tenant.id), "client_code": tenant.client_code, "name": tenant.name, "status": tenant.status,
                   "approval_status": tenant.approval_status, "setup_status": tenant.setup_status, "industry": tenant.industry,
                   "country": tenant.country, "suspended_reason": tenant.suspended_reason, "created_at": iso(tenant.created_at)},
        "owner": {"id": str(owner.id), "name": owner.full_name, "email": owner.email, "mobile": owner.mobile,
                  "email_verified": owner.email_verified_at is not None, "last_login_at": iso(owner.last_login_at),
                  "totp_enabled": owner.totp_enabled},
        "access": ent.to_dict(),
        "usage": licensing.usage(db, tenant_id),
        "entitlements": ent_rows,
        "legal_entities": [{"id": str(e.id), "legal_name": e.legal_name, "trade_name": e.trade_name, "constitution": e.constitution, "pan": e.pan} for e in legal],
        "companies": [{"id": str(c.id), "name": c.name, "city": c.city, "state_code": c.state_code, "status": c.status,
                       "gst_registered": c.gst_registered, "is_primary": c.is_primary, "base_currency": c.base_currency} for c in companies],
        "branches": [{"id": str(b.id), "company_id": str(b.company_id), "name": b.name, "code": b.code, "city": b.city, "status": b.status} for b in branches],
        "gst_registrations": [{"id": str(g.id), "gstin": g.gstin, "state_code": g.state_code, "type": g.registration_type,
                               "effective_from": iso(g.effective_from), "filing_frequency": g.filing_frequency, "status": g.status,
                               "is_default": g.is_default} for g in gsts],
        "users": [{"id": str(u.id), "name": u.full_name, "email": u.email, "role": m.system_role or "custom", "status": m.status,
                   "is_owner": m.is_owner, "last_login_at": iso(u.last_login_at)} for m, u in mem],
        "subscriptions": [{"id": str(s.id), "plan": p.name, "status": s.status, "source": s.source, "is_current": s.is_current,
                           "billing_interval": s.billing_interval, "payment_status": s.payment_status, "starts_at": iso(s.starts_at),
                           "expires_at": iso(s.expires_at), "ended_at": iso(s.ended_at), "note": s.note} for s, p in subs],
        "licenses": [{"id": str(l.id), "license_key": l.license_key, "type": l.type, "status": l.status, "plan": plan_names.get(l.plan_id),
                      "starts_at": iso(l.starts_at), "expires_at": iso(l.expires_at), "reason": l.reason} for l in lics],
        "grants": [{"id": str(g.id), "admin": a.full_name, "duration": g.duration_code, "lifetime": g.is_lifetime, "starts_at": iso(g.starts_at),
                    "expires_at": iso(g.expires_at), "reason": g.reason, "created_at": iso(g.created_at)} for g, a in grants],
        "events": [{"id": e.id, "type": e.event_type, "from": e.from_status, "to": e.to_status, "actor_type": e.actor_type,
                    "payload": e.payload, "at": iso(e.created_at)} for e in events],
        "notes": [{"id": str(n.id), "admin": a.full_name, "note": n.note, "created_at": iso(n.created_at)} for n, a in notes],
        "login_activity": [{"user": u.email, "at": iso(s.created_at), "ip": s.ip, "user_agent": s.user_agent, "revoked": s.revoked_at is not None} for s, u in sessions],
        "audit": [{"id": r.id, "at": iso(r.created_at), "actor": r.actor_label, "actor_type": r.actor_type, "action": r.action,
                   "entity_type": r.entity_type, "summary": r.summary} for r in logs],
    }


def suspend_client(db: Session, *, admin: AdminUser, tenant_id: uuid.UUID, reason: str, meta: RequestMeta) -> Tenant:
    reason = (reason or "").strip()
    if len(reason) < 5:
        raise ValidationFailed(fields={"reason": "Enter a reason (shown to the client)."})
    tenant = db.get(Tenant, tenant_id)
    if tenant is None:
        raise NotFound("Client not found.")
    if tenant.status == "suspended":
        raise Conflict("This account is already suspended.")
    if tenant.status in ("terminated", "closed"):
        raise Conflict("This account is closed.")
    tenant.status, tenant.suspended_reason = "suspended", reason
    owner = db.get(User, tenant.owner_user_id)
    queue_email(db, to=owner.email, template_key="account_suspended", tenant_id=tenant_id,
                variables={"name": owner.full_name, "company": tenant.name, "reason": reason})
    subscriptions.event(db, tenant_id, None, enums.EVT_STATUS_CHANGED, actor=_admin_actor(admin), from_status="active",
                        to_status="suspended", payload={"scope": "account", "reason": reason})
    audit.append(db, actor=_admin_actor(admin), action="client.suspended", tenant_id=tenant_id, entity_type="tenant",
                 entity_id=tenant_id, meta=meta, summary={"reason": reason})
    return tenant


def reactivate_client(db: Session, *, admin: AdminUser, tenant_id: uuid.UUID, reason: str, meta: RequestMeta) -> Tenant:
    tenant = db.get(Tenant, tenant_id)
    if tenant is None:
        raise NotFound("Client not found.")
    if tenant.status != "suspended":
        raise Conflict("Only a suspended account can be reactivated.")
    tenant.status, tenant.suspended_reason = "active", None
    owner = db.get(User, tenant.owner_user_id)
    queue_email(db, to=owner.email, template_key="account_reactivated", tenant_id=tenant_id,
                variables={"name": owner.full_name, "company": tenant.name, "link": settings.app_base_url + "/login"})
    subscriptions.event(db, tenant_id, None, enums.EVT_STATUS_CHANGED, actor=_admin_actor(admin), from_status="suspended",
                        to_status="active", payload={"scope": "account", "reason": reason})
    audit.append(db, actor=_admin_actor(admin), action="client.reactivated", tenant_id=tenant_id, entity_type="tenant",
                 entity_id=tenant_id, meta=meta, summary={"reason": reason})
    return tenant


def add_note(db: Session, *, admin: AdminUser, tenant_id: uuid.UUID, note: str, meta: RequestMeta) -> AdminNote:
    note = (note or "").strip()
    if not note:
        raise ValidationFailed(fields={"note": "Write a note."})
    if db.get(Tenant, tenant_id) is None:
        raise NotFound("Client not found.")
    n = AdminNote(tenant_id=tenant_id, admin_user_id=admin.id, note=note[:4000])
    db.add(n)
    db.flush()
    audit.append(db, actor=_admin_actor(admin), action="client.note_added", tenant_id=tenant_id, entity_type="note",
                 entity_id=n.id, meta=meta, summary={"length": len(note)})
    return n


def send_notification(db: Session, *, admin: AdminUser, tenant_id: uuid.UUID, subject: str, message: str, meta: RequestMeta) -> None:
    subject, message = (subject or "").strip(), (message or "").strip()
    if not subject or not message:
        raise ValidationFailed(fields={"message": "Enter a subject and a message."})
    tenant = db.get(Tenant, tenant_id)
    if tenant is None:
        raise NotFound("Client not found.")
    owner = db.get(User, tenant.owner_user_id)
    queue_email(db, to=owner.email, template_key="admin_message", tenant_id=tenant_id,
                variables={"subject": subject, "name": owner.full_name, "message": message})
    audit.append(db, actor=_admin_actor(admin), action="client.notified", tenant_id=tenant_id, entity_type="tenant",
                 entity_id=tenant_id, meta=meta, summary={"subject": subject})


def send_password_reset(db: Session, *, admin: AdminUser, tenant_id: uuid.UUID, meta: RequestMeta) -> None:
    """Secure reset workflow: the owner receives a single-use link. The admin never sees or sets the password."""
    tenant = db.get(Tenant, tenant_id)
    if tenant is None:
        raise NotFound("Client not found.")
    owner = db.get(User, tenant.owner_user_id)
    auth_svc._issue_reset(db, "user", owner.id, owner.email, owner.full_name, "password_reset", meta)
    audit.append(db, actor=_admin_actor(admin), action="client.password_reset_sent", tenant_id=tenant_id, entity_type="user",
                 entity_id=owner.id, meta=meta, summary={"to": owner.email})


# ----------------------------------------------------------------------------------------------- admin staff
def create_admin_with_invite(db: Session, *, creator: AdminUser, email: str, full_name: str, role: str, meta: RequestMeta) -> AdminUser:
    if role not in perms.ADMIN_ROLES:
        raise ValidationFailed(fields={"role": "Choose a valid role."})
    from app.core.security import new_token

    admin = auth_svc.create_admin_user(db, email=email, full_name=full_name, password=new_token(24) + "aA1!", role=role, created_by=creator.id)
    auth_svc._issue_reset(db, "admin", admin.id, admin.email, admin.full_name, "admin_invite", meta)
    audit.append(db, actor=_admin_actor(creator), action="admin.user_created", entity_type="admin_user", entity_id=admin.id, meta=meta,
                 summary={"email": admin.email, "role": role})
    return admin


def update_admin(db: Session, *, actor: AdminUser, target_id: uuid.UUID, role: str | None, status: str | None, meta: RequestMeta) -> AdminUser:
    target = db.get(AdminUser, target_id)
    if target is None:
        raise NotFound("Admin user not found.")
    if target.id == actor.id:
        raise Conflict("You cannot change your own role or status.")
    before = {"role": target.role, "status": target.status}
    if role is not None:
        if role not in perms.ADMIN_ROLES:
            raise ValidationFailed(fields={"role": "Choose a valid role."})
        target.role = role
    if status is not None:
        if status not in ("active", "disabled"):
            raise ValidationFailed(fields={"status": "Use active or disabled."})
        target.status = status
    supers = db.execute(select(func.count()).select_from(AdminUser).where(AdminUser.role == "super_admin", AdminUser.status == "active")).scalar_one()
    if supers == 0:
        raise Conflict("There must always be at least one active Super Admin.")
    db.flush()
    audit.append(db, actor=_admin_actor(actor), action="admin.user_updated", entity_type="admin_user", entity_id=target.id, meta=meta,
                 summary={"before": before, "after": {"role": target.role, "status": target.status}})
    return target

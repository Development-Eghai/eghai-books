"""Subscription and licence lifecycle.

Every change here (a) happens in one DB transaction, (b) writes a `subscription_events` row, and (c) writes a
hash-chained audit record. Subscriptions are never deleted: a change closes the current row (`is_current = false`)
and inserts a new one, so full history is always retained.
"""
from __future__ import annotations

import secrets
import uuid
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from dateutil.relativedelta import relativedelta
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings as app_settings
from app.core.errors import Conflict, NotFound, PermissionDenied, ValidationFailed
from app.domain import enums, features
from app.domain.permissions import admin_has
from app.models.identity import AdminUser, User
from app.models.subscriptions import (
    AdminGrant, License, LicenseEntitlement, Plan, PlanFeature, Subscription, SubscriptionEvent,
)
from app.models.tenancy import Tenant
from app.services import audit
from app.services import settings as sysconf
from app.services.common import Actor, RequestMeta, utcnow
from app.services.email import queue_email

IST = ZoneInfo("Asia/Kolkata")
_KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O/1/I: avoids transcription errors
CUSTOM_PLAN_CODE = "custom"


# ----------------------------------------------------------------------------------------------- helpers
def day_start(d: date) -> datetime:
    """Midnight at the start of `d` in India Standard Time, as an aware UTC datetime."""
    return datetime.combine(d, time.min, tzinfo=IST).astimezone(timezone.utc)


def compute_expiry(
    duration: str, starts_at: datetime, *, custom_days: int | None = None, expires_on: date | None = None
) -> datetime | None:
    """Expiry instant for a grant duration. `None` means lifetime: it never expires automatically."""
    if duration == "lifetime":
        return None
    if duration in ("d7", "d30", "d90"):
        return starts_at + timedelta(days=int(duration[1:]))
    if duration == "m6":
        return starts_at + relativedelta(months=6)
    if duration == "y1":
        return starts_at + relativedelta(years=1)
    if duration == "custom":
        if expires_on is not None:
            return day_start(expires_on + timedelta(days=1))  # inclusive of the whole last day
        if custom_days:
            return starts_at + timedelta(days=custom_days)
        raise ValidationFailed(fields={"custom_days": "Enter the number of days or an expiry date."})
    raise ValidationFailed(fields={"duration": "Unknown duration."})


def validity_text(expires_at: datetime | None, lic_type: str) -> str:
    if expires_at is None:
        return "lifetime access"
    return "valid until " + expires_at.astimezone(IST).strftime("%d %b %Y")


def new_license_key(db: Session) -> str:
    for _ in range(10):
        body = "".join(secrets.choice(_KEY_ALPHABET) for _ in range(16))
        key = "EGB-" + "-".join(body[i:i + 4] for i in range(0, 16, 4))
        if db.execute(select(License.id).where(License.license_key == key)).first() is None:
            return key
    raise RuntimeError("could not allocate a unique licence key")


def plan_entitlements(db: Session, plan: Plan) -> dict[str, bool | int | None]:
    """Entitlement map for a plan: feature flags -> bool, limits -> int (None = unlimited)."""
    out: dict[str, bool | int | None] = {k: (k in features.BASELINE_FEATURES) for k in features.FEATURE_KEYS}
    for pf in db.execute(select(PlanFeature).where(PlanFeature.plan_id == plan.id)).scalars():
        if pf.feature_key in features.FEATURE_KEYS:
            out[pf.feature_key] = bool(pf.enabled) or pf.feature_key in features.BASELINE_FEATURES
    out["limit.users"] = plan.max_users
    out["limit.companies"] = plan.max_companies
    out["limit.branches"] = plan.max_branches
    out["limit.storage_mb"] = plan.storage_mb
    return out


def validate_overrides(overrides: dict | None) -> dict[str, bool | int | None]:
    clean: dict[str, bool | int | None] = {}
    for key, val in (overrides or {}).items():
        if not features.is_valid_key(key):
            raise ValidationFailed(fields={"custom_entitlements": f"Unknown entitlement '{key}'."})
        if features.is_limit(key):
            if val in (None, "unlimited"):
                if key in features.BONUS_KEYS:
                    raise ValidationFailed(fields={"custom_entitlements": f"'{key}' must be a number."})
                clean[key] = None
            elif isinstance(val, bool) or not isinstance(val, int) or val < 0:
                raise ValidationFailed(fields={"custom_entitlements": f"'{key}' must be a whole number >= 0."})
            else:
                clean[key] = val
        else:
            if not isinstance(val, bool):
                raise ValidationFailed(fields={"custom_entitlements": f"'{key}' must be true or false."})
            clean[key] = val
    return clean


def _write_entitlements(db: Session, lic: License, values: dict[str, bool | int | None]) -> None:
    for key, val in values.items():
        if features.is_limit(key):
            row = LicenseEntitlement(
                license_id=lic.id, tenant_id=lic.tenant_id, key=key,
                value_int=val if isinstance(val, int) and not isinstance(val, bool) else None,
                unlimited=val is None and key in features.LIMIT_KEYS,
            )
            if row.value_int is None and not row.unlimited:
                continue
        else:
            row = LicenseEntitlement(license_id=lic.id, tenant_id=lic.tenant_id, key=key, value_bool=bool(val))
        db.add(row)


def read_entitlement_values(db: Session, license_id: uuid.UUID) -> dict[str, bool | int | None]:
    out: dict[str, bool | int | None] = {}
    for r in db.execute(select(LicenseEntitlement).where(LicenseEntitlement.license_id == license_id)).scalars():
        out[r.key] = r.value_bool if r.value_bool is not None else (None if r.unlimited else r.value_int)
    return out


def get_custom_plan(db: Session) -> Plan:
    """System plan used as the base for fully custom entitlements. Created on first use; never public."""
    plan = db.execute(select(Plan).where(Plan.code == CUSTOM_PLAN_CODE)).scalar_one_or_none()
    if plan is None:
        plan = Plan(
            code=CUSTOM_PLAN_CODE, name="Custom", description="Custom entitlements granted by eGhai.", kind="enterprise",
            status="inactive", display_order=9999, max_users=1, max_companies=1, max_branches=1, storage_mb=1024,
            gst_treatment="exempt", gst_rate_percent=0,
        )
        db.add(plan)
        db.flush()
    return plan


def event(
    db: Session, tenant_id: uuid.UUID, sub: Subscription | None, event_type: str, *, actor: Actor,
    from_status: str | None = None, to_status: str | None = None, payload: dict | None = None,
) -> None:
    db.add(SubscriptionEvent(
        tenant_id=tenant_id, subscription_id=sub.id if sub else None, event_type=event_type,
        from_status=from_status, to_status=to_status, actor_type=actor.type, actor_id=actor.id,
        payload=audit._canonical(payload or {}),
    ))


def _owner(db: Session, tenant: Tenant) -> User | None:
    return db.get(User, tenant.owner_user_id)


# ----------------------------------------------------------------------------------------------- core primitive
def issue(
    db: Session,
    *,
    tenant: Tenant,
    plan: Plan,
    status: str,
    source: str,
    license_type: str,
    starts_at: datetime,
    expires_at: datetime | None,
    actor: Actor,
    billing_interval: str = "none",
    is_trial: bool = False,
    grace_days: int = 0,
    overrides: dict | None = None,
    reason: str | None = None,
    note: str | None = None,
    approval_status: str = "approved",
    payment_status: str = "none",
    admin_id: uuid.UUID | None = None,
    carry_bonuses_from: License | None = None,
) -> tuple[Subscription, License]:
    """Close the current subscription/licence (if any) and create a new pair. History is retained."""
    now = utcnow()
    previous = db.execute(
        select(Subscription).where(
            Subscription.tenant_id == tenant.id, Subscription.product_code == enums.PRODUCT_CODE,
            Subscription.is_current.is_(True),
        )
    ).scalar_one_or_none()
    if previous is not None:
        previous.is_current = False
        previous.ended_at = now
        previous.ended_reason = "superseded"
        for old in db.execute(
            select(License).where(License.subscription_id == previous.id, License.status.in_(("active", "suspended")))
        ).scalars():
            old.status = "superseded"
        db.flush()

    sub = Subscription(
        tenant_id=tenant.id, plan_id=plan.id, status=status, is_current=True, is_trial=is_trial,
        billing_interval=billing_interval, source=source, approval_status=approval_status, payment_status=payment_status,
        starts_at=starts_at, expires_at=expires_at, trial_ends_at=expires_at if is_trial else None,
        renewal_at=expires_at if (expires_at and license_type == "paid") else None,
        grace_days=grace_days, note=note, created_by_type=actor.type, created_by_id=actor.id,
    )
    db.add(sub)
    db.flush()

    lic = License(
        license_key=new_license_key(db), tenant_id=tenant.id, subscription_id=sub.id, plan_id=plan.id,
        type=license_type, status="active", starts_at=starts_at, expires_at=expires_at,
        issued_by_admin_id=admin_id, reason=reason,
    )
    db.add(lic)
    db.flush()

    values = plan_entitlements(db, plan)
    if carry_bonuses_from is not None:  # bonus users/storage survive plan changes
        for k, v in read_entitlement_values(db, carry_bonuses_from.id).items():
            if k in features.BONUS_KEYS:
                values[k] = v
    values.update(validate_overrides(overrides))
    _write_entitlements(db, lic, values)
    db.flush()

    event(db, tenant.id, sub, enums.EVT_CREATED, actor=actor, from_status=previous.status if previous else None,
          to_status=status, payload={"plan": plan.code, "license_type": license_type, "license_key": lic.license_key,
                                     "expires_at": expires_at.isoformat() if expires_at else None, "source": source})
    return sub, lic


# ----------------------------------------------------------------------------------------------- self-serve
def start_trial(
    db: Session, *, tenant: Tenant, plan: Plan, actor: Actor, billing_interval: str = "none",
    note: str | None = None, meta: RequestMeta | None = None,
) -> tuple[Subscription, License]:
    days = plan.trial_days if plan.trial_days is not None else int(sysconf.get(db, "default_trial_days"))
    needs_approval = bool(sysconf.get(db, "require_account_approval"))
    starts = utcnow()
    if needs_approval:
        tenant.approval_status = "pending"
    sub, lic = issue(
        db, tenant=tenant, plan=plan, status="pending_approval" if needs_approval else "trial", source="self_serve",
        license_type="trial", starts_at=starts, expires_at=starts + timedelta(days=days), actor=actor, is_trial=True,
        grace_days=0, note=note, approval_status="pending" if needs_approval else "approved",
        billing_interval=billing_interval,
    )
    audit.append(db, actor=actor, action="subscription.trial_started", tenant_id=tenant.id, entity_type="subscription",
                 entity_id=sub.id, summary={"plan": plan.code, "trial_days": days, "needs_approval": needs_approval}, meta=meta)
    return sub, lic


def start_free_plan(db: Session, *, tenant: Tenant, plan: Plan, actor: Actor, meta: RequestMeta | None = None):
    starts = utcnow()
    sub, lic = issue(db, tenant=tenant, plan=plan, status="active", source="self_serve", license_type="free",
                     starts_at=starts, expires_at=None, actor=actor, grace_days=0)
    audit.append(db, actor=actor, action="subscription.free_plan_started", tenant_id=tenant.id,
                 entity_type="subscription", entity_id=sub.id, summary={"plan": plan.code}, meta=meta)
    return sub, lic


# ----------------------------------------------------------------------------------------------- admin operations
def _tenant_or_404(db: Session, tenant_id: uuid.UUID) -> Tenant:
    tenant = db.get(Tenant, tenant_id)
    if tenant is None:
        raise NotFound("Client not found.")
    return tenant


def _admin_actor(admin: AdminUser) -> Actor:
    return Actor("admin", admin.id, admin.email)


def _require_reason(reason: str | None, minimum: int = 10) -> str:
    r = (reason or "").strip()
    if len(r) < minimum:
        raise ValidationFailed(fields={"reason": f"Enter an internal reason (at least {minimum} characters)."})
    return r


def grant_free_access(
    db: Session,
    *,
    admin: AdminUser,
    tenant_id: uuid.UUID,
    plan_id: uuid.UUID | None,
    duration: str,
    reason: str,
    starts_on: date | None = None,
    custom_days: int | None = None,
    expires_on: date | None = None,
    custom_entitlements: dict | None = None,
    meta: RequestMeta | None = None,
) -> tuple[Subscription, License, AdminGrant]:
    """Admin-approved access without payment. Lifetime grants never expire automatically."""
    if duration not in enums.GRANT_DURATIONS:
        raise ValidationFailed(fields={"duration": "Choose a valid duration."})
    if duration == "lifetime" and not admin_has(admin.role, "subscriptions.grant_lifetime"):
        raise PermissionDenied("Only a Super Admin can grant lifetime access.")
    reason = _require_reason(reason)
    tenant = _tenant_or_404(db, tenant_id)
    if tenant.status in ("terminated", "closed"):
        raise Conflict("This account is closed; free access cannot be granted.")

    if plan_id is not None:
        plan = db.get(Plan, plan_id)
        if plan is None or plan.product_code != enums.PRODUCT_CODE:
            raise NotFound("Plan not found.")
    else:
        if not custom_entitlements:
            raise ValidationFailed(fields={"plan_id": "Choose a plan, or provide custom entitlements."})
        plan = get_custom_plan(db)

    now = utcnow()
    starts_at = day_start(starts_on) if starts_on and day_start(starts_on) > now else now
    if starts_on and starts_on > (now + timedelta(days=365)).date():
        raise ValidationFailed(fields={"starts_on": "Start date is too far in the future."})
    if starts_on and day_start(starts_on + timedelta(days=1)) <= now:
        raise ValidationFailed(fields={"starts_on": "Start date cannot be in the past."})
    if starts_at > now:
        # A grant replaces the current subscription at once (history is kept, not deleted). With a future start the
        # client would be locked out until that date, so only allow it when they have no usable access right now.
        from app.services import licensing  # local import: licensing does not depend on this module

        current = licensing.evaluate(db, tenant.id, now)
        if current.access == licensing.FULL:
            raise ValidationFailed(fields={"starts_on": (
                "This client has working access now, and a grant with a later start date would lock them out until then. "
                "Leave the start date empty to grant access from today.")})
    expires_at = compute_expiry(duration, starts_at, custom_days=custom_days, expires_on=expires_on)
    if expires_at is not None and expires_at <= starts_at:
        raise ValidationFailed(fields={"expires_on": "Expiry must be after the start date."})

    is_lifetime = expires_at is None
    prev_license = db.execute(
        select(License).where(License.tenant_id == tenant.id, License.status.in_(("active", "suspended")))
    ).scalars().first()
    actor = _admin_actor(admin)
    sub, lic = issue(
        db, tenant=tenant, plan=plan, status="free_approved", source="admin_grant",
        license_type="lifetime" if is_lifetime else ("custom" if plan_id is None else "free"),
        starts_at=starts_at, expires_at=expires_at, actor=actor, overrides=custom_entitlements,
        reason=reason, admin_id=admin.id, grace_days=0, approval_status="approved", payment_status="waived",
        note=f"Free access granted by eGhai: {reason}", carry_bonuses_from=prev_license,
    )
    # an admin grant also approves a tenant that was waiting for approval
    if tenant.approval_status == "pending":
        tenant.approval_status = "approved"
    grant = AdminGrant(
        tenant_id=tenant.id, admin_user_id=admin.id, plan_id=plan.id, duration_code=duration, custom_days=custom_days,
        starts_at=starts_at, expires_at=expires_at, is_lifetime=is_lifetime, reason=reason,
        entitlement_overrides=audit._canonical(custom_entitlements or {}), subscription_id=sub.id, license_id=lic.id,
    )
    db.add(grant)
    db.flush()
    event(db, tenant.id, sub, enums.EVT_GRANTED, actor=actor, to_status="free_approved",
          payload={"grant_id": grant.id, "duration": duration, "lifetime": is_lifetime, "reason": reason})
    audit.append(db, actor=actor, action="subscription.free_access_granted", tenant_id=tenant.id,
                 entity_type="subscription", entity_id=sub.id, meta=meta,
                 summary={"grant_id": grant.id, "plan": plan.code, "duration": duration, "lifetime": is_lifetime,
                          "starts_at": starts_at.isoformat(), "expires_at": expires_at.isoformat() if expires_at else None,
                          "reason": reason, "license_key": lic.license_key, "custom_entitlements": custom_entitlements or {}})
    owner = _owner(db, tenant)
    if owner:
        queue_email(db, to=owner.email, template_key="access_granted", tenant_id=tenant.id, variables={
            "name": owner.full_name, "company": tenant.name, "plan": plan.name, "validity": validity_text(expires_at, lic.type),
            "link": app_settings.app_base_url + "/login",
        })
    return sub, lic, grant


def _current_pair(db: Session, tenant_id: uuid.UUID) -> tuple[Subscription, License]:
    sub = db.execute(
        select(Subscription).where(Subscription.tenant_id == tenant_id, Subscription.is_current.is_(True))
    ).scalar_one_or_none()
    if sub is None:
        raise NotFound("This client has no current subscription.")
    lic = db.execute(
        select(License).where(License.subscription_id == sub.id).order_by(License.created_at.desc()).limit(1)
    ).scalar_one_or_none()
    if lic is None:
        raise NotFound("This client has no licence.")
    return sub, lic


def _restored_status(sub: Subscription, lic: License) -> str:
    if lic.type == "trial":
        return "trial"
    if lic.type in ("free", "lifetime", "custom") and sub.source == "admin_grant":
        return "free_approved"
    return "active"


def extend(
    db: Session, *, admin: AdminUser, tenant_id: uuid.UUID, reason: str, days: int | None = None,
    until: date | None = None, meta: RequestMeta | None = None,
) -> tuple[Subscription, License]:
    reason = _require_reason(reason)
    tenant = _tenant_or_404(db, tenant_id)
    sub, lic = _current_pair(db, tenant_id)
    if tenant.status in ("terminated", "closed") or sub.status == "terminated" or lic.status == "revoked":
        raise Conflict("This subscription was terminated and cannot be extended. Grant new access instead.")
    if lic.expires_at is None:
        raise Conflict("This licence is lifetime and never expires, so there is nothing to extend.")
    now = utcnow()
    if until is not None:
        new_expiry = day_start(until + timedelta(days=1))
    elif days:
        base = lic.expires_at if lic.expires_at > now else now  # extending an expired licence counts from today
        new_expiry = base + timedelta(days=days)
    else:
        raise ValidationFailed(fields={"days": "Enter the number of days or a new expiry date."})
    if new_expiry <= lic.expires_at and until is not None:
        raise ValidationFailed(fields={"until": "The new expiry must be later than the current expiry."})
    old_expiry, old_status = lic.expires_at, sub.status
    lic.expires_at = new_expiry
    sub.expires_at = new_expiry
    if sub.is_trial:
        sub.trial_ends_at = new_expiry
    if lic.status == "expired":
        lic.status = "active"
    if sub.status in ("expired", "grace_period"):
        sub.status = _restored_status(sub, lic)
    actor = _admin_actor(admin)
    event(db, tenant_id, sub, enums.EVT_EXTENDED, actor=actor, from_status=old_status, to_status=sub.status,
          payload={"old_expiry": old_expiry.isoformat(), "new_expiry": new_expiry.isoformat(), "reason": reason})
    audit.append(db, actor=actor, action="subscription.extended", tenant_id=tenant_id, entity_type="subscription",
                 entity_id=sub.id, meta=meta,
                 summary={"old_expiry": old_expiry.isoformat(), "new_expiry": new_expiry.isoformat(), "reason": reason})
    return sub, lic


def change_plan(
    db: Session, *, admin: AdminUser, tenant_id: uuid.UUID, plan_id: uuid.UUID, reason: str,
    meta: RequestMeta | None = None,
) -> tuple[Subscription, License]:
    reason = _require_reason(reason)
    tenant = _tenant_or_404(db, tenant_id)
    plan = db.get(Plan, plan_id)
    if plan is None:
        raise NotFound("Plan not found.")
    old_sub, old_lic = _current_pair(db, tenant_id)
    if old_sub.plan_id == plan.id:
        raise Conflict("The client is already on this plan.")
    if old_sub.status not in ("trial", "active", "free_approved", "grace_period", "expired"):
        # a plan change must never silently reactivate a suspended / terminated / unapproved account
        raise Conflict(f"The subscription is '{old_sub.status}'. Resolve that status before changing the plan.")
    old_plan = db.get(Plan, old_sub.plan_id)
    actor = _admin_actor(admin)
    sub, lic = issue(
        db, tenant=tenant, plan=plan, status=_restored_status(old_sub, old_lic),
        source="admin_manual", license_type=old_lic.type, starts_at=old_sub.starts_at, expires_at=old_sub.expires_at,
        actor=actor, billing_interval=old_sub.billing_interval, is_trial=old_sub.is_trial, grace_days=old_sub.grace_days,
        reason=reason, admin_id=admin.id, payment_status=old_sub.payment_status, note=f"Plan changed by eGhai: {reason}",
        carry_bonuses_from=old_lic,
    )
    event(db, tenant_id, sub, enums.EVT_PLAN_CHANGED, actor=actor, from_status=old_sub.status, to_status=sub.status,
          payload={"from_plan": old_plan.code if old_plan else None, "to_plan": plan.code, "reason": reason})
    audit.append(db, actor=actor, action="subscription.plan_changed", tenant_id=tenant_id, entity_type="subscription",
                 entity_id=sub.id, meta=meta,
                 summary={"from_plan": old_plan.code if old_plan else None, "to_plan": plan.code, "reason": reason})
    return sub, lic


def modify_entitlements(
    db: Session, *, admin: AdminUser, tenant_id: uuid.UUID, changes: dict, reason: str, meta: RequestMeta | None = None,
) -> License:
    """Change limits / features / bonus users+storage on the live licence. Before/after is audited."""
    reason = _require_reason(reason)
    clean = validate_overrides(changes)
    if not clean:
        raise ValidationFailed(fields={"changes": "Nothing to change."})
    _sub, lic = _current_pair(db, tenant_id)
    before = read_entitlement_values(db, lic.id)
    for key, val in clean.items():
        if key in features.BASELINE_FEATURES and val is False:
            raise ValidationFailed(fields={"changes": f"'{key}' is part of every licence and cannot be disabled."})
        existing = db.get(LicenseEntitlement, (lic.id, key))
        if existing is not None:
            db.delete(existing)
    db.flush()
    _write_entitlements(db, lic, clean)
    db.flush()
    after = read_entitlement_values(db, lic.id)
    actor = _admin_actor(admin)
    changed = {k: {"from": before.get(k), "to": after.get(k)} for k in clean}
    event(db, tenant_id, _sub, enums.EVT_LIMITS_CHANGED, actor=actor, payload={"changes": changed, "reason": reason})
    audit.append(db, actor=actor, action="license.entitlements_changed", tenant_id=tenant_id, entity_type="license",
                 entity_id=lic.id, meta=meta, summary={"changes": changed, "reason": reason})
    return lic


def set_status(
    db: Session, *, admin: AdminUser, tenant_id: uuid.UUID, action: str, reason: str, meta: RequestMeta | None = None,
) -> tuple[Subscription, License]:
    """suspend | reactivate | cancel | terminate on the CURRENT subscription (history is kept)."""
    if action not in ("suspend", "reactivate", "cancel", "terminate"):
        raise ValidationFailed(fields={"action": "Unknown action."})
    reason = _require_reason(reason, 5)
    _tenant_or_404(db, tenant_id)
    sub, lic = _current_pair(db, tenant_id)
    old = sub.status
    now = utcnow()
    if action == "suspend":
        if old in ("suspended", "terminated"):
            raise Conflict("The subscription is already suspended or terminated.")
        sub.status, lic.status = "suspended", "suspended"
    elif action == "reactivate":
        if old != "suspended":
            raise Conflict("Only a suspended subscription can be reactivated.")
        sub.status, lic.status = _restored_status(sub, lic), "active"
    elif action == "cancel":
        if old in ("cancelled", "terminated"):
            raise Conflict("The subscription is already cancelled or terminated.")
        sub.status, sub.cancelled_at, sub.auto_renew = "cancelled", now, False
    else:  # terminate
        if old == "terminated":
            raise Conflict("The subscription is already terminated.")
        sub.status, sub.ended_at, sub.ended_reason, lic.status = "terminated", now, "terminated", "revoked"
    actor = _admin_actor(admin)
    event(db, tenant_id, sub, enums.EVT_STATUS_CHANGED, actor=actor, from_status=old, to_status=sub.status,
          payload={"action": action, "reason": reason})
    audit.append(db, actor=actor, action=f"subscription.{action}", tenant_id=tenant_id, entity_type="subscription",
                 entity_id=sub.id, meta=meta, summary={"from": old, "to": sub.status, "reason": reason})
    return sub, lic


def approve_pending(
    db: Session, *, admin: AdminUser, tenant_id: uuid.UUID, approve: bool, reason: str | None, meta: RequestMeta | None = None,
) -> Tenant:
    """Approve or reject a registration that is waiting for manual approval. A trial starts counting on approval."""
    tenant = _tenant_or_404(db, tenant_id)
    if tenant.approval_status != "pending":
        raise Conflict("This account is not waiting for approval.")
    actor = _admin_actor(admin)
    owner = _owner(db, tenant)
    sub = db.execute(
        select(Subscription).where(Subscription.tenant_id == tenant_id, Subscription.is_current.is_(True))
    ).scalar_one_or_none()
    if approve:
        tenant.approval_status = "approved"
        if sub is not None and sub.status == "pending_approval":
            lic = db.execute(select(License).where(License.subscription_id == sub.id).order_by(License.created_at.desc()).limit(1)).scalar_one()
            now = utcnow()
            span = (sub.expires_at - sub.starts_at) if sub.expires_at else None
            sub.status, sub.approval_status = ("trial" if sub.is_trial else "active"), "approved"
            sub.starts_at = lic.starts_at = now
            if span is not None:
                sub.expires_at = lic.expires_at = now + span
                if sub.is_trial:
                    sub.trial_ends_at = sub.expires_at
        if owner:
            queue_email(db, to=owner.email, template_key="account_approved", tenant_id=tenant.id,
                        variables={"name": owner.full_name, "company": tenant.name, "link": app_settings.app_base_url + "/login"})
    else:
        reason = _require_reason(reason, 5)
        tenant.approval_status = "rejected"
        if sub is not None:
            sub.approval_status, sub.status = "rejected", "cancelled"
        if owner:
            queue_email(db, to=owner.email, template_key="account_rejected", tenant_id=tenant.id,
                        variables={"name": owner.full_name, "company": tenant.name, "reason": reason})
    event(db, tenant_id, sub, enums.EVT_STATUS_CHANGED, actor=actor, payload={"approval": "approved" if approve else "rejected", "reason": reason})
    audit.append(db, actor=actor, action="client.approved" if approve else "client.rejected", tenant_id=tenant_id,
                 entity_type="tenant", entity_id=tenant_id, meta=meta, summary={"reason": reason})
    return tenant


def issue_manual_license(
    db: Session, *, admin: AdminUser, tenant_id: uuid.UUID, license_type: str, plan_id: uuid.UUID, duration: str,
    reason: str, reference: str | None = None, custom_days: int | None = None, expires_on: date | None = None,
    billing_interval: str = "none", custom_entitlements: dict | None = None, meta: RequestMeta | None = None,
) -> tuple[Subscription, License]:
    """Manual issuance of trial / paid / custom / enterprise licences from the admin console.

    `free` and `lifetime` go through grant_free_access (same rules). A `paid` licence requires a payment reference:
    until Phase 2 adds first-class offline-payment records this is an attested, audited note - it does NOT mark the
    payment as verified by a gateway.
    """
    if license_type not in ("trial", "paid", "custom", "enterprise"):
        raise ValidationFailed(fields={"type": "Use 'free access' for free/lifetime licences."})
    if license_type == "paid" and not (reference or "").strip():
        raise ValidationFailed(fields={"reference": "Enter the payment reference (e.g. bank transfer / cheque number)."})
    if duration == "lifetime":
        raise ValidationFailed(fields={"duration": "Use 'Grant free access' for lifetime licences."})
    reason = _require_reason(reason)
    tenant = _tenant_or_404(db, tenant_id)
    plan = db.get(Plan, plan_id)
    if plan is None:
        raise NotFound("Plan not found.")
    now = utcnow()
    expires_at = compute_expiry(duration, now, custom_days=custom_days, expires_on=expires_on)
    prev = db.execute(select(License).where(License.tenant_id == tenant.id, License.status.in_(("active", "suspended")))).scalars().first()
    actor = _admin_actor(admin)
    status = {"trial": "trial", "paid": "active", "custom": "active", "enterprise": "active"}[license_type]
    sub, lic = issue(
        db, tenant=tenant, plan=plan, status=status, source="admin_manual", license_type=license_type, starts_at=now,
        expires_at=expires_at, actor=actor, is_trial=license_type == "trial", billing_interval=billing_interval,
        grace_days=int(sysconf.get(db, "default_grace_days")) if license_type in ("paid", "enterprise") else 0,
        overrides=custom_entitlements, reason=reason, admin_id=admin.id, carry_bonuses_from=prev,
        note=(f"Manually issued by eGhai. Reference: {reference}. {reason}" if reference else f"Manually issued by eGhai. {reason}"),
        payment_status="paid" if license_type == "paid" else "none",
    )
    audit.append(db, actor=actor, action="license.issued_manually", tenant_id=tenant_id, entity_type="license",
                 entity_id=lic.id, meta=meta,
                 summary={"type": license_type, "plan": plan.code, "expires_at": expires_at.isoformat() if expires_at else None,
                          "reference": reference, "reason": reason, "license_key": lic.license_key})
    return sub, lic

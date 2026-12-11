"""Plans, subscriptions, licences, entitlements and admin grants."""
from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger, Boolean, CheckConstraint, Date, DateTime, ForeignKey, ForeignKeyConstraint, Index, Integer, Numeric,
    String, Text, UniqueConstraint, text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.domain import enums
from app.models.base import Base, in_list, ts_created, ts_updated, uuid_pk


class Plan(Base):
    """Catalogue entry. Everything here is admin-editable; nothing about pricing is hard-coded."""

    __tablename__ = "plans"
    __table_args__ = (
        CheckConstraint(in_list("kind", enums.PLAN_KINDS), name="kind"),
        CheckConstraint(in_list("status", enums.PLAN_STATUSES), name="status"),
        CheckConstraint(in_list("gst_treatment", enums.GST_TREATMENTS), name="gst_treatment"),
        CheckConstraint("monthly_price IS NULL OR monthly_price >= 0", name="monthly_price_nonneg"),
        CheckConstraint("annual_price IS NULL OR annual_price >= 0", name="annual_price_nonneg"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    code: Mapped[str] = mapped_column(String(40), nullable=False, unique=True)
    product_code: Mapped[str] = mapped_column(String(32), nullable=False, server_default=enums.PRODUCT_CODE)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    tagline: Mapped[str | None] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(String(16), nullable=False, server_default="paid")
    monthly_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))  # NULL = not sold monthly / contact sales
    annual_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    currency: Mapped[str] = mapped_column(String(3), nullable=False, server_default="INR")
    trial_days: Mapped[int | None] = mapped_column(Integer)
    gst_treatment: Mapped[str] = mapped_column(String(12), nullable=False, server_default="exclusive")
    gst_rate_percent: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, server_default="18")
    # Limits. NULL = unlimited.
    max_users: Mapped[int | None] = mapped_column(Integer)
    max_companies: Mapped[int | None] = mapped_column(Integer)
    max_branches: Mapped[int | None] = mapped_column(Integer)
    storage_mb: Mapped[int | None] = mapped_column(Integer)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, server_default="100")
    status: Mapped[str] = mapped_column(String(12), nullable=False, server_default="draft")
    is_featured: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    created_at: Mapped[datetime] = ts_created()
    updated_at: Mapped[datetime] = ts_updated()


class PlanFeature(Base):
    __tablename__ = "plan_features"
    plan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("plans.id", ondelete="CASCADE"), primary_key=True)
    feature_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))


class Subscription(Base):
    __tablename__ = "subscriptions"
    __table_args__ = (
        UniqueConstraint("tenant_id", "id"),
        CheckConstraint(in_list("status", enums.SUBSCRIPTION_STATUSES), name="status"),
        CheckConstraint(in_list("billing_interval", enums.BILLING_INTERVALS), name="billing_interval"),
        CheckConstraint(in_list("source", enums.SUBSCRIPTION_SOURCES), name="source"),
        CheckConstraint(in_list("approval_status", enums.APPROVAL_STATUSES), name="approval_status"),
        CheckConstraint(in_list("payment_status", enums.PAYMENT_STATUSES), name="payment_status"),
        CheckConstraint("expires_at IS NULL OR expires_at > starts_at", name="dates_ordered"),
        # exactly one current subscription per tenant and product
        Index(
            "uq_subscriptions_one_current", "tenant_id", "product_code", unique=True,
            postgresql_where=text("is_current"),
        ),
        Index("ix_subscriptions_status_expires", "status", "expires_at"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    product_code: Mapped[str] = mapped_column(String(32), nullable=False, server_default=enums.PRODUCT_CODE)
    plan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("plans.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False)
    is_current: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    is_trial: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    billing_interval: Mapped[str] = mapped_column(String(12), nullable=False, server_default="none")
    source: Mapped[str] = mapped_column(String(24), nullable=False)
    approval_status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="approved")
    payment_status: Mapped[str] = mapped_column(String(12), nullable=False, server_default="none")
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # NULL = lifetime / no expiry
    trial_ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    renewal_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    grace_days: Mapped[int] = mapped_column(Integer, nullable=False, server_default="7")
    auto_renew: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_reason: Mapped[str | None] = mapped_column(String(60))
    note: Mapped[str | None] = mapped_column(Text)
    created_by_type: Mapped[str] = mapped_column(String(12), nullable=False, server_default="system")
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    created_at: Mapped[datetime] = ts_created()
    updated_at: Mapped[datetime] = ts_updated()


class License(Base):
    __tablename__ = "licenses"
    __table_args__ = (
        UniqueConstraint("tenant_id", "id"),
        ForeignKeyConstraint(["tenant_id", "subscription_id"], ["subscriptions.tenant_id", "subscriptions.id"]),
        CheckConstraint(in_list("type", enums.LICENSE_TYPES), name="type"),
        CheckConstraint(in_list("status", enums.LICENSE_STATUSES), name="status"),
        CheckConstraint("expires_at IS NULL OR expires_at > starts_at", name="dates_ordered"),
        CheckConstraint("type <> 'lifetime' OR expires_at IS NULL", name="lifetime_has_no_expiry"),
        Index(
            "uq_licenses_one_live", "tenant_id", "product_code", unique=True,
            postgresql_where=text("status IN ('active','suspended')"),
        ),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    license_key: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    subscription_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    plan_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("plans.id"))
    product_code: Mapped[str] = mapped_column(String(32), nullable=False, server_default=enums.PRODUCT_CODE)
    type: Mapped[str] = mapped_column(String(16), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="active")
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # NULL = never expires
    issued_by_admin_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("admin_users.id"))
    reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = ts_created()
    updated_at: Mapped[datetime] = ts_updated()


class LicenseEntitlement(Base):
    """One feature flag or numeric limit of a licence. Exactly one of value_bool / value_int / unlimited is set."""

    __tablename__ = "license_entitlements"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "license_id"], ["licenses.tenant_id", "licenses.id"], ondelete="CASCADE"),
        CheckConstraint(
            "(value_bool IS NOT NULL)::int + (value_int IS NOT NULL)::int + (unlimited)::int = 1", name="one_value"
        ),
        CheckConstraint("value_int IS NULL OR value_int >= 0", name="value_int_nonneg"),
    )
    license_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    value_bool: Mapped[bool | None] = mapped_column(Boolean)
    value_int: Mapped[int | None] = mapped_column(Integer)
    unlimited: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))


class AdminGrant(Base):
    __tablename__ = "admin_grants"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "subscription_id"], ["subscriptions.tenant_id", "subscriptions.id"]),
        ForeignKeyConstraint(["tenant_id", "license_id"], ["licenses.tenant_id", "licenses.id"]),
        CheckConstraint(in_list("duration_code", enums.GRANT_DURATIONS), name="duration_code"),
        CheckConstraint("char_length(reason) >= 10", name="reason_required"),
        CheckConstraint("(is_lifetime AND expires_at IS NULL) OR (NOT is_lifetime AND expires_at IS NOT NULL)", name="lifetime_consistent"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    admin_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("admin_users.id"), nullable=False)
    plan_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("plans.id"))
    duration_code: Mapped[str] = mapped_column(String(12), nullable=False)
    custom_days: Mapped[int | None] = mapped_column(Integer)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_lifetime: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    entitlement_overrides: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    subscription_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    license_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    created_at: Mapped[datetime] = ts_created()


class SubscriptionEvent(Base):
    """Append-only lifecycle log; also the future outbox for an eGhai One event feed."""

    __tablename__ = "subscription_events"
    __table_args__ = (Index("ix_subscription_events_tenant_created", "tenant_id", "created_at"),)
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    subscription_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    event_type: Mapped[str] = mapped_column(String(40), nullable=False)
    from_status: Mapped[str | None] = mapped_column(String(24))
    to_status: Mapped[str | None] = mapped_column(String(24))
    actor_type: Mapped[str] = mapped_column(String(12), nullable=False, server_default="system")
    actor_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    created_at: Mapped[datetime] = ts_created()

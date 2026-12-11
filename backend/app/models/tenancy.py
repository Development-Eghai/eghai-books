"""Tenancy: tenant (customer account) -> legal entity -> company -> branch; GST registrations; members and roles.

Every tenant-owned table carries `tenant_id`; children reference parents through composite FKs
(tenant_id, parent_id) so a row can never point at another tenant's parent.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import (
    Boolean, CheckConstraint, Date, DateTime, ForeignKey, ForeignKeyConstraint, Index, Integer, LargeBinary, String, Text,
    UniqueConstraint, text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.domain import enums
from app.domain.gst import REGISTRATION_TYPES
from app.models.base import Base, in_list, ts_created, ts_updated, uuid_pk


class Tenant(Base):
    __tablename__ = "tenants"
    __table_args__ = (
        CheckConstraint(in_list("status", enums.TENANT_STATUSES), name="status"),
        CheckConstraint(in_list("approval_status", enums.APPROVAL_STATUSES), name="approval_status"),
        CheckConstraint(in_list("setup_status", enums.SETUP_STATUSES), name="setup_status"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    client_code: Mapped[str] = mapped_column(
        String(24), nullable=False, unique=True,
        server_default=text("'EGB-C-' || lpad(nextval('tenant_client_seq')::text, 6, '0')"),
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, server_default="pending_setup")
    approval_status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="approved")
    setup_status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="pending")
    owner_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    industry: Mapped[str | None] = mapped_column(String(80))
    country: Mapped[str] = mapped_column(String(2), nullable=False, server_default="IN")
    suspended_reason: Mapped[str | None] = mapped_column(Text)
    external_account_id: Mapped[str | None] = mapped_column(String(128))  # reserved: future eGhai One account id
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = ts_created()
    updated_at: Mapped[datetime] = ts_updated()


class LegalEntity(Base):
    __tablename__ = "legal_entities"
    __table_args__ = (UniqueConstraint("tenant_id", "id"),)
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    legal_name: Mapped[str] = mapped_column(String(250), nullable=False)
    trade_name: Mapped[str | None] = mapped_column(String(250))
    constitution: Mapped[str] = mapped_column(String(40), nullable=False)
    pan: Mapped[str | None] = mapped_column(String(10))
    created_at: Mapped[datetime] = ts_created()
    updated_at: Mapped[datetime] = ts_updated()


class Company(Base):
    __tablename__ = "companies"
    __table_args__ = (
        UniqueConstraint("tenant_id", "id"),
        ForeignKeyConstraint(["tenant_id", "legal_entity_id"], ["legal_entities.tenant_id", "legal_entities.id"]),
        Index("uq_companies_tenant_name_lower", "tenant_id", text("lower(name)"), unique=True),
        CheckConstraint(in_list("status", ("active", "archived")), name="status"),
        CheckConstraint("fy_start_month BETWEEN 1 AND 12", name="fy_start_month"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    legal_entity_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    industry: Mapped[str | None] = mapped_column(String(80))
    description: Mapped[str | None] = mapped_column(Text)
    address_line1: Mapped[str | None] = mapped_column(String(200))
    address_line2: Mapped[str | None] = mapped_column(String(200))
    city: Mapped[str | None] = mapped_column(String(100))
    district: Mapped[str | None] = mapped_column(String(100))
    state_code: Mapped[str | None] = mapped_column(String(2))
    pin_code: Mapped[str | None] = mapped_column(String(10))
    country: Mapped[str] = mapped_column(String(2), nullable=False, server_default="IN")
    email: Mapped[str | None] = mapped_column(String(320))
    phone: Mapped[str | None] = mapped_column(String(32))
    website: Mapped[str | None] = mapped_column(String(300))
    base_currency: Mapped[str] = mapped_column(String(3), nullable=False, server_default="INR")
    fy_start_month: Mapped[int] = mapped_column(Integer, nullable=False, server_default="4")
    language: Mapped[str] = mapped_column(String(8), nullable=False, server_default="en")
    timezone: Mapped[str] = mapped_column(String(64), nullable=False, server_default="Asia/Kolkata")
    gst_registered: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    is_primary: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="active")
    created_at: Mapped[datetime] = ts_created()
    updated_at: Mapped[datetime] = ts_updated()


class ApiKey(Base):
    """A key that lets another program use the public API for ONE company of a business. Only a SHA-256 hash of the key
    is stored (the key itself is shown once, when it is created). A key acts for the user who created it: on every
    request its access is the creator's current permissions, cut down to the key's scope (read or read_write)."""

    __tablename__ = "api_keys"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "company_id"], ["companies.tenant_id", "companies.id"], ondelete="CASCADE"),
        CheckConstraint(in_list("scope", ("read", "read_write")), name="scope"),
        CheckConstraint("char_length(key_hash) = 64", name="hash_len"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    prefix: Mapped[str] = mapped_column(String(16), nullable=False)
    key_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    scope: Mapped[str] = mapped_column(String(12), nullable=False)
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = ts_created()
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_used_ip: Mapped[str | None] = mapped_column(String(64))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ApiIdempotency(Base):
    """The saved answer to a write request sent with an Idempotency-Key, so a retried request returns the same result
    instead of creating a second invoice. Kept for 24 hours."""

    __tablename__ = "api_idempotency"
    __table_args__ = (CheckConstraint("char_length(idem_key) BETWEEN 1 AND 100", name="key_len"),)
    api_key_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("api_keys.id", ondelete="CASCADE"), primary_key=True)
    idem_key: Mapped[str] = mapped_column(String(100), primary_key=True)
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    status_code: Mapped[int] = mapped_column(Integer, nullable=False)
    body: Mapped[dict] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = ts_created()


class CompanyLogo(Base):
    """The business's own logo (shown in the app header and on its documents). PNG / JPEG / WebP only, at most 300 KB;
    kept apart from `companies` so the bytes are only read when the image itself is asked for."""

    __tablename__ = "company_logos"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "company_id"], ["companies.tenant_id", "companies.id"], ondelete="CASCADE"),
        CheckConstraint(in_list("mime", ("image/png", "image/jpeg", "image/webp")), name="mime"),
        CheckConstraint("octet_length(data) BETWEEN 1 AND 307200", name="size"),
    )
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    mime: Mapped[str] = mapped_column(String(12), nullable=False)
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    updated_at: Mapped[datetime] = ts_updated()


class GstRegistration(Base):
    __tablename__ = "gst_registrations"
    __table_args__ = (
        UniqueConstraint("tenant_id", "id"),
        UniqueConstraint("tenant_id", "gstin"),
        ForeignKeyConstraint(["tenant_id", "legal_entity_id"], ["legal_entities.tenant_id", "legal_entities.id"]),
        ForeignKeyConstraint(["tenant_id", "company_id"], ["companies.tenant_id", "companies.id"]),
        CheckConstraint(in_list("registration_type", tuple(REGISTRATION_TYPES)), name="registration_type"),
        CheckConstraint(in_list("status", ("active", "cancelled")), name="status"),
        CheckConstraint("char_length(gstin) = 15", name="gstin_len"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    legal_entity_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    company_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    gstin: Mapped[str | None] = mapped_column(String(15))  # NULL only for registration types that may lack a GSTIN
    state_code: Mapped[str] = mapped_column(String(2), nullable=False)
    registration_type: Mapped[str] = mapped_column(String(40), nullable=False)
    legal_name: Mapped[str | None] = mapped_column(String(250))
    trade_name: Mapped[str | None] = mapped_column(String(250))
    effective_from: Mapped[date | None] = mapped_column(Date)
    filing_frequency: Mapped[str | None] = mapped_column(String(24))
    is_composition: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="active")
    checksum_valid: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    created_at: Mapped[datetime] = ts_created()
    updated_at: Mapped[datetime] = ts_updated()


class Branch(Base):
    __tablename__ = "branches"
    __table_args__ = (
        UniqueConstraint("tenant_id", "id"),
        ForeignKeyConstraint(["tenant_id", "company_id"], ["companies.tenant_id", "companies.id"]),
        ForeignKeyConstraint(["tenant_id", "gst_registration_id"], ["gst_registrations.tenant_id", "gst_registrations.id"]),
        Index("uq_branches_company_name_lower", "company_id", text("lower(name)"), unique=True),
        CheckConstraint(in_list("status", ("active", "archived")), name="status"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    code: Mapped[str | None] = mapped_column(String(20))
    address_line1: Mapped[str | None] = mapped_column(String(200))
    address_line2: Mapped[str | None] = mapped_column(String(200))
    city: Mapped[str | None] = mapped_column(String(100))
    state_code: Mapped[str | None] = mapped_column(String(2))
    pin_code: Mapped[str | None] = mapped_column(String(10))
    gst_registration_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    is_head_office: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="active")
    created_at: Mapped[datetime] = ts_created()
    updated_at: Mapped[datetime] = ts_updated()


class CompanySetting(Base):
    __tablename__ = "company_settings"
    __table_args__ = (ForeignKeyConstraint(["tenant_id", "company_id"], ["companies.tenant_id", "companies.id"]),)
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    preferences: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    updated_at: Mapped[datetime] = ts_updated()


class Role(Base):
    """Tenant-defined custom role. System roles live in code (app/domain/permissions.py)."""

    __tablename__ = "roles"
    __table_args__ = (
        UniqueConstraint("tenant_id", "id"),
        Index("uq_roles_tenant_name_lower", "tenant_id", text("lower(name)"), unique=True),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str | None] = mapped_column(String(300))
    created_at: Mapped[datetime] = ts_created()
    updated_at: Mapped[datetime] = ts_updated()


class RolePermission(Base):
    __tablename__ = "role_permissions"
    __table_args__ = (ForeignKeyConstraint(["tenant_id", "role_id"], ["roles.tenant_id", "roles.id"], ondelete="CASCADE"),)
    role_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    permission: Mapped[str] = mapped_column(String(80), primary_key=True)
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)


class TenantMember(Base):
    __tablename__ = "tenant_members"
    __table_args__ = (
        UniqueConstraint("tenant_id", "user_id"),
        ForeignKeyConstraint(["tenant_id", "custom_role_id"], ["roles.tenant_id", "roles.id"]),
        CheckConstraint(
            "(system_role IS NOT NULL AND custom_role_id IS NULL) OR (system_role IS NULL AND custom_role_id IS NOT NULL)",
            name="exactly_one_role",
        ),
        CheckConstraint(in_list("status", enums.MEMBER_STATUSES), name="status"),
        Index("ix_tenant_members_user_id", "user_id"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    system_role: Mapped[str | None] = mapped_column(String(32))
    custom_role_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    is_owner: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="active")
    created_at: Mapped[datetime] = ts_created()
    updated_at: Mapped[datetime] = ts_updated()


class CompanyUser(Base):
    """Company-level (and optional branch-level) access scope for a tenant member."""

    __tablename__ = "company_users"
    __table_args__ = (
        UniqueConstraint("tenant_id", "id"),
        UniqueConstraint("company_id", "user_id"),
        ForeignKeyConstraint(["tenant_id", "company_id"], ["companies.tenant_id", "companies.id"]),
        CheckConstraint(in_list("status", ("active", "disabled")), name="status"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    all_branches: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="active")
    created_at: Mapped[datetime] = ts_created()


class CompanyUserBranch(Base):
    __tablename__ = "company_user_branches"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "company_user_id"], ["company_users.tenant_id", "company_users.id"], ondelete="CASCADE"),
        ForeignKeyConstraint(["tenant_id", "branch_id"], ["branches.tenant_id", "branches.id"], ondelete="CASCADE"),
    )
    company_user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    branch_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)


class UserInvitation(Base):
    __tablename__ = "user_invitations"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "custom_role_id"], ["roles.tenant_id", "roles.id"]),
        CheckConstraint(in_list("status", enums.INVITATION_STATUSES), name="status"),
        Index(
            "uq_user_invitations_pending_email", "tenant_id", text("lower(email)"), unique=True,
            postgresql_where=text("status = 'pending'"),
        ),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    full_name: Mapped[str | None] = mapped_column(String(200))
    system_role: Mapped[str | None] = mapped_column(String(32))
    custom_role_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    invited_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="pending")
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = ts_created()


class RefState(Base):
    """Global reference data: GST state / UT codes."""

    __tablename__ = "ref_states"
    code: Mapped[str] = mapped_column(String(2), primary_key=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    short_code: Mapped[str] = mapped_column(String(4), nullable=False)
    is_utgst: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))

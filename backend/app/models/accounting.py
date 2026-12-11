"""Accounting master data seeded at provisioning (posting tables - vouchers, journal entries - arrive in Phase 3)
and inventory masters (units, stock groups)."""
from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean, CheckConstraint, Date, ForeignKey, ForeignKeyConstraint, Index, Integer, Numeric, String, Text,
    UniqueConstraint, text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, in_list, ts_created, ts_updated, uuid_pk

def _company_fk() -> ForeignKeyConstraint:
    return ForeignKeyConstraint(["tenant_id", "company_id"], ["companies.tenant_id", "companies.id"])


class FinancialYear(Base):
    __tablename__ = "financial_years"
    __table_args__ = (
        _company_fk(),
        UniqueConstraint("company_id", "starts_on"),
        UniqueConstraint("tenant_id", "id"),
        CheckConstraint("ends_on > starts_on", name="dates_ordered"),
        CheckConstraint(in_list("status", ("open", "closed")), name="status"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    label: Mapped[str] = mapped_column(String(16), nullable=False)
    starts_on: Mapped[date] = mapped_column(Date, nullable=False)
    ends_on: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(8), nullable=False, server_default="open")
    created_at: Mapped[datetime] = ts_created()


class AccountGroup(Base):
    __tablename__ = "account_groups"
    __table_args__ = (
        _company_fk(),
        UniqueConstraint("company_id", "id"),
        UniqueConstraint("tenant_id", "id"),
        ForeignKeyConstraint(["company_id", "parent_id"], ["account_groups.company_id", "account_groups.id"]),
        Index("uq_account_groups_company_name_lower", "company_id", text("lower(name)"), unique=True),
        CheckConstraint(in_list("nature", ("asset", "liability", "income", "expense", "equity")), name="nature"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    parent_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    nature: Mapped[str] = mapped_column(String(12), nullable=False)
    affects_gross_profit: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    is_system: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    created_at: Mapped[datetime] = ts_created()


class Ledger(Base):
    __tablename__ = "ledgers"
    __table_args__ = (
        _company_fk(),
        UniqueConstraint("tenant_id", "id"),
        ForeignKeyConstraint(["company_id", "group_id"], ["account_groups.company_id", "account_groups.id"]),
        Index("uq_ledgers_company_name_lower", "company_id", text("lower(name)"), unique=True),
        Index("uq_ledgers_company_system_key", "company_id", "system_key", unique=True, postgresql_where=text("system_key IS NOT NULL")),
        CheckConstraint(in_list("opening_dr_cr", ("Dr", "Cr")), name="opening_dr_cr"),
        CheckConstraint("opening_balance >= 0", name="opening_balance_nonneg"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    group_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    system_key: Mapped[str | None] = mapped_column(String(40))
    opening_balance: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, server_default="0")
    opening_dr_cr: Mapped[str] = mapped_column(String(2), nullable=False, server_default="Dr")
    gstin: Mapped[str | None] = mapped_column(String(15))
    address: Mapped[str | None] = mapped_column(Text)
    contact: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    bank_details: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    credit_period_days: Mapped[int | None] = mapped_column(Integer)
    credit_limit: Mapped[Decimal | None] = mapped_column(Numeric(18, 2))
    is_system: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    created_at: Mapped[datetime] = ts_created()
    updated_at: Mapped[datetime] = ts_updated()


class VoucherType(Base):
    __tablename__ = "voucher_types"
    __table_args__ = (
        _company_fk(),
        UniqueConstraint("company_id", "code"),
        UniqueConstraint("tenant_id", "id"),
        CheckConstraint(in_list("reset_period", ("never", "yearly")), name="reset_period"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    code: Mapped[str] = mapped_column(String(32), nullable=False)  # base type; drives posting rules
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    prefix: Mapped[str] = mapped_column(String(12), nullable=False, server_default="")
    suffix: Mapped[str] = mapped_column(String(12), nullable=False, server_default="")
    start_number: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")
    padding: Mapped[int] = mapped_column(Integer, nullable=False, server_default="4")
    reset_period: Mapped[str] = mapped_column(String(8), nullable=False, server_default="yearly")
    auto_numbering: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    affects_inventory: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    affects_accounts: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    is_system: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    created_at: Mapped[datetime] = ts_created()


class Unit(Base):
    __tablename__ = "units"
    __table_args__ = (_company_fk(), UniqueConstraint("company_id", "symbol"))
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    symbol: Mapped[str] = mapped_column(String(12), nullable=False)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    uqc: Mapped[str] = mapped_column(String(3), nullable=False, server_default="OTH")  # GST unit quantity code
    decimals: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    is_system: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    created_at: Mapped[datetime] = ts_created()


class StockGroup(Base):
    __tablename__ = "stock_groups"
    __table_args__ = (
        _company_fk(),
        UniqueConstraint("company_id", "id"),
        ForeignKeyConstraint(["company_id", "parent_id"], ["stock_groups.company_id", "stock_groups.id"]),
        Index("uq_stock_groups_company_name_lower", "company_id", text("lower(name)"), unique=True),
        CheckConstraint("parent_id IS NULL OR parent_id <> id", name="not_own_parent"),
    )
    id: Mapped[uuid.UUID] = uuid_pk()
    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id"), nullable=False, index=True)
    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    parent_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    is_system: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    created_at: Mapped[datetime] = ts_created()

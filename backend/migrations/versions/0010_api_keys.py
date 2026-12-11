"""api_keys + api_idempotency for the public API. Tenant RLS on both; an api_keys row can also be read (only) by a
request that presents its key, through the app.api_key_hash setting, which is how a key is resolved before the tenant
is known.

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-11 10:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0010"
down_revision: Union[str, None] = "0009"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _rls(table: str) -> None:
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY p_tenant ON {table} FOR ALL USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())")


def upgrade() -> None:
    op.create_table(
        "api_keys",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("tenant_id", sa.UUID(), nullable=False),
        sa.Column("company_id", sa.UUID(), nullable=False),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("prefix", sa.String(16), nullable=False),
        sa.Column("key_hash", sa.String(64), nullable=False),
        sa.Column("scope", sa.String(12), nullable=False),
        sa.Column("created_by", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_used_ip", sa.String(64), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("scope IN ('read', 'read_write')", name=op.f("ck_api_keys_scope")),
        sa.CheckConstraint("char_length(key_hash) = 64", name=op.f("ck_api_keys_hash_len")),
        sa.ForeignKeyConstraint(["tenant_id", "company_id"], ["companies.tenant_id", "companies.id"], ondelete="CASCADE",
                                name=op.f("fk_api_keys_tenant_id_company_id_companies")),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_api_keys_tenant_id_tenants")),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], name=op.f("fk_api_keys_created_by_users")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_api_keys")),
        sa.UniqueConstraint("key_hash", name=op.f("uq_api_keys_key_hash")),
    )
    op.create_index(op.f("ix_api_keys_tenant_id"), "api_keys", ["tenant_id"], unique=False)
    _rls("api_keys")
    # resolving a presented key: the row is visible only to a request that already holds the key (its hash)
    op.execute("CREATE POLICY p_resolve ON api_keys FOR SELECT USING (key_hash = current_setting('app.api_key_hash', true))")

    op.create_table(
        "api_idempotency",
        sa.Column("api_key_id", sa.UUID(), nullable=False),
        sa.Column("idem_key", sa.String(100), nullable=False),
        sa.Column("tenant_id", sa.UUID(), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("status_code", sa.Integer(), nullable=False),
        sa.Column("body", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("char_length(idem_key) BETWEEN 1 AND 100", name=op.f("ck_api_idempotency_key_len")),
        sa.ForeignKeyConstraint(["api_key_id"], ["api_keys.id"], ondelete="CASCADE", name=op.f("fk_api_idempotency_api_key_id_api_keys")),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_api_idempotency_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("api_key_id", "idem_key", name=op.f("pk_api_idempotency")),
    )
    op.create_index(op.f("ix_api_idempotency_tenant_id"), "api_idempotency", ["tenant_id"], unique=False)
    _rls("api_idempotency")


def downgrade() -> None:
    op.drop_table("api_idempotency")
    op.execute("DROP POLICY IF EXISTS p_resolve ON api_keys")
    op.execute("DROP POLICY IF EXISTS p_tenant ON api_keys")
    op.drop_table("api_keys")

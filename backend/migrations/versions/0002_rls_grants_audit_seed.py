"""row level security, grants, append-only audit, reference seed

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-09

Security-critical migration. Read docs/ARCHITECTURE.md section 5 before changing anything here.

* Every tenant-owned table gets ENABLE + FORCE ROW LEVEL SECURITY, so even the table owner is subject to policies.
  (Data migrations that must touch tenant rows should `SET LOCAL app.scope = 'platform'` explicitly.)
* The runtime role `eghai_app` gets least-privilege grants and can never UPDATE/DELETE the audit log.
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0002"
down_revision: Union[str, None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

APP_ROLE = "eghai_app"

# Tables with a plain tenant_id: full access only inside the tenant's own context.
TENANT = [
    "account_groups", "financial_years", "ledgers", "voucher_types", "units", "stock_groups", "company_settings",
    "roles", "role_permissions", "user_invitations", "company_user_branches",
]
# Tenant read/write; platform (eGhai admin) may READ for the client profile but never write books/profile data.
TENANT_PLATFORM_READ = ["legal_entities", "companies", "branches", "gst_registrations", "company_users"]
# Entitlement data: tenant may read its own; only platform scope (admin console, webhooks, jobs, provisioning) writes.
TENANT_READ_PLATFORM_WRITE = [
    "subscriptions", "licenses", "license_entitlements", "admin_grants", "subscription_events", "admin_notes",
]

_STATES = [
    ("01", "Jammu & Kashmir", "JK", False), ("02", "Himachal Pradesh", "HP", False), ("03", "Punjab", "PB", False),
    ("04", "Chandigarh", "CH", True), ("05", "Uttarakhand", "UK", False), ("06", "Haryana", "HR", False),
    ("07", "Delhi", "DL", False), ("08", "Rajasthan", "RJ", False), ("09", "Uttar Pradesh", "UP", False),
    ("10", "Bihar", "BR", False), ("11", "Sikkim", "SK", False), ("12", "Arunachal Pradesh", "AR", False),
    ("13", "Nagaland", "NL", False), ("14", "Manipur", "MN", False), ("15", "Mizoram", "MZ", False),
    ("16", "Tripura", "TR", False), ("17", "Meghalaya", "ML", False), ("18", "Assam", "AS", False),
    ("19", "West Bengal", "WB", False), ("20", "Jharkhand", "JH", False), ("21", "Odisha", "OD", False),
    ("22", "Chhattisgarh", "CG", False), ("23", "Madhya Pradesh", "MP", False), ("24", "Gujarat", "GJ", False),
    ("26", "Dadra & Nagar Haveli and Daman & Diu", "DD", True), ("27", "Maharashtra", "MH", False),
    ("29", "Karnataka", "KA", False), ("30", "Goa", "GA", False), ("31", "Lakshadweep", "LD", True),
    ("32", "Kerala", "KL", False), ("33", "Tamil Nadu", "TN", False), ("34", "Puducherry", "PY", False),
    ("35", "Andaman & Nicobar Islands", "AN", True), ("36", "Telangana", "TS", False),
    ("37", "Andhra Pradesh", "AP", False), ("38", "Ladakh", "LA", True), ("97", "Other Territory", "OT", True),
    ("99", "Centre Jurisdiction", "CJ", False),
]

_SETTINGS = {
    "expiry_policy": '"read_only"',            # read_only | block_all
    "require_account_approval": "false",
    "default_trial_days": "14",
    "default_grace_days": "7",
    "retention_days_after_closure": "90",
}


def _enable(table: str) -> None:
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")


def _policy(table: str, name: str, cmd: str, using: str | None = None, check: str | None = None) -> None:
    sql = f"CREATE POLICY {name} ON {table} FOR {cmd}"
    if using:
        sql += f" USING ({using})"
    if check:
        sql += f" WITH CHECK ({check})"
    op.execute(sql)


def upgrade() -> None:
    # ------------------------------------------------------------------ context helper functions
    op.execute("""
        CREATE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE AS
        $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$
    """)
    op.execute("""
        CREATE FUNCTION app_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS
        $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$
    """)
    op.execute("""
        CREATE FUNCTION app_is_platform() RETURNS boolean LANGUAGE sql STABLE AS
        $$ SELECT COALESCE(current_setting('app.scope', true), '') = 'platform' $$
    """)

    # ------------------------------------------------------------------ grants (least privilege)
    op.execute(f"""
        DO $$ BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{APP_ROLE}') THEN
            RAISE EXCEPTION 'Runtime role {APP_ROLE} does not exist. Create it first (see docs/DEPLOYMENT.md).';
          END IF;
        END $$
    """)
    op.execute(f"GRANT USAGE ON SCHEMA public TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {APP_ROLE}")
    op.execute(f"GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {APP_ROLE}")
    op.execute(f"GRANT EXECUTE ON FUNCTION app_user_id(), app_tenant_id(), app_is_platform() TO {APP_ROLE}")
    # tables/sequences created by later migrations are granted automatically (immutable ones are revoked explicitly)
    op.execute(f"ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO {APP_ROLE}")
    op.execute(f"ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO {APP_ROLE}")

    # ------------------------------------------------------------------ append-only tables
    op.execute("""
        CREATE FUNCTION forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '55000'; END $$
    """)
    for t in ("audit_logs", "subscription_events"):
        op.execute(f"REVOKE UPDATE, DELETE, TRUNCATE ON {t} FROM {APP_ROLE}")
        op.execute(f"CREATE TRIGGER {t}_no_update_delete BEFORE UPDATE OR DELETE ON {t} FOR EACH ROW EXECUTE FUNCTION forbid_mutation()")
        op.execute(f"CREATE TRIGGER {t}_no_truncate BEFORE TRUNCATE ON {t} FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation()")

    # ------------------------------------------------------------------ RLS: plain tenant tables
    for t in TENANT:
        _enable(t)
        _policy(t, "p_tenant", "ALL", "tenant_id = app_tenant_id()", "tenant_id = app_tenant_id()")

    # ------------------------------------------------------------------ RLS: tenant + platform read
    for t in TENANT_PLATFORM_READ:
        _enable(t)
        _policy(t, "p_select", "SELECT", "tenant_id = app_tenant_id() OR app_is_platform()")
        _policy(t, "p_insert", "INSERT", check="tenant_id = app_tenant_id()")
        _policy(t, "p_update", "UPDATE", "tenant_id = app_tenant_id()", "tenant_id = app_tenant_id()")
        _policy(t, "p_delete", "DELETE", "tenant_id = app_tenant_id()")

    # ------------------------------------------------------------------ RLS: entitlements (tenant read, platform write)
    for t in TENANT_READ_PLATFORM_WRITE:
        _enable(t)
        _policy(t, "p_select", "SELECT", "tenant_id = app_tenant_id() OR app_is_platform()")
        _policy(t, "p_insert", "INSERT", check="app_is_platform()")
        _policy(t, "p_update", "UPDATE", "app_is_platform()", "app_is_platform()")
        _policy(t, "p_delete", "DELETE", "app_is_platform()")

    # ------------------------------------------------------------------ RLS: tenants
    _enable("tenants")
    _policy(
        "tenants", "p_select", "SELECT",
        "id = app_tenant_id() OR app_is_platform() "
        "OR id IN (SELECT tenant_id FROM tenant_members WHERE user_id = app_user_id())",
    )
    _policy("tenants", "p_insert", "INSERT", check="app_is_platform() OR id = app_tenant_id()")
    _policy("tenants", "p_update", "UPDATE", "app_is_platform()", "app_is_platform()")  # no DELETE policy = denied

    # ------------------------------------------------------------------ RLS: tenant_members (company switcher needs own rows)
    _enable("tenant_members")
    _policy("tenant_members", "p_select", "SELECT",
            "tenant_id = app_tenant_id() OR user_id = app_user_id() OR app_is_platform()")
    _policy("tenant_members", "p_insert", "INSERT", check="tenant_id = app_tenant_id() OR app_is_platform()")
    _policy("tenant_members", "p_update", "UPDATE", "tenant_id = app_tenant_id() OR app_is_platform()",
            "tenant_id = app_tenant_id() OR app_is_platform()")
    _policy("tenant_members", "p_delete", "DELETE", "tenant_id = app_tenant_id() OR app_is_platform()")

    # ------------------------------------------------------------------ RLS: audit_logs (append-only; tenant sees own chain)
    _enable("audit_logs")
    _policy("audit_logs", "p_select", "SELECT", "tenant_id = app_tenant_id() OR app_is_platform()")
    _policy("audit_logs", "p_insert", "INSERT", check="tenant_id = app_tenant_id() OR app_is_platform()")

    # ------------------------------------------------------------------ RLS: onboarding drafts (per user)
    _enable("onboarding_drafts")
    _policy("onboarding_drafts", "p_user", "ALL", "user_id = app_user_id() OR app_is_platform()",
            "user_id = app_user_id() OR app_is_platform()")

    # ------------------------------------------------------------------ reference data and default settings
    for code, name, short, ut in _STATES:
        op.execute(
            "INSERT INTO ref_states (code, name, short_code, is_utgst) VALUES "
            f"('{code}', '{name.replace(chr(39), chr(39) * 2)}', '{short}', {'true' if ut else 'false'})"
        )
    for key, value in _SETTINGS.items():
        op.execute(f"INSERT INTO system_settings (key, value) VALUES ('{key}', '{value}'::jsonb)")


def downgrade() -> None:
    for t in ("onboarding_drafts", "audit_logs", "tenant_members", "tenants", *TENANT_READ_PLATFORM_WRITE,
              *TENANT_PLATFORM_READ, *TENANT):
        op.execute(f"ALTER TABLE {t} NO FORCE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {t} DISABLE ROW LEVEL SECURITY")
        op.execute(f"DROP POLICY IF EXISTS p_tenant ON {t}")
        for p in ("p_select", "p_insert", "p_update", "p_delete", "p_user"):
            op.execute(f"DROP POLICY IF EXISTS {p} ON {t}")
    for t in ("audit_logs", "subscription_events"):
        op.execute(f"DROP TRIGGER IF EXISTS {t}_no_update_delete ON {t}")
        op.execute(f"DROP TRIGGER IF EXISTS {t}_no_truncate ON {t}")
    op.execute("DROP FUNCTION IF EXISTS forbid_mutation()")
    op.execute("DROP FUNCTION IF EXISTS app_is_platform()")
    op.execute("DROP FUNCTION IF EXISTS app_tenant_id()")
    op.execute("DROP FUNCTION IF EXISTS app_user_id()")
    op.execute("DELETE FROM system_settings")
    op.execute("DELETE FROM ref_states")

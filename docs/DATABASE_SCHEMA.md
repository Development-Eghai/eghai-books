# eGhai Books — Database Schema

PostgreSQL 17. Managed exclusively by Alembic migrations (`backend/migrations/versions`). Production tables are never
created by hand. Tables tagged **[P1]** are created by the Phase 1 migrations; **[P2]–[P7]** are designed here and
will be added by later migrations (the design is fixed now so that tenancy, RLS and numerics stay consistent).

## 1. Conventions

* **Primary keys**: `uuid` (`gen_random_uuid()`); high-volume append-only logs use `bigint identity`.
* **Money** `numeric(18,2)`; **quantity** `numeric(18,4)`; **rates/percent** `numeric(9,4)`; **never float**.
* **Time**: `timestamptz` stored in UTC; calendar dates (voucher date, FY) are `date`.
* **Tenancy**: every tenant-owned row has `tenant_id uuid not null`; company-scoped rows also have `company_id`.
  Child tables use composite FKs `(tenant_id, parent_id) → parent(tenant_id, id)` so a row can never point at another
  tenant's parent.
* **Soft state, not deletion**: financial and subscription rows are never deleted; they change `status` or are
  reversed by a counter-entry. Draft documents may be deleted where permitted.
* **Text keys** such as `status` use `text` + `CHECK (... IN (...))` (changeable by migration without enum pain).
* **Case-insensitive emails**: stored lower-cased, unique index on `lower(email)`.
* Every table has `created_at`; mutable tables have `updated_at`, maintained by the ORM (`onupdate`), not by a trigger.
* Append-only tables (`audit_logs`, `subscription_events`) are protected by revoked privileges **and** triggers.

## 2. Roles and privileges

| DB role | Purpose | Privileges |
|---|---|---|
| `eghai_migrator` | owns schema/tables, runs Alembic | DDL |
| `eghai_app` | runtime API/worker connection | `SELECT/INSERT/UPDATE/DELETE` on tables as granted; **no** `BYPASSRLS`, not owner; **no** `UPDATE/DELETE/TRUNCATE` on `audit_logs` |

All tenant-owned tables: `ENABLE ROW LEVEL SECURITY` **and** `FORCE ROW LEVEL SECURITY`.
Session variables (set per transaction): `app.user_id`, `app.tenant_id`, `app.scope` (`'platform'` or empty).
Helper functions: `app_user_id()`, `app_tenant_id()`, `app_is_platform()`.

## 3. Identity **[P1]**

| Table | Key columns / constraints |
|---|---|
| `users` | `email` (unique on lower), `password_hash` (Argon2id), `full_name`, `mobile`, `country`, `email_verified_at`, `mobile_verified_at`, `status` (`active\|disabled`), `totp_secret_enc`, `totp_enabled`, `terms_accepted_at`, `terms_version`, `external_subject` (future eGhai One), `last_login_at` |
| `user_sessions` | `token_hash` unique, `csrf_hash`, `user_id`, `active_tenant_id/company_id/branch_id`, `expires_at` (idle), `absolute_expires_at`, `revoked_at`, `ip`, `user_agent`, `remember` |
| `email_verifications` | `user_id`, `token_hash`, `otp_hash`, `expires_at`, `attempts`, `consumed_at` |
| `password_reset_tokens` | `subject_type` (`user\|admin`), `subject_id`, `token_hash`, `expires_at`, `consumed_at` |
| `auth_events` | bigint id, `event_type`, `subject_key` (hash), `ip`, `success`, `created_at`; backs lockout and rate limits |
| `admin_users` | separate staff identity: `email`, `password_hash`, `role` (`super_admin\|admin\|finance_admin\|support_admin\|sales_ops\|auditor`), `status`, TOTP fields, `last_login_at` |
| `admin_sessions` | same shape as `user_sessions` without tenant context |
| `user_invitations` | `tenant_id`, `email`, role (system or custom), `token_hash`, `expires_at`, `status` |
| `roles`, `role_permissions` | tenant custom roles; system roles live in code (ADR-4) |

## 4. Tenancy **[P1]**

| Table | Notes |
|---|---|
| `tenants` | `client_code` (`EGB-C-000123`, from a sequence), `name`, `status` (`pending_setup\|active\|suspended\|terminated\|closed`), `approval_status` (`pending\|approved\|rejected`), `setup_status` (`pending\|provisioning\|ready\|failed`), `owner_user_id`, `industry`, `country`, `external_account_id` |
| `legal_entities` | `tenant_id`, `legal_name`, `trade_name`, `constitution` (Proprietorship, Partnership, LLP, Private Limited, Public Limited, HUF, Trust, Society, Other), `pan` |
| `companies` | `tenant_id`, `legal_entity_id`, `name`, industry, description, address (line1/2, city, district, state_code, pin), email, phone, website, `base_currency`, `fy_start_month`, `language`, `timezone`, `status` |
| `branches` | `company_id`, `name`, `code`, address, `gst_registration_id` (nullable), `is_head_office` |
| `gst_registrations` | `legal_entity_id`, optional `company_id`, `gstin` (unique per tenant), `state_code`, `registration_type`, `effective_from`, `filing_frequency` (`monthly\|quarterly_qrmp`), `is_composition`, `is_default`, `status`, `checksum_valid` (format+checksum only) |
| `company_settings` | `company_id` PK, JSONB `preferences` (inventory, barcode, serials, batches, branches, cost centres, purchase, payroll flag, negative-stock policy, costing method, rounding) |
| `tenant_members` | `tenant_id`, `user_id` (unique pair), `system_role` XOR `custom_role_id`, `is_owner`, `status` |
| `company_users` (+ `company_user_branches`) | company- and branch-level access scope |
| `ref_states` | global reference: GST state code, name, ISO short code, `is_ut` |

## 5. Subscription and licensing **[P1]**

| Table | Notes |
|---|---|
| `plans` | `code` unique, `product_code='books'`, `name`, `description`, `kind` (`trial\|free\|paid\|enterprise`), `monthly_price`, `annual_price` (nullable = contact sales), `currency`, `trial_days`, `gst_treatment` + `gst_rate_percent`, `max_users`, `max_companies`, `max_branches`, `storage_mb`, `display_order`, `status` (`draft\|active\|inactive`) |
| `plan_features` | `(plan_id, feature_key)`, `enabled`, optional `limit_value` |
| `subscriptions` | `tenant_id`, `plan_id`, `status` (10 states from the brief), `is_current` (partial unique per tenant+product), `is_trial`, `billing_interval`, `source`, `approval_status`, `payment_status`, `starts_at`, `expires_at` (**NULL = lifetime**), `renewal_at`, `grace_days`, `auto_renew`, `trial_ends_at`, `ended_at`, `ended_reason` |
| `licenses` | `license_key` unique, `tenant_id`, `subscription_id`, `plan_id`, `type`, `status`, `starts_at`, `expires_at` (NULL = lifetime), `issued_by_admin_id`, `reason` |
| `license_entitlements` | `(license_id, key)`, `value_bool` xor `value_int` (limits/bonus included) |
| `admin_grants` | `tenant_id`, `admin_user_id`, `plan_id`, `duration_code`, `custom_days`, `starts_at`, `expires_at`, `is_lifetime`, mandatory `reason`, `entitlement_overrides`, resulting `subscription_id`/`license_id` |
| `subscription_events` | append-only lifecycle log (also the future outbox for eGhai One) |

**[P2]** `payment_transactions`, `payment_webhooks` (unique `(gateway, event_id)` for idempotency), `refunds`,
`subscription_invoices`, `subscription_items`.

## 6. Accounting and inventory seeds **[P1]** and the books **[P3/P4 core, implemented]**

| Table | Notes |
|---|---|
| `financial_years` | `company_id`, `label`, `starts_on`, `ends_on`, `status`; unique `(company_id, starts_on)` |
| `account_groups` | self-referencing tree; `nature` (`asset\|liability\|income\|expense\|equity`), `affects_gross_profit`, `is_system`; unique `(company_id, lower(name))` |
| `ledgers` | `group_id`, `opening_balance` + `opening_dr_cr`, `system_key` (`cash`, `sales`, `output_cgst`, …; unique per company), GST/address/bank/credit-limit fields, `is_active` |
| `voucher_types` | base `parent_type`, numbering (`prefix`, `suffix`, `start_number`, `padding`, `reset_period`, `auto_numbering`), flags `affects_inventory/accounts` |
| `units`, `stock_groups` | UQC-coded units (GST), stock group tree |

**Implemented (migrations 0003 + 0004) — the books:**

| Table | Notes |
|---|---|
| `parties` | a customer **or** supplier (`kind`); owns exactly one ledger (`ledger_id`, under Sundry Debtors / Creditors); `gst_treatment` (registered / unregistered / composition / consumer), `gstin` (format + checksum validated, never "verified"), state, address, credit terms. Not deletable once it has transactions; deactivated instead |
| `items` | products and services: HSN/SAC, unit, GST rate (`numeric(9,4)`), sale/purchase price (`numeric(18,4)`), `price_includes_tax`. **No stock quantities** (Phase 6) |
| `vouchers` | one row per posted accounting document, created already posted; `status` posted → cancelled only; `number` from a gap-free series; `total_amount` = sum of its debits; `source` (`manual`, `sales_invoice`, `purchase_bill`, `receipt`, `payment`) |
| `journal_lines` | the double-entry journal: `debit`/`credit` `numeric(18,2)`, `entry_date`, `is_reversal`. **Append-only** |
| `voucher_counters` | `(company, voucher type, series)` → `next_number`, locked `FOR UPDATE` while a number is taken |
| `invoices` / `invoice_lines` | `direction` sale \| purchase; draft → posted → cancelled; party and seller **snapshots** (JSONB) so an issued document never changes when a master record does; line and header tax amounts stored per head (CGST / SGST / UTGST / IGST) |
| `payment_allocations` | part of a receipt/payment applied to a document. **Append-only**; counts only while its voucher is posted, so cancelling the voucher releases the document without editing any row |

Database-level guarantees (migration 0004, tested in `tests/test_books_integrity.py` as the runtime role):
`journal_lines` and `payment_allocations` cannot be updated, deleted or truncated; every voucher has ≥ 2 lines with
`Σ debit = Σ credit`, lines carry the voucher's date and company, and `total_amount` equals the debits (deferred constraint
triggers, checked at COMMIT); original lines can only be written in the transaction that creates the voucher; a posted
voucher can only become cancelled (every other column frozen) and a cancelled one must net to zero on every ledger;
vouchers are never deleted; a posted invoice is frozen except for cancellation, which is refused while receipts are
applied; allocations only against a posted document of the right direction and the same party, never beyond its total.
All eight tables use the `tenant` RLS policy only — **never** platform scope, so the admin console connection cannot read
a client's books.

**[P4, not built]** `quotations`, `sales_orders`, `credit_notes`, `purchase_orders`, `debit_notes`.
**[P5]** `gst_rates` (date-effective), `hsn_codes`, `gst_transactions`, `gst_returns`, `itc_records`.
**[P6]** `products`, `product_barcodes`, `warehouses`, `stock_balances`, `stock_movements` (append-only; costing
layers for FIFO), `stock_adjustments`, `batches`, `serial_numbers` (unique `(company_id, product_id, serial_no)`).
**[P7]** `bank_accounts`, `bank_statement_lines`, `reconciliations`, recurring templates.

## 7. Operations **[P1]**

| Table | Notes |
|---|---|
| `onboarding_drafts` | per-user wizard state: `current_step`, `step_data` JSONB (validated server-side), `status` (`in_progress\|completed\|failed`), `last_error`, resulting `tenant_id` |
| `audit_logs` | `chain_key`, `tenant_id`, `actor_type`, `actor_id`, `action`, `entity_type/id`, `summary` JSONB, `ip`, `request_id`, `prev_hash`, `hash`; **append-only** (privileges + trigger) |
| `email_outbox` | queued/sent/failed with attempts; `email_templates` for DB overrides |
| `system_settings` | key/JSON (`expiry_policy`, `require_account_approval`, `default_trial_days`, …) |
| `admin_notes` | internal notes on a tenant |
| `contact_messages` | public contact form submissions |

**[P2+]** `attachments`, `notifications`, `support_tickets`, `support_messages`, `support_sessions`, `backup_runs`.

## 8. RLS policy matrix **[P1]**

| Table(s) | Policy kind |
|---|---|
| `companies`, `branches`, `legal_entities`, `gst_registrations`, `company_settings`, `financial_years`, `account_groups`, `ledgers`, `voucher_types`, `units`, `stock_groups`, `company_users`, `roles`, `role_permissions`, `user_invitations` | `tenant` for writes; `SELECT` also allowed to platform scope for the profile-bearing tables (`companies`, `branches`, `legal_entities`, `gst_registrations`, `company_users`) |
| `tenants` | `SELECT`: id = current tenant, or tenant the current user is a member of, or platform. `INSERT`: id = current tenant (provisioning). `UPDATE`: platform scope only. |
| `tenant_members` | `SELECT`: current tenant, or `user_id = app_user_id()` (company switcher), or platform. Writes: current tenant. |
| `subscriptions`, `licenses`, `license_entitlements`, `admin_grants`, `subscription_events`, `admin_notes` | `tenant_read_platform_write` |
| `audit_logs` | `SELECT`: current tenant or platform; `INSERT`: current tenant or platform; no `UPDATE/DELETE` |
| `onboarding_drafts` | `user_id = app_user_id()` |
| `parties`, `items`, `vouchers`, `journal_lines`, `voucher_counters`, `invoices`, `invoice_lines`, `payment_allocations` | `tenant` only (`tenant_id = app_tenant_id()` for every command). **No platform read** — books are invisible to the admin console connection and to a session with no tenant context (tested) |
| Global tables (`users`, `plans`, `plan_features`, `admin_users`, sessions, tokens, `ref_states`, `system_settings`, `email_*`, `contact_messages`, `auth_events`) | no RLS; access is mediated by services (these hold no tenant business data) |

Financial and inventory tables added later use `tenant` policy only — **never** platform scope.

## 9. Indexing strategy

Every tenant-owned table has an index starting with `(tenant_id, …)`; company-scoped lookups index
`(company_id, …)`. Foreign keys are indexed. Register-style reads (vouchers by date, ledger lines by ledger+date) use
`(company_id, voucher_date, id)` keyset pagination. Case-insensitive uniqueness uses expression indexes on `lower(...)`.
Partial unique indexes enforce "one current subscription per tenant/product" and "one active licence per tenant/product".

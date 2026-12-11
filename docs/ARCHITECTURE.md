# eGhai Books — Architecture

Status: design baseline for Phase 1. Items marked **[P1]…[P8]** name the roadmap phase that implements them
(see `IMPLEMENTATION_ROADMAP.md`). Anything not marked is a rule that applies to every phase.

## 1. Goals and constraints

eGhai Books is a multi-tenant accounting, GST, billing and inventory SaaS for Indian businesses, sold under the
eGhai One ecosystem at `books.eghai.in`. The architecture is driven by five non-negotiables from the brief:

1. **Financial accuracy** – double-entry, `NUMERIC` money, one posting engine, immutable posted records.
2. **Tenant isolation** – enforced in the database (Row-Level Security), not just in application code or the UI.
3. **Server-side licensing** – entitlements are evaluated by the API on every relevant request.
4. **Auditability** – tamper-evident audit trail for financial and administrative actions.
5. **Future eGhai One integration** – identity, tenancy, subscription and licensing stay behind narrow interfaces.

## 2. Technology decision

| Layer | Choice | Rationale |
|---|---|---|
| Web (public site, client app, admin) | **Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4** | SSR/SSG for the marketing site and SEO; one codebase for `/`, `/app`, `/admin`; strong typing for forms and tables. |
| API | **Python 3.11+ / FastAPI**, Pydantic v2, SQLAlchemy 2, Alembic | Python's native `decimal.Decimal` is the safest money type; automatic OpenAPI contract; mature PDF/Excel/report libraries for later phases; clear typed validation at the boundary. |
| Database | **PostgreSQL 17** | `NUMERIC`, transactional DDL, Row-Level Security, partial/unique indexes, advisory locks, `pg_dump`/PITR. |
| Background jobs | A small in-repo runner (`python -m app.cli run-jobs [--loop N]`): idempotent job functions in `services/jobs.py`; the email outbox is drained with `FOR UPDATE SKIP LOCKED` **[P1: expiry transitions, purge, email delivery; P2+: reminders, recurring, reports]** | No extra infrastructure to operate at launch; the job functions can be moved onto Celery/ARQ/Redis later without change. |
| Payments | Razorpay behind a `PaymentGateway` interface **[P2]** | Brief requirement; abstraction keeps other gateways possible. |
| Object storage | S3-compatible behind a `FileStore` interface (local disk in dev) **[P2+]** | Private buckets + signed URLs, tenant-prefixed keys. |
| Packaging | Docker images for `api`, `web`, `worker`; Caddy reverse proxy (automatic HTTPS) | See `DEPLOYMENT.md`. |

Alternatives considered: a TypeScript-only stack (Nest/Fastify) – rejected because of float-by-default numerics
and a thinner reporting/PDF ecosystem; Django – rejected in favour of explicit SQL-level control over RLS and
transactions with SQLAlchemy and a typed OpenAPI-first API.

## 3. Runtime topology

```
Browser ──HTTPS──► Caddy (books.eghai.in)
                    ├── /            → web (Next.js)   public site, /app client app, /admin console
                    └── /api/*       → api (FastAPI)   REST, OpenAPI at /api/docs (disabled in prod unless enabled)
                                          │
                                          ├── PostgreSQL (RLS, app role has no BYPASSRLS)
                                          ├── Object storage (private)
                                          └── worker (same image as api; scheduled + queued jobs)
```

The browser only ever talks to **one origin**. In development Next.js proxies `/api/*` to FastAPI, so session
cookies are first-party (`HttpOnly`, `Secure` in prod, `SameSite=Lax`) and no CORS is required.

Three environments share one deployment but have **separate auth, cookies, layouts and permission systems**:

| Environment | Route | Identity store | Cookie |
|---|---|---|---|
| Public website | `/` | none | none |
| Client application | `/app` | `users` + `tenant_members` | `eghai_session` |
| eGhai Books Admin | `/admin` | `admin_users` (separate table, separate roles) | `eghai_admin_session` |

## 4. Backend layering

```
api/        routers: parse + authorise + call a service + shape the response. No business rules.
services/   business logic and transactions. The only layer that writes.
domain/     pure functions and constants: GSTIN validation, feature registry, permission catalogue,
            default chart of accounts. No I/O, fully unit-testable.
models/     SQLAlchemy 2 typed models (one module per domain).
core/       config, db/session + RLS context, security primitives, errors, logging, rate limiting.
```

Rules: money is computed **only** in `services/posting` (P3) and `domain/tax` (P5); no controller or frontend
component recomputes a financial figure. Services take an explicit `Actor` (who, which tenant, which scope) so
audit and RLS context are never implicit.

## 5. Identity and tenancy model

```
Tenant (customer account; the unit of subscription/licence/billing)
 ├─ Legal entity (PAN, legal name, constitution of business)
 │    └─ GST registration (GSTIN, state, type, effective date, filing frequency)   1..n
 ├─ Company (a set of books: base currency, financial year, settings)              1..n, limited by licence
 │    └─ Branch (location/godown group; optional GST registration link)            1..n
 ├─ Members (users with a tenant-level role)
 │    └─ Company access (which companies, and optionally which branches)
 ├─ Subscription (commercial relationship over time)  1 current + history
 └─ Licence (the entitlement document the engine actually evaluates)
User = global identity (email); can belong to several tenants and switches explicitly.
```

### Isolation in three layers

1. **API layer** – every tenant-scoped service call receives a `TenantContext` resolved from the *server-side
   session* (`user_sessions.active_tenant_id`/`active_company_id`), never from a client-supplied ID. Switching is an
   explicit `POST /app/switch` that verifies membership.
2. **Query layer** – tenant-owned tables carry `tenant_id` (and `company_id` where relevant) and are filtered in
   services; composite foreign keys `(tenant_id, id)` make a cross-tenant reference impossible to insert.
3. **Database layer (RLS)** – every tenant-owned table has `ENABLE` + `FORCE ROW LEVEL SECURITY`. The runtime role
   `eghai_app` is not the table owner and has no `BYPASSRLS`. Each request transaction sets
   `app.user_id`, `app.tenant_id`, `app.scope` with `set_config(..., true)` (transaction-local), re-applied after every
   commit by a SQLAlchemy `after_begin` hook. Policies call `app_tenant_id()`, `app_user_id()`, `app_is_platform()`.

Policy kinds (full matrix in `DATABASE_SCHEMA.md`):

| Kind | SELECT | INSERT/UPDATE/DELETE | Used for |
|---|---|---|---|
| `tenant` | own tenant | own tenant | company data, ledgers, vouchers, stock |
| `tenant_platform_read` | own tenant **or** platform scope | own tenant | companies, branches, GST registrations (admin can view a client profile, not edit books) |
| `tenant_read_platform_write` | own tenant **or** platform | platform scope only | subscriptions, licences, grants (a tenant can never edit its own entitlement) |

`platform` scope is set only by the admin dependency chain or by trusted internal jobs/webhooks (`system_scope()`).
**Financial tables never grant platform scope.** Admin access to a client's books requires a client-authorised,
time-limited *support session* **[P2]** that sets `app.tenant_id` for that tenant, is visibly flagged to the client,
and is audited. There is no hidden impersonation.

Limits of RLS (documented honestly): it protects against missing `WHERE` clauses and cross-tenant IDs. It does not
defend against arbitrary SQL execution by the app role; that is addressed by parameterised queries, no dynamic SQL,
and least-privilege grants.

## 6. Authentication and authorisation

* **Sessions** – opaque 256-bit random token in an `HttpOnly` cookie; only its SHA-256 is stored
  (`user_sessions.token_hash`). Idle and absolute timeouts, server-side revocation, "remember me" extends the absolute
  lifetime only. A stolen database never yields usable tokens.
* **CSRF** – double-submit: a readable `eghai_csrf` cookie must be echoed in `X-CSRF-Token` on unsafe methods; the
  value is bound to the session row. Cookies are `SameSite=Lax` as a second line.
* **Passwords** – Argon2id (`argon2-cffi`), strength policy + breached-pattern denylist, constant-time compare.
* **Account protection** – failed-login lockout and per-IP/per-email rate limits backed by `auth_events`
  (accurate across workers). Generic error messages prevent account enumeration.
* **Email verification / reset** – single-use, expiring, hashed tokens; verification also supports a 6-digit OTP.
* **2FA** – TOTP (RFC 6238); secret encrypted at rest (Fernet, key derived from `SECRET_KEY`). Mandatory for admin
  users in production (`ADMIN_REQUIRE_2FA`), optional for clients.
* **Client RBAC** – system roles (`owner`, `administrator`, `accountant`, `manager`, `salesperson`,
  `purchase_manager`, `inventory_manager`, `auditor`) are defined in code (`domain/permissions.py`); tenants add custom
  roles (`roles` + `role_permissions`). A permission is `resource:action`
  (`view|create|edit|approve|cancel|delete_draft|export|print|manage`). Company- and branch-level scope lives in
  `company_users`. Every endpoint declares `require_permission(...)`.
* **Admin RBAC** – separate fixed roles (`super_admin`, `admin`, `finance_admin`, `support_admin`, `sales_ops`,
  `auditor`) mapped to permission strings (`clients.read`, `subscriptions.grant_free`, …) in code.

## 7. Subscription and licensing engine

Three objects, deliberately separate:

* **Plan** – the catalogue entry (prices, limits, features). Admin-editable, no code change.
* **Subscription** – the commercial relationship (`trial | active | pending_payment | pending_approval |
  free_approved | grace_period | expired | suspended | cancelled | terminated`), dates, billing interval, source
  (`self_serve | admin_grant | payment | offline_payment`). History is append-only: a change creates a new current
  row and closes the old one; nothing is deleted when cancelled.
* **Licence** – the signed-off entitlement snapshot the engine evaluates: type (`trial | paid | free | lifetime |
  custom | enterprise`), unique identifier (`EGB-XXXX-XXXX-XXXX-XXXX`), start, expiry (`NULL` = lifetime), and
  `license_entitlements` rows (`feature` booleans and numeric limits, including admin "bonus" users/storage).

**Evaluation order** (`services/licensing.py`, called by dependencies, never by the frontend):

1. Tenant status (`active`? `suspended`/`terminated`/`closed` deny).
2. Licence exists and is within `[starts_at, expires_at]`, or within grace → `LicenseState`.
3. Feature entitled?
4. Numeric limits (users, companies, branches, storage) vs current usage.

`LicenseState` is **derived from dates and statuses at request time**, so correctness never depends on a scheduler
having run. A periodic job persists transitions (trial→expired, active→grace→expired) and sends reminders.
When a licence is `expired`, the configurable policy (`expiry_policy = read_only | block_all`, default `read_only`)
blocks mutating operations except an allow-list (billing, subscription, support, data export); the owner can always
reach billing and export. Data is never deleted by expiry.

**Admin grants** (`admin_grants`): free for 7/30/90 days, 6 months, 1 year, custom, or lifetime (`expires_at NULL`,
never expired by any job). A grant creates a subscription (`free_approved`) and a licence in one transaction with a
mandatory reason, and writes an audit record. Lifetime grants require the `subscriptions.grant_lifetime` permission
(super admin by default).

## 8. Money, tax and numerics

* Money: `NUMERIC(18,2)` in DB, `Decimal` in Python, strings in JSON. **Never `float`.** Quantity `NUMERIC(18,4)`,
  rates `NUMERIC(9,4)`.
* Rounding (implemented in `domain/money.py` and `domain/tax.py`, covered by `tests/test_tax_engine.py`):
  every amount is quantised to paise with `ROUND_HALF_UP` **when it is computed**, so what is stored is exactly what
  is posted. A line's `taxable = qty × rate − discount` (or backed out of a tax-inclusive price); taxes are always
  derived from the taxable value; CGST and SGST are each the half-rate on the taxable value, each rounded on its own.
  Document taxes are the **sum of the line taxes**, so HSN summaries always reconcile to the document. The grand
  total is rounded to the nearest rupee and the difference is posted to the *Round Off* ledger. The client never
  sends a tax figure (the API rejects unknown fields); the browser asks the server for a `/preview`.
* The books are double-entry and enforced **inside PostgreSQL** (migration 0004): journal lines are append-only, a
  voucher must have ≥ 2 lines with `Σ debit = Σ credit` and a total matching its debits (checked at commit by deferred
  constraint triggers), a posted voucher/invoice can only move to *cancelled* (cancellation adds mirror-image
  reversal lines dated on the original date, so the document nets to zero in its own period), and payment
  allocations can never exceed the document total. See `docs/DATABASE_SCHEMA.md` section 6.
* Numbering is gap-free: the counter row is locked `FOR UPDATE` inside the posting transaction, so a rolled-back
  posting gives its number back; a cancelled document keeps its number. Format `PREFIX/YY-YY/0001` (max 16 characters
  for GST documents, enforced).
* GST scope today (`domain/tax.py`): domestic B2B/B2C supplies at the rate chosen per item, CGST+SGST / UTGST / IGST by
  place of supply, bill of supply for unregistered/composition sellers. **Not implemented:** reverse charge,
  exports/SEZ, cess, TCS/TDS, a date-effective rate master, credit/debit notes. Whether a chosen rate or HSN is
  correct is the user's responsibility; nothing consults a government source.
* GST rates are date-effective (`gst_rates.effective_from/to`) **[Phase 5 — not built]**; place-of-supply decides CGST+SGST vs IGST.
* GSTIN validation = structure + state code + Mod-36 checksum. The UI and API label this *"format and checksum
  check"*, never "verified with GSTN". E-invoice, e-way bill and return filing are **not** claimed until an
  authorised GSP integration exists; until then the system provides JSON/CSV/Excel exports and reconciliation.

## 9. Audit trail

`audit_logs` is append-only and hash-chained per chain key (a tenant id, or `platform`):
`hash = SHA256(prev_hash ‖ canonical_json(record))`. Inserts take a transaction-level advisory lock per chain so the
chain has no forks. `UPDATE`/`DELETE`/`TRUNCATE` are revoked and blocked by trigger. `python -m app.cli verify-audit`
recomputes chains and reports the first break. Records capture actor type (`user|admin|system`), actor id, action,
entity, before/after summaries, request id and IP.

## 10. Email, files, jobs

* **Email** – everything goes through `email_outbox` (queued → sent/failed, retried by the worker) and a pluggable
  backend (`console` for dev, `smtp` for prod). Templates have code defaults with optional DB overrides
  (`email_templates`) so admin can tune wording without a deploy.
* **Files** – `FileStore` interface; keys are `tenant/<tenant_id>/<kind>/<uuid>`; downloads via short-lived signed URL
  after a permission check. Uploads: size/type allow-list, content sniffing, random names, no execution paths.
* **Jobs** – recurring: expire subscriptions/trials, send reminders, purge expired tokens/sessions, recurring
  invoices **[P7]**, backups verification. Each job is idempotent.

## 11. eGhai One integration seam

The current system is fully standalone. To avoid rebuilding later:

* `product_code = 'books'` is a first-class column on plans, subscriptions and licences.
* `tenants.external_account_id` and `users.external_subject` (nullable) are reserved for a central identity/account id.
* `app/integrations/one.py` defines two interfaces with local implementations and **no** network calls today:
  `IdentityProvider` (authenticate / resolve subject) and `EntitlementProvider` (`get_entitlements(tenant)`).
  `LocalEntitlementProvider` reads our `licenses`; a future `EghaiOneEntitlementProvider` can replace it by
  configuration. All feature/limit checks go through `EntitlementProvider`, never directly to tables.
* Licence and subscription events are written to `subscription_events`, which doubles as the outbox for a future
  event feed to a central system.

## 12. Observability

Structured JSON logs with `request_id`, `tenant_id`, `user_id`; `/api/health/live` and `/api/health/ready`
(DB reachable, migrations at head); error reporting hook (Sentry-compatible DSN via env); clients never receive raw
exceptions or SQL errors (global handler → stable error codes).

## 13. Architecture decision records (summary)

| # | Decision | Reason |
|---|---|---|
| ADR-1 | Single DB, shared schema, `tenant_id` + RLS | Operational simplicity at launch; strong isolation; schema-per-tenant is revisited only for very large enterprise tenants. |
| ADR-2 | Server-side sessions, not JWT | Instant revocation, no token contents to leak, simpler logout/suspension. |
| ADR-3 | Separate `admin_users` store | Brief requires independent admin auth/permissions; blast-radius separation. |
| ADR-4 | System roles in code, custom roles in DB | Roles that guard security can't be broken by a bad data migration; tenants still get flexibility. |
| ADR-5 | Derived licence state + persisted transitions | Correct even if jobs lag; auditable history. |
| ADR-6 | Workspace creation in one DB transaction with tracked `onboarding_drafts` | No partially provisioned tenants; user can resume. |
| ADR-7 | Plans/prices seeded by CLI, not hard-coded | Prices are commercial decisions owned by eGhai; no invented pricing in code. |

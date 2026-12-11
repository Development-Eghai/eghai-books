# eGhai Books — Testing Strategy

## 1. Principles
1. Tests run against **real PostgreSQL** (not SQLite) because RLS, constraints, triggers and `NUMERIC` behaviour are
   part of the contract.
2. The test database is built by running **the actual Alembic migrations** — if a migration is broken the suite fails.
3. Application tests connect as `eghai_app` (the unprivileged, RLS-subject role) exactly like production.
4. Every money/tax/licensing rule has a table-driven unit test; every workflow has an API-level test.
5. A phase is not complete until its tests pass and are listed in the phase report.

## 2. Layers

| Layer | Tooling | Scope |
|---|---|---|
| Unit (pure) | pytest | GSTIN structure/checksum, state codes, password policy, licence state machine, duration/expiry maths (incl. lifetime), permission resolution, hash-chain function |
| Service/integration | pytest + Postgres | provisioning atomicity and rollback, licence guard decisions, grant → subscription + licence + audit, limit enforcement |
| API (HTTP) | FastAPI `TestClient` | registration → verification → onboarding → login → dashboard; admin login → directory → grant; CSRF, cookies, lockout, rate limits |
| **Tenant isolation** | pytest, API + raw SQL | two tenants; ID/URL tampering; raw `SELECT/UPDATE/INSERT` as `eghai_app` with another tenant's context; missing-context returns zero rows; platform scope cannot write tenant data |
| Security | pytest | SQLi strings in inputs, enumeration resistance, session revocation, admin cookie cannot call client API and vice versa |
| Audit | pytest | records written for covered actions; chain verifies; tamper (superuser edit) is detected; app role cannot `UPDATE/DELETE` |
| Frontend | `tsc --noEmit`, `next build`, Playwright smoke (register wizard, login, admin grant) | type safety, build integrity, critical journeys |
| Financial (P3+) | pytest | double-entry balance property tests, rounding, GST place-of-supply matrix, FIFO/average cost, serial uniqueness, report reconciliation (TB = P&L + BS) |
| Payments (P2) | pytest | HMAC verification, duplicate webhooks, delayed webhooks, activation exactly once |
| Performance (P8) | k6/Locust + `EXPLAIN` | register queries with 1M lines, report latency budgets |
| Backup/restore (P8) | script | `pg_dump` → restore to scratch DB → row counts + audit chain verification |

## 3. Running

```powershell
# one-off per shell on a machine with a full C: drive - see README / dev notes
$env:TEMP = "$PWD\.dev\tmp"; $env:TMP = $env:TEMP

cd backend
.\.venv\Scripts\python.exe -m pytest -q          # needs TEST_DATABASE_URL / TEST_MIGRATION_DATABASE_URL in .env

cd ..\web
npm run typecheck ; npm run build                 # build must pass before the browser tests

# browser tests run against the PRODUCTION build (so the real CSP/HSTS headers apply):
$env:NODE_ENV = "production"; npx next start -p 3000          # in web\   (the API must be running on :8000)
cd ..\e2e
$env:PLAYWRIGHT_BROWSERS_PATH = "..\.dev\pw-browsers"; npx playwright test
```

The browser tests register many businesses from one IP, so start the API with `REGISTER_MAX_PER_IP_HOUR=500` for the run
(the limiter itself is covered by backend tests). They need the dev super admin in `.dev\admin.secret`
(`python -m app.cli create-admin`) and the development mail outbox (`APP_ENV=development`).

The suite's session fixture drops and recreates the `public` schema of the **test** database, runs
`alembic upgrade head` as the migrator role, then runs tests as `eghai_app`. It refuses to run if the target database
name does not end with `_test`.

**Last full run (2026-12-10, bookkeeping core):** 300 backend tests passed; `tsc --noEmit` clean; `next build` clean; 32 Playwright tests passed against the production build (public site incl. a banned-phrase guard, registration
wizard to dashboard, admin grant journey, 375 px overflow, console/CSP cleanliness, and `journey-books.spec.ts`: a new
business creates an invoice and enters opening stock through the UI, then ~25 books screens and the reports are opened and checked for errors).
If Chromium is missing, run `npx playwright install chromium` once in `e2e/`.
Financial coverage: `test_tax_engine.py` (rounding, CGST/SGST/IGST/UTGST), `test_books_flow.py`, `test_books_integrity.py`
(the database refuses unbalanced, edited or deleted postings even from raw SQL), `test_books_notes.py`,
`test_books_setup.py`, `test_books_export.py`, `test_books_stock.py` (weighted average, returns, cancellation,
opening stock in P&L / balance sheet, append-only and RLS on stock rows). Not covered: reverse charge, exports/SEZ, cess, TCS/TDS (not built).

## 4. Acceptance scenarios (master brief §29) and where they are covered

| Scenario | Status | Where |
|---|---|---|
| A Registration | ✅ automated (API) + real-browser journey | `tests/test_onboarding_flow.py` (register → verify by OTP **and** link → business/GST/preferences/plan → atomic provisioning → login → dashboard; atomic rollback after a simulated crash; resumable; idempotent) · `e2e/tests/journey-register.spec.ts` drives the 7-step wizard in Chromium to the dashboard |
| B Admin approval / free grant | ✅ | `e2e/tests/journey-admin-grant.spec.ts` (admin finds the new client, grants 90 days in the UI, the client's own session shows `free_approved`/Professional/89-90 days, audit entry visible) · `tests/test_admin_grants.py` — 90-day grant without payment, all durations, lifetime (survives the expiry job run 50 years ahead), custom, reason mandatory, only Super Admin may grant lifetime, audit records |
| C Paid subscription | ⬜ Phase 2 | needs Razorpay credentials |
| D Expiration | ✅ | `tests/test_licensing_state.py` (pure state machine, 30+ cases) · `tests/test_licensing_api.py` (expired trial → read-only, data intact, billing reachable, grace period, `block_all` policy, idempotent expiry job, extension restores access) |
| E Multi-tenancy | ✅ API **and database** | `tests/test_tenant_isolation.py` — tampered IDs/headers/params, removed members, invitation tokens, then raw SQL as `eghai_app` on 21 tables (no context ⇒ zero rows, cross-tenant UPDATE/DELETE ⇒ 0 rows, cross-tenant INSERT ⇒ RLS error, composite FKs, tenants cannot write their own entitlements, platform scope cannot touch books). **Mutation-checked:** weakening the RLS policy makes 13 tests fail. |
| F Accounting, G GST calc, H Inventory, I Barcode, J Serial | ⬜ Phases 3–6 | GSTIN structure/checksum (part of G) is done: `tests/test_gst.py` |
| K Permissions | ✅ | `tests/test_permissions_api.py` — salesperson gets no financial figures and 403 on restricted screens; accountant/auditor/inventory manager/custom role/owner protection |
| L Admin | ✅ | `tests/test_admin_grants.py` — directory filters and dashboard tiles use one definition (expired trial, grace, lifetime cases), future-dated grants refused while access is live, extend refused after termination, directory search/filters/pagination, profile, grant, extend, change plan, bonus limits, suspend/reactivate, licences, plans, approval workflow, read-only auditor |
| M Audit | ✅ | `tests/test_audit.py` — events for company/GST/user/role/admin actions, failed logins survive rollback, hash chain verifies, **tampering by the table owner is detected**, no forks under 10 concurrent writers |
| N Backup | ✅ drill run on the dev DB | `scripts/backup-restore-drill.ps1` — dump → restore into scratch DB → identical row counts for all 41 tables → FORCE RLS preserved → audit chains verified on the restored DB. Production script `deploy/backup.sh` is untested on a host. |

Cross-cutting: `tests/test_auth_security.py` (lockout, enumeration resistance, CSRF, Origin check, session revocation, password reset,
change password, TOTP, admin/client cookie separation, admin 2FA enforcement), `tests/test_domain_units.py` (durations in IST,
financial-year maths, password policy, permission catalogue, production-config guard, dev-routes-not-mounted, email header injection),
and the eGhai One provider seam (`test_licensing_api.py::test_entitlements_come_through_the_eghai_one_provider_seam`).

## 5. Definition of done per change
Unit + API tests added/updated, migrations apply cleanly from empty **and** from the previous head, `pytest` green,
`tsc` + `next build` green, `docs/` updated, no new unauthenticated or un-permissioned endpoint.

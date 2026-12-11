# eGhai Books — Security

No legal or regulatory certification (ISO 27001, SOC 2, etc.) is claimed. This document describes controls that are
implemented, what remains, and design intent toward Indian data-protection obligations (Digital Personal Data
Protection Act, 2023 and rules). Counsel must review before any compliance statement is published.

## 1. Threat model summary

| Threat | Primary controls |
|---|---|
| Cross-tenant data access (IDOR, URL/ID tampering) | Server-resolved tenant from session; composite FKs; PostgreSQL RLS (`FORCE`), non-owner app role; explicit cross-tenant tests |
| Account takeover | Argon2id, lockout + rate limits, generic errors, verified email, TOTP, session revocation, reset-token hashing |
| Privilege escalation (client→admin, role abuse) | Separate admin identity store/cookie/layout; permission checks per endpoint; admin permissions in code |
| Subscription bypass | Entitlements evaluated server-side on every guarded request; plans/licences writable only in platform scope (RLS) |
| Payment fraud | Backend signature verification + idempotent webhook processing before any activation (P2) |
| Silent admin access to books | No impersonation; time-limited client-authorised support sessions with visible banner + audit (P2); financial tables have no platform policy |
| Tampering with history | Append-only, hash-chained audit logs; immutable posted vouchers; reversals only |
| Injection / XSS / CSRF | Parameterised SQLAlchemy only; Pydantic validation; React escaping + CSP; double-submit CSRF + `SameSite` |
| Secret leakage | Env-only secrets, `.env` gitignored, startup refuses weak/default secrets in production |

## 2. Implemented controls (Phase 1)

**Passwords** – Argon2id; minimum 10 chars with mixed classes and a common-password/ personal-info denylist; never
logged; hashes upgraded on login if parameters change.

**Sessions** – 256-bit opaque token, SHA-256 at rest, `HttpOnly`, `Secure` (prod), `SameSite=Lax`; client idle timeout
(12 h) and absolute timeout (14 d with remember-me, otherwise 24 h); admin console idle 60 min / absolute 12 h; logout and password change revoke sessions; suspended
tenants/users are rejected at request time, not at next login.

**CSRF** – session-bound double-submit token (`X-CSRF-Token`) required on all unsafe methods of authenticated endpoints.
Every unsafe request is additionally rejected if its `Origin`/`Referer` is not an allowed origin (this also covers the
pre-session endpoints: login, register, reset).

**Brute-force and abuse** – `auth_events`-backed limits: 5 failed logins per account+IP window → 15 min lockout;
per-IP limits on register, verify, resend, forgot-password, contact, GSTIN check. Login and password-reset responses do
not reveal whether an email exists. **Known trade-off:** sign-up *does* tell a visitor that an address is already
registered (clearer UX for genuine users); it is rate limited per IP and per address to limit enumeration.

**Email verification / reset** – random single-use tokens (hashed), 24 h verification / 1 h reset expiry, OTP attempt
cap (5), resend cooldown.

**2FA** – TOTP with encrypted-at-rest secret; mandatory for admin users in production.

**Authorisation** – `require_permission()` on every client endpoint; admin permission strings per endpoint; failed
checks return 403 with a stable error code and are logged.

**Tenant isolation** – see `ARCHITECTURE.md` §5; verified by `tests/test_tenant_isolation.py` (API-level and
raw-SQL RLS-level, including attempts to read/write another tenant's company, branch, subscription and audit rows).

**Audit** – hash-chained, append-only; see `ARCHITECTURE.md` §9. Covered events in Phase 1: register, verify, login,
logout, failed login, password reset/change, user invite/role change/deactivate, company/GST changes, workspace
provisioning, every admin action (approve, reject, suspend, reactivate, grant, extend, plan change, limit change,
licence issue, notes, admin user changes).

**Transport / headers** – HTTPS only in production (Caddy auto-TLS, HSTS); `Content-Security-Policy`,
`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options: DENY` set by the web layer.

**Errors** – stable error codes; no stack traces, SQL text or constraint names to clients; details only in logs.

**Secrets** – `.env.example` documents variables; production start fails if `SECRET_KEY` is default/short; DB
credentials separated per role.

## 3. Planned controls

| Control | Phase |
|---|---|
| Razorpay HMAC verification, webhook idempotency, amount/currency reconciliation | 2 |
| Client-authorised support sessions | 2 |
| Secure uploads: size/type allow-list, magic-byte sniff, AV hook, private storage, signed URLs | 2+ |
| Backup encryption, retention, scheduled restore drills | 8 (`deploy/backup.sh` written but untested on a host; the Windows drill `scripts/backup-restore-drill.ps1` has been run — see TESTING_STRATEGY) |
| Dependency and container scanning in CI, SBOM | 8 |
| Penetration-style tenant isolation suite across all new tables | each phase, final in 8 |
| Backup codes for TOTP, WebAuthn | post-launch |

## 4. Data protection by design (India)

* **Purpose limitation / minimisation**: only fields needed for accounting, GST and billing are collected.
* **Notice and consent**: terms and privacy acceptance are recorded with version and timestamp; marketing consent is
  separate (not bundled).
* **Rights** *(status: NOT yet implemented in Phase 1)*: tenant data export (CSV/Excel/JSON) and an account-closure
  workflow are planned for Phases 2–3; the retention setting `retention_days_after_closure` already exists in
  `system_settings`. Correction of business/user details is available in Settings today. Statutory retention of
  accounting records will be respected: closure will anonymise personal data where allowed but will not silently delete
  books.
* **Security safeguards**: controls above; breach-response runbook outline in `DEPLOYMENT.md` §9.
* **Data location**: deployment guidance recommends India-region hosting; the application stores nothing outside the
  configured database/object store.
* **Children / sensitive categories**: not targeted; no payment card data is stored (Razorpay hosted checkout).

## 5. Responsible handling in development

Never commit `.env`; rotate any secret that appears in logs; use the private dev cluster (`.dev/`) rather than shared
databases; the dev-only `/api/dev/*` helper endpoints (mail outbox viewer) are mounted **only** when
`APP_ENV=development`.

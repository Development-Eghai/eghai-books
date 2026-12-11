# eGhai Books — Product Requirements

**Product:** eGhai Books · **Family:** eGhai One · **Owner:** eGhai | ஈகை · **Domain:** https://books.eghai.in
**Positioning:** "Complete Business Accounting. One Simple Platform." / "Your Business Finances, Simplified."

This document turns the master brief into numbered, testable requirements and records the product decisions taken
where the brief was ambiguous. `Pn` = delivery phase (see `IMPLEMENTATION_ROADMAP.md`).

## 1. Users

| Persona | Needs |
|---|---|
| First-time business owner | Register without help, guided setup, plain-language labels, fast invoicing. |
| Accountant | Real double-entry, GST accuracy, ledgers, registers, keyboard-first entry, audit trail. |
| Sales / inventory / purchase staff | Restricted, role-scoped access; barcode-driven billing. |
| Auditor | Read/export access, immutable history. |
| eGhai staff (Super Admin, Admin, Finance, Support, Sales-Ops, Auditor) | Operate the business: clients, plans, licences, payments, support — without silently reading client books. |

## 2. Functional requirements

### 2.1 Public website (P1)
- FR-PUB-1 Pages: home, features, pricing, industry solutions (retail, wholesale, distribution, electronics, CCTV &
  security, manufacturing, service providers), product demonstrations, about, contact, FAQs, login, register / free
  trial, privacy, terms, refund & cancellation, data protection, help centre.
- FR-PUB-2 Pricing renders **live plan data** from the API (monthly/annual toggle, limits, trial, GST note).
- FR-PUB-3 **No** fake testimonials, client counts, ratings, certifications, or claims of live GSTN verification,
  e-invoice or return filing.
- FR-PUB-4 CTAs: Start Free Trial, Create Your Account, Explore Features, Login. Contact form persists messages.

### 2.2 Registration and onboarding (P1)
- FR-ONB-1 Step 1 account: name, email (unique, verified), mobile, password (+confirm, strength rules), country,
  terms/privacy acceptance. Rate-limited, duplicate-safe.
- FR-ONB-2 Email verification by link **or** 6-digit OTP; resend with cooldown.
- FR-ONB-3 Step 2 business: names, constitution, industry, address (state, district, city, PIN), contact, FY start,
  currency, language, time zone.
- FR-ONB-4 Step 3 GST: registered?, type, GSTIN (format + state + checksum validation), state, effective date, filing
  frequency, composition; multiple registrations supported after setup.
- FR-ONB-5 Step 4 preferences (inventory, products/services, barcode, serials, branches, batch/expiry, cost centres,
  purchase, payroll) → configure the initial workspace.
- FR-ONB-6 Step 5 plan: show plan limits/price/interval/taxes; trial or paid.
- FR-ONB-7 Step 6 provisioning is **atomic** (tenant, legal entity, company, branch, owner, default groups, ledgers,
  voucher types, stock group, units, FY, GST registration, subscription, licence, settings). Progress is persisted in
  `onboarding_drafts`; failures leave no half-built tenant and the user can resume.
- FR-ONB-8 Guided first-time checklist on the dashboard (business details, GST, customers, suppliers, products,
  opening stock, opening balances, first invoice) — items for later phases show as "available in a later release"
  rather than fake progress.

### 2.3 Subscriptions and licensing (P1; payments P2)
- FR-SUB-1 Admin CRUD/deactivate/reorder plans; prices, limits, features, trial days, GST treatment all data-driven.
- FR-SUB-2 Statuses: Trial, Active, Pending Payment, Pending Approval, Free Approved, Grace Period, Expired,
  Suspended, Cancelled, Terminated.
- FR-SUB-3 **Grant free access**: 7/30/90 days, 6 months, 1 year, lifetime, custom; plan or custom entitlements;
  mandatory reason; start/expiry; approval; audited; client sees an active subscription and is never prompted to pay.
  Lifetime never expires automatically.
- FR-SUB-4 Admin actions: activate, approve, reject, extend, renew, upgrade/downgrade, suspend, reactivate, cancel,
  terminate, change plan, modify limits, bonus users/storage, toggle features. History is never deleted.
- FR-LIC-1 Server-side entitlement checks: tenant active, subscription/licence valid, feature included, user/company/
  storage limits, suspension. Frontend visibility is cosmetic only.
- FR-LIC-2 Licence types: trial, paid, free, lifetime, custom, enterprise; unique licence id; issuer, reason, history.
- FR-LIC-3 On expiry: no deletion; renewal notice; configurable restriction policy; owner keeps billing + export access.
- FR-PAY-1..9 (P2) Razorpay orders, backend signature verification, webhook idempotency, failure/cancel handling,
  invoices, refunds, offline payment recording (audited), admin payments dashboard.

### 2.4 Client application (P1 shell; modules P3–P7)
- FR-APP-1 Dashboard from real records only; empty states explain why a figure is unavailable. Company/branch switcher,
  date and FY filters (P3+ for financial figures).
- FR-APP-2 Settings: business profile, GST configuration, users & roles, subscription, licence, billing (P2).
- FR-APP-3 Users: invite, activate/deactivate, roles (owner, administrator, accountant, manager, salesperson,
  purchase manager, inventory manager, auditor, custom), module/transaction/company/branch scope; limit-checked.
- FR-APP-4 Sidebar navigation per the brief (collapsible groups); mobile drawer; global search/command palette (P1
  shell, indexed entities grow per phase).

### 2.5 Accounting, GST, sales, purchase, inventory, banking, reports (P3–P7)
Requirements are exactly as written in sections 9–16 of the master brief and are not restated. Cross-cutting rules that
every one of these modules must satisfy:
- FR-ACC-1 Every posting is balanced double-entry via the single posting engine; posted records are immutable and
  corrected by reversal; duplicate voucher numbers, duplicate serials, cross-tenant references, unbalanced entries and
  prohibited negative stock are rejected by the database/service, not only the UI.
- FR-ACC-2 Reports support date/company/branch filters, grouping, sorting, search, PDF/Excel/CSV export, print, and
  drill-down to vouchers.
- FR-GST-1 Rates are date-effective and per item; place of supply drives CGST+SGST vs IGST; warnings for missing data.
- FR-INV-1 USB HID barcode scanners (keyboard wedge) work in any focused input; Enter suffix commits a scan.

### 2.6 eGhai Books Admin (P1)
- FR-ADM-1 Separate login, layout, roles, cookie, TOTP.
- FR-ADM-2 Dashboard: registered/active/trial/paid/free-approved/expired/suspended clients, new registrations; revenue
  metrics appear when payments exist (P2) — never invented.
- FR-ADM-3 Client directory (columns/filters per brief) and client profile (account, business, GST, users, companies,
  branches, subscription, licences, login activity, audit history, internal notes).
- FR-ADM-4 Actions: approve/reject, activate, suspend, reactivate, grant free access, extend, change plan, entitlement
  changes, secure password-reset email, internal notes.
- FR-ADM-5 No invisible impersonation. Any access to client books requires a client-authorised, time-limited,
  visible, audited support session (P2).

### 2.7 Security, audit, privacy (all phases)
See `SECURITY.md`. Audit coverage list from the brief is mandatory; privacy policy, terms, data export, account
closure and retention configuration are provided (legal text is a **draft for eGhai's counsel to review** — no legal
or regulatory certification is claimed).

## 3. Non-functional requirements
Server-side pagination everywhere; indexed tenant queries; responsive desktop-first UI usable on tablet/mobile;
WCAG-minded contrast and keyboard access; structured logs, health checks, OpenAPI docs; automated tests for money,
tax, licensing and isolation; reproducible migrations; separate dev/prod configuration; no secrets in code.

## 4. Product decisions taken where the brief was open

| # | Decision | Why |
|---|---|---|
| D1 | New self-serve accounts are **auto-approved** into a trial; a system setting `require_account_approval` switches to manual approval (`pending_approval`). | Brief wants self-service start *and* an Approve/Reject admin action. |
| D2 | Default trial length 14 days, editable on the Free Trial plan and by admin per client. | Brief says "configurable"; value is a placeholder, not a commercial claim. |
| D3 | Paid plan **prices are placeholders** seeded as `draft`; eGhai sets real prices in the admin console. | Pricing is a commercial decision. |
| D4 | Default expiry policy: **read-only** after grace (view/export/billing allowed, new transactions blocked). | Protects client data access, still drives renewal. |
| D5 | Lifetime grants need `subscriptions.grant_lifetime` (Super Admin by default). | Irreversible commercial commitment. |
| D6 | GSTIN checks are labelled "format and checksum check", never "verified". | No authorised GSTN integration exists yet. |
| D7 | Phase 1 dashboard shows real counts/setup progress; financial KPIs show an explanatory empty state until the posting engine exists (P3). | Never display fabricated figures. |
| D8 | Email in development uses a console backend + outbox table; real SMTP is configuration only. | No credentials were supplied. |

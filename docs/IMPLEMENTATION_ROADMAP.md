# eGhai Books — Implementation Roadmap

A phase is **complete only when** backend, database migrations, frontend, permissions, validations **and tests**
all work. "Frontend exists" never counts. Status below is maintained honestly; see the phase report at the end of
each phase for evidence.

Legend: ✅ done and tested · 🟡 partly done (see notes) · ⬜ not started

## Phase 1 — Foundation (first vertical slice)

| Item | Status | Notes |
|---|---|---|
| Project structure, config, `.env.example` | ✅ | Backend, web, e2e, scripts, deploy, docs. No secrets in the repo; the production-config guard refuses to start with dev defaults (tested). |
| Docker files (`Dockerfile`s, `docker-compose.yml`, Caddy, backup script) | 🟡 | **Written but never run** - Docker is not installed on the build machine. Treat as a starting point until a first `docker compose up` is done. |
| Database, Alembic migrations, RLS policies, role separation | ✅ | 41 tables, migrations `0001`-`0002`; runtime role is non-owner `NOBYPASSRLS`; `/health/ready` fails if that is not so. Mutation-checked: breaking a policy fails 13 isolation tests. |
| Client auth: register, email verify (link + OTP), login, logout, reset, sessions, CSRF, lockout | ✅ | Argon2id, opaque server-side sessions, double-submit CSRF + Origin check, lockout, TOTP. |
| Real e-mail delivery | 🟡 | The SMTP backend is implemented but has **not been run against a real mail server**. Dev uses the console backend + `/api/dev/outbox`. Needs `SMTP_*` credentials. |
| Multi-tenancy: tenant / legal entity / company / branch / GST registration, switcher | ✅ | Composite tenant FKs + RLS; tenant context is set only after membership is verified. |
| Onboarding wizard (7 steps incl. account + verify, resumable) + atomic workspace provisioning | ✅ | Reload resumes; provisioning is one savepoint and idempotent; rollback tested. Driven end to end in a real browser by Playwright. |
| Default groups, ledgers, voucher types, units, stock groups, financial year | ✅ | Seeded per tenant at provisioning. No vouchers can be posted yet (Phase 3). |
| Trial activation, plans, licence engine, entitlement guard, expiry policy | ✅ | State is derived from dates on every request; read-only/blocked is enforced server-side; lifetime never expires. Plans and prices are seeded **placeholders** - set real prices before launch. |
| Admin auth (separate), TOTP, admin RBAC | ✅ | Separate store/cookies/roles. 2FA is enforceable with `ADMIN_REQUIRE_2FA`; **no QR code** (secret shown as text) and **no TOTP replay protection yet**. |
| Admin: dashboard, client directory, client profile, approve/suspend/reactivate | ✅ | Directory filters and dashboard tiles share one definition (regression-tested). Directory status filters are evaluated in Python (fine to a few thousand clients). |
| Admin: grant free access (7/30/90d, 6m, 1y, lifetime, custom), extend, change plan, limits | ✅ | Reason required (>= 10 chars) and audited; lifetime needs Super Admin. A future-dated grant is refused while the client still has working access. |
| Admin: plans CRUD, licence issuance, audit log viewer + chain verification | ✅ | Manual licences need a payment reference for paid types. Hash chain verified in the UI; tamper detection tested even for the table owner. |
| Client: dashboard (real data only), setup checklist, business profile, GST config, subscription/licence view, users & roles | ✅ | Financial tiles show "not available yet" - never zeros or samples. GSTIN check is format + checksum only and says so. |
| Client: data export, account closure, support sessions | ⬜ | Not implemented (documented in SECURITY.md). Needed before launch. |
| Public website (all required pages), pricing from live plan data | ✅ | 17 routes + sitemap/robots/404. No testimonials, counts or ratings. Legal pages are **drafts for counsel review**; hosting location, retention, refund window, jurisdiction and grievance officer are left as "to be specified". |
| Contact form | 🟡 | Stored in the database with rate limiting and a honeypot. Nothing notifies staff of new messages yet; there is no inbox screen in the admin console. |
| Tests | ✅ | 195 backend tests (real PostgreSQL) + 30 Playwright tests against the production build. See TESTING_STRATEGY.md. |

## Phase 2 — Commercial system
Razorpay orders/verification/webhooks (idempotent), payment transactions, subscription invoices (PDF), renewals and
grace handling, client billing dashboard, offline payment recording, refunds, email notification templates +
outbox worker, admin payments dashboard, support tickets and client-authorised support sessions.
**Needs:** Razorpay key id/secret/webhook secret, SMTP credentials.

## Phase 3 — Core accounting  (core built 2026-12-10; see status below)
Account groups/ledgers UI, double-entry posting engine, voucher types and numbering series, draft/post/cancel/reverse,
financial years and closing, Trial Balance, P&L, Balance Sheet, Day Book, ledger statements, cash flow. Dashboard
KPIs switch on (they are computed from journal lines — nothing fabricated).

| Item | Status | Notes |
|---|---|---|
| Posting engine (`services/posting.py`) | ✅ | one code path writes every voucher; validated, numbered gap-free, audited |
| DB-enforced integrity (migration 0004) | ✅ | balanced vouchers, append-only journal, frozen posted documents, allocation cap — tested under the runtime role |
| Ledgers + groups UI/API, opening balances | ✅ | party ledgers managed from the party; standard ledgers protected |
| Journal, contra, expense vouchers; cancel by reversal | ✅ | |
| Ledger statement, trial balance, P&L, balance sheet, day book | ✅ | opening / closing stock at weighted average (since 0006); profit derived (no year-end closing entries), unbalanced openings reported |
| Dashboard KPIs from the journal | ✅ | same functions as the reports |
| **Financial-year closing / lock** | ❌ | closed years are respected if one exists, but there is no screen/endpoint to close a year |
| **Cash-flow statement, cost centres, voucher-series settings UI** | ❌ | numbering series are seeded defaults only |

## Phase 4 — Sales and purchase  (core built 2026-12-10)
Customers, suppliers, sales invoices, purchase bills, receipts/payments with allocation, credit/debit notes,
quotations/orders, A4 and thermal PDF invoices, registers, ageing.

| Item | Status | Notes |
|---|---|---|
| Customers / suppliers / items | ✅ | GSTIN format + checksum only; products carry stock (Phase 6 core) |
| Sales invoices & purchase bills: draft → post → cancel | ✅ | server computes all tax; `/preview` for live totals; party/seller snapshots frozen at posting |
| Receipts / supplier payments with allocation | ✅ | auto-allocate oldest first or choose; concurrent payments serialised |
| Registers, receivables/payables ageing | ✅ | |
| Printable invoice (browser print / Save as PDF) | ✅ | **no server-side PDF generation, no thermal layout** |
| **Credit notes, debit notes, returns** | ❌ | the only way to correct a posted document today is cancel (when no payment is applied) |
| **Quotations, sales/purchase orders, delivery notes** | ❌ | |
| **Email/WhatsApp sending of invoices** | ❌ | |

## Phase 5 — GST  (partially built)
Date-effective rate master, HSN/SAC, place of supply, CGST/SGST/IGST, reverse charge, ITC, GSTR-1/3B data
preparation and exports, HSN summary, ITC reconciliation. E-invoice/e-way bill **only** via an authorised GSP
(credentials required); otherwise export-based workflows.

| Item | Status | Notes |
|---|---|---|
| Place of supply → CGST+SGST / UTGST / IGST, per-line rounding, bill of supply | ✅ | rate is chosen per item by the user |
| GST summary (output vs input by head, B2B/B2C, HSN summary) | ✅ | **a summary, not a return; nothing is filed** |
| **Date-effective rate master, HSN validation against a master** | ❌ | the app cannot tell you a rate/HSN is wrong |
| **Reverse charge, exports/SEZ, cess, TCS/TDS, ITC eligibility/blocked credits** | ❌ | |
| GSTR-1 (tables + Offline Tool JSON) and GSTR-3B figures, prepared from the books | ✅ | **prepared, never filed**; Table 8 / exports / RCM / cess / amendments left to the portal |
| **GSTR-2B / ITC reconciliation, e-invoice, e-way bill** | ❌ | e-invoice / e-way bill need an authorised GSP — never claimed |

## Phase 6 — Inventory and barcode
**Core built (2026-12-10, migration 0006):** append-only `stock_movements` written by posting/cancelling invoices, bills and
"Goods returned" notes; opening stock and adjustments (`stock_adjustments`, PS numbering); stock summary with reorder/negative
flags; item stock ledger; weighted-average valuation derived on read; opening/closing stock in P&L and balance sheet
(periodic method, opening stock entered = capital brought in); stock CSVs in the export. Tests: `test_books_stock.py`.
**Stock groups (2026-12-10, migration 0007):** nested Tally-style groups under the seeded "Primary" root (`/app/inventory/groups`);
products pick a group (`items.stock_group_id`, FK same company, never on services); stock summary filters by group (sub-groups
included) and subtotals by group; `stock_groups.csv` + group column in `items.csv`.
**Also 2026-12-10:** CSV import of items with opening stock (`/app/inventory/products/import`, all-or-nothing, sample file, creates
missing stock groups; `item_import.py`); global record search (`/app/search`, permission-filtered); compact Tally-style line table on
documents; invoice "How to pay" block (bank ledger + UPI ID from Settings → Business profile, live UPI QR for the balance due) and
received / balance due on the printed invoice; Email / WhatsApp buttons open the user's own app (nothing is sent by eGhai Books).
Business logo (migration 0008 `company_logos`, PNG/JPEG/WebP ≤ 300 KB checked by file signature, tenant RLS) shown in the
top bar and on sales documents; ▲▼ steppers on number fields (`components/ui/stepper.tsx`); help for every screen
(`lib/moduleHelp.ts`): ⓘ in the sidebar, "?" page help in the top bar, `/app/help` guide, and "Using eGhai Books" in the
public Help Centre.
**Not built:** stock categories, warehouses/godowns, transfers, batches/expiry, serial numbers, barcodes, FIFO, stock journals/manufacturing.

Products, units, warehouses, stock movements, FIFO/weighted-average costing integrated with the posting engine,
USB HID barcode scan-to-add/find/count, label printing, serial numbers and warranty lookup.

## Phase 7 — Advanced
Banking and CSV reconciliation, cost centres, batch/expiry, multi-branch and multi-company, stock journals and
manufacturing, recurring transactions, advanced reports and background report generation.

## Phase 8 — Production readiness
Security review, penetration-style tenant isolation tests, financial calculation test pack, webhook tests, load tests,
real backup + restore drill, monitoring, final documentation.

## External dependencies and credentials

| Integration | Needed for | Environment variables | Phase |
|---|---|---|---|
| PostgreSQL 17 | everything | `DATABASE_URL`, `MIGRATION_DATABASE_URL` | 1 |
| SMTP provider | verification/reset/notification email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `EMAIL_FROM` | 1 (dev uses console backend) |
| Razorpay | paid subscriptions | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | 2 |
| S3-compatible storage | attachments, invoices, backups | `STORAGE_*` | 2+ |
| GST Suvidha Provider (optional) | e-invoice, e-way bill, return filing | provider-specific | 5, optional |
| Error monitoring (optional) | production | `SENTRY_DSN` | 8 |
| eGhai Books official brand assets | marketing site | uses supplied logo as-is | 1 |
- 2026-12-10: eGhai logo enlarged across site/app/admin; client logo + name block at top of the app sidebar (initials + "Add your logo" until uploaded); loading screen shows the client's logo + name (remembered in localStorage `eghai.brand`, cleared on sign-out).
- 2026-12-10: Legal pages rewritten as complete documents (Terms, Privacy, Refund & Cancellation, Data Protection incl. processor commitments). Operator facts in web/src/components/marketing/content/legal-entity.ts; draft banner + footer note disappear once required fields are filled.
- 2026-12-10: Barcode scanning (migration 0009 items.barcode, unique per company; GET /app/items/by-barcode; scan box on invoices/bills adds item or +1 qty; CSV import/export column; search by barcode; feature.barcode now built + baseline). Legal draft banners removed. Next candidate: public REST API with API keys + developer docs (user asked).
- 2026-12-10: Dashboard overview redesigned: 4 icon KPI tiles, monthly sales vs purchases column chart (validated blue/orange, tooltip, table view), panels for who-owes-whom, GST this year, cash/bank/stock. Fixed stale 'Stock not tracked' (stock_value now real); dashboard returns monthly[] matching P&L.

### 2026-12-10 — Public API v1 + developer guide
- API keys (Settings → API keys, owner/admin): `egb_` keys, SHA-256 hash stored only, shown once; read / read & write; one company; optional expiry; revoke; last used. A key acts as its creator (their current role, cut to the key's scope). Needs `feature.api_access` (Enterprise, or add per client in admin → limits).
- `/api/public/v1`: me, units, ledgers, items (+by-barcode, create/update), stock, customers/suppliers, sales-invoices/purchase-bills (list/get/create/post/cancel), receipts/payments. 120 req/min per key (429 + Retry-After), Idempotency-Key on creates (24 h), strict input, standard error body with request_id. OpenAPI at `/api/public/v1/openapi.json`.
- Migration 0010 (api_keys with RLS + p_resolve policy, api_idempotency). Tests: tests/test_public_api.py.
- Public guide at /developers (footer + sitemap): quick start (curl/Node/Python), basics, errors, retries, security, endpoint reference with real examples, online-order recipe, limits, versioning.
- Not in v1: webhooks, PDFs, credit/debit notes, journals, reports.

### 2026-12-11 — Quotations (estimates) + Convert to invoice
- Sales → Quotations: numbered on save (own series QTN/yy-yy/0001, editable under Settings → Numbering), same GST engine as invoices, no ledger/stock/GST-return effect. Status open / accepted / declined; shown stage adds expired (past Valid until) and converted.
- Convert to invoice: one draft sales invoice dated today (due date from the customer's credit period), linked both ways (invoices.quotation_id). Only one live invoice per quotation; deleting the draft or cancelling the invoice frees it.
- Print / Save as PDF ("QUOTATION — a price offer, not a tax invoice"), Email / WhatsApp, Ctrl+K search, dashboard quick action, help entry. Permission `quotation` now visible; Salesperson can also edit quotations.
- Migration 0011 (quotations, quotation_lines with RLS; invoices.quotation_id). Tests: tests/test_quotations.py (4), e2e/tests/journey-quotation.spec.ts.
- Not yet: quotations in the public API, sales orders, delivery notes.

### 2026-12-11 — Recycle Bin (recoverable deletes)
- Every delete now moves the record to the Recycle Bin for 30 days: customers / suppliers (with their ledger), products & services, ledgers, account groups, stock groups, quotations, draft invoices / bills / credit & debit notes (with lines), custom roles.
- How: rows are copied to `recycle_bin` (JSONB, parents first) and removed from their tables, so no list, report, search, GST figure or export can include a deleted record. Restore re-inserts the same rows with the same ids in a savepoint; clashes (name reused) or missing parents (group deleted too) are refused with a plain message.
- New deletes: products (if unused anywhere, drafts included), ledgers (no entries, no opening balance, not standard, not a party's, not the invoice "How to pay" account), quotations (if never converted). Customers / suppliers with an opening balance or quotations are no longer deleted silently.
- Never deleted: posted documents and vouchers (cancelled instead), users, invitations, subscriptions.
- Settings → Recycle Bin: search, filter by type, Restore (needs the record's create permission), Delete for good / Empty (permission `recycle_bin:manage`: owner & administrator). Expired entries are purged nightly (jobs.purge_expired_data) and whenever the bin is opened. Audit: *.deleted (recycle_bin: true), recycle_bin.restored / purged / emptied.
- Migration 0012. Tests: tests/test_recycle_bin.py (4), e2e/tests/journey-recycle-bin.spec.ts.

### 2026-12-11 — GST Returns (GSTR-1 / GSTR-3B prepared from the books)
- GST › GST Returns (`/app/taxation/gst-returns`), API `GET /app/reports/gstr-1` and `/gstr-3b` (`gst_report:view`, `feature.gst`); service `app/services/gst_returns.py`. No migration.
- One GSTIN (Regular only; composition / others get a plain "not needed" message), monthly or quarterly (QRMP); default = last finished month / quarter.
- GSTR-1 from posted sales invoices + credit notes: 4A B2B, 5 B2C large (inter-State > ₹1 lakh from 1 Aug 2024, ₹2.5 lakh before), 7 B2C others (credit notes on small B2C invoices net into it), 9B CDNR / CDNUR (B2CL only), 12 HSN (B2B / B2C parts from Jan 2025; services UQC NA, qty 0), 13 documents issued by series incl. cancelled. JSON in the Offline Tool format (`version` GST3.2.2 — a constant in the service; the format was taken from public descriptions, not a GSTN schema, so the page tells users to check it in the Offline Tool).
- Left out of the file on purpose and shown on screen: Table 8 (0% lines / bills of supply — books can't say nil vs exempt vs non-GST), exports/SEZ, RCM, cess, advances, e-commerce, amendments. Checks: missing HSN, invoice numbers > 16 chars, negative Table 7 rows, drafts in period, nil return.
- GSTR-3B: 3.1(a)/(c), 3.2 (unregistered / composition by place of supply), 4A(5) bills − debit notes, 4C, 5 (composition / 0% inward); untracked boxes say so. CSV + print. No 3B JSON (filled on the portal).
- Tests: tests/test_gst_returns.py (3, hand-worked figures). Marketing copy (features, FAQ, industries, about) updated: prepares, never files.


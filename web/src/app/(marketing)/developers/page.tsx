import type { ReactNode } from "react";
import Link from "next/link";
import { Badge, Card } from "@/components/ui/layout";
import { ButtonLink } from "@/components/ui/button";
import { CodeBlock } from "@/components/marketing/code-block";
import { Container } from "@/components/marketing/section";
import { DocsNav, DocsSearch, type DocGroup, type SearchEntry } from "@/components/marketing/docs";
import { pageMetadata } from "@/components/marketing/seo";
import {
  API_BASE, API_CHANGES, API_VERSION, ENDPOINT_GROUPS, ERROR_CODES, LINE_FIELDS, RATE_PER_MINUTE, type Endpoint, type Param,
} from "@/components/marketing/content/developers";

export const metadata = pageMetadata({
  title: "Developers: eGhai Books API",
  description:
    "Connect your online shop, POS or other software to eGhai Books: read and create products, customers, suppliers, sales invoices, purchase bills, receipts and payments, and read GSTR-1 and GSTR-3B, with a simple REST API.",
  path: "/developers",
});

/** Every section of the page, with words for the search box. */
const SECTIONS = {
  start: [
    { id: "overview", title: "What you can do", text: "Uses: online shop, POS, website catalogue, CRM, spreadsheets. REST over HTTPS with JSON, any language." },
    { id: "start", title: "Before you start", text: "Plan with API access, create an API key in Settings, read only or read and write access, copy the egb_ key once." },
    { id: "first-request", title: "Your first request", text: "Authorization Bearer header, curl, JavaScript Node.js fetch, Python requests, GET /me." },
    { id: "basics", title: "The basics", text: "Base address, sign in, JSON format, amounts as strings, dates YYYY-MM-DD, ids, lists limit offset paging, strict input, rate limit, audit log." },
    { id: "errors", title: "Errors", text: "Error body code message fields request_id, status codes 401 403 404 409 422 429 500." },
    { id: "retries", title: "Safe retries", text: "Idempotency-Key header, retry without duplicates, Idempotent-Replayed, 24 hours." },
    { id: "security", title: "Keeping keys safe", text: "Server only, environment variables, one key per program, revoke a leaked key, expiry." },
  ],
  more: [
    { id: "recipe", title: "Example: an online order", text: "Full flow: find or create customer, barcode lookup, create and post invoice, record UPI payment receipt." },
    { id: "openapi", title: "OpenAPI / Postman", text: "openapi.json machine-readable description, Postman, Insomnia, code generators, Bearer Token." },
    { id: "limits", title: "What it does not do", text: "No GST filing, no e-invoice IRN, no e-way bill, no PDFs, no webhooks, notes and journals not in version 1." },
    { id: "versioning", title: "Versions and changes", text: "Version 1, changelog, new fields may be added, breaking changes come as version 2." },
  ],
};

const NAV: DocGroup[] = [
  { id: "start", title: "Get started", links: SECTIONS.start.map((x) => ({ title: x.title, href: `#${x.id}` })) },
  {
    id: "reference", title: "API reference",
    links: ENDPOINT_GROUPS.map((g) => ({
      title: g.title, href: `#ref-${g.id}`,
      children: g.endpoints.map((e) => ({ title: e.path, href: `#ep-${e.id}`, badge: e.method })),
    })),
  },
  { id: "more", title: "Guides and more", links: SECTIONS.more.map((x) => ({ title: x.title, href: `#${x.id}` })) },
];

const SEARCH: SearchEntry[] = [
  ...SECTIONS.start.map((x) => ({ title: x.title, href: `#${x.id}`, section: "Get started", text: x.text })),
  ...ENDPOINT_GROUPS.flatMap((g) => [
    { title: g.title, href: `#ref-${g.id}`, section: "API reference", text: g.text },
    ...g.endpoints.map((e) => ({
      title: `${e.title}`, href: `#ep-${e.id}`, section: `${e.method} ${e.path}`, badge: e.method,
      text: [e.text, ...(e.query ?? []).map((q) => q.name), ...(e.body ?? []).map((q) => q.name)].join(" "),
    })),
  ]),
  ...SECTIONS.more.map((x) => ({ title: x.title, href: `#${x.id}`, section: "Guides and more", text: x.text })),
  ...ERROR_CODES.map((e) => ({ title: e.code, href: "#errors", section: `Error ${e.status}`, text: e.meaning })),
];

const CURL = `curl ${API_BASE}/me \\
  -H "Authorization: Bearer egb_your_key_here"`;

const NODE = `// Node.js 18 or later. Keep the key in an environment variable, never in the code.
const res = await fetch("${API_BASE}/me", {
  headers: { Authorization: \`Bearer \${process.env.EGHAI_BOOKS_KEY}\` },
});
const data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
console.log(data.company.name);`;

const PYTHON = `# pip install requests
import os, requests

res = requests.get(
    "${API_BASE}/me",
    headers={"Authorization": f"Bearer {os.environ['EGHAI_BOOKS_KEY']}"},
    timeout=30,
)
data = res.json()
if not res.ok:
    raise RuntimeError(f"{data['error']['code']}: {data['error']['message']}")
print(data["company"]["name"])`;

const ERROR_EXAMPLE = `{
  "error": {
    "code": "validation_error",
    "message": "Please correct the highlighted fields.",
    "fields": { "invoice_date": "Enter a valid date." },
    "request_id": "5f0c2a7e9b1d4c38a6e2f17d90b3c4e1"
  }
}`;

const IDEMPOTENT = `curl -X POST ${API_BASE}/sales-invoices \\
  -H "Authorization: Bearer $EGHAI_BOOKS_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: shop-order-1001" \\
  -d '{ "party_id": "…", "invoice_date": "2026-12-10", "post": true,
        "lines": [ { "item_id": "…", "quantity": "1" } ] }'`;

const RECIPE = `const BASE = "${API_BASE}";
const headers = {
  Authorization: \`Bearer \${process.env.EGHAI_BOOKS_KEY}\`,
  "Content-Type": "application/json",
};
async function call(method, path, body, idempotencyKey) {
  const res = await fetch(BASE + path, {
    method,
    headers: idempotencyKey ? { ...headers, "Idempotency-Key": idempotencyKey } : headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
  return data;
}

// 1. Find the customer by phone, or create them.
const found = await call("GET", \`/customers?q=\${encodeURIComponent(order.phone)}\`);
const customer = found.items[0] ?? await call("POST", "/customers",
  { kind: "customer", name: order.name, phone: order.phone, state_code: "33" },
  \`customer-\${order.phone}\`);

// 2. Turn each cart line into an invoice line, using the product barcode.
const lines = [];
for (const l of order.lines) {
  const item = await call("GET", \`/items/by-barcode?code=\${encodeURIComponent(l.barcode)}\`);
  lines.push({ item_id: item.id, quantity: String(l.qty) });
}

// 3. Create and post the invoice. Using the order number as the Idempotency-Key
//    means a retry can never create the invoice twice.
const invoice = await call("POST", "/sales-invoices", {
  party_id: customer.id, invoice_date: order.date, reference_no: order.number, post: true, lines,
}, \`invoice-\${order.number}\`);

// 4. Record the online payment against it.
await call("POST", "/receipts", {
  party_id: customer.id, voucher_date: order.date, amount: invoice.grand_total,
  account_ledger_id: process.env.EGHAI_BANK_LEDGER_ID, mode: "upi", reference: order.paymentRef,
  allocations: [{ invoice_id: invoice.id, amount: invoice.grand_total }],
}, \`receipt-\${order.number}\`);`;

function H2({ id, children }: { id: string; children: ReactNode }) {
  return <h2 id={id} className="scroll-mt-24 text-2xl font-semibold tracking-tight text-ink">{children}</h2>;
}
function P({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-[15px] leading-relaxed text-ink-soft">{children}</p>;
}
function C({ children }: { children: ReactNode }) {
  return <code className="rounded bg-canvas px-1 py-0.5 text-[13px] text-ink ring-1 ring-inset ring-line">{children}</code>;
}

const METHOD_TONE = { GET: "info", POST: "success", PUT: "warning" } as const;

function Params({ title, rows }: { title: string; rows: Param[] }) {
  return (
    <div className="mt-4">
      <h4 className="text-sm font-semibold text-ink">{title}</h4>
      <div className="mt-2 overflow-x-auto rounded-lg border border-line">
        <table className="w-full min-w-[520px] text-left text-sm">
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className="border-b border-line last:border-0 align-top">
                <td className="w-56 px-3 py-2">
                  <code className="text-[13px] font-medium text-ink">{r.name}</code>
                  {r.required && <span className="ml-1.5 text-xs font-medium text-danger-700">required</span>}
                  {r.type && <div className="text-xs text-muted">{r.type}</div>}
                </td>
                <td className="px-3 py-2 text-ink-soft">{r.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EndpointCard({ e }: { e: Endpoint }) {
  return (
    <Card className="mt-5 sm:!p-6" >
      <div id={`ep-${e.id}`} className="scroll-mt-24 flex flex-wrap items-center gap-2">
        <Badge tone={METHOD_TONE[e.method]} className="font-mono">{e.method}</Badge>
        <code className="break-all text-[15px] font-semibold text-ink">{e.path}</code>
        <Badge tone={e.access === "write" ? "warning" : "neutral"}>{e.access === "write" ? "Read & write key" : "Any key"}</Badge>
        {e.idempotent && <Badge tone="neutral">Idempotency-Key supported</Badge>}
      </div>
      <h3 className="mt-3 text-base font-semibold text-ink">{e.title}</h3>
      <p className="mt-1 text-sm leading-relaxed text-ink-soft">{e.text}</p>
      {e.query && <Params title="Query parameters" rows={e.query} />}
      {e.body && <Params title="Body fields (JSON)" rows={e.body} />}
      {e.id === "inv-create" && <Params title="Each line" rows={LINE_FIELDS} />}
      {(e.example || e.response) && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {e.example && <CodeBlock label="Example request body" code={e.example} />}
          {e.response && <CodeBlock label="Example response" code={e.response} />}
        </div>
      )}
    </Card>
  );
}

export default function DevelopersPage() {
  return (
    <>
      <section className="border-b border-line bg-gradient-to-b from-brand-50 to-brand-50/30">
        <Container className="py-10 sm:py-12">
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">Developers</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">The eGhai Books API</h1>
          <p className="mt-3 max-w-3xl text-base leading-relaxed text-ink-soft sm:text-lg">
            Connect your online shop, POS, ordering app or any other software to your books. Create invoices and record payments automatically,
            keep products and customers in step, and read stock, balances and GST returns.
          </p>
          <div className="mt-6 max-w-2xl">
            <DocsSearch entries={SEARCH} label="Search the API documentation" placeholder="Search: invoice, barcode, GSTR-1, 429, Idempotency-Key…"
              empty={<a href="/contact?topic=support" className="font-medium text-brand-700 underline">Ask us</a>} />
          </div>
          <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <div className="flex items-center gap-2"><dt className="text-muted">Base address</dt><dd><C>{API_BASE}</C></dd></div>
            <div className="flex items-center gap-2"><dt className="text-muted">Version</dt><dd className="font-medium text-ink">{API_VERSION.version}</dd></div>
            <div className="flex items-center gap-2"><dt className="text-muted">Endpoints</dt><dd className="font-medium text-ink">{ENDPOINT_GROUPS.reduce((n, g) => n + g.endpoints.length, 0)}</dd></div>
            <div><dd><a href="/api/public/v1/openapi.json" className="font-medium text-brand-700 hover:underline">OpenAPI file</a></dd></div>
          </dl>
        </Container>
      </section>
      <Container className="py-10 sm:py-12">
        <div className="grid gap-8 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-10">
          <aside className="hidden lg:block">
            <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pb-6 pr-2 [scrollbar-width:thin]">
              <DocsNav groups={NAV} mode="spy" label="API documentation" />
            </div>
          </aside>
          <div className="lg:hidden"><DocsNav groups={NAV} mode="spy" variant="mobile" label="API documentation" /></div>

          <div className="min-w-0 max-w-3xl space-y-14">
            <section>
              <H2 id="overview">What you can do</H2>
              <P>
                The API lets another program work with your eGhai Books company the way a person would in the app, using the same rules,
                GST calculation and permissions. Common uses:
              </P>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[15px] text-ink-soft">
                <li>An online shop or ordering app creates a sales invoice for every order, and records the payment.</li>
                <li>A POS or billing counter looks up products by barcode and posts the day&apos;s bills.</li>
                <li>Your website or catalogue reads product prices and stock on hand.</li>
                <li>A CRM keeps customers and suppliers in step, and reads what each one owes.</li>
                <li>A spreadsheet or report tool pulls invoices, receipts and payments for analysis.</li>
              </ul>
              <P>
                It is a standard REST API over HTTPS that sends and receives JSON, so it works from any language: JavaScript, Python, PHP, Java,
                C#, Go, low-code tools that can make HTTP requests, and so on.
              </P>
            </section>

            <section>
              <H2 id="start">Before you start</H2>
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-[15px] text-ink-soft">
                <li><strong className="text-ink">Your plan must include API access.</strong> It is part of the Enterprise plan; see <Link href="/pricing" className="text-brand-700 underline">pricing</Link>, or contact us to add it.</li>
                <li><strong className="text-ink">The owner or an admin creates a key</strong> in the app, under <em>Settings → API keys</em>. Each key works with one company.</li>
                <li>
                  <strong className="text-ink">Choose its access.</strong> <em>Read only</em> can look things up but never change anything.{" "}
                  <em>Read &amp; write</em> can also create and post. Either way, a key can only do what the person who created it is allowed to do,
                  and it stops working if that person is removed.
                </li>
                <li><strong className="text-ink">Copy the key when it is shown.</strong> It starts with <C>egb_</C> and is shown only once; we keep only a fingerprint of it. If you lose it, revoke it and create a new one.</li>
              </ol>
            </section>

            <section>
              <H2 id="first-request">Your first request</H2>
              <P>Every request sends the key in the <C>Authorization</C> header. This one checks the key and shows which company it works with.</P>
              <div className="mt-4 space-y-4">
                <CodeBlock label="curl" code={CURL} />
                <CodeBlock label="JavaScript (Node.js)" code={NODE} />
                <CodeBlock label="Python" code={PYTHON} />
              </div>
              <P>The response is described under <a href="#ep-me" className="text-brand-700 underline">GET /me</a>.</P>
            </section>

            <section>
              <H2 id="basics">The basics</H2>
              <div className="mt-4 overflow-x-auto rounded-lg border border-line">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <tbody className="[&_td]:px-3 [&_td]:py-2.5 [&_td]:align-top [&_tr]:border-b [&_tr]:border-line [&_tr:last-child]:border-0">
                    <tr><td className="w-44 font-medium text-ink">Address</td><td className="text-ink-soft"><C>{API_BASE}</C> followed by the path, such as <C>/items</C>.</td></tr>
                    <tr><td className="font-medium text-ink">Sign in</td><td className="text-ink-soft"><C>Authorization: Bearer egb_…</C> on every request. Nothing else: no cookies, no sessions.</td></tr>
                    <tr><td className="font-medium text-ink">Format</td><td className="text-ink-soft">JSON in and out. Send <C>Content-Type: application/json</C> with a body.</td></tr>
                    <tr><td className="font-medium text-ink">Amounts and quantities</td><td className="text-ink-soft">Sent and returned as strings, such as <C>&quot;4968.00&quot;</C>, so no paise are lost to floating-point rounding. Read them with a decimal type.</td></tr>
                    <tr><td className="font-medium text-ink">Dates</td><td className="text-ink-soft"><C>YYYY-MM-DD</C>, such as <C>2026-12-10</C>.</td></tr>
                    <tr><td className="font-medium text-ink">IDs</td><td className="text-ink-soft">Every record has an <C>id</C> (a UUID). Use it to fetch, update or refer to the record.</td></tr>
                    <tr><td className="font-medium text-ink">Lists</td><td className="text-ink-soft">Return <C>{"{ \"items\": [...], \"total\": 123 }"}</C>. Page with <C>limit</C> (1–200, default 50) and <C>offset</C>.</td></tr>
                    <tr><td className="font-medium text-ink">Strict input</td><td className="text-ink-soft">Unknown fields are refused with a clear error, so a typo is never silently ignored. Spaces around text are trimmed.</td></tr>
                    <tr><td className="font-medium text-ink">Rate limit</td><td className="text-ink-soft">{RATE_PER_MINUTE} requests a minute per key. Over that you get <C>429</C> with a <C>Retry-After</C> header (seconds).</td></tr>
                    <tr><td className="font-medium text-ink">Same rules as the app</td><td className="text-ink-soft">GST, numbering, closed financial years, stock and plan limits all apply. Everything a key does is recorded in the audit log under its creator, with the key&apos;s prefix.</td></tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section>
              <H2 id="errors">Errors</H2>
              <P>A request that fails returns an HTTP status of 400 or more and this body. Use <C>code</C> in your program and show <C>message</C> to people. <C>fields</C> appears when specific fields are wrong. Quote <C>request_id</C> when you contact us.</P>
              <div className="mt-4"><CodeBlock label="Error response" code={ERROR_EXAMPLE} /></div>
              <div className="mt-4 overflow-x-auto rounded-lg border border-line">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="bg-canvas text-xs uppercase tracking-wide text-muted">
                    <tr><th className="px-3 py-2">Status</th><th className="px-3 py-2">code</th><th className="px-3 py-2">What it means</th></tr>
                  </thead>
                  <tbody>
                    {ERROR_CODES.map((e) => (
                      <tr key={e.code} className="border-t border-line align-top">
                        <td className="px-3 py-2 font-mono text-ink">{e.status}</td>
                        <td className="px-3 py-2"><code className="text-[13px] text-ink">{e.code}</code></td>
                        <td className="px-3 py-2 text-ink-soft">{e.meaning}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section>
              <H2 id="retries">Safe retries (Idempotency-Key)</H2>
              <P>
                Networks fail. If your program sends &ldquo;create this invoice&rdquo; and the connection drops, it cannot tell whether the invoice
                was made. To retry safely, send an <C>Idempotency-Key</C> header with any create or post request: a unique value of your choice,
                such as your order number.
              </P>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[15px] text-ink-soft">
                <li>Send the same key and the same body again within 24 hours and you get the first response back, with the header <C>Idempotent-Replayed: true</C>. Nothing is created twice.</li>
                <li>The same key with a different body is refused with <C>idempotency_key_reused</C>.</li>
                <li>Keys are up to 100 characters and are kept separately for each API key.</li>
              </ul>
              <div className="mt-4"><CodeBlock label="curl" code={IDEMPOTENT} /></div>
            </section>

            <section>
              <H2 id="security">Keeping keys safe</H2>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[15px] text-ink-soft">
                <li><strong className="text-ink">Use keys only on a server</strong>, never in a web page, mobile app or anything a customer can open. Requests from browsers on other websites are blocked.</li>
                <li>Keep the key in an environment variable or a secrets manager, not in your code or in a shared spreadsheet.</li>
                <li>Use one key per program, and give it <em>Read only</em> access if it only needs to read. Set an expiry when you can.</li>
                <li>If a key may have leaked, revoke it at once in <em>Settings → API keys</em>. It stops working immediately. The list also shows when each key was last used.</li>
              </ul>
            </section>

            {ENDPOINT_GROUPS.map((g) => (
              <section key={g.id}>
                <H2 id={`ref-${g.id}`}>{g.title}</H2>
                <P>{g.text}</P>
                {g.endpoints.map((e) => <EndpointCard key={e.id} e={e} />)}
              </section>
            ))}

            <section>
              <H2 id="recipe">Example: an online order, start to finish</H2>
              <P>
                A complete flow in JavaScript: find or create the customer, look up products by barcode, create and post the invoice, then record
                the payment. Each step is safe to retry. <C>order</C> is your shop&apos;s order; <C>EGHAI_BANK_LEDGER_ID</C> is the id of your
                bank account from <C>GET /ledgers?cash_bank_only=true</C>.
              </P>
              <div className="mt-4"><CodeBlock label="JavaScript (Node.js)" code={RECIPE} /></div>
            </section>

            <section>
              <H2 id="openapi">OpenAPI / Postman</H2>
              <P>
                The full machine-readable description is at <C>{API_BASE}/openapi.json</C> (no key needed). Import it into Postman, Insomnia or
                an OpenAPI code generator to get every endpoint and field ready to use. In Postman, set the authorisation type to
                &ldquo;Bearer Token&rdquo; and paste your key.
              </P>
              <div className="mt-4"><ButtonLink href="/api/public/v1/openapi.json" variant="secondary">Open the OpenAPI file</ButtonLink></div>
            </section>

            <section>
              <H2 id="limits">What the API does not do</H2>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[15px] text-ink-soft">
                <li>It does not file GST returns, generate e-invoices (IRN) or e-way bills, or connect to the GST portal. GSTINs are checked for format and check digit only.</li>
                <li>It does not return PDFs. Print or download documents from the app.</li>
                <li>It does not send notifications (webhooks) to your system: your program asks for changes when it needs them.</li>
                <li>Credit and debit notes, journal entries, users, settings and reports other than the GST returns above are not in version 1; use the app for these.</li>
                <li>Posted documents cannot be edited or deleted, by the API or in the app. Cancel them with a reason instead.</li>
              </ul>
            </section>

            <section>
              <H2 id="versioning">Versions and changes</H2>
              <P>
                This is version 1 (the <C>/v1</C> in the address). Within version 1 we may add new endpoints, and new fields to responses, so your
                program should ignore fields it does not know. We will not remove or rename fields in version 1; a change like that would come as
                version 2, announced in advance.
              </P>
              <div className="mt-4 rounded-lg border border-line p-4 text-sm">
                <p className="font-semibold text-ink">Changelog</p>
                {API_CHANGES.map((c) => (
                  <p key={c.iso} className="mt-1 text-ink-soft"><time dateTime={c.iso}>{c.date}</time>: {c.text}</p>
                ))}
                <p className="mt-1 text-ink-soft"><time dateTime={API_VERSION.iso}>{API_VERSION.date}</time>: version {API_VERSION.version}. Products and services, stock, customers, suppliers, sales invoices, purchase bills, receipts and payments.</p>
              </div>
            </section>

            <Card className="flex flex-wrap items-center justify-between gap-4 sm:!p-6">
              <div>
                <h2 className="text-lg font-semibold text-ink">Need help connecting?</h2>
                <p className="mt-1 max-w-xl text-sm text-ink-soft">Tell us what you want to connect and we will point you to the right endpoints. Never send us your API key.</p>
              </div>
              <ButtonLink href="/contact?topic=support" size="lg">Contact us</ButtonLink>
            </Card>
          </div>
        </div>
      </Container>
    </>
  );
}

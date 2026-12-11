"use client";

import clsx from "clsx";
import type { ReactNode } from "react";
import { cmpMoney, amountInWords, fromPaise, sumPaise } from "@/lib/books/decimal";
import { NOTE_REASONS, type DocDirection, type DocumentDetail, type PartySnapshot, type SellerSnapshot } from "@/lib/books/types";
import { date, dateTime } from "@/lib/format";
import Link from "next/link";
import { DOC_CONFIG, NOTE_CONFIG, type DocConfig } from "./config";
import { QrCode, upiLink } from "./UpiQr";
import { useWorkspace } from "@/components/app/workspace";
import { logoUrl } from "@/lib/types";
import { addressLines, amt, fmtPct, fmtQty, fmtRate, regimeLabel, sellerName } from "./fmt";

const nonZero = (v: string) => cmpMoney(v, "0") !== 0;

/** Print setup for the page that contains a paper: A4, modest margins. */
export function PrintPageStyle() {
  return <style>{"@media print { @page { size: A4; margin: 10mm; } body { background: #fff; } }"}</style>;
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted">{title}</p>
      <div className="space-y-0.5 text-sm text-ink">{children}</div>
    </div>
  );
}

function PartyBlock({ title, p, gstin, pan }: { title: string; p: PartySnapshot | SellerSnapshot; gstin: string | null; pan?: string | null }) {
  const name = "legal_name" in p ? sellerName(p) : p.name;
  const trade = "trade_name" in p && p.trade_name && p.trade_name !== name ? p.trade_name : null;
  return (
    <Block title={title}>
      <p className="text-base font-semibold">{name}</p>
      {trade && <p className="text-xs text-ink-soft">Trading as {trade}</p>}
      {addressLines(p).map((l, i) => <p key={i} className="text-ink-soft">{l}</p>)}
      {gstin && <p><span className="text-muted">GSTIN:</span> <span className="font-medium">{gstin}</span></p>}
      {pan && <p><span className="text-muted">PAN:</span> {pan}</p>}
      {p.phone && <p className="text-ink-soft">Phone: {p.phone}</p>}
      {p.email && <p className="break-all text-ink-soft">{p.email}</p>}
    </Block>
  );
}

function Meta({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="num text-right font-medium text-ink">{value}</dd>
    </div>
  );
}

const th = "border-b border-line px-1.5 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted print:px-1";
const td = "border-b border-line-soft px-1.5 py-1.5 align-top print:px-1";

/** The document a credit / debit note corrects, for the "Against invoice ... dated ..." line. `date`/`href` are optional (the viewer may not be allowed to open it). */
export interface AgainstInfo { number: string | null; date: string | null; href?: string }

/**
 * The invoice / bill (or credit / debit note) as a printable page, built ONLY from what the server stored on the document
 * (seller and party snapshots, line figures, totals). Nothing is recalculated here. Printing (Ctrl+P / "Save as PDF") prints just this sheet.
 */
export function InvoicePaper({ doc, direction, against, config }: { doc: DocumentDetail; direction: DocDirection; against?: AgainstInfo; config?: DocConfig }) {
  const note = doc.note_kind;
  const cfg = config ?? (note ? NOTE_CONFIG[note] : DOC_CONFIG[direction]);
  const sale = direction === "sale";
  const regime = doc.tax_regime;
  const taxed = regime !== "none";
  const hasUtgst = nonZero(doc.utgst_total) || doc.lines.some((l) => nonZero(l.utgst_amount));
  const stateHead = hasUtgst ? "UTGST" : "SGST";
  const stateKey = hasUtgst ? "utgst_amount" : "sgst_amount";
  const anyDiscount = doc.lines.some((l) => nonZero(l.discount_amount));
  // payments: shown on a posted sales invoice / bill once anything has been received or adjusted against it
  const paid = !note && doc.status === "posted" && doc.amount_paid != null && doc.outstanding != null && nonZero(doc.amount_paid);
  // "How to pay" (sales invoices): the QR asks for the balance still due (the full total before any payment); none once settled
  const pay = sale && !note && doc.status !== "cancelled" ? doc.payment_details ?? null : null;
  const due = doc.status === "posted" && doc.outstanding != null ? doc.outstanding : doc.grand_total;
  const upiAmount = pay && nonZero(due) && !due.startsWith("-") ? due : null;

  // tax summary by rate: exact sums of the stored per-line figures (the server's document totals are the same sums)
  const rates = [...new Set(doc.lines.map((l) => l.gst_rate))].sort((a, b) => Number(a) - Number(b));
  const summary = rates.map((rate) => {
    const ls = doc.lines.filter((l) => l.gst_rate === rate);
    const sum = (f: (l: DocumentDetail["lines"][number]) => string) => fromPaise(sumPaise(ls.map(f)));
    const taxable = sum((l) => l.taxable_value), cgst = sum((l) => l.cgst_amount), state = sum((l) => l[stateKey]), igst = sum((l) => l.igst_amount);
    return { rate, taxable, cgst, state, igst, tax: fromPaise(sumPaise([cgst, state, igst])) };
  });

  let words = "";
  try { words = amountInWords(doc.grand_total); } catch { words = ""; }

  const cancelled = doc.status === "cancelled";
  const draft = doc.status === "draft";

  const title = cfg.printTitle(doc.document_type);
  const seller = doc.seller;
  // our own logo on documents we issue (sales side); a supplier's bill is their document, so it carries none
  const { ws } = useWorkspace();
  const logo = sale ? logoUrl(ws.company) : null;

  return (
    <article
      aria-label={`${title} ${doc.number ?? "draft"}`}
      className={clsx(
        "relative mx-auto w-full max-w-[210mm] overflow-hidden rounded-lg border border-line bg-white p-4 text-ink shadow-[var(--shadow-card)] sm:p-8",
        "print:max-w-none print:overflow-visible print:rounded-none print:border-0 print:p-0 print:shadow-none",
      )}
    >
      {(cancelled || draft) && (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center overflow-hidden">
          <span className={clsx("-rotate-[24deg] select-none whitespace-nowrap text-6xl font-black tracking-widest opacity-[0.12] sm:text-8xl", cancelled ? "text-danger-600" : "text-muted")}>
            {cancelled ? "CANCELLED" : "DRAFT"}
          </span>
        </div>
      )}

      <div className="relative z-10">
        {cancelled && (
          <div role="note" className="mb-4 rounded-md border-2 border-danger-600 px-3 py-2 text-sm text-danger-700">
            <p className="font-bold tracking-wide">CANCELLED{doc.cancelled_at ? ` on ${dateTime(doc.cancelled_at)}` : ""}</p>
            {doc.cancel_reason && <p>Reason: {doc.cancel_reason}</p>}
            <p className="text-xs">This {cfg.noun} is no longer valid. It is kept for the record and its number is not reused.</p>
          </div>
        )}
        {draft && (
          <div role="note" className="mb-4 rounded-md border-2 border-dashed border-line px-3 py-2 text-sm font-semibold text-ink-soft">
            DRAFT - not yet posted
            <span className="block text-xs font-normal text-muted">It has no {cfg.noun} number and is not in your books until it is posted.</span>
          </div>
        )}

        <header className="mb-5 flex flex-wrap items-start justify-between gap-4 border-b-2 border-ink pb-3">
          <div className="flex items-start gap-3">
            {logo && (
              // eslint-disable-next-line @next/next/no-img-element -- the business's own logo, served privately by our API
              <img src={logo} alt={`${sellerName(seller)} logo`} className="h-14 w-auto max-w-[9rem] object-contain print:h-12" />
            )}
            <div>
            <h2 className="font-display text-2xl font-bold tracking-wide text-ink">{title}</h2>
            {doc.document_type === "bill_of_supply" && sale && <p className="mt-0.5 text-xs text-muted">No GST is charged on this document.</p>}
            {cfg.quote && <p className="mt-0.5 text-xs text-muted">A price offer, not a tax invoice.</p>}
            </div>
          </div>
          <dl className="w-full min-w-[14rem] max-w-xs space-y-0.5 sm:w-auto">
            <Meta label={cfg.numberLabel} value={doc.number ?? <span className="italic text-muted">Draft</span>} />
            <Meta label="Date" value={date(doc.invoice_date)} />
            {doc.due_date && <Meta label={cfg.dueLabel ?? "Due date"} value={date(doc.due_date)} />}
            {doc.reference_no && <Meta label={cfg.quote ? "Your ref." : sale ? "Customer PO / ref." : "Supplier's bill no."} value={doc.reference_no} />}
            {doc.place_of_supply_name && <Meta label="Place of supply" value={`${doc.place_of_supply_name}${doc.place_of_supply ? ` (${doc.place_of_supply})` : ""}`} />}
          </dl>
        </header>

        {note && (
          <div className="mb-5 rounded-md border border-line px-3 py-2 text-sm">
            <p>
              Against {cfg.note?.originalNoun ?? "document"}{" "}
              {against?.href && against.number
                ? <Link href={against.href} className="font-semibold text-brand-700 underline-offset-2 hover:underline print:text-ink print:no-underline">{against.number}</Link>
                : <strong>{against?.number ?? doc.original_number ?? "(number not available)"}</strong>}
              {against?.date && <> dated {date(against.date)}</>}
            </p>
            {doc.note_reason && (
              <p className="text-ink-soft">Reason: {NOTE_REASONS.find((r) => r.value === doc.note_reason)?.label ?? doc.note_reason}</p>
            )}
          </div>
        )}

        <section className="mb-5 grid gap-5 sm:grid-cols-2">
          {note ? (
            <>
              <PartyBlock title="From" p={seller} gstin={(sale ? doc.seller_gstin : null) ?? seller.gstin} pan={seller.pan} />
              <PartyBlock title={sale ? "Customer" : "Supplier"} p={doc.party} gstin={doc.party.gstin} />
            </>
          ) : sale ? (
            <>
              <PartyBlock title="From" p={seller} gstin={doc.seller_gstin ?? seller.gstin} pan={seller.pan} />
              <PartyBlock title="Bill to" p={doc.party} gstin={doc.party.gstin} />
            </>
          ) : (
            <>
              <PartyBlock title="Supplier" p={doc.party} gstin={doc.party.gstin} />
              <PartyBlock title="Billed to" p={{ ...seller, gstin: null }} gstin={null} pan={seller.pan} />
            </>
          )}
        </section>

        <p className="mb-2 text-xs text-ink-soft">{regimeLabel(regime, { utgst: hasUtgst })}</p>

        <div className="overflow-x-auto print:overflow-visible">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs print:min-w-0 print:text-[10px]">
            <thead>
              <tr>
                <th scope="col" className={th}>#</th>
                <th scope="col" className={th}>Description</th>
                <th scope="col" className={th}>HSN / SAC</th>
                <th scope="col" className={clsx(th, "text-right")}>Qty</th>
                <th scope="col" className={clsx(th, "text-right")}>Rate</th>
                {anyDiscount && <th scope="col" className={clsx(th, "text-right")}>Disc.</th>}
                <th scope="col" className={clsx(th, "text-right")}>Taxable (₹)</th>
                {taxed && <th scope="col" className={clsx(th, "text-right")}>GST %</th>}
                {regime === "intra" && <><th scope="col" className={clsx(th, "text-right")}>CGST (₹)</th><th scope="col" className={clsx(th, "text-right")}>{stateHead} (₹)</th></>}
                {regime === "inter" && <th scope="col" className={clsx(th, "text-right")}>IGST (₹)</th>}
                <th scope="col" className={clsx(th, "text-right")}>Amount (₹)</th>
              </tr>
            </thead>
            <tbody>
              {doc.lines.map((l) => (
                <tr key={l.line_no} className="break-inside-avoid">
                  <td className={td}>{l.line_no}</td>
                  <td className={clsx(td, "min-w-[8rem]")}>{l.description}</td>
                  <td className={td}>{l.hsn_sac ?? "—"}</td>
                  <td className={clsx(td, "num whitespace-nowrap text-right")}>{fmtQty(l.quantity)} {l.unit}</td>
                  <td className={clsx(td, "num whitespace-nowrap text-right")}>
                    {fmtRate(l.rate)}
                    {l.price_includes_tax && taxed && <span className="block text-[10px] text-muted">incl. GST</span>}
                  </td>
                  {anyDiscount && (
                    <td className={clsx(td, "num whitespace-nowrap text-right")}>
                      {nonZero(l.discount_amount) ? amt(l.discount_amount) : "—"}
                      {nonZero(l.discount_percent) && <span className="block text-[10px] text-muted">{fmtPct(l.discount_percent)}</span>}
                    </td>
                  )}
                  <td className={clsx(td, "num whitespace-nowrap text-right")}>{amt(l.taxable_value)}</td>
                  {taxed && <td className={clsx(td, "num whitespace-nowrap text-right")}>{fmtPct(l.gst_rate)}</td>}
                  {regime === "intra" && <><td className={clsx(td, "num whitespace-nowrap text-right")}>{amt(l.cgst_amount)}</td><td className={clsx(td, "num whitespace-nowrap text-right")}>{amt(l[stateKey])}</td></>}
                  {regime === "inter" && <td className={clsx(td, "num whitespace-nowrap text-right")}>{amt(l.igst_amount)}</td>}
                  <td className={clsx(td, "num whitespace-nowrap text-right font-medium")}>{amt(l.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <section className="mt-4 grid gap-5 sm:grid-cols-[1fr_17rem] print:grid-cols-[1fr_17rem]">
          <div className="space-y-3">
            {words && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Amount in words</p>
                <p className="text-sm font-medium text-ink">{words}</p>
              </div>
            )}
            {doc.notes && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Notes</p>
                <p className="whitespace-pre-line text-sm text-ink-soft">{doc.notes}</p>
              </div>
            )}
            {doc.terms && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Terms</p>
                <p className="whitespace-pre-line text-sm text-ink-soft">{doc.terms}</p>
              </div>
            )}
          </div>
          <dl className="space-y-1 text-sm">
            <Meta label="Taxable value" value={amt(doc.taxable_total)} />
            {nonZero(doc.discount_total) && <Meta label="Discount (included above)" value={amt(doc.discount_total)} />}
            {nonZero(doc.cgst_total) && <Meta label="CGST" value={amt(doc.cgst_total)} />}
            {nonZero(doc.sgst_total) && <Meta label="SGST" value={amt(doc.sgst_total)} />}
            {nonZero(doc.utgst_total) && <Meta label="UTGST" value={amt(doc.utgst_total)} />}
            {nonZero(doc.igst_total) && <Meta label="IGST" value={amt(doc.igst_total)} />}
            {nonZero(doc.round_off) && <Meta label="Round off" value={amt(doc.round_off)} />}
            <div className="flex justify-between gap-4 border-t-2 border-ink pt-1.5 text-base font-bold">
              <dt>{note ? "Note total (₹)" : "Total (₹)"}</dt><dd className="num">{amt(doc.grand_total)}</dd>
            </div>
            {paid && (
              <>
                <Meta label="Received / adjusted" value={amt(doc.amount_paid!)} />
                <div className="flex justify-between gap-4 font-semibold">
                  <dt>Balance due (₹)</dt><dd className="num">{amt(doc.outstanding!)}</dd>
                </div>
              </>
            )}
          </dl>
        </section>

        {pay && (
          <section className="mt-5 flex break-inside-avoid flex-wrap items-start justify-between gap-5 rounded border border-line p-3">
            <div className="min-w-0 text-sm">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted">How to pay</p>
              {pay.bank && (
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
                  <dt className="text-muted">Account name</dt><dd className="font-medium text-ink">{pay.bank.account_name}</dd>
                  {pay.bank.bank_name && <><dt className="text-muted">Bank</dt><dd className="text-ink">{pay.bank.bank_name}{pay.bank.branch ? `, ${pay.bank.branch}` : ""}</dd></>}
                  <dt className="text-muted">Account no.</dt><dd className="font-mono text-ink">{pay.bank.account_number}</dd>
                  {pay.bank.ifsc && <><dt className="text-muted">IFSC</dt><dd className="font-mono text-ink">{pay.bank.ifsc}</dd></>}
                </dl>
              )}
              {pay.upi_id && <p className={pay.bank ? "mt-1.5" : ""}><span className="text-muted">UPI ID </span><span className="font-medium text-ink">{pay.upi_id}</span></p>}
              {doc.number && <p className="mt-1.5 text-xs text-muted">Please mention {doc.number} with your payment.</p>}
            </div>
            {pay.upi_id && upiAmount && (
              <div className="text-center">
                <QrCode text={upiLink(pay.upi_id, pay.payee_name, upiAmount, doc.number ?? "Invoice")} label={`UPI QR code to pay ₹${upiAmount}`} />
                <p className="mt-1 text-[11px] text-muted">Scan with any UPI app<br />to pay ₹{amt(upiAmount)}</p>
              </div>
            )}
          </section>
        )}

        {taxed && summary.length > 0 && (
          <section className="mt-5 break-inside-avoid">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted">Tax summary by rate</p>
            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full min-w-[420px] border-collapse text-left text-xs print:min-w-0 print:text-[10px]">
                <thead>
                  <tr>
                    <th scope="col" className={th}>GST rate</th>
                    <th scope="col" className={clsx(th, "text-right")}>Taxable (₹)</th>
                    {regime === "intra" && <><th scope="col" className={clsx(th, "text-right")}>CGST (₹)</th><th scope="col" className={clsx(th, "text-right")}>{stateHead} (₹)</th></>}
                    {regime === "inter" && <th scope="col" className={clsx(th, "text-right")}>IGST (₹)</th>}
                    <th scope="col" className={clsx(th, "text-right")}>Total tax (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.map((r) => (
                    <tr key={r.rate}>
                      <td className={td}>{fmtPct(r.rate)}</td>
                      <td className={clsx(td, "num text-right")}>{amt(r.taxable)}</td>
                      {regime === "intra" && <><td className={clsx(td, "num text-right")}>{amt(r.cgst)}</td><td className={clsx(td, "num text-right")}>{amt(r.state)}</td></>}
                      {regime === "inter" && <td className={clsx(td, "num text-right")}>{amt(r.igst)}</td>}
                      <td className={clsx(td, "num text-right")}>{amt(r.tax)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {!sale && !note && (
          <p className="mt-5 text-xs text-muted">
            This is a record of a bill received from the supplier, entered by your business. It is not the supplier&apos;s own tax invoice.
          </p>
        )}
        <footer className="mt-6 border-t border-line pt-3 text-center text-xs text-muted">This is a computer-generated document.</footer>
      </div>
    </article>
  );
}

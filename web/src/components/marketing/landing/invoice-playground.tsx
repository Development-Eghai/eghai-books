"use client";

import clsx from "clsx";
import { ArrowRight, BadgeCheck, RotateCcw, Scale } from "lucide-react";
import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { COMMON_GST_RATES } from "@/lib/books/types";
import {
  B2CL_LIMIT_PAISE, HOME_STATE, STATES, computeInvoice, rupees, rupeesInWords, sampleGstin, type DemoLine,
} from "./gst-demo";

const RATES = COMMON_GST_RATES.filter((r) => r !== "0");
const START: DemoLine[] = [
  { name: "Office chair", code: "HSN 9401", qty: "4", rate: "4499", gst: "18" },
  { name: "Assembly service", code: "SAC 9987", qty: "1", rate: "750", gst: "18" },
];
const SELLER_GSTIN = sampleGstin(HOME_STATE.code, "AAFCE1234K");
type Tab = "journal" | "gstr1" | "gstr3b";
const TABS: { id: Tab; label: string }[] = [
  { id: "journal", label: "Journal entry" },
  { id: "gstr1", label: "GSTR-1" },
  { id: "gstr3b", label: "GSTR-3B" },
];

/** A number that briefly glows when it changes, so the eye follows the update. */
function Num({ v, className }: { v: bigint; className?: string }) {
  return <span key={v.toString()} className={clsx("eg-flash inline-block px-0.5 tabular-nums", className)}>{rupees(v)}</span>;
}

export function InvoicePlayground() {
  const uid = useId();
  const [lines, setLines] = useState<DemoLine[]>(START);
  const [registered, setRegistered] = useState(true);
  const [pos, setPos] = useState(HOME_STATE.code);
  const [tab, setTab] = useState<Tab>("journal");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const inv = useMemo(() => computeInvoice(lines, pos), [lines, pos]);
  const state = STATES.find((s) => s.code === pos)!;
  const buyerGstin = sampleGstin(pos);
  const b2cl = !registered && inv.inter && inv.grandTotal > B2CL_LIMIT_PAISE;

  const edit = (i: number, key: "qty" | "rate" | "gst", raw: string) => {
    let v = raw;
    if (key === "qty") v = raw.replace(/\D/g, "").slice(0, 5);
    if (key === "rate") {
      v = raw.replace(/[^\d.]/g, "");
      const m = /^(\d{0,9})(\.\d{0,2})?/.exec(v);
      v = m ? m[0] : "";
    }
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [key]: v } : l)));
  };
  const reset = () => { setLines(START); setRegistered(true); setPos(HOME_STATE.code); };

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + TABS.length) % TABS.length;
    setTab(TABS[n].id);
    tabRefs.current[n]?.focus();
  };

  const field = "h-10 w-full rounded-lg border border-line bg-white px-2.5 text-sm tabular-nums text-ink focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100";
  const posLabel = `${state.code}-${state.name}`;

  return (
    <div className="relative grid gap-8 lg:grid-cols-2 lg:gap-14">
      {/* The invoice */}
      <div className="relative rounded-2xl border border-line bg-white shadow-(--shadow-pop)">
        <div className="h-1.5 rounded-t-2xl bg-linear-to-r from-brand-600 via-brand-500 to-gold-300" aria-hidden="true" />
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">Tax invoice</p>
              <p className="mt-1 font-display text-lg font-semibold text-ink">Your business</p>
              <p className="text-xs text-muted">{HOME_STATE.name} · GSTIN <span className="font-mono">{SELLER_GSTIN}</span></p>
            </div>
            <div className="flex items-center gap-4 sm:block sm:text-right">
              <p className="font-mono text-sm font-semibold text-ink">INV-0001</p>
              <button type="button" onClick={reset} className="inline-flex sm:mt-1 items-center gap-1 text-xs font-medium text-brand-700 underline-offset-4 hover:underline">
                <RotateCcw className="h-3 w-3" aria-hidden="true" /> Reset sample
              </button>
            </div>
          </div>

          <fieldset className="mt-5 grid gap-3 rounded-xl bg-canvas p-3 sm:grid-cols-2">
            <legend className="sr-only">Bill to</legend>
            <div>
              <span className="mb-1 block text-xs font-medium text-ink-soft">Customer</span>
              <div role="radiogroup" aria-label="Customer type" className="grid h-10 grid-cols-2 rounded-lg border border-line bg-white p-0.5 text-sm">
                {[true, false].map((r) => (
                  <button
                    key={String(r)} type="button" role="radio" aria-checked={registered === r} onClick={() => setRegistered(r)}
                    className={clsx("rounded-md font-medium transition", registered === r ? "bg-brand-600 text-white shadow-sm" : "text-ink-soft hover:text-ink")}
                  >
                    {r ? "Business" : "Consumer"}
                  </button>
                ))}
              </div>
            </div>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-soft">Place of supply</span>
              <select value={pos} onChange={(e) => setPos(e.target.value)} className={field}>
                {STATES.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
              </select>
            </label>
            <p className="text-xs text-muted sm:col-span-2">
              {registered
                ? <>Buyer GSTIN <span className="font-mono text-ink-soft">{buyerGstin}</span> <span className="inline-flex items-center gap-0.5 text-brand-700"><BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />check digit valid</span></>
                : "A consumer without a GSTIN."}
              <span className="mt-0.5 block">{inv.inter ? "Another state, so IGST applies." : "Same state as you, so CGST and SGST apply."}</span>
            </p>
          </fieldset>

          <ul className="mt-4 divide-y divide-line-soft">
            {lines.map((l, i) => (
              <li key={l.name} className="py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm font-medium text-ink">{l.name} <span className="ml-1 text-xs font-normal text-muted">{l.code}</span></p>
                  <p className="text-sm text-ink"><span className="sr-only">Taxable value </span>₹<Num v={inv.lines[i].taxable} /></p>
                </div>
                <div className="mt-2 grid grid-cols-[1fr_1.6fr_1.2fr] gap-2">
                  <label>
                    <span className="mb-0.5 block text-[11px] text-muted">Qty</span>
                    <input inputMode="numeric" value={l.qty} onChange={(e) => edit(i, "qty", e.target.value)} className={field} />
                  </label>
                  <label>
                    <span className="mb-0.5 block text-[11px] text-muted">Rate (₹)</span>
                    <input inputMode="decimal" value={l.rate} onChange={(e) => edit(i, "rate", e.target.value)} className={field} />
                  </label>
                  <label>
                    <span className="mb-0.5 block text-[11px] text-muted">GST</span>
                    <select value={l.gst} onChange={(e) => edit(i, "gst", e.target.value)} className={field}>
                      {RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
                    </select>
                  </label>
                </div>
              </li>
            ))}
          </ul>

          <dl className="mt-2 space-y-1.5 border-t border-line pt-4 text-sm">
            <Row label="Taxable value" v={inv.taxable} />
            {inv.inter ? <Row label="IGST" v={inv.igst} /> : <><Row label="CGST" v={inv.cgst} /><Row label="SGST" v={inv.sgst} /></>}
            <Row label="Round off" v={inv.roundOff} muted />
            <div className="flex items-baseline justify-between border-t border-dashed border-line pt-2">
              <dt className="font-semibold text-ink">Total</dt>
              <dd className="font-display text-2xl font-semibold text-ink">₹<Num v={inv.grandTotal} /></dd>
            </div>
          </dl>
          <p className="mt-1 text-right text-xs italic text-muted">{rupeesInWords(inv.grandTotal)}</p>
        </div>
      </div>

      {/* Arrow between the invoice and the books */}
      <span aria-hidden="true" className="absolute left-1/2 top-1/2 z-10 hidden h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-4 border-white bg-gold-300 text-brand-950 shadow-(--shadow-pop) lg:flex">
        <ArrowRight className="h-5 w-5" />
      </span>

      {/* What it does to the books */}
      <div className="relative overflow-hidden rounded-2xl border border-brand-100 bg-linear-to-br from-brand-50 via-white to-white text-ink shadow-(--shadow-pop)">
        <div className="ledger-rules-light pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative p-5 sm:p-6">
          <div role="tablist" aria-label="Where this invoice goes" className="flex gap-1 rounded-xl bg-brand-100/60 p-1">
            {TABS.map((t, i) => (
              <button
                key={t.id} ref={(el) => { tabRefs.current[i] = el; }} type="button" role="tab" id={`${uid}-t-${t.id}`}
                aria-selected={tab === t.id} aria-controls={`${uid}-p-${t.id}`} tabIndex={tab === t.id ? 0 : -1}
                onClick={() => setTab(t.id)} onKeyDown={(e) => onTabKey(e, i)}
                className={clsx("flex-1 rounded-lg px-2 py-2 text-sm font-medium transition",
                  tab === t.id ? "bg-white text-brand-800 shadow-sm ring-1 ring-brand-200" : "text-ink-soft hover:bg-white/60 hover:text-ink")}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div role="tabpanel" id={`${uid}-p-${tab}`} aria-labelledby={`${uid}-t-${tab}`} className="mt-5 min-h-[22rem]">
            {tab === "journal" && (
              <>
                <p className="text-sm text-ink-soft">Posting the invoice writes one balanced entry to your books.</p>
                <table className="mt-4 w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wider text-muted">
                      <th className="pb-2 font-medium">Ledger</th><th className="pb-2 text-right font-medium">Debit</th><th className="pb-2 text-right font-medium">Credit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-brand-100">
                    <JRow ledger={registered ? "Sample Traders" : "Sample customer"} group="Sundry Debtors" dr={inv.grandTotal} />
                    <JRow ledger="Sales" group="Sales Accounts" cr={inv.taxable} />
                    {inv.inter
                      ? <JRow ledger="Output IGST" group="Duties & Taxes" cr={inv.igst} />
                      : <><JRow ledger="Output CGST" group="Duties & Taxes" cr={inv.cgst} /><JRow ledger="Output SGST" group="Duties & Taxes" cr={inv.sgst} /></>}
                    {inv.roundOff !== 0n && (
                      <JRow ledger="Round Off" group="Indirect Expenses" dr={inv.roundOff < 0n ? -inv.roundOff : undefined} cr={inv.roundOff > 0n ? inv.roundOff : undefined} />
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-brand-200 font-semibold text-ink">
                      <td className="pt-2">Total</td>
                      <td className="pt-2 text-right"><Num v={inv.grandTotal + (inv.roundOff < 0n ? -inv.roundOff : 0n)} /></td>
                      <td className="pt-2 text-right"><Num v={inv.grandTotal + (inv.roundOff < 0n ? -inv.roundOff : 0n)} /></td>
                    </tr>
                  </tfoot>
                </table>
                <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-gold-200/70 px-3 py-1 text-xs font-semibold text-brand-900">
                  <Scale className="h-3.5 w-3.5" aria-hidden="true" /> Debits equal credits, to the paisa
                </p>
                <p className="mt-3 text-xs leading-relaxed text-muted">The same entry feeds the customer&apos;s ledger, the trial balance, profit &amp; loss and the balance sheet.</p>
              </>
            )}

            {tab === "gstr1" && (
              <>
                <p className="font-display text-base font-semibold text-ink">
                  {registered ? "Table 4A · B2B invoices" : b2cl ? "Table 5 · B2C (large) invoices" : "Table 7 · B2C (others)"}
                </p>
                <p className="mt-1 text-sm text-ink-soft">
                  {registered
                    ? "The buyer has a GSTIN, so the invoice is reported on its own, against that GSTIN."
                    : b2cl
                      ? "An inter-State sale to a consumer above ₹1,00,000 is reported invoice by invoice."
                      : "Sales to consumers are reported as totals by place of supply and rate."}
                </p>
                {(registered || b2cl) && (
                  <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-white p-3 ring-1 ring-brand-100 text-sm">
                    {registered && <KV k="Recipient GSTIN" v={<span className="font-mono text-xs">{buyerGstin}</span>} wide />}
                    <KV k="Invoice" v="INV-0001" />
                    <KV k="Invoice value" v={<Num v={inv.grandTotal} />} />
                    <KV k="Place of supply" v={posLabel} />
                    {registered && <KV k="Reverse charge" v="No" />}
                  </dl>
                )}
                <RateTable inv={inv} pos={!registered && !b2cl ? posLabel : undefined} />
                <p className="mt-4 text-xs leading-relaxed text-muted">Also counted in Table 12 (HSN summary) and Table 13 (documents issued). The file is built from your posted invoices for you to upload on the GST portal.</p>
              </>
            )}

            {tab === "gstr3b" && (
              <>
                <p className="font-display text-base font-semibold text-ink">3.1 (a) · Outward taxable supplies</p>
                <p className="mt-1 text-sm text-ink-soft">Other than zero-rated, nil-rated and exempted.</p>
                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-white p-3 ring-1 ring-brand-100 text-sm">
                  <KV k="Taxable value" v={<Num v={inv.taxable} />} />
                  <KV k="Integrated tax" v={<Num v={inv.igst} />} />
                  <KV k="Central tax" v={<Num v={inv.cgst} />} />
                  <KV k="State/UT tax" v={<Num v={inv.sgst} />} />
                </dl>
                {!registered && inv.inter ? (
                  <>
                    <p className="mt-5 font-display text-base font-semibold text-ink">3.2 · Inter-State supplies to unregistered persons</p>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-white p-3 ring-1 ring-brand-100 text-sm">
                      <KV k="Place of supply" v={posLabel} />
                      <KV k="Taxable value" v={<Num v={inv.taxable} />} />
                      <KV k="Integrated tax" v={<Num v={inv.igst} />} />
                    </dl>
                  </>
                ) : (
                  <p className="mt-4 text-xs text-muted">Table 3.2 lists inter-State sales to consumers. Pick Consumer and another state to see it.</p>
                )}
                <p className="mt-4 text-xs leading-relaxed text-muted">eGhai Books works these figures out from your posted documents, to compare with the portal. You file the return on the GST portal yourself.</p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ label, v, muted }: { label: string; v: bigint; muted?: boolean }) {
  return (
    <div className={clsx("flex items-baseline justify-between", muted ? "text-muted" : "text-ink-soft")}>
      <dt>{label}</dt><dd><Num v={v} /></dd>
    </div>
  );
}

function JRow({ ledger, group, dr, cr }: { ledger: string; group: string; dr?: bigint; cr?: bigint }) {
  return (
    <tr>
      <td className={clsx("py-2", cr !== undefined && "pl-4")}>
        <span className="block text-ink">{cr !== undefined && <span className="text-muted">To </span>}{ledger}</span>
        <span className="block text-[11px] text-muted">{group}</span>
      </td>
      <td className="py-2 text-right align-top">{dr !== undefined ? <Num v={dr} /> : null}</td>
      <td className="py-2 text-right align-top">{cr !== undefined ? <Num v={cr} /> : null}</td>
    </tr>
  );
}

function KV({ k, v, wide }: { k: string; v: ReactNode; wide?: boolean }) {
  return (
    <div className={clsx(wide && "col-span-2")}>
      <dt className="text-[11px] uppercase tracking-wider text-muted">{k}</dt>
      <dd className="text-ink">{v}</dd>
    </div>
  );
}

function RateTable({ inv, pos }: { inv: ReturnType<typeof computeInvoice>; pos?: string }) {
  return (
    <table className="mt-4 w-full text-sm">
      <thead>
        <tr className="text-left text-[11px] uppercase tracking-wider text-muted">
          {pos && <th className="pb-2 font-medium">POS</th>}
          <th className="pb-2 font-medium">Rate</th>
          <th className="pb-2 text-right font-medium">Taxable</th>
          <th className="pb-2 text-right font-medium">{inv.inter ? "IGST" : "CGST + SGST"}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-brand-100">
        {inv.byRate.map((r) => (
          <tr key={r.gst} className="text-ink">
            {pos && <td className="py-2 text-xs">{pos}</td>}
            <td className="py-2">{r.gst}%</td>
            <td className="py-2 text-right"><Num v={r.taxable} /></td>
            <td className="py-2 text-right"><Num v={inv.inter ? r.igst : r.cgst + r.sgst} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import clsx from "clsx";
import { ChevronDown, Trash2 } from "lucide-react";
import { ItemPicker } from "@/components/books/shared";
import { money } from "@/lib/format";
import { lineEstimate } from "@/lib/books/decimal";
import { StepInput, type StepOpts } from "@/components/ui/stepper";
import { GST_STEPS } from "./gstSteps";
import type { DocDirection, DocumentPreview } from "@/lib/books/types";
import { DiscountBox } from "./fields";
import { LineCard } from "./LineCard";
import { applyItem, detachItem, type LineField, type LineState } from "./formModel";

type PreviewLine = DocumentPreview["lines"][number];

const WIDE = "(min-width: 1180px)";
const subscribe = (cb: () => void) => { const m = window.matchMedia(WIDE); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };
/** Table on wide screens (Tally-style, one row per line); cards on phones, tablets and small laptops. */
function useWide() { return useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches, () => true); }

const cell = "block h-9 w-full min-w-0 rounded-md border bg-white px-2.5 text-sm text-ink placeholder:text-muted/60 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200";
const num = "text-right tabular-nums";
const QTY: StepOpts = { decimals: 4 };
const RATE: StepOpts = { decimals: 4 };
const GST = GST_STEPS;
const th = "px-2 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted";

interface Props {
  lines: LineState[];
  direction: DocDirection;
  uid: string;
  errorsFor: (l: LineState) => Record<string, string> | undefined;
  figuresFor: (l: LineState) => PreviewLine | undefined;
  stale: boolean;
  unitsListId: string;
  ratesListId: string;
  onChange: (next: LineState) => void;
  onRemove: (key: LineState["key"]) => void;
  onAddLine: () => void;
  /** Optional context under a line (a note shows what the original invoice had). */
  asideFor?: (l: LineState) => ReactNode;
  label: string;
}

export function DocumentLines(p: Props) {
  const wide = useWide();
  if (!wide) {
    return (
      <ul className="space-y-3" aria-label={p.label}>
        {p.lines.map((l, i) => (
          <LineCard
            key={l.key} index={i} line={l} direction={p.direction} idPrefix={`${p.uid}-l${i}`} errors={p.errorsFor(l)} figures={p.figuresFor(l)}
            stale={p.stale} canRemove={p.lines.length > 1} isLast={i === p.lines.length - 1} unitsListId={p.unitsListId}
            ratesListId={p.ratesListId} onChange={p.onChange} onRemove={() => p.onRemove(l.key)} onAddLine={p.onAddLine} aside={p.asideFor?.(l)}
          />
        ))}
      </ul>
    );
  }
  return (
    <table className="w-full table-fixed border-collapse text-sm" aria-label={p.label}>
      <colgroup>
        <col className="w-8" /><col /><col className="w-20" /><col className="w-24" /><col className="w-28" /><col className="w-28" />
        <col className="w-24" /><col className="w-32" /><col className="w-[4.5rem]" />
      </colgroup>
      <thead>
        <tr className="border-y border-line bg-canvas text-left">
          <th scope="col" className={clsx(th, "text-center")}>#</th>
          <th scope="col" className={th}>Item</th>
          <th scope="col" className={clsx(th, "text-right")}>Qty</th>
          <th scope="col" className={th}>Unit</th>
          <th scope="col" className={clsx(th, "text-right")}>Rate (₹)</th>
          <th scope="col" className={th}>Discount</th>
          <th scope="col" className={clsx(th, "text-right")}>GST %</th>
          <th scope="col" className={clsx(th, "text-right")}>Amount (₹)</th>
          <th scope="col" className={th}><span className="sr-only">Details and remove</span></th>
        </tr>
      </thead>
      <tbody>
        {p.lines.map((l, i) => <Row key={l.key} {...p} line={l} index={i} />)}
      </tbody>
    </table>
  );
}

function Row({ line, index, direction, uid, errorsFor, figuresFor, stale, unitsListId, ratesListId, onChange, onRemove, onAddLine, asideFor, lines }: Props & { line: LineState; index: number }) {
  const n = index + 1;
  const id = (f: string) => `${uid}-l${index}-${f}`;
  const e = errorsFor(line) ?? {};
  const f = figuresFor(line);
  const set = (patch: Partial<LineState>, edit?: LineField) => onChange({ ...line, ...patch, edited: edit ? { ...line.edited, [edit]: true } : line.edited });
  const dec = (v: string, places: number) => new RegExp(`^\\d*(\\.\\d{0,${places}})?$`).test(v);
  const descError = e.description ?? e._;
  // the details row (description, HSN / SAC, price includes GST) opens by itself for a one-off line or a problem in it
  const [more, setMore] = useState<boolean | null>(null);
  const open = more ?? (!line.item || !!descError || !!e.hsn_sac);
  const err = (m: string | undefined, fid: string) => m ? <p id={`${fid}-err`} role="alert" className="mt-1 text-xs font-medium leading-tight text-danger-600">{m}</p> : null;
  const box = (m: string | undefined) => (m ? "border-danger-600" : "border-line");
  const aside = asideFor?.(line);
  const heads = f ? ([["CGST", f.cgst_amount], ["SGST", f.sgst_amount], ["UTGST", f.utgst_amount], ["IGST", f.igst_amount]] as const).filter(([, v]) => v !== "0.00") : [];
  const isLast = index === lines.length - 1;
  const est = f ? null : lineEstimate(line.quantity, line.rate, line.discountKind, line.discount, line.gst, line.pit);
  const summary = [line.hsn && `${line.item?.kind === "service" ? "SAC" : "HSN"} ${line.hsn}`, line.pit && "rate includes GST",
    line.item && line.description && line.description !== line.item.name && `“${line.description}”`].filter(Boolean).join(" · ");

  return (
    <>
      <tr className={clsx("align-top", !open && !aside && "border-b border-line-soft")}>
        <td className="px-2 pt-4 text-center text-xs text-muted">{n}</td>
        <td className="px-2 py-2">
          <ItemPicker id={id("item")} compact ariaLabel={`Item, line ${n}`} value={line.item} error={e.item_id}
            onChange={(it) => onChange(it ? applyItem(line, it, direction) : detachItem(line))} />
          {!open && summary && <p className="mt-1 truncate text-xs text-muted">{summary}</p>}
        </td>
        <td className="px-2 py-2">
          <StepInput stepper={QTY} id={id("qty")} aria-label={`Quantity, line ${n}`} inputMode="decimal" autoComplete="off" required value={line.quantity} placeholder="1"
            aria-invalid={e.quantity ? true : undefined} className={clsx(cell, num, box(e.quantity))}
            onChange={(ev) => { const v = ev.target.value.replace(/,/g, ""); if (dec(v, 4)) set({ quantity: v }); }} />
          {err(e.quantity, id("qty"))}
        </td>
        <td className="px-2 py-2">
          <input id={id("unit")} aria-label={`Unit, line ${n}`} list={unitsListId} maxLength={12} value={line.unit} placeholder="Nos"
            aria-invalid={e.unit ? true : undefined} className={clsx(cell, box(e.unit))} onChange={(ev) => set({ unit: ev.target.value }, "unit")} />
          {err(e.unit, id("unit"))}
        </td>
        <td className="px-2 py-2">
          <StepInput stepper={RATE} id={id("rate")} aria-label={`${line.pit ? "Rate including GST" : "Rate"}, line ${n}`} inputMode="decimal" autoComplete="off" required value={line.rate}
            placeholder="0.00" aria-invalid={e.rate ? true : undefined} className={clsx(cell, num, box(e.rate))}
            onChange={(ev) => { const v = ev.target.value.replace(/,/g, ""); if (dec(v, 4)) set({ rate: v }, "rate"); }} />
          {err(e.rate, id("rate"))}
        </td>
        <td className="px-2 py-2">
          <DiscountBox id={id("disc")} kind={line.discountKind} value={line.discount} error={e.discount_percent ?? e.discount_amount}
            label={`Discount ${line.discountKind === "percent" ? "percent" : "amount"}, line ${n}`}
            onKind={(k) => set({ discountKind: k, discount: "" })} onValue={(v) => set({ discount: v })} />
        </td>
        <td className="px-2 py-2">
          <StepInput stepper={GST} id={id("gst")} aria-label={`GST rate percent, line ${n}`} inputMode="decimal" autoComplete="off" list={ratesListId} value={line.gst} placeholder="0"
            aria-invalid={e.gst_rate ? true : undefined} className={clsx(cell, num, box(e.gst_rate))}
            onChange={(ev) => { const v = ev.target.value.replace(/,/g, ""); if (dec(v, 3)) set({ gst: v }, "gst"); }}
            onKeyDown={(ev) => { if (ev.key === "Enter" && isLast) { ev.preventDefault(); onAddLine(); } }} />
          {err(e.gst_rate, id("gst"))}
        </td>
        <td className={clsx("px-2 pt-3.5 text-right tabular-nums", stale && "opacity-60")}
          title={f ? [`Taxable ${money(f.taxable_value)}`, ...heads.map(([h, v]) => `${h} ${money(v)}`), `Total ${money(f.line_total)}`].join(" · ") : undefined}>
          {f ? (
            <>
              <span className="block font-semibold text-ink">{money(f.taxable_value)}</span>
              {heads.length > 0 && <span className="block text-xs text-muted">with GST {money(f.line_total)}</span>}
            </>
          ) : est ? (
            <span title="Worked out here until the customer is chosen; the final figures come from the server.">
              <span className="block font-semibold text-ink">{money(est.taxable)}</span>
              {est.tax !== "0.00" && <span className="block text-xs text-muted">with GST {money(est.total)}</span>}
            </span>
          ) : <span className="text-muted">—</span>}
        </td>
        <td className="px-1 pt-2">
          <div className="flex justify-end">
            <button type="button" onClick={() => setMore(!open)} aria-expanded={open} aria-controls={id("more")}
              aria-label={`${open ? "Hide" : "Show"} description, HSN / SAC and tax option, line ${n}`} title={open ? "Hide details" : "Description, HSN / SAC, price includes GST"}
              className="rounded-md p-2 text-muted hover:bg-canvas hover:text-ink">
              <ChevronDown size={16} aria-hidden className={clsx("transition-transform", open && "rotate-180")} />
            </button>
            <button type="button" onClick={() => onRemove(line.key)} disabled={lines.length <= 1} aria-label={`Remove line ${n}`} title="Remove line"
              className="rounded-md p-2 text-muted hover:bg-danger-50 hover:text-danger-600 disabled:opacity-30 disabled:hover:bg-transparent">
              <Trash2 size={16} aria-hidden />
            </button>
          </div>
        </td>
      </tr>
      {open && (
        <tr id={id("more")} className={clsx(!aside && "border-b border-line-soft")}>
          <td />
          <td colSpan={8} className="px-2 pb-3">
            <div className="grid grid-cols-[minmax(0,1fr)_10rem_auto] items-start gap-3 rounded-md bg-canvas/70 p-2.5">
              <div>
                <label htmlFor={id("desc")} className="mb-1 block text-xs font-medium text-ink-soft">
                  Description{!line.item && <span className="ml-0.5 text-danger-600" aria-hidden="true">*</span>}
                </label>
                <input id={id("desc")} maxLength={500} value={line.description} required={!line.item}
                  placeholder={line.item ? "Printed on the invoice (defaults to the item name)" : "What is being sold or bought"}
                  aria-invalid={descError ? true : undefined} aria-describedby={descError ? `${id("desc")}-err` : undefined}
                  className={clsx(cell, box(descError))} onChange={(ev) => set({ description: ev.target.value }, "desc")} />
                {err(descError, id("desc"))}
              </div>
              <div>
                <label htmlFor={id("hsn")} className="mb-1 block text-xs font-medium text-ink-soft">HSN / SAC</label>
                <input id={id("hsn")} inputMode="numeric" maxLength={8} value={line.hsn} placeholder="4, 6 or 8 digits"
                  aria-invalid={e.hsn_sac ? true : undefined} className={clsx(cell, "font-mono", box(e.hsn_sac))}
                  onChange={(ev) => set({ hsn: ev.target.value.replace(/\D/g, "") }, "hsn")} />
                {err(e.hsn_sac, id("hsn"))}
              </div>
              <label className="mt-6 flex cursor-pointer items-center gap-2 text-sm text-ink">
                <input type="checkbox" checked={line.pit} onChange={(ev) => set({ pit: ev.target.checked }, "pit")}
                  className="h-4 w-4 rounded border-line text-brand-600 focus:ring-brand-300" />
                Rate includes GST
              </label>
            </div>
          </td>
        </tr>
      )}
      {aside && (
        <tr className="border-b border-line-soft">
          <td />
          <td colSpan={8} className="px-2 pb-2.5 text-xs text-ink-soft">{aside}</td>
        </tr>
      )}
    </>
  );
}

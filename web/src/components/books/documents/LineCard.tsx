"use client";

import { Trash2 } from "lucide-react";
import clsx from "clsx";
import { ItemPicker } from "@/components/books/shared";
import { Button } from "@/components/ui/button";
import { Checkbox, Input } from "@/components/ui/form";
import type { ReactNode } from "react";
import { money } from "@/lib/format";
import { lineEstimate } from "@/lib/books/decimal";
import type { DocDirection, DocumentPreview } from "@/lib/books/types";
import { DecimalField, DiscountBox } from "./fields";
import { GST_STEPS } from "./gstSteps";
import { applyItem, detachItem, type LineField, type LineState } from "./formModel";

type PreviewLine = DocumentPreview["lines"][number];

interface Props {
  index: number;
  line: LineState;
  direction: DocDirection;
  /** Unique prefix for DOM ids of this line's inputs. */
  idPrefix: string;
  errors: Record<string, string> | undefined;
  /** The server's figures for this line (from /preview), if the last answer covered it. */
  figures: PreviewLine | undefined;
  stale: boolean;
  canRemove: boolean;
  isLast: boolean;
  unitsListId: string;
  ratesListId: string;
  onChange: (next: LineState) => void;
  onRemove: () => void;
  /** Enter in the last field of the last line adds a new line. */
  onAddLine: () => void;
  /** Optional context shown under the line heading (a note shows what the original invoice had on this line). */
  aside?: ReactNode;
}

/**
 * One document line as a card (works at 375 px; two rows of fields from the `md` breakpoint up). Picking an item DISPLAYS its
 * defaults but sends none of them; a default is sent only once the user edits that field.
 */
export function LineCard({
  index, line, direction, idPrefix, errors, figures, stale, canRemove, isLast, unitsListId, ratesListId, onChange, onRemove, onAddLine, aside,
}: Props) {
  const id = (f: string) => `${idPrefix}-${f}`;
  const set = (patch: Partial<LineState>, edit?: LineField) => onChange({ ...line, ...patch, edited: edit ? { ...line.edited, [edit]: true } : line.edited });
  const e = errors ?? {};
  const discountError = e.discount_percent ?? e.discount_amount;
  const est = figures ? null : lineEstimate(line.quantity, line.rate, line.discountKind, line.discount, line.gst, line.pit);
  const heads = figures
    ? ([["CGST", figures.cgst_amount], ["SGST", figures.sgst_amount], ["UTGST", figures.utgst_amount], ["IGST", figures.igst_amount]] as const)
        .filter(([, v]) => v !== "0.00")
    : [];

  return (
    <li className="rounded-lg border border-line bg-white p-3 sm:p-4" aria-label={`Line ${index + 1}`}>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Line {index + 1}</p>
        <Button size="sm" variant="ghost" onClick={onRemove} disabled={!canRemove} aria-label={`Remove line ${index + 1}`} icon={<Trash2 size={15} aria-hidden />}>
          <span className="hidden sm:inline">Remove</span>
        </Button>
      </div>

      {aside && <p className="mb-3 text-xs text-ink-soft">{aside}</p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-12">
        <ItemPicker
          id={id("item")} label="Item" className="col-span-2 min-w-0 md:col-span-4" value={line.item} error={e.item_id}
          onChange={(it) => onChange(it ? applyItem(line, it, direction) : detachItem(line))}
        />
        <Input
          id={id("desc")} label="Description" required={!line.item} className="col-span-2 min-w-0 md:col-span-5" maxLength={500} value={line.description}
          placeholder={line.item ? undefined : "What is being sold or bought"} error={e.description ?? e._}
          onChange={(ev) => set({ description: ev.target.value }, "desc")}
        />
        <Input
          id={id("hsn")} label="HSN / SAC" className="col-span-1 min-w-0 md:col-span-3" inputMode="numeric" maxLength={8} value={line.hsn} placeholder="4, 6 or 8 digits"
          error={e.hsn_sac} onChange={(ev) => set({ hsn: ev.target.value.replace(/\D/g, "") }, "hsn")}
        />

        <DecimalField id={id("qty")} label="Quantity" required className="col-span-1 min-w-0 md:col-span-2" decimals={4} value={line.quantity} placeholder="1" error={e.quantity}
          onChange={(v) => set({ quantity: v })} />
        <Input id={id("unit")} label="Unit" className="col-span-1 min-w-0 md:col-span-2" list={unitsListId} maxLength={12} value={line.unit} placeholder="Nos" error={e.unit}
          onChange={(ev) => set({ unit: ev.target.value }, "unit")} />
        <DecimalField id={id("rate")} label={line.pit ? "Rate (incl. GST)" : "Rate"} required className="col-span-1 min-w-0 md:col-span-2" decimals={4} value={line.rate}
          placeholder="0.00" error={e.rate} onChange={(v) => set({ rate: v }, "rate")} />

        <div className="col-span-2 min-w-0 md:col-span-3">
          <label htmlFor={id("disc")} className="mb-1.5 block text-sm font-medium text-ink">Discount</label>
          <DiscountBox id={id("disc")} kind={line.discountKind} value={line.discount} error={discountError} label={`Discount, line ${index + 1}`}
            onKind={(k) => set({ discountKind: k, discount: "" })} onValue={(v) => set({ discount: v })} />
        </div>

        <DecimalField
          id={id("gst")} label="GST %" className="col-span-2 min-w-0 md:col-span-3" decimals={3} stepper={GST_STEPS} list={ratesListId} value={line.gst} placeholder="0" error={e.gst_rate}
          onChange={(v) => set({ gst: v }, "gst")}
          onKeyDown={(ev) => { if (ev.key === "Enter" && isLast) { ev.preventDefault(); onAddLine(); } }}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-line-soft pt-3">
        <Checkbox
          label="Price includes GST" checked={line.pit} onChange={(ev) => set({ pit: ev.target.checked }, "pit")}
          hint={line.pit ? "The rate already contains the tax." : undefined}
        />
        {figures ? (
          <p className={clsx("num flex flex-wrap items-center justify-end gap-x-3 gap-y-0.5 text-xs text-ink-soft", stale && "opacity-60")} aria-label={`Line ${index + 1} figures from the server`}>
            <span>Taxable {money(figures.taxable_value)}</span>
            {heads.map(([h, v]) => <span key={h}>{h} {money(v)}</span>)}
            <span className="text-sm font-semibold text-ink">Total {money(figures.line_total)}</span>
          </p>
        ) : est ? (
          <p className="num flex flex-wrap items-center justify-end gap-x-3 text-xs text-ink-soft" title="Worked out here until the customer is chosen; the final figures come from the server.">
            <span>Taxable {money(est.taxable)}</span>
            <span className="text-sm font-semibold text-ink">Total {money(est.total)}</span>
          </p>
        ) : (
          <p className="text-xs text-muted">Totals appear once the line is complete.</p>
        )}
      </div>
    </li>
  );
}

"use client";

import clsx from "clsx";
import { Alert, Card } from "@/components/ui/layout";
import { cmpMoney } from "@/lib/books/decimal";
import type { DocDirection } from "@/lib/books/types";
import type { NoteKind } from "./config";
import { ErrorState } from "@/components/app/errors";
import { Busy } from "./fields";
import { documentTypeLabel, regimeLabel, signedMoney } from "./fmt";
import type { PreviewState } from "./usePreview";

function Row({ label, value, strong, dim }: { label: string; value: string; strong?: boolean; dim?: boolean }) {
  return (
    <div className={clsx("flex items-baseline justify-between gap-4 py-1.5", strong && "border-t border-line pt-3", dim && "opacity-60")}>
      <dt className={clsx("text-sm", strong ? "font-semibold text-ink" : "text-ink-soft")}>{label}</dt>
      <dd className={clsx("num text-right", strong ? "text-xl font-semibold text-ink" : "text-sm text-ink")}>{signedMoney(value)}</dd>
    </div>
  );
}

/**
 * Totals exactly as the SERVER computed them (POST .../preview). Nothing here is calculated in the browser: this component only
 * chooses which of the server's figures to show (tax heads that are zero are left out).
 */
export function TotalsPanel({ direction, preview, hasParty, kind }: { direction: DocDirection; preview: PreviewState; hasParty: boolean; kind?: NoteKind }) {
  const d = preview.data;
  const nonZero = (v: string) => cmpMoney(v, "0") !== 0;

  let body;
  if (preview.failure) {
    body = <ErrorState error={preview.failure} title="We couldn't work out the totals" />;
  } else if (preview.idle) {
    body = (
      <p className="py-4 text-sm text-muted">
        {kind
          ? hasParty ? "Keep at least one line to see the totals." : `Choose the ${direction === "sale" ? "invoice" : "bill"} this note corrects to see the totals.`
          : hasParty ? "Add at least one item or described line to see the totals." : `Choose the ${direction === "sale" ? "customer" : "supplier"} to see the GST split and the ${direction === "sale" ? "invoice" : "bill"} total.`}
      </p>
    );
  } else if (!d) {
    body = preview.stale && Object.keys(preview.errors.form).length + Object.keys(preview.errors.lines).length + preview.errors.general.length === 0
      ? <div className="py-4"><Busy label="Working out the totals…" /></div>
      : <p className="py-4 text-sm text-muted">Totals will appear once the problems shown on the form are fixed.</p>;
  } else {
    const tax = d.tax_total;
    body = (
      <>
        <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-soft">
          <span className="rounded bg-canvas px-2 py-0.5 font-medium text-ink ring-1 ring-inset ring-line">{documentTypeLabel(d.document_type)}</span>
          <span>{regimeLabel(d.tax_regime, { utgst: nonZero(d.utgst_total) })}</span>
          {d.place_of_supply_name && <span>· Place of supply: {d.place_of_supply_name}</span>}
        </div>
        <dl className={clsx(preview.stale && "opacity-60")} aria-live="polite">
          <Row label="Taxable value" value={d.taxable_total} />
          {nonZero(d.discount_total) && <Row label="Discount already deducted" value={d.discount_total} />}
          {nonZero(d.cgst_total) && <Row label="CGST" value={d.cgst_total} />}
          {nonZero(d.sgst_total) && <Row label="SGST" value={d.sgst_total} />}
          {nonZero(d.utgst_total) && <Row label="UTGST" value={d.utgst_total} />}
          {nonZero(d.igst_total) && <Row label="IGST" value={d.igst_total} />}
          {nonZero(d.round_off) && <Row label="Round off" value={d.round_off} />}
          <Row label={kind === "credit_note" ? "Credit note total" : kind === "debit_note" ? "Debit note total" : direction === "sale" ? "Invoice total" : "Bill total"} value={d.grand_total} strong />
        </dl>
        {direction === "sale" && !d.charge_gst && (
          <Alert tone="info" className="mt-3">
            {kind ? "Your business is not registered for regular GST, so this note carries no tax." : "Your business is not registered for regular GST, so this is a Bill of Supply with no tax."}
          </Alert>
        )}
        {direction === "purchase" && !d.charge_gst && (
          <Alert tone="info" className="mt-3">{kind ? "This supplier is not registered for regular GST, so this note carries no tax." : "This supplier is not registered for regular GST, so no tax is charged on this bill."}</Alert>
        )}
        {direction === "purchase" && d.charge_gst && !d.itc_eligible && nonZero(tax) && (
          <Alert tone="warning" className="mt-3">Input tax cannot be claimed by your registration, so it is added to the cost of the purchase.</Alert>
        )}
      </>
    );
  }

  return (
    <Card>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-ink">Totals</h2>
        {!preview.idle && preview.stale && d && <Busy label="Updating…" />}
      </div>
      {body}
      <p className="mt-3 text-xs text-muted">Tax and totals are worked out by the server and worked out again when the document is posted.</p>
    </Card>
  );
}

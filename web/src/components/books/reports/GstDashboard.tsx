"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Alert, Card, CardHeader, EmptyState, PageHeader, Stat, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import { date, number } from "@/lib/format";
import type { GstSummary } from "@/lib/books/types";
import { RequirePermission } from "@/components/app/helpers";
import { todayISO } from "@/components/books/shared";
import { PeriodPicker, PrintButton, PrintHeader, ReportBody } from "./common";
import { fmtMoney, isNegative, monthBounds, periodError, type Period } from "./format";

/** `GET /app/reports/gst-summary` for a period (skipped while the period is invalid). */
export function useGstSummary(period: Period) {
  const invalid = periodError(period);
  const r = useApi<GstSummary>(invalid ? null : "/app/reports/gst-summary", { params: { from: period.from, to: period.to } });
  return { ...r, invalid };
}

/** The one thing this screen must never get wrong: it is a summary, not a return, and nothing is filed. */
export function GstNotes({ notes }: { notes?: string[] }) {
  return (
    <Alert tone="warning" title="A summary of your books, not a GST return. Nothing is filed with the GST portal.">
      {notes && notes.length > 0 && (
        <ul className="mt-1.5 list-disc space-y-1 pl-5">
          {notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}
    </Alert>
  );
}

const SALES_ROWS = [
  ["b2b_tax_invoices", "B2B tax invoices", "customer has a GSTIN"],
  ["b2c_tax_invoices", "B2C tax invoices", "customer has no GSTIN"],
  ["bills_of_supply", "Bills of supply", "no GST charged"],
] as const;

function Inner() {
  const [period, setPeriod] = useState<Period>({ kind: "month", ...monthBounds(todayISO()) });
  const { data, error, isLoading, mutate, invalid } = useGstSummary(period);
  const range = `${date(period.from)} – ${date(period.to)}`;
  const netNegative = data ? isNegative(data.totals.net_payable) : false;

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="GST Dashboard"
          description="Tax booked in your books for a period: output tax on sales, input tax on purchases and the difference. Use it to check your figures before you prepare returns on the GST portal."
          actions={<PrintButton />}
        />
      </div>

      <div className="space-y-5">
        <GstNotes notes={data?.notes} />
        <div className="print:hidden"><PeriodPicker value={period} onChange={setPeriod} allowMonth /></div>

        {!invalid && (
          <ReportBody loading={isLoading || !data} error={error} onRetry={() => void mutate()} title="We couldn't load the GST summary">
            {data && (
              <div className="space-y-5">
                <PrintHeader title="GST Summary" subtitle={range} />

                {data.missing_hsn_lines > 0 && (
                  <Alert tone="warning" title="Some sales lines have no HSN / SAC code"
                    actions={<Link href="/app/taxation/hsn-summary" className="text-sm font-semibold underline underline-offset-2">Open HSN summary</Link>}>
                    The HSN summary for this period has {number(data.missing_hsn_lines)} row{data.missing_hsn_lines === 1 ? "" : "s"} without a code. Add the code to the item before you prepare returns.
                  </Alert>
                )}

                <section aria-label="Tax totals" className="grid gap-3 sm:grid-cols-3">
                  <Stat label="Output tax" value={fmtMoney(data.totals.output_tax)} hint="Tax charged on sales" />
                  <Stat label="Input tax" value={fmtMoney(data.totals.input_tax)} hint="Tax booked on purchases" />
                  <Stat label="Net (output − input)" value={fmtMoney(data.totals.net_payable)} tone={netNegative ? "warning" : undefined}
                    hint={netNegative ? "Input tax is higher than output tax; set-off rules are not applied" : "Simple difference; set-off rules are not applied"} />
                </section>

                <Card padded={false}>
                  <div className="px-5 pt-5"><CardHeader title="Tax by head" description={range} /></div>
                  <TableWrap className="rounded-none border-0 border-t">
                    <Table>
                      <caption className="sr-only">Output tax, input tax and net by tax head for {range}</caption>
                      <thead><tr><Th>Head</Th><Th align="right">Output tax</Th><Th align="right">Input tax</Th><Th align="right">Net</Th></tr></thead>
                      <tbody>
                        {data.heads.map((h) => (
                          <tr key={h.head}>
                            <Td className="font-medium">{h.head}</Td>
                            <Td align="right" num>{fmtMoney(h.output_tax)}</Td>
                            <Td align="right" num>{fmtMoney(h.input_tax)}</Td>
                            <Td align="right" num>{fmtMoney(h.net)}</Td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-canvas font-semibold">
                          <Td>Total</Td>
                          <Td align="right" num>{fmtMoney(data.totals.output_tax)}</Td>
                          <Td align="right" num>{fmtMoney(data.totals.input_tax)}</Td>
                          <Td align="right" num>{fmtMoney(data.totals.net_payable)}</Td>
                        </tr>
                      </tfoot>
                    </Table>
                  </TableWrap>
                </Card>

                <div className="grid gap-5 lg:grid-cols-2">
                  <Card padded={false}>
                    <div className="px-5 pt-5"><CardHeader title="Sales" description="Posted sales documents dated in the period" /></div>
                    <TableWrap className="rounded-none border-0 border-t">
                      <Table>
                        <caption className="sr-only">Sales documents by type for {range}</caption>
                        <thead><tr><Th>Type</Th><Th align="right">Documents</Th><Th align="right">Taxable value</Th><Th align="right">Tax</Th><Th align="right">Total</Th></tr></thead>
                        <tbody>
                          {SALES_ROWS.map(([k, label, sub]) => {
                            const b = data.sales[k];
                            return (
                              <tr key={k}>
                                <Td><span className="font-medium">{label}</span><span className="block text-xs text-muted">{sub}</span></Td>
                                <Td align="right" num>{number(b.count)}</Td>
                                <Td align="right" num>{fmtMoney(b.taxable)}</Td>
                                <Td align="right" num>{fmtMoney(b.tax)}</Td>
                                <Td align="right" num>{fmtMoney(b.total)}</Td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </Table>
                    </TableWrap>
                  </Card>

                  <Card padded={false}>
                    <div className="px-5 pt-5"><CardHeader title="Purchases" description="Posted purchase bills dated in the period" /></div>
                    <TableWrap className="rounded-none border-0 border-t">
                      <Table>
                        <caption className="sr-only">Purchase bills for {range}</caption>
                        <thead><tr><Th>Type</Th><Th align="right">Bills</Th><Th align="right">Taxable value</Th><Th align="right">Tax</Th><Th align="right">Total</Th></tr></thead>
                        <tbody>
                          <tr>
                            <Td className="font-medium">Purchase bills</Td>
                            <Td align="right" num>{number(data.purchases.count)}</Td>
                            <Td align="right" num>{fmtMoney(data.purchases.taxable)}</Td>
                            <Td align="right" num>{fmtMoney(data.purchases.tax)}</Td>
                            <Td align="right" num>{fmtMoney(data.purchases.total)}</Td>
                          </tr>
                        </tbody>
                      </Table>
                    </TableWrap>
                  </Card>
                </div>

                {data.sales.b2b_tax_invoices.count + data.sales.b2c_tax_invoices.count + data.sales.bills_of_supply.count + data.purchases.count === 0 && (
                  <EmptyState title="No posted sales or purchases in this period" description="Pick another period, or post invoices and bills to see their tax here." />
                )}

                <nav aria-label="Related GST screens" className="flex flex-wrap gap-x-6 gap-y-2 text-sm print:hidden">
                  <Link href="/app/taxation/hsn-summary" className="inline-flex items-center gap-1 font-medium text-brand-700 underline-offset-2 hover:underline">HSN / SAC summary <ArrowRight size={14} aria-hidden /></Link>
                  <Link href="/app/taxation/gst-reports" className="inline-flex items-center gap-1 font-medium text-brand-700 underline-offset-2 hover:underline">Sales &amp; purchase registers <ArrowRight size={14} aria-hidden /></Link>
                </nav>
              </div>
            )}
          </ReportBody>
        )}
      </div>
    </>
  );
}

export function GstDashboard() {
  return <RequirePermission permission="gst_report:view" what="GST reports"><Inner /></RequirePermission>;
}

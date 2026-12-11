"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert, EmptyState, PageHeader, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { date } from "@/lib/format";
import { downloadCsv } from "@/lib/books/csv";
import { RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { CsvButton, PeriodPicker, PrintButton, PrintHeader, ReportBody } from "./common";
import { GstNotes, useGstSummary } from "./GstDashboard";
import { fmtMoney, type Period } from "./format";
import { useDefaultYearPeriod } from "./RegisterReport";

const NONE = "(none)";

function Inner() {
  const { can } = useWorkspace();
  const initial = useDefaultYearPeriod();
  const [period, setPeriod] = useState<Period>(initial);
  const { data, error, isLoading, mutate, invalid } = useGstSummary(period);
  const range = `${date(period.from)} – ${date(period.to)}`;
  const missing = data ? data.missing_hsn_lines > 0 || data.hsn_summary.some((r) => r.hsn_sac === NONE) : false;

  function csv() {
    if (!data) return;
    downloadCsv(`hsn-summary_${data.from}_to_${data.to}`, [
      ["HSN / SAC", "Unit", "GST rate (%)", "Quantity", "Taxable value", "Central tax", "State / UT tax", "Integrated tax"],
      ...data.hsn_summary.map((r) => [r.hsn_sac, r.unit, r.gst_rate, r.quantity, r.taxable_value, r.central_tax, r.state_ut_tax, r.integrated_tax]),
    ]);
  }

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="HSN / SAC Summary"
          description="Outward supplies grouped by HSN / SAC code, unit and GST rate, taken from your posted sales tax invoices. Use it to check the HSN table when you prepare returns."
          actions={<><CsvButton onClick={csv} disabled={!data || data.hsn_summary.length === 0} /><PrintButton /></>}
        />
      </div>

      <div className="space-y-5">
        <GstNotes notes={data?.notes} />
        <div className="print:hidden"><PeriodPicker value={period} onChange={setPeriod} allowMonth /></div>

        {!invalid && (
          <ReportBody loading={isLoading || !data} error={error} onRetry={() => void mutate()} title="We couldn't load the HSN summary">
            {data && (
              <div className="space-y-4">
                <PrintHeader title="HSN / SAC Summary" subtitle={range} />

                {missing && (
                  <Alert tone="warning" title="Some sales lines have no HSN / SAC code">
                    Rows marked <strong>{NONE}</strong> come from items or invoice lines without a code. Add the HSN / SAC to the item{can("product:view") ? <> (see <Link href="/app/inventory/products" className="font-medium text-brand-700 underline underline-offset-2">Products &amp; Services</Link>)</> : null} and use it on future invoices.
                  </Alert>
                )}

                <Alert tone="info">
                  Covers posted <strong>sales tax invoices</strong> dated in the period. Bills of supply, purchases and cancelled documents are not included.
                </Alert>

                {data.hsn_summary.length === 0 ? (
                  <EmptyState title="No sales tax invoices in this period" description="Post a sales tax invoice, or choose another period." />
                ) : (
                  <TableWrap>
                    <Table>
                      <caption className="sr-only">HSN / SAC summary of outward supplies for {range}</caption>
                      <thead>
                        <tr>
                          <Th>HSN / SAC</Th><Th>Unit</Th><Th align="right">GST rate</Th><Th align="right">Quantity</Th><Th align="right">Taxable value</Th>
                          <Th align="right">Central tax</Th><Th align="right">State / UT tax</Th><Th align="right">Integrated tax</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.hsn_summary.map((r) => {
                          const none = r.hsn_sac === NONE;
                          return (
                            <tr key={`${r.hsn_sac}|${r.unit}|${r.gst_rate}`} className={none ? "bg-warn-50/60" : undefined}>
                              <Td className="whitespace-nowrap font-medium">{none ? <span className="text-warn-600">{NONE} <span className="text-xs font-normal">missing code</span></span> : r.hsn_sac}</Td>
                              <Td>{r.unit}</Td>
                              <Td align="right" num>{r.gst_rate}%</Td>
                              <Td align="right" num>{r.quantity}</Td>
                              <Td align="right" num>{fmtMoney(r.taxable_value)}</Td>
                              <Td align="right" num>{fmtMoney(r.central_tax)}</Td>
                              <Td align="right" num>{fmtMoney(r.state_ut_tax)}</Td>
                              <Td align="right" num>{fmtMoney(r.integrated_tax)}</Td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </Table>
                  </TableWrap>
                )}
              </div>
            )}
          </ReportBody>
        )}
      </div>
    </>
  );
}

export function HsnSummary() {
  return <RequirePermission permission="gst_report:view" what="GST reports"><Inner /></RequirePermission>;
}

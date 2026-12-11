"use client";

import clsx from "clsx";
import Link from "next/link";
import { useState } from "react";
import { EmptyState, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import { date, titleCase } from "@/lib/format";
import { downloadCsv, type CsvCell } from "@/lib/books/csv";
import type { DocDirection, Register } from "@/lib/books/types";
import { StatusBadge } from "@/components/books/shared";
import { currentFinancialYear } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { AboutReport, CsvButton, PeriodPicker, PrintButton, PrintHeader, ReportBody } from "./common";
import { fmtMoney, periodError, type Period } from "./format";

const CFG = {
  sale: {
    path: "/app/reports/sales-register", title: "Sales Register", file: "sales-register", refLabel: "Reference",
    docPath: "/app/sales/invoices", viewPerm: "sales_invoice:view", noun: "sales documents",
  },
  purchase: {
    path: "/app/reports/purchase-register", title: "Purchase Register", file: "purchase-register", refLabel: "Supplier bill no.",
    docPath: "/app/purchase/bills", viewPerm: "purchase_bill:view", noun: "purchase bills",
  },
} as const;

/** Default period = the current financial year of the active company. */
export function useDefaultYearPeriod(): Period {
  const { ws } = useWorkspace();
  const fy = currentFinancialYear(ws.company?.fy_start_month ?? 4);
  return { kind: "fy", from: fy.from.toISOString().slice(0, 10), to: fy.to.toISOString().slice(0, 10) };
}

const TAX_COLS = [["taxable", "Taxable"], ["cgst", "CGST"], ["sgst", "SGST"], ["utgst", "UTGST"], ["igst", "IGST"], ["round_off", "Round off"], ["total", "Total"]] as const;

/**
 * Sales or purchase register for a period, with every tax column and a "Download CSV" built from the loaded rows.
 * Cancelled documents are listed struck through; the server leaves them out of the totals.
 */
export function RegisterReport({ direction }: { direction: DocDirection }) {
  const cfg = CFG[direction];
  const { can } = useWorkspace();
  const initial = useDefaultYearPeriod();
  const [period, setPeriod] = useState<Period>(initial);
  const invalid = periodError(period);
  const { data, error, isLoading, mutate } = useApi<Register>(invalid ? null : cfg.path, { params: { from: period.from, to: period.to } });
  const range = `${date(period.from)} – ${date(period.to)}`;
  const link = can(cfg.viewPerm);

  function csv() {
    if (!data) return;
    const rows: CsvCell[][] = [
      ["Date", "Number", cfg.refLabel, "Party", "GSTIN", "Document type", "Status", "Taxable value", "CGST", "SGST", "UTGST", "IGST", "Round off", "Total"],
      ...data.rows.map((r) => [r.date, r.number, r.reference_no, r.party_name, r.gstin, titleCase(r.document_type), r.status,
        r.taxable, r.cgst, r.sgst, r.utgst, r.igst, r.round_off, r.total]),
      ["Total (cancelled documents excluded)", "", "", "", "", "", "", data.totals.taxable, data.totals.cgst, data.totals.sgst, data.totals.utgst,
        data.totals.igst, data.totals.round_off, data.totals.total],
    ];
    downloadCsv(`${cfg.file}_${data.from}_to_${data.to}`, rows);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 print:hidden">
        <PeriodPicker value={period} onChange={setPeriod} allowMonth />
        <div className="flex flex-wrap items-center gap-2 sm:pt-6">
          <CsvButton onClick={csv} disabled={!data || data.rows.length === 0} />
          <PrintButton />
        </div>
      </div>

      {!invalid && (
        <ReportBody loading={isLoading || !data} error={error} onRetry={() => void mutate()}>
          {data && (
            <div className="space-y-4">
              <PrintHeader title={cfg.title} subtitle={range} />
              {data.rows.length === 0 ? (
                <EmptyState title={`No ${cfg.noun} in this period`} description="Posted and cancelled documents dated within the period are listed here. Drafts are not included." />
              ) : (
                <TableWrap>
                  <Table>
                    <caption className="sr-only">{cfg.title} for {range}</caption>
                    <thead>
                      <tr>
                        <Th>Date</Th><Th>Number</Th><Th>{cfg.refLabel}</Th><Th>Party</Th><Th>GSTIN</Th><Th>Type</Th>
                        {TAX_COLS.map(([k, label]) => <Th key={k} align="right">{label}</Th>)}
                        <Th>Status</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.rows.map((r) => {
                        const cancelled = r.status === "cancelled";
                        const struck = cancelled ? "text-muted line-through" : undefined;
                        return (
                          <tr key={r.id}>
                            <Td num className={clsx("whitespace-nowrap", struck)}>{date(r.date)}</Td>
                            <Td className={clsx("whitespace-nowrap font-medium", struck)}>
                              {link && r.number ? <Link href={`${cfg.docPath}/${r.id}`} className="text-brand-700 underline-offset-2 hover:underline">{r.number}</Link> : (r.number ?? "—")}
                            </Td>
                            <Td className={struck}>{r.reference_no ?? "—"}</Td>
                            <Td className={struck}>{r.party_name ?? "—"}</Td>
                            <Td className={clsx("whitespace-nowrap", struck)}>{r.gstin ?? "—"}</Td>
                            <Td className={clsx("whitespace-nowrap", struck)}>{titleCase(r.document_type)}</Td>
                            {TAX_COLS.map(([k]) => <Td key={k} align="right" num className={struck}>{fmtMoney(r[k])}</Td>)}
                            <Td>{cancelled ? <StatusBadge status="cancelled" /> : <StatusBadge status="posted" />}</Td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-canvas font-semibold">
                        <td colSpan={6} className="border-t border-line px-3 py-2.5 text-ink">
                          Total <span className="text-xs font-normal text-muted">(cancelled documents are excluded)</span>
                        </td>
                        {TAX_COLS.map(([k]) => <Td key={k} align="right" num className="border-t border-line">{fmtMoney(data.totals[k])}</Td>)}
                        <td className="border-t border-line" />
                      </tr>
                    </tfoot>
                  </Table>
                </TableWrap>
              )}
              <AboutReport notes={data.notes} />
            </div>
          )}
        </ReportBody>
      )}
    </div>
  );
}

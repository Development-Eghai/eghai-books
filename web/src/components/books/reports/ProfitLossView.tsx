"use client";

import Link from "next/link";
import { Stat, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import { date } from "@/lib/format";
import type { ProfitLoss } from "@/lib/books/types";
import { AboutReport, Amount, LedgerLink, PrintHeader, ReportBody } from "./common";
import { fmtMoney, isNegative, periodError, type Period } from "./format";

/** Gross profit is reported after these sections (server order: Sales, Direct Incomes, Purchases, Direct Expenses, Indirect Incomes, Indirect Expenses). */
const GROSS_AFTER = "Direct Expenses";

function ResultRow({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const neg = isNegative(value);
  return (
    <tr className="bg-canvas">
      <Td className="py-3 font-semibold">{label}{hint && <span className="ml-2 text-xs font-normal text-muted">{hint}</span>}</Td>
      <Td align="right" className="py-3 font-semibold"><Amount negative={neg}>{fmtMoney(value)}</Amount></Td>
    </tr>
  );
}

export function ProfitLossView({ period }: { period: Period }) {
  const invalid = periodError(period);
  const { data, error, isLoading, mutate } = useApi<ProfitLoss>(invalid ? null : "/app/reports/profit-loss", {
    params: { from: period.from, to: period.to },
  });
  if (invalid) return null;
  const range = `${date(period.from)} – ${date(period.to)}`;

  return (
    <ReportBody loading={isLoading || !data} error={error} onRetry={() => void mutate()}>
      {data && (
        <div className="space-y-4">
          <PrintHeader title="Profit & Loss" subtitle={range} />

          <div className="grid gap-3 sm:grid-cols-2">
            <Stat label="Gross profit / (loss)" value={fmtMoney(data.gross_profit)} tone={isNegative(data.gross_profit) ? "danger" : undefined} hint="After opening and closing stock" />
            <Stat label="Net profit / (loss)" value={fmtMoney(data.net_profit)} tone={isNegative(data.net_profit) ? "danger" : undefined} />
          </div>

          <TableWrap>
            <Table>
              <caption className="sr-only">Profit and loss for {range}</caption>
              <thead><tr><Th>Particulars</Th><Th align="right">Amount</Th></tr></thead>
              {data.sections.map((s) => (
                <tbody key={s.name}>
                  <tr>
                    <th scope="colgroup" colSpan={2} className="border-b border-line-soft bg-canvas/60 px-3 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      {s.name} <span className="ml-1 font-normal normal-case text-muted">({s.kind === "income" ? "income" : "expense"})</span>
                    </th>
                  </tr>
                  {s.rows.length === 0 ? (
                    <tr><Td className="pl-6 text-muted">No entries in this period</Td><Td align="right" className="text-muted">—</Td></tr>
                  ) : s.rows.map((r) => (
                    <tr key={r.ledger_id}>
                      <Td className="pl-6"><LedgerLink id={r.ledger_id} from={period.from} to={period.to}>{r.name}</LedgerLink><span className="ml-2 text-xs text-muted">{r.group !== s.name ? r.group : ""}</span></Td>
                      <Td align="right"><Amount negative={isNegative(r.amount)}>{fmtMoney(r.amount)}</Amount></Td>
                    </tr>
                  ))}
                  <tr className="font-medium">
                    <Td className="border-b border-line pl-6 text-ink-soft">Total {s.name.toLowerCase()}</Td>
                    <Td align="right" className="border-b border-line"><Amount negative={isNegative(s.total)}>{fmtMoney(s.total)}</Amount></Td>
                  </tr>
                  {s.name === GROSS_AFTER && data.opening_stock != null && data.closing_stock != null && (
                    <>
                      <tr>
                        <Td className="pl-6">Less: opening stock<span className="ml-2 text-xs text-muted">incl. opening stock entered in this period</span></Td>
                        <Td align="right"><Amount negative={isNegative(data.opening_stock)}>{fmtMoney(data.opening_stock)}</Amount></Td>
                      </tr>
                      <tr>
                        <Td className="pl-6"><Link href={`/app/inventory/stock?as_of=${period.to}`} className="text-brand-700 underline-offset-2 hover:underline">Add: closing stock</Link><span className="ml-2 text-xs text-muted">weighted average cost</span></Td>
                        <Td align="right"><Amount negative={isNegative(data.closing_stock)}>{fmtMoney(data.closing_stock)}</Amount></Td>
                      </tr>
                    </>
                  )}
                  {s.name === GROSS_AFTER && <ResultRow label="Gross profit / (loss)" value={data.gross_profit} />}
                </tbody>
              ))}
              <tfoot>
                <ResultRow label="Net profit / (loss)" value={data.net_profit} />
              </tfoot>
            </Table>
          </TableWrap>

          <AboutReport notes={data.notes} />
        </div>
      )}
    </ReportBody>
  );
}

"use client";

import Link from "next/link";
import { Alert, Card, TableWrap, Td, Th } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import { date } from "@/lib/format";
import type { BalanceSheet } from "@/lib/books/types";
import { currentFinancialYear } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { AboutReport, Amount, LedgerLink, PrintHeader, ReportBody } from "./common";
import { fmtMoney, isISODate, isNegative } from "./format";

type Row = BalanceSheet["assets"][number];

/** Rows of one side, grouped under their top-level account group (server order is kept). */
function SideRows({ rows, from, to, empty }: { rows: Row[]; from: string; to: string; empty: string }) {
  const groups: [string, Row[]][] = [];
  for (const r of rows) {
    const g = groups.find(([name]) => name === r.top_group);
    if (g) g[1].push(r); else groups.push([r.top_group, [r]]);
  }
  if (groups.length === 0) return <tbody><tr><Td className="text-muted">{empty}</Td><Td align="right" className="text-muted">—</Td></tr></tbody>;
  return (
    <>
      {groups.map(([name, list]) => (
        <tbody key={name}>
          <tr><th scope="colgroup" colSpan={2} className="border-b border-line-soft bg-canvas/60 px-3 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-ink-soft">{name}</th></tr>
          {list.map((r) => (
            <tr key={r.ledger_id ?? r.name}>
              <Td className="pl-6">
                {r.ledger_id
                  ? <LedgerLink id={r.ledger_id} from={from} to={to}>{r.name}</LedgerLink>
                  : <Link href={`/app/inventory/stock?as_of=${to}`} className="text-brand-700 underline-offset-2 hover:underline">{r.name}</Link>}
                <span className="ml-2 text-xs text-muted">{r.group !== name ? r.group : ""}</span></Td>
              <Td align="right"><Amount negative={isNegative(r.amount)}>{fmtMoney(r.amount)}</Amount></Td>
            </tr>
          ))}
        </tbody>
      ))}
    </>
  );
}

function TotalRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <tr className={strong ? "bg-canvas font-semibold" : "font-medium"}>
      <Td className="border-b border-line">{label}</Td>
      <Td align="right" className="border-b border-line"><Amount negative={isNegative(value)}>{fmtMoney(value)}</Amount></Td>
    </tr>
  );
}

export function BalanceSheetView({ asOf }: { asOf: string }) {
  const { ws, can } = useWorkspace();
  const valid = isISODate(asOf);
  const { data, error, isLoading, mutate } = useApi<BalanceSheet>(valid ? "/app/reports/balance-sheet" : null, { params: { as_of: asOf } });
  if (!valid) return <p role="alert" className="text-sm font-medium text-danger-600">Enter a valid date.</p>;

  // Drill-down window for ledger statements: the financial year that contains the "as of" date.
  const fy = currentFinancialYear(ws.company?.fy_start_month ?? 4, new Date(`${asOf}T00:00:00Z`));
  const from = fy.from.toISOString().slice(0, 10);

  return (
    <ReportBody loading={isLoading || !data} error={error} onRetry={() => void mutate()}>
      {data && (
        <div className="space-y-4">
          <PrintHeader title="Balance Sheet" subtitle={`As of ${date(data.as_of)}`} />

          {!data.balanced && (
            <Alert tone="warning" className="border-2" title={
              <>Balance sheet does not balance: <span className="num">{fmtMoney(data.difference)}</span> difference</>
            }>
              <p>
                {data.difference_side === "assets_higher" ? "Total assets are higher than total liabilities and equity" : "Total liabilities and equity are higher than total assets"} by{" "}
                <strong className="num">{fmtMoney(data.difference)}</strong>. This usually means the opening balances entered for your ledgers do not balance.
                The difference is shown as it is and has not been adjusted away.
                {can("ledger:view") && <> Check the opening balances under <Link href="/app/accounting/ledgers" className="font-medium text-brand-700 underline underline-offset-2">Ledgers</Link>.</>}
              </p>
            </Alert>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card padded={false}>
              <TableWrap className="border-0">
                <table className="w-full border-collapse text-left text-sm">
                  <caption className="sr-only">Assets as of {date(data.as_of)}</caption>
                  <thead><tr><Th>Assets</Th><Th align="right">Amount</Th></tr></thead>
                  <SideRows rows={data.assets} from={from} to={data.as_of} empty="No asset balances" />
                  <tfoot><TotalRow label="Total assets" value={data.totals.assets} strong /></tfoot>
                </table>
              </TableWrap>
            </Card>

            <Card padded={false}>
              <TableWrap className="border-0">
                <table className="w-full border-collapse text-left text-sm">
                  <caption className="sr-only">Liabilities and equity as of {date(data.as_of)}</caption>
                  <thead><tr><Th>Liabilities &amp; equity</Th><Th align="right">Amount</Th></tr></thead>
                  <tbody>
                    <tr><th scope="colgroup" colSpan={2} className="border-b border-line-soft bg-canvas px-3 py-1.5 text-left text-xs font-bold uppercase tracking-wide text-ink">Liabilities</th></tr>
                  </tbody>
                  <SideRows rows={data.liabilities} from={from} to={data.as_of} empty="No liability balances" />
                  <tbody><TotalRow label="Total liabilities" value={data.totals.liabilities} /></tbody>
                  <tbody>
                    <tr><th scope="colgroup" colSpan={2} className="border-b border-line-soft bg-canvas px-3 py-1.5 text-left text-xs font-bold uppercase tracking-wide text-ink">Equity</th></tr>
                  </tbody>
                  <SideRows rows={data.equity} from={from} to={data.as_of} empty="No equity balances" />
                  <tbody>
                    <tr>
                      <Td className="pl-6">Profit &amp; loss (cumulative)<span className="ml-2 text-xs text-muted">derived from all entries up to this date</span></Td>
                      <Td align="right"><Amount negative={isNegative(data.profit_and_loss)}>{fmtMoney(data.profit_and_loss)}</Amount></Td>
                    </tr>
                    <TotalRow label="Total equity" value={data.totals.equity} />
                  </tbody>
                  <tfoot><TotalRow label="Total liabilities & equity" value={data.totals.liabilities_and_equity} strong /></tfoot>
                </table>
              </TableWrap>
            </Card>
          </div>

          <AboutReport notes={data.notes} />
        </div>
      )}
    </ReportBody>
  );
}

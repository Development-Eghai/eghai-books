"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Alert, EmptyState, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import { date } from "@/lib/format";
import type { TrialBalance } from "@/lib/books/types";
import { DrCrText } from "@/components/books/shared";
import { useWorkspace } from "@/components/app/workspace";
import { AboutReport, LedgerLink, PrintHeader, ReportBody } from "./common";
import { fmtMoney, periodError, type Period } from "./format";

const dash = (v: string) => (v === "0.00" ? "—" : fmtMoney(v));

export function TrialBalanceView({ period }: { period: Period }) {
  const { can } = useWorkspace();
  const invalid = periodError(period);
  const { data, error, isLoading, mutate } = useApi<TrialBalance>(invalid ? null : "/app/reports/trial-balance", {
    params: { from: period.from, to: period.to },
  });

  const groups = useMemo(() => {
    const m = new Map<string, TrialBalance["rows"]>();
    for (const r of data?.rows ?? []) m.set(r.group, [...(m.get(r.group) ?? []), r]);
    return [...m.entries()];
  }, [data]);

  if (invalid) return null;
  const range = `${date(period.from)} – ${date(period.to)}`;

  return (
    <ReportBody loading={isLoading || !data} error={error} onRetry={() => void mutate()}>
      {data && (
        <div className="space-y-4">
          <PrintHeader title="Trial Balance" subtitle={range} />

          {!data.balanced && (
            <Alert tone="warning" className="border-2" title={
              <>Trial balance does not balance: <span className="num">{fmtMoney(data.difference)}</span> {data.difference_side === "Dr" ? "more on the debit side" : "more on the credit side"}</>
            }>
              <p>
                Total closing debits and total closing credits differ by <strong className="num">{fmtMoney(data.difference)} {data.difference_side}</strong>.
                This usually means the opening balances entered for your ledgers do not balance. The difference is shown here as it is; nothing has been
                hidden or adjusted to make the report look balanced.
                {can("ledger:view") && <> Check the opening balances under <Link href="/app/accounting/ledgers" className="font-medium text-brand-700 underline underline-offset-2">Ledgers</Link>.</>}
              </p>
            </Alert>
          )}

          {groups.length === 0 ? (
            <EmptyState title="No balances or entries in this period" description="Ledgers appear here once they have an opening balance or an entry in the period." />
          ) : (
            <TableWrap>
              <Table>
                <caption className="sr-only">Trial balance for {range}, grouped by account group</caption>
                <thead>
                  <tr><Th>Ledger</Th><Th align="right">Opening</Th><Th align="right">Debit</Th><Th align="right">Credit</Th><Th align="right">Closing</Th></tr>
                </thead>
                {groups.map(([group, rows]) => (
                  <tbody key={group}>
                    <tr><th scope="colgroup" colSpan={5} className="border-b border-line-soft bg-canvas/60 px-3 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-ink-soft">{group}</th></tr>
                    {rows.map((r) => (
                      <tr key={r.ledger_id ?? r.name}>
                        <Td className="pl-6">
                          <LedgerLink id={r.ledger_id} from={period.from} to={period.to}>{r.name}</LedgerLink>
                          {r.derived && <span className="ml-2 rounded bg-canvas px-1.5 py-0.5 text-[11px] font-medium text-muted">derived</span>}
                        </Td>
                        <Td align="right"><DrCrText value={r.opening} /></Td>
                        <Td align="right" num>{dash(r.debit)}</Td>
                        <Td align="right" num>{dash(r.credit)}</Td>
                        <Td align="right"><DrCrText value={r.closing} /></Td>
                      </tr>
                    ))}
                  </tbody>
                ))}
                <tfoot>
                  <tr className="bg-canvas font-semibold">
                    <Td>Total</Td>
                    <Td align="right" className="text-muted">—</Td>
                    <Td align="right" num>{fmtMoney(data.totals.period_debit)}</Td>
                    <Td align="right" num>{fmtMoney(data.totals.period_credit)}</Td>
                    <Td align="right">
                      <DrCrText value={{ amount: data.totals.closing_debit, side: "Dr" }} className="block" />
                      <DrCrText value={{ amount: data.totals.closing_credit, side: "Cr" }} className="block" />
                    </Td>
                  </tr>
                </tfoot>
              </Table>
            </TableWrap>
          )}

          <p className="text-xs text-muted">
            Debit and credit columns show movement within {range}. Closing balances are shown with Dr / Cr; the closing total shows all debit balances and all credit balances separately.
          </p>
          <AboutReport notes={data.notes} />
        </div>
      )}
    </ReportBody>
  );
}

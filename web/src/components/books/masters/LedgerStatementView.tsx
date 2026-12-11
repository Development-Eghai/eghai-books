"use client";

import Link from "next/link";
import clsx from "clsx";
import { useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, Printer } from "lucide-react";
import { Alert, Badge, Card, Skeleton, Stat, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { useRouter } from "next/navigation";
import { useApi } from "@/lib/api";
import { DeleteToBin } from "@/components/app/DeleteToBin";
import { invalidate } from "@/components/app/workspace";
import { date, money, titleCase } from "@/lib/format";
import type { FinancialYear, LedgerStatement } from "@/lib/books/types";
import { ErrorState } from "@/components/app/errors";
import { currentFinancialYear, RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { DrCrText } from "@/components/books/shared";
import { isZeroAmount } from "./amount";
import { PartyLedgerLink } from "./parts";

/** Debit / credit cell: zero shows as a dash so the real entries stand out. */
const amountCell = (v: string) => (isZeroAmount(v) ? <span className="text-muted">—</span> : <span className="num">{money(v)}</span>);

/** A table cell that spans several columns (the shared `Td` has no colSpan). */
function SpanTd({ cols, className, children }: { cols: number; className?: string; children?: ReactNode }) {
  return <td colSpan={cols} className={clsx("border-b border-line-soft px-3 py-2.5 align-middle text-ink", className)}>{children}</td>;
}

/** `/app/accounting/ledgers/[id]` */
export function LedgerStatementPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="report_financial:view" what="ledger statements">
      <LedgerStatementView ledgerId={id} variant="page" />
    </RequirePermission>
  );
}

/**
 * Ledger statement for one ledger over a date range (default: the current financial year). Every figure comes from the
 * server; the browser only formats it. Used as a page and as the Statement tab on customer / supplier pages.
 */
export function LedgerStatementView({ ledgerId, variant = "page" }: { ledgerId: string; variant?: "page" | "embedded" }) {
  const { ws, can, writable } = useWorkspace();
  const router = useRouter();
  const fyStart = ws.company?.fy_start_month ?? 4;
  const initial = useMemo(() => {
    const fy = currentFinancialYear(fyStart);
    return { from: fy.from.toISOString().slice(0, 10), to: fy.to.toISOString().slice(0, 10) };
  }, [fyStart]);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const rangeOk = from !== "" && to !== "" && from <= to;

  const fys = useApi<{ items: FinancialYear[]; current: string | null }>("/app/financial-years");
  const { data, error, isValidating, mutate } = useApi<LedgerStatement>(rangeOk ? "/app/reports/ledger-statement" : null, {
    params: { ledger_id: ledgerId, from, to },
    swr: { keepPreviousData: true },
  });

  const years = fys.data?.items ?? [];
  const matchedYear = years.find((f) => f.starts_on === from && f.ends_on === to)?.id ?? "custom";
  const stmt = data && data.ledger.id === ledgerId ? data : undefined;
  const isParty = stmt ? stmt.ledger.group === "Sundry Debtors" || stmt.ledger.group === "Sundry Creditors" : false;
  const page = variant === "page";

  const controls = (
    <div className="mb-4 flex flex-wrap items-end gap-3 print:hidden">
      {years.length > 0 && (
        <Select label="Financial year" value={matchedYear} className="w-full sm:w-44"
          onChange={(e) => {
            const fy = years.find((f) => f.id === e.target.value);
            if (fy) { setFrom(fy.starts_on); setTo(fy.ends_on); }
          }}>
          {matchedYear === "custom" && <option value="custom">Custom dates</option>}
          {years.map((f) => <option key={f.id} value={f.id}>{f.label}{f.status === "closed" ? " (closed)" : ""}</option>)}
        </Select>
      )}
      <Input label="From" type="date" value={from} className="w-full sm:w-44" onChange={(e) => setFrom(e.target.value)} />
      <Input label="To" type="date" value={to} min={from || undefined} className="w-full sm:w-44"
        error={from && to && to < from ? "The end date cannot be before the start date." : undefined} onChange={(e) => setTo(e.target.value)} />
      <Button variant="secondary" icon={<Printer size={16} aria-hidden />} disabled={!stmt} onClick={() => window.print()}>Print</Button>
    </div>
  );

  return (
    <>
      {page && (
        <div className="mb-4 print:hidden">
          <Link href="/app/accounting/ledgers" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
            <ArrowLeft size={14} aria-hidden /> All ledgers
          </Link>
        </div>
      )}

      {page && (
        <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-ink sm:text-2xl">{stmt ? stmt.ledger.name : "Ledger statement"}</h1>
            <p className="mt-1 text-sm text-muted">
              {stmt ? <>Ledger statement · {stmt.ledger.group} · {titleCase(stmt.ledger.nature)}</> : "Every entry posted to this ledger, with a running balance."}
            </p>
          </div>
          {stmt && isParty && <div className="print:hidden"><PartyLedgerLink ledger={{ id: stmt.ledger.id, name: stmt.ledger.name, group: { name: stmt.ledger.group } }} can={can} /></div>}
          {stmt && !isParty && !stmt.ledger.is_system && can("ledger:edit") && (
            <div className="print:hidden">
              <DeleteToBin path={`/app/ledgers/${stmt.ledger.id}`} noun="ledger" name={stmt.ledger.name} disabled={!writable}
                title={writable ? undefined : "Your subscription is read-only, so changes are blocked."}
                onDeleted={async () => { await invalidate("/app/ledgers", "/app/account-groups"); router.push("/app/accounting/ledgers"); }}>
                <p>Only a ledger with no entries and no opening balance can be deleted.</p>
              </DeleteToBin>
            </div>
          )}
        </div>
      )}

      {controls}

      {/* shown on paper only */}
      {stmt && (
        <div className="mb-4 hidden print:block">
          <p className="text-sm font-semibold">{ws.company?.name ?? ws.tenant.name}</p>
          <p className="text-sm">Ledger statement: {stmt.ledger.name} ({stmt.ledger.group})</p>
          <p className="text-sm">Period: {date(stmt.from)} to {date(stmt.to)}</p>
        </div>
      )}

      {!rangeOk ? (
        <Alert tone="warning">Choose a start date and an end date that is not before it.</Alert>
      ) : error ? (
        <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load this statement" />
      ) : !stmt ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading statement"><Skeleton className="h-20" /><Skeleton className="h-64" /></div>
      ) : (
        <div className={isValidating ? "opacity-70 transition-opacity" : undefined} aria-busy={isValidating}>
          {stmt.truncated && (
            <Alert tone="warning" className="mb-4" title="This statement is cut short">
              There are more entries in this period than can be shown, so the rows below stop early and the closing balance reflects only the rows shown.
              Choose a shorter date range to see everything.
            </Alert>
          )}

          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Opening balance" value={<DrCrText value={stmt.opening} />} hint={`On ${date(stmt.from)}`} />
            <Stat label="Total debit" value={amountCell(stmt.total_debit)} />
            <Stat label="Total credit" value={amountCell(stmt.total_credit)} />
            <Stat label="Closing balance" value={<DrCrText value={stmt.closing} />} hint={`On ${date(stmt.to)}`} />
          </div>

          <TableWrap>
            <Table>
              <thead>
                <tr>
                  <Th>Date</Th><Th>Voucher no.</Th><Th>Type</Th><Th>Narration</Th>
                  <Th align="right">Debit</Th><Th align="right">Credit</Th><Th align="right">Balance</Th>
                </tr>
              </thead>
              <tbody>
                <tr className="bg-canvas/60 font-medium">
                  <SpanTd cols={6}>Opening balance <span className="font-normal text-muted">as on {date(stmt.from)}</span></SpanTd>
                  <Td align="right"><DrCrText value={stmt.opening} /></Td>
                </tr>
                {stmt.rows.length === 0 && (
                  <tr><SpanTd cols={7} className="py-8 text-center text-muted">No entries between {date(stmt.from)} and {date(stmt.to)}.</SpanTd></tr>
                )}
                {stmt.rows.map((r, i) => (
                  <tr key={`${r.voucher_id}-${i}`} className={r.is_reversal ? "bg-warn-50/60" : undefined}>
                    <Td className="whitespace-nowrap">{date(r.date)}</Td>
                    <Td className="whitespace-nowrap">
                      {can("voucher:view")
                        ? <Link href={`/app/accounting/vouchers/${r.voucher_id}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">{r.number}</Link>
                        : <span className="font-medium">{r.number}</span>}
                      {r.voucher_status === "cancelled" && <Badge tone="danger" className="ml-2">Cancelled</Badge>}
                    </Td>
                    <Td className="whitespace-nowrap">{titleCase(r.type)}</Td>
                    <Td className="min-w-[12rem]">
                      {r.is_reversal && <Badge tone="warning" className="mr-2">Reversal</Badge>}
                      {r.narration ?? <span className="text-muted">—</span>}
                      {r.reference && <span className="block text-xs text-muted">Ref: {r.reference}</span>}
                    </Td>
                    <Td align="right">{amountCell(r.debit)}</Td>
                    <Td align="right">{amountCell(r.credit)}</Td>
                    <Td align="right"><DrCrText value={r.balance} /></Td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-canvas/60 font-semibold">
                  <SpanTd cols={4}>Totals for the period</SpanTd>
                  <Td align="right">{amountCell(stmt.total_debit)}</Td>
                  <Td align="right">{amountCell(stmt.total_credit)}</Td>
                  <Td />
                </tr>
                <tr className="bg-canvas/60 font-semibold">
                  <SpanTd cols={6}>Closing balance <span className="font-normal text-muted">as on {date(stmt.to)}</span></SpanTd>
                  <Td align="right"><DrCrText value={stmt.closing} /></Td>
                </tr>
              </tfoot>
            </Table>
          </TableWrap>

          {stmt.notes.length > 0 && (
            <Card className="mt-4 !p-4">
              <ul className="list-disc space-y-1 pl-5 text-sm text-ink-soft">{stmt.notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </Card>
          )}
          <p className="mt-3 text-xs text-muted">Dr = debit balance, Cr = credit balance. Figures are prepared from your posted entries and have not been audited.</p>
        </div>
      )}
    </>
  );
}


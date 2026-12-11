"use client";

import clsx from "clsx";
import Link from "next/link";
import { Fragment, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Alert, EmptyState, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { Input } from "@/components/ui/form";
import { useApi } from "@/lib/api";
import { date } from "@/lib/format";
import type { Ageing, DocDirection } from "@/lib/books/types";
import { todayISO } from "@/components/books/shared";
import { useWorkspace } from "@/components/app/workspace";
import { AboutReport, Amount, PrintButton, PrintHeader, ReportBody } from "./common";
import { fmtMoney, isISODate, isNegative } from "./format";

const BUCKETS = [
  ["not_due", "Not due"], ["d1_30", "1–30 days"], ["d31_60", "31–60 days"], ["d61_90", "61–90 days"], ["d90_plus", "Over 90 days"],
] as const;

const CFG = {
  sale: {
    path: "/app/reports/receivables", title: "Receivables ageing", partyLabel: "Customer", docPath: "/app/sales/invoices", viewPerm: "sales_invoice:view",
    empty: "No customer invoices are outstanding", owes: "Customers owe you",
  },
  purchase: {
    path: "/app/reports/payables", title: "Payables ageing", partyLabel: "Supplier", docPath: "/app/purchase/bills", viewPerm: "purchase_bill:view",
    empty: "No supplier bills are outstanding", owes: "You owe suppliers",
  },
} as const;

const zeroDash = (v: string) => (v === "0.00" ? "—" : fmtMoney(v));

/** Outstanding documents of each customer (receivables) or supplier (payables) by how overdue they are, with per-party drill-down. */
export function AgeingReport({ direction }: { direction: DocDirection }) {
  const cfg = CFG[direction];
  const { can } = useWorkspace();
  const [asOf, setAsOf] = useState(() => todayISO());
  const [open, setOpen] = useState<Set<string>>(new Set());
  const valid = isISODate(asOf);
  const { data, error, isLoading, mutate } = useApi<Ageing>(valid ? cfg.path : null, { params: { as_of: asOf } });
  const link = can(cfg.viewPerm);

  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <Input label="As of" type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="w-full sm:w-48"
          error={valid ? undefined : "Enter a valid date."} />
        <PrintButton />
      </div>

      {valid && (
        <ReportBody loading={isLoading || !data} error={error} onRetry={() => void mutate()}>
          {data && (
            <div className="space-y-4">
              <PrintHeader title={cfg.title} subtitle={`As of ${date(data.as_of)}`} />
              {data.rows.length === 0 ? (
                <EmptyState title={cfg.empty} description="Posted documents with an unpaid balance appear here. Money received or paid on account (not tied to a document) is not part of this table." />
              ) : (
                <>
                  <Alert tone="info">
                    {cfg.owes}: <strong className="num">{fmtMoney(data.totals.total)}</strong> across {data.rows.length} {data.rows.length === 1 ? cfg.partyLabel.toLowerCase() : `${cfg.partyLabel.toLowerCase()}s`}, from documents with an unpaid balance as of {date(data.as_of)}.
                  </Alert>
                  <TableWrap>
                    <Table>
                      <caption className="sr-only">{cfg.title} as of {date(data.as_of)}</caption>
                      <thead>
                        <tr>
                          <Th>{cfg.partyLabel}</Th>
                          {BUCKETS.map(([k, label]) => <Th key={k} align="right">{label}</Th>)}
                          <Th align="right">Outstanding</Th>
                          <Th align="right">Other balance</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.rows.map((p) => {
                          const isOpen = open.has(p.party_id);
                          return (
                            <Fragment key={p.party_id}>
                              <tr className="hover:bg-canvas/60">
                                <Td>
                                  <button type="button" aria-expanded={isOpen} onClick={() => toggle(p.party_id)}
                                    className="-ml-1 flex items-center gap-1.5 rounded px-1 py-0.5 text-left font-medium hover:text-brand-700">
                                    <ChevronRight size={16} className={clsx("shrink-0 text-muted transition-transform", isOpen && "rotate-90")} aria-hidden />
                                    <span>{p.party_name ?? "(unnamed)"}</span>
                                    <span className="text-xs font-normal text-muted">({p.documents.length} {p.documents.length === 1 ? "document" : "documents"})</span>
                                  </button>
                                </Td>
                                {BUCKETS.map(([k]) => <Td key={k} align="right" num>{zeroDash(p.buckets[k])}</Td>)}
                                <Td align="right" num className="font-medium">{fmtMoney(p.total)}</Td>
                                <Td align="right"><Amount negative={isNegative(p.other_balance)}>{zeroDash(p.other_balance)}</Amount></Td>
                              </tr>
                              {isOpen && p.documents.map((d) => (
                                <tr key={d.id} className="bg-canvas/50 text-[13px]">
                                  <Td className="pl-9">
                                    {link && d.number ? <Link href={`${cfg.docPath}/${d.id}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">{d.number}</Link> : <span className="font-medium">{d.number ?? "—"}</span>}
                                    {d.reference_no && <span className="ml-2 text-xs text-muted">ref {d.reference_no}</span>}
                                    <span className="num block text-xs text-muted">
                                      {date(d.invoice_date)}{d.due_date ? ` · due ${date(d.due_date)}` : " · no due date"}
                                      {d.days_overdue > 0 ? ` · ${d.days_overdue} day${d.days_overdue === 1 ? "" : "s"} overdue` : ""} · total {fmtMoney(d.total)}
                                    </span>
                                  </Td>
                                  {BUCKETS.map(([k]) => <Td key={k} align="right" num>{d.bucket === k ? fmtMoney(d.outstanding) : ""}</Td>)}
                                  <Td align="right" num>{fmtMoney(d.outstanding)}</Td>
                                  <Td />
                                </tr>
                              ))}
                            </Fragment>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-canvas font-semibold">
                          <Td>Total</Td>
                          {BUCKETS.map(([k]) => <Td key={k} align="right" num>{zeroDash(data.totals[k])}</Td>)}
                          <Td align="right" num>{fmtMoney(data.totals.total)}</Td>
                          <Td align="right" className="text-muted">—</Td>
                        </tr>
                      </tfoot>
                    </Table>
                  </TableWrap>
                </>
              )}
              <AboutReport notes={data.notes} />
            </div>
          )}
        </ReportBody>
      )}
    </div>
  );
}

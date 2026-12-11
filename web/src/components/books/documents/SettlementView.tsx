"use client";

import Link from "next/link";
import { useState } from "react";
import clsx from "clsx";
import { ArrowLeft, Printer, XCircle } from "lucide-react";
import { ErrorState, friendlyError } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import type { CompanyProfile } from "@/components/app/types";
import { useWorkspace } from "@/components/app/workspace";
import { StatusBadge } from "@/components/books/shared";
import { Button } from "@/components/ui/button";
import { Alert, Card, PageHeader, PageSpinner, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { ApiError, post, useApi } from "@/lib/api";
import { amountInWords, cmpMoney } from "@/lib/books/decimal";
import type { VoucherDetail } from "@/lib/books/types";
import { date, dateTime, money } from "@/lib/format";
import { invalidateBooks, SETTLE_CONFIG } from "./config";
import { ReasonModal } from "./fields";
import { addressLines, amt, friendlyFieldMessage } from "./fmt";
import { PrintPageStyle } from "./InvoicePaper";

function explain(e: unknown): string {
  if (e instanceof ApiError && e.status === 422 && Object.keys(e.fields).length) {
    return Object.entries(e.fields).map(([k, v]) => friendlyFieldMessage(k, v)).join(" ");
  }
  return friendlyError(e).message;
}

/** Receipt / payment page: print-friendly voucher, the documents it was applied to, the ledger entries, and cancel. */
export function SettlementView({ kind, id }: { kind: "receipt" | "payment"; id: string }) {
  const cfg = SETTLE_CONFIG[kind];
  const toast = useToast();
  const { can, writable, ws } = useWorkspace();
  const { data: v, error, mutate } = useApi<VoucherDetail>(`${cfg.apiPath}/${id}`);
  const company = useApi<CompanyProfile>(can("company:view") ? "/app/company" : null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  async function runCancel(reason: string) {
    setCancelling(true);
    setCancelError(null);
    try {
      const done = await post<VoucherDetail>(`${cfg.apiPath}/${id}/cancel`, { reason });
      await mutate(done, { revalidate: false });
      await invalidateBooks();
      toast.success(`${done.number} cancelled.`);
      setCancelOpen(false);
    } catch (e) {
      setCancelError(explain(e));
    } finally {
      setCancelling(false);
    }
  }

  const back = (
    <Link href={cfg.uiPath} className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 underline-offset-2 hover:underline print:hidden">
      <ArrowLeft size={15} aria-hidden /> {cfg.title}
    </Link>
  );

  let body;
  if (error) body = <ErrorState error={error} onRetry={() => void mutate()} title={`We couldn't open this ${cfg.noun}`} />;
  else if (!v) body = <PageSpinner />;
  else {
    const cancelled = v.status === "cancelled";
    // the cash / bank line: debited by a receipt, credited by a payment (reversal lines are the cancellation, not the account used)
    const accountLine = v.lines.find((l) => !l.is_reversal && cmpMoney(kind === "receipt" ? l.debit : l.credit, "0") > 0);
    const businessName = company.data?.name ?? ws.company?.name ?? ws.tenant.name;
    const addr = company.data ? addressLines({ address_line1: company.data.address_line1, address_line2: company.data.address_line2, city: company.data.city, pin_code: company.data.pin_code, state_name: company.data.state_name }) : [];
    let words = "";
    try { words = amountInWords(v.amount); } catch { words = ""; }
    const roTitle = "Your subscription is read-only, so changes are blocked.";

    body = (
      <>
        <PrintPageStyle />
        <div className="print:hidden">
          <PageHeader
            title={<span className="flex flex-wrap items-center gap-2">{v.number} <StatusBadge status={v.status} /></span>}
            description={`${cfg.partyRole} ${v.party_name ?? "—"} · ${money(v.amount)}`}
            actions={
              <>
                <Button variant="secondary" icon={<Printer size={16} aria-hidden />} onClick={() => window.print()}>Print / Save as PDF</Button>
                {v.status === "posted" && can(`${cfg.permission}:cancel`) && (
                  <Button variant="secondary" icon={<XCircle size={16} aria-hidden />} disabled={!writable} title={writable ? undefined : roTitle}
                    onClick={() => { setCancelError(null); setCancelOpen(true); }}>Cancel {cfg.noun}</Button>
                )}
              </>
            }
          />
          <ReadOnlyNotice />
          {cancelled && (
            <Alert tone="warning" title={`This ${cfg.noun} is cancelled`} className="mb-4">
              {v.cancelled_at ? `Cancelled on ${dateTime(v.cancelled_at)}. ` : ""}{v.cancel_reason ? `Reason: ${v.cancel_reason}. ` : ""}
              The amounts it had applied to {cfg.docsPlural} were released, so those {cfg.docsPlural} are outstanding again.
            </Alert>
          )}
        </div>

        <article
          aria-label={`${cfg.printTitle} ${v.number}`}
          className={clsx(
            "relative mx-auto w-full max-w-[210mm] overflow-hidden rounded-lg border border-line bg-white p-4 text-ink shadow-[var(--shadow-card)] sm:p-8",
            "print:max-w-none print:overflow-visible print:rounded-none print:border-0 print:p-0 print:shadow-none",
          )}
        >
          {cancelled && (
            <div aria-hidden className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center overflow-hidden">
              <span className="-rotate-[24deg] select-none whitespace-nowrap text-6xl font-black tracking-widest text-danger-600 opacity-[0.12] sm:text-8xl">CANCELLED</span>
            </div>
          )}
          <div className="relative z-10">
            {cancelled && (
              <div role="note" className="mb-4 rounded-md border-2 border-danger-600 px-3 py-2 text-sm text-danger-700">
                <p className="font-bold tracking-wide">CANCELLED{v.cancelled_at ? ` on ${dateTime(v.cancelled_at)}` : ""}</p>
                {v.cancel_reason && <p>Reason: {v.cancel_reason}</p>}
              </div>
            )}
            <header className="mb-5 flex flex-wrap items-start justify-between gap-4 border-b-2 border-ink pb-3">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-wide text-ink">{cfg.printTitle}</h2>
                <p className="mt-1 text-sm font-semibold">{businessName}</p>
                {addr.map((l, i) => <p key={i} className="text-xs text-ink-soft">{l}</p>)}
              </div>
              <dl className="w-full min-w-[14rem] max-w-xs space-y-0.5 sm:w-auto">
                <div className="flex justify-between gap-4 text-sm"><dt className="text-muted">Number</dt><dd className="num font-medium">{v.number}</dd></div>
                <div className="flex justify-between gap-4 text-sm"><dt className="text-muted">Date</dt><dd className="num font-medium">{date(v.date)}</dd></div>
                {v.reference && <div className="flex justify-between gap-4 text-sm"><dt className="text-muted">Reference</dt><dd className="num font-medium">{v.reference}</dd></div>}
              </dl>
            </header>

            <section className="mb-5 grid gap-5 sm:grid-cols-2">
              <div>
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted">{cfg.partyRole}</p>
                <p className="text-base font-semibold">{v.party_name ?? "—"}</p>
              </div>
              {accountLine && (
                <div>
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted">{cfg.accountLabel}</p>
                  <p className="text-base font-semibold">{accountLine.ledger_name}</p>
                </div>
              )}
            </section>

            <div className="rounded-md border border-line px-4 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Amount</p>
              <p className="num text-2xl font-bold">{money(v.amount)}</p>
              {words && <p className="mt-1 text-sm text-ink-soft">{words}</p>}
            </div>

            {v.narration && (
              <div className="mt-4">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Narration</p>
                <p className="whitespace-pre-line text-sm text-ink-soft">{v.narration}</p>
              </div>
            )}

            <section className="mt-5">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted">{cancelled ? `Was applied to ${cfg.docsPlural} (released when cancelled)` : `Applied to ${cfg.docsPlural}`}</p>
              {v.allocations.length === 0 ? (
                <p className="text-sm text-ink-soft">
                  {cancelled ? `It was not applied to any ${cfg.docsPlural.slice(0, -1)}.` : `Not applied to any ${cfg.docsPlural.slice(0, -1)}. The whole amount is kept on the ${cfg.partyKind}'s account as an advance.`}
                </p>
              ) : (
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full min-w-[320px] border-collapse text-left text-sm">
                    <thead>
                      <tr>
                        <th scope="col" className="border-b border-line px-1.5 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted">Document</th>
                        <th scope="col" className="border-b border-line px-1.5 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted">Date</th>
                        <th scope="col" className="border-b border-line px-1.5 py-1.5 text-right text-[10px] font-semibold uppercase tracking-wide text-muted">{cancelled ? "Was applied (₹)" : "Applied (₹)"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {v.allocations.map((a) => (
                        <tr key={a.invoice_id}>
                          <td className="border-b border-line-soft px-1.5 py-1.5">
                            <Link href={`${cfg.doc.uiPath}/${a.invoice_id}`} className="font-medium text-brand-700 underline-offset-2 hover:underline print:text-ink print:no-underline">{a.number}</Link>
                          </td>
                          <td className="num border-b border-line-soft px-1.5 py-1.5">{date(a.invoice_date)}</td>
                          <td className="num border-b border-line-soft px-1.5 py-1.5 text-right">{amt(a.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {!cancelled && v.unallocated !== null && cmpMoney(v.unallocated, "0") > 0 && v.allocations.length > 0 && (
                <p className="mt-2 text-sm">
                  <span className="text-muted">Unallocated (kept on account as an advance):</span> <span className="num font-semibold">{money(v.unallocated)}</span>
                </p>
              )}
            </section>

            <footer className="mt-6 border-t border-line pt-3 text-center text-xs text-muted">This is a computer-generated document.</footer>
          </div>
        </article>

        <div className="mt-6 print:hidden">
          <Card padded={false}>
            <div className="border-b border-line-soft px-5 py-3"><h2 className="text-base font-semibold text-ink">Accounting entries</h2></div>
            <TableWrap className="rounded-none border-0">
              <Table>
                <thead><tr><Th>Ledger</Th><Th>Narration</Th><Th align="right">Debit</Th><Th align="right">Credit</Th></tr></thead>
                <tbody>
                  {v.lines.map((l) => (
                    <tr key={l.line_no} className={l.is_reversal ? "bg-canvas/60 text-muted" : undefined}>
                      <Td>{l.ledger_name}{l.is_reversal && <span className="ml-2 text-xs font-medium text-danger-700">Reversal</span>}</Td>
                      <Td className="text-ink-soft">{l.narration ?? "—"}</Td>
                      <Td align="right" num>{cmpMoney(l.debit, "0") > 0 ? money(l.debit) : "—"}</Td>
                      <Td align="right" num>{cmpMoney(l.credit, "0") > 0 ? money(l.credit) : "—"}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </Card>
        </div>
      </>
    );
  }

  return (
    <RequirePermission permission={`${cfg.permission}:view`} what={cfg.title.toLowerCase()}>
      {back}
      {body}
      <ReasonModal
        open={cancelOpen} title={`Cancel this ${cfg.noun}?`} confirmLabel={`Cancel ${cfg.noun}`} loading={cancelling} error={cancelError}
        onClose={() => setCancelOpen(false)} onConfirm={(r) => void runCancel(r)}
        intro={`Cancelling reverses the entries this ${cfg.noun} made in your books and releases the amounts it applied to ${cfg.docsPlural}, so they become outstanding again.`}
      />
    </RequirePermission>
  );
}

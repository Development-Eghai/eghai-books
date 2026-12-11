"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Ban } from "lucide-react";
import { Alert, Badge, Card, CardHeader, DefList, Modal, PageSpinner, PageHeader, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ErrorState, friendlyError } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { ApiError, post, useApi } from "@/lib/api";
import { date, dateTime } from "@/lib/format";
import { fromPaise, sumPaise } from "@/lib/books/decimal";
import type { VoucherDetail } from "@/lib/books/types";
import { StatusBadge } from "@/components/books/shared";
import { fmtMoney } from "@/components/books/reports/format";
import { CANCELLABLE_SOURCES, cancelPermission, ownerDocumentLink, refreshAfterPosting, VoucherTypeBadge, voucherTypeLabel } from "./voucher-meta";

const MIN_REASON = 5;
const MAX_REASON = 300;

/** Document list a receipt / payment allocation points at. */
function allocationPath(type: string, id: string): string {
  return type === "payment" ? `/app/purchase/bills/${id}` : `/app/sales/invoices/${id}`;
}

function CancelModal({ v, open, onClose, onDone }: { v: VoucherDetail; open: boolean; onClose: () => void; onDone: (v: VoucherDetail) => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const short = reason.trim().length < MIN_REASON;

  function close() { setProblem(null); onClose(); }

  async function submit() {
    if (short) return;
    setBusy(true);
    setProblem(null);
    try {
      const updated = await post<VoucherDetail>(`/app/vouchers/${v.id}/cancel`, { reason: reason.trim() });
      toast.success(`${v.number} was cancelled.`);
      setReason("");
      onDone(updated);
    } catch (e) {
      // 422 carries the field message; 409 (already cancelled, closed year, belongs to a document) carries a plain message
      setProblem(e instanceof ApiError && e.fields.reason ? e.fields.reason : friendlyError(e).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={close} title={`Cancel ${v.number}?`} size="md"
      description="Cancelling adds reversing entries dated on the original voucher date, so it nets to zero. Nothing is deleted and the number stays used."
      footer={<>
        <Button variant="secondary" onClick={close} disabled={busy}>Keep voucher</Button>
        <Button variant="danger" loading={busy} disabled={short} onClick={() => void submit()}>Cancel voucher</Button>
      </>}>
      <div className="space-y-3">
        {v.allocations.length > 0 && (
          <Alert tone="warning">This voucher is applied to {v.allocations.length} document{v.allocations.length === 1 ? "" : "s"}. Cancelling it makes those amounts outstanding again.</Alert>
        )}
        <Textarea label="Reason for cancelling" required rows={3} maxLength={MAX_REASON} value={reason} onChange={(e) => setReason(e.target.value)}
          hint={`At least ${MIN_REASON} characters. It is kept with the voucher and in the audit trail.`} />
        {problem && <p role="alert" className="text-sm font-medium text-danger-600">{problem}</p>}
      </div>
    </Modal>
  );
}

function Inner({ id }: { id: string }) {
  const { can, writable } = useWorkspace();
  const { data: v, error, isLoading, mutate } = useApi<VoucherDetail>(`/app/vouchers/${id}`);
  const [cancelOpen, setCancelOpen] = useState(false);

  const back = (
    <Link href="/app/accounting/vouchers" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline">
      <ArrowLeft size={14} aria-hidden /> Day Book
    </Link>
  );

  if (error) return <>{back}<ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load this voucher" /></>;
  if (isLoading || !v) return <>{back}<PageSpinner label="Loading voucher…" /></>;

  const ledgerLinks = can("ledger:view");
  const cancellable = CANCELLABLE_SOURCES.includes(v.source);
  const permission = cancelPermission(v.type);
  const owner = ownerDocumentLink(v);
  const debitTotal = fromPaise(sumPaise(v.lines.map((l) => l.debit)));
  const creditTotal = fromPaise(sumPaise(v.lines.map((l) => l.credit)));

  const cancelAction = v.status === "posted" && cancellable && can(permission) ? (
    <Button variant="danger" icon={<Ban size={16} aria-hidden />} disabled={!writable} onClick={() => setCancelOpen(true)}
      title={writable ? undefined : "Your subscription is read-only, so vouchers cannot be cancelled"}>
      Cancel voucher
    </Button>
  ) : undefined;

  return (
    <>
      {back}
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-2"><span className="num">{v.number}</span> <VoucherTypeBadge type={v.type} /> <StatusBadge status={v.status} /></span>}
        description={`${voucherTypeLabel(v.type)} voucher dated ${date(v.date)}`}
        actions={cancelAction}
      />
      <ReadOnlyNotice />

      <div className="space-y-5">
        {v.status === "cancelled" && (
          <Alert tone="danger" title="This voucher was cancelled">
            {v.cancelled_at && <>Cancelled on {dateTime(v.cancelled_at)}. </>}
            {v.cancel_reason && <>Reason: {v.cancel_reason}. </>}
            The reversal entries below cancel the original entries, so the net effect on your books is zero.
          </Alert>
        )}

        {v.status === "posted" && !cancellable && (
          <Alert tone="info" title="This entry belongs to an invoice or bill; cancel it from there"
            actions={owner ? <Link href={owner.href} className="text-sm font-semibold text-brand-700 underline underline-offset-2">{owner.label}</Link> : undefined}>
            It cannot be cancelled from the day book.{owner ? <> Open the list and search for <span className="num font-medium">{v.number}</span>.</> : null}
          </Alert>
        )}

        <Card>
          <DefList items={[
            { label: "Number", value: <span className="num font-medium">{v.number}</span> },
            { label: "Date", value: <span className="num">{date(v.date)}</span> },
            { label: "Type", value: voucherTypeLabel(v.type) },
            { label: "Amount", value: <span className="num font-semibold">{fmtMoney(v.amount)}</span> },
            { label: "Party", value: v.party_name },
            { label: "Reference", value: v.reference },
            { label: "Narration", value: v.narration },
            { label: "Posted", value: v.posted_at ? dateTime(v.posted_at) : null },
          ]} />
        </Card>

        <section aria-labelledby="entries-h">
          <h2 id="entries-h" className="mb-2 text-base font-semibold text-ink">Journal entries</h2>
          <TableWrap>
            <Table>
              <caption className="sr-only">Debit and credit entries of {v.number}</caption>
              <thead><tr><Th>#</Th><Th>Ledger</Th><Th>Narration</Th><Th align="right">Debit</Th><Th align="right">Credit</Th></tr></thead>
              <tbody>
                {v.lines.map((l) => (
                  <tr key={l.line_no} className={l.is_reversal ? "bg-warn-50/60" : undefined}>
                    <Td num className="w-10 text-muted">{l.line_no}</Td>
                    <Td className="font-medium">
                      {ledgerLinks
                        ? <Link href={`/app/accounting/ledgers/${l.ledger_id}`} className="text-brand-700 underline-offset-2 hover:underline">{l.ledger_name}</Link>
                        : l.ledger_name}
                      {l.is_reversal && <Badge tone="warning" className="ml-2">Reversal</Badge>}
                    </Td>
                    <Td className="max-w-xs text-ink-soft">{l.narration ?? "—"}</Td>
                    <Td align="right" num>{l.debit === "0.00" ? "—" : fmtMoney(l.debit)}</Td>
                    <Td align="right" num>{l.credit === "0.00" ? "—" : fmtMoney(l.credit)}</Td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-canvas font-semibold">
                  <td colSpan={3} className="border-t border-line px-3 py-2.5">Total {v.status === "cancelled" && <span className="text-xs font-normal text-muted">(original and reversal entries)</span>}</td>
                  <Td align="right" num className="border-t border-line">{fmtMoney(debitTotal)}</Td>
                  <Td align="right" num className="border-t border-line">{fmtMoney(creditTotal)}</Td>
                </tr>
              </tfoot>
            </Table>
          </TableWrap>
          {v.lines.some((l) => l.is_reversal) && (
            <p className="mt-2 text-xs text-muted">Rows marked Reversal mirror the original entries with debit and credit swapped. They were added when the voucher was cancelled.</p>
          )}
        </section>

        {(v.allocations.length > 0 || v.unallocated !== null) && (
          <Card padded={false}>
            <div className="px-5 pt-5"><CardHeader title="Applied to documents" description={v.type === "payment" ? "Supplier bills this payment settles" : "Invoices this receipt settles"} /></div>
            {v.allocations.length > 0 ? (
              <TableWrap className="rounded-none border-0 border-t">
                <Table>
                  <thead><tr><Th>Document</Th><Th>Date</Th><Th align="right">Amount applied</Th></tr></thead>
                  <tbody>
                    {v.allocations.map((a) => (
                      <tr key={a.invoice_id}>
                        <Td className="font-medium"><Link href={allocationPath(v.type, a.invoice_id)} className="text-brand-700 underline-offset-2 hover:underline">{a.number}</Link></Td>
                        <Td num>{date(a.invoice_date)}</Td>
                        <Td align="right" num>{fmtMoney(a.amount)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </TableWrap>
            ) : (
              <p className="border-t border-line-soft px-5 py-4 text-sm text-muted">Not applied to any document.</p>
            )}
            {v.unallocated !== null && (
              <p className="border-t border-line-soft px-5 py-3 text-sm text-ink-soft">
                Not applied to a document (on account): <strong className="num text-ink">{fmtMoney(v.unallocated)}</strong>
              </p>
            )}
          </Card>
        )}
      </div>

      <CancelModal v={v} open={cancelOpen} onClose={() => setCancelOpen(false)}
        onDone={(updated) => {
          setCancelOpen(false);
          void mutate(updated, { revalidate: false });
          void refreshAfterPosting();
        }} />
    </>
  );
}

export function VoucherDetailView({ id }: { id: string }) {
  return <RequirePermission permission="voucher:view" what="vouchers"><Inner id={id} /></RequirePermission>;
}

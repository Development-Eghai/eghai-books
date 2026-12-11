"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Alert, Badge, ConfirmDialog, EmptyState, Modal, Skeleton, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { post, useApi } from "@/lib/api";
import { date, number } from "@/lib/format";
import { ErrorState } from "@/components/app/errors";
import { invalidate, useWorkspace } from "@/components/app/workspace";
import { describeError, useReportAction } from "./common";
import type { FinancialYearList, FinancialYearRow } from "./types";

const READ_ONLY_TITLE = "Your subscription is read-only, so changes are blocked.";

/** Financial years: how many entries each holds, and closing / reopening them. */
export function FinancialYearsTab() {
  const { can, writable } = useWorkspace();
  const toast = useToast();
  const reportAction = useReportAction();
  const { data, error, isLoading, mutate } = useApi<FinancialYearList>("/app/financial-years");
  const [closing, setClosing] = useState<FinancialYearRow | null>(null);
  const [reopening, setReopening] = useState<FinancialYearRow | null>(null);
  const [busy, setBusy] = useState(false);
  const mayEdit = can("voucher_settings:edit");

  if (error && !data) return <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load your financial years" />;
  if (isLoading || !data) {
    return <div className="space-y-2" aria-busy="true" aria-label="Loading financial years"><Skeleton className="h-12" /><Skeleton className="h-12" /></div>;
  }

  async function close(y: FinancialYearRow) {
    setBusy(true);
    try {
      await post<FinancialYearRow>(`/app/financial-years/${y.id}/close`);
      toast.success(`Financial year ${y.label} closed.`);
      setClosing(null);
      await invalidate("/app/financial-years");
    } catch (e) {
      reportAction(e);
      setClosing(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Alert tone="info" className="mb-4" title="What closing a financial year does">
        Closing a year stops any new entries or cancellations dated within it. Your reports and balances carry on unchanged: eGhai Books does not create
        year-end closing entries, so profit is carried forward automatically. A year can be closed only after it has ended, and you can reopen it if you need to.
        A new financial year is created automatically when you first post an entry dated in it.
      </Alert>

      {data.items.length === 0 ? (
        <EmptyState title="No financial year yet" description="eGhai Books creates one automatically the first time an entry is posted." />
      ) : (
        <TableWrap>
          <Table>
            <thead>
              <tr>
                <Th>Financial year</Th><Th>Period</Th><Th>Status</Th><Th align="right">Entries</Th><Th>Draft documents</Th>
                {mayEdit && <Th align="right"><span className="sr-only">Actions</span></Th>}
              </tr>
            </thead>
            <tbody>
              {data.items.map((y) => {
                const closed = y.status === "closed";
                return (
                  <tr key={y.id} className={closed ? "bg-canvas/50" : undefined}>
                    <Td>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{y.label}</span>
                        {y.is_current && <Badge tone="info">Current</Badge>}
                      </div>
                    </Td>
                    <Td className="whitespace-nowrap">{date(y.starts_on)} – {date(y.ends_on)}</Td>
                    <Td>{closed ? <Badge>Closed</Badge> : <Badge tone="success">Open</Badge>}</Td>
                    <Td align="right" num>{number(y.voucher_count)}</Td>
                    <Td>
                      {y.draft_documents > 0 ? (
                        <div className="max-w-xs text-[13px]">
                          <p className="flex items-center gap-1.5 font-medium text-warn-600">
                            <AlertTriangle size={14} aria-hidden /> {number(y.draft_documents)} {y.draft_documents === 1 ? "draft" : "drafts"}
                          </p>
                          <p className="text-muted">
                            {closed
                              ? "Drafts dated in a closed year can't be posted unless you reopen it."
                              : "Drafts dated in this year can't be posted once it is closed."}
                          </p>
                        </div>
                      ) : <span className="text-muted">None</span>}
                    </Td>
                    {mayEdit && (
                      <Td align="right" className="whitespace-nowrap">
                        {closed ? (
                          <Button size="sm" variant="secondary" disabled={!writable} title={writable ? undefined : READ_ONLY_TITLE} onClick={() => setReopening(y)}>
                            Reopen<span className="sr-only"> {y.label}</span>
                          </Button>
                        ) : y.can_close ? (
                          <Button size="sm" variant="secondary" disabled={!writable} title={writable ? undefined : READ_ONLY_TITLE} onClick={() => setClosing(y)}>
                            Close year<span className="sr-only"> {y.label}</span>
                          </Button>
                        ) : (
                          <span className="text-xs text-muted">Can be closed after {date(y.ends_on)}</span>
                        )}
                      </Td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </TableWrap>
      )}
      {!mayEdit && data.items.length > 0 && <p className="mt-3 text-xs text-muted">You can view financial years but your role can&apos;t close or reopen them.</p>}

      <ConfirmDialog
        open={!!closing} title={`Close financial year ${closing?.label ?? ""}?`} confirmLabel="Yes, close the year" loading={busy}
        message={
          <div className="space-y-3">
            <p>No new entries or cancellations dated {closing ? `${date(closing.starts_on)} – ${date(closing.ends_on)}` : "in this year"} will be accepted. Your reports and balances are not affected, and you can reopen the year later with a reason.</p>
            {closing && closing.draft_documents > 0 && (
              <Alert tone="warning">
                {number(closing.draft_documents)} draft {closing.draft_documents === 1 ? "document is" : "documents are"} dated in this year. Once it is closed they can no longer be posted. Post them first if you still need to.
              </Alert>
            )}
          </div>
        }
        onCancel={() => setClosing(null)}
        onConfirm={() => closing && void close(closing)}
      />
      {reopening && <ReopenModal year={reopening} onClose={() => setReopening(null)} onDone={() => { setReopening(null); void invalidate("/app/financial-years"); }} />}
    </>
  );
}

function ReopenModal({ year, onClose, onDone }: { year: FinancialYearRow; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const r = reason.trim();
    if (r.length < 5) { setError("Enter a reason of at least 5 characters."); return; }
    if (r.length > 300) { setError("Use at most 300 characters."); return; }
    setError(null);
    setBusy(true);
    try {
      await post<FinancialYearRow>(`/app/financial-years/${year.id}/reopen`, { reason: r });
      toast.success(`Financial year ${year.label} reopened.`);
      onDone();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open onClose={onClose} size="md" title={`Reopen financial year ${year.label}?`}
      description="Entries and cancellations dated within this year will be accepted again until you close it."
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" form="reopen-year-form" loading={busy}>Reopen year</Button></>}
    >
      <form id="reopen-year-form" onSubmit={submit} noValidate>
        <Textarea
          label="Reason for reopening" required rows={3} maxLength={300} value={reason} error={error ?? undefined}
          hint="At least 5 characters. The reason is saved in the audit trail." onChange={(e) => setReason(e.target.value)}
        />
      </form>
    </Modal>
  );
}

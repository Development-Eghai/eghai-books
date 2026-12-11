"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, CheckCircle2, HandCoins, Pencil, Printer, Trash2, XCircle } from "lucide-react";
import { ErrorState, friendlyError, useReportError } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { NotesIssued } from "@/components/books/notes/NotesIssued";
import { PaymentBadge, StatusBadge } from "@/components/books/shared";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert, ConfirmDialog, PageHeader, PageSpinner, Stat } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { ApiError, del, post, useApi } from "@/lib/api";
import { cmpMoney } from "@/lib/books/decimal";
import { NOTE_REASONS, type DocDirection, type DocumentDetail } from "@/lib/books/types";
import { date, dateTime, money } from "@/lib/format";
import { DOC_CONFIG, NOTE_CONFIG, invalidateBooks, type DocConfig, type NoteKind } from "./config";
import { ReasonModal } from "./fields";
import { friendlyFieldMessage } from "./fmt";
import { InvoicePaper, PrintPageStyle, type AgainstInfo } from "./InvoicePaper";
import { ShareButtons } from "./ShareDocument";

/** One readable sentence for a failed action: the field messages of a 422 (they say what to fix), else the error message. */
function explain(e: unknown): string {
  if (e instanceof ApiError && e.status === 422 && Object.keys(e.fields).length) {
    return Object.entries(e.fields).map(([k, v]) => friendlyFieldMessage(k, v)).join(" ");
  }
  return friendlyError(e).message;
}

type Busy = null | "post" | "delete" | "cancel";

/** `kind` set = a credit / debit note (same screen, its own API and wording); unset = a sales invoice / purchase bill. */
export function DocumentView({ direction, id, kind }: { direction: DocDirection; id: string; kind?: NoteKind }) {
  const cfg = kind ? NOTE_CONFIG[kind] : DOC_CONFIG[direction];
  const router = useRouter();
  const toast = useToast();
  const report = useReportError();
  const { can, writable } = useWorkspace();
  const { data: doc, error, mutate } = useApi<DocumentDetail>(`${cfg.apiPath}/${id}`);
  // a note: the invoice / bill it corrects (for the date and the link), when this role may open it
  const originalCfg = cfg.note?.original;
  const original = useApi<DocumentDetail>(originalCfg && doc?.original_invoice_id && can(`${originalCfg.permission}:view`) ? `${originalCfg.apiPath}/${doc.original_invoice_id}` : null);
  const against: AgainstInfo | undefined = originalCfg && doc?.original_invoice_id
    ? { number: doc.original_number ?? original.data?.number ?? null, date: original.data?.invoice_date ?? null, href: can(`${originalCfg.permission}:view`) ? `${originalCfg.uiPath}/${doc.original_invoice_id}` : undefined }
    : undefined;
  const [busy, setBusy] = useState<Busy>(null);
  const [confirm, setConfirm] = useState<null | "post" | "delete">(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function runPost() {
    setBusy("post");
    setActionError(null);
    try {
      const posted = await post<DocumentDetail>(`${cfg.apiPath}/${id}/post`);
      await mutate(posted, { revalidate: false });
      await invalidateBooks();
      toast.success(`${posted.number ?? "Document"} posted.`);
    } catch (e) {
      setActionError(explain(e));
      report(e);
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  }

  async function runDelete() {
    setBusy("delete");
    setActionError(null);
    try {
      await del(`${cfg.apiPath}/${id}`);
      await invalidateBooks();
      toast.success("Draft moved to the Recycle Bin.");
      router.push(cfg.uiPath);
    } catch (e) {
      setActionError(explain(e));
      report(e);
      setBusy(null);
      setConfirm(null);
    }
  }

  async function runCancel(reason: string) {
    setBusy("cancel");
    setCancelError(null);
    try {
      const cancelled = await post<DocumentDetail>(`${cfg.apiPath}/${id}/cancel`, { reason });
      await mutate(cancelled, { revalidate: false });
      await invalidateBooks();
      toast.success(`${cancelled.number ?? "Document"} cancelled.`);
      setCancelOpen(false);
    } catch (e) {
      setCancelError(explain(e)); // for example 409: receipts or payments are still applied
    } finally {
      setBusy(null);
    }
  }

  const back = (
    <Link href={cfg.uiPath} className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 underline-offset-2 hover:underline print:hidden">
      <ArrowLeft size={15} aria-hidden /> {cfg.listTitle}
    </Link>
  );

  return (
    <RequirePermission permission={`${cfg.permission}:view`} what={cfg.listTitle.toLowerCase()}>
      {back}
      {error ? <ErrorState error={error} onRetry={() => void mutate()} title={`We couldn't open this ${cfg.noun}`} />
        : !doc ? <PageSpinner />
        : (
          <DocumentBody
            doc={doc} direction={direction} cfg={cfg} against={against} busy={busy} can={can} writable={writable} actionError={actionError}
            onPost={() => setConfirm("post")} onDelete={() => setConfirm("delete")} onCancel={() => { setCancelError(null); setCancelOpen(true); }}
          />
        )}

      <ConfirmDialog
        open={confirm === "post"} title={`Post this ${cfg.noun}?`} confirmLabel="Post" loading={busy === "post"}
        message={cfg.note
          ? `Posting assigns the note number and records it in your books. ${cfg.note.postEffect} A posted note cannot be edited - you can cancel it with a reason.`
          : `Posting assigns the ${cfg.noun} number and records it in your books. A posted document cannot be edited - you can cancel it with a reason.`}
        onConfirm={() => void runPost()} onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "delete"} title="Delete this draft?" confirmLabel="Delete draft" tone="danger" loading={busy === "delete"}
        message="The draft moves to the Recycle Bin, where it can be restored for 30 days. It has no number and has not been recorded in your books, so nothing else changes."
        onConfirm={() => void runDelete()} onCancel={() => setConfirm(null)}
      />
      <ReasonModal
        open={cancelOpen} title={`Cancel this ${cfg.noun}?`} confirmLabel={`Cancel ${cfg.noun}`} loading={busy === "cancel"} error={cancelError}
        onClose={() => setCancelOpen(false)} onConfirm={(r) => void runCancel(r)}
        intro={cfg.note
          ? `Cancelling reverses the entries this ${cfg.noun} made in your books and takes it off the ${cfg.note.originalNoun} again, so what is outstanding on the ${cfg.note.originalNoun} goes back up. The number stays used and the ${cfg.noun} stays on record, marked as cancelled.`
          : `Cancelling reverses the entries this ${cfg.noun} made in your books. The number stays used and the ${cfg.noun} stays on record, marked as cancelled. If ${cfg.settleKind === "receipt" ? "receipts or credit notes" : "payments or debit notes"} have been applied to it, cancel those first.`}
      />
    </RequirePermission>
  );
}

function DocumentBody({
  doc, direction, cfg, against, busy, can, writable, actionError, onPost, onDelete, onCancel,
}: {
  doc: DocumentDetail; direction: DocDirection; cfg: DocConfig; against: AgainstInfo | undefined; busy: Busy; can: (p: string) => boolean; writable: boolean;
  actionError: string | null; onPost: () => void; onDelete: () => void; onCancel: () => void;
}) {
  const isNote = !!cfg.note;
  const draft = doc.status === "draft";
  const posted = doc.status === "posted";
  const owing = posted && !isNote && doc.outstanding !== null && cmpMoney(doc.outstanding, "0") > 0;
  const hasPostedNotes = (doc.notes_issued ?? []).some((n) => n.status === "posted");
  const roTitle = "Your subscription is read-only, so changes are blocked.";

  const settleHref = `${cfg.settleNew}?party=${doc.party_id}&invoice=${doc.id}`;

  return (
    <>
      <PrintPageStyle />
      <div className="print:hidden">
        <PageHeader
          title={<span className="flex flex-wrap items-center gap-2">{doc.number ?? `Draft ${cfg.noun}`} <StatusBadge status={doc.status} />{posted && !isNote && <PaymentBadge status={doc.payment_status} overdue={doc.overdue} />}</span>}
          description={isNote
            ? `${doc.party_name ?? doc.party.name}${against?.number ? ` · Against ${cfg.note?.originalNoun} ${against.number}` : ""}`
            : <>
                {doc.party_name ?? doc.party.name}{doc.reference_no ? ` · ${direction === "sale" ? "Ref" : "Bill no."} ${doc.reference_no}` : ""}
                {doc.quotation_id && doc.quotation_number && <> · From quotation{" "}
                  {can("quotation:view")
                    ? <Link href={`/app/sales/quotations/${doc.quotation_id}`} className="text-brand-700 underline-offset-2 hover:underline">{doc.quotation_number}</Link>
                    : doc.quotation_number}</>}
              </>}
          actions={
            <>
              <Button variant="secondary" icon={<Printer size={16} aria-hidden />} onClick={() => window.print()}>Print / Save as PDF</Button>
              {posted && direction === "sale" && doc.number && <ShareButtons doc={doc} noun={cfg.noun} />}
              {draft && can(`${cfg.permission}:edit`) && (writable
                ? <ButtonLink variant="secondary" href={`${cfg.uiPath}/${doc.id}/edit`} icon={<Pencil size={16} aria-hidden />}>Edit</ButtonLink>
                : <Button variant="secondary" disabled title={roTitle} icon={<Pencil size={16} aria-hidden />}>Edit</Button>)}
              {draft && can(`${cfg.permission}:create`) && (
                <Button icon={<CheckCircle2 size={16} aria-hidden />} onClick={onPost} disabled={!writable || busy !== null} title={writable ? undefined : roTitle}>Post</Button>
              )}
              {draft && can(`${cfg.permission}:delete_draft`) && (
                <Button variant="danger" icon={<Trash2 size={16} aria-hidden />} onClick={onDelete} disabled={!writable || busy !== null} title={writable ? undefined : roTitle}>Delete</Button>
              )}
              {owing && can(cfg.settlePermission) && (writable
                ? <ButtonLink href={settleHref} icon={<HandCoins size={16} aria-hidden />}>{cfg.settleLabel}</ButtonLink>
                : <Button disabled title={roTitle} icon={<HandCoins size={16} aria-hidden />}>{cfg.settleLabel}</Button>)}
              {posted && can(`${cfg.permission}:cancel`) && (
                <Button variant="secondary" icon={<XCircle size={16} aria-hidden />} onClick={onCancel} disabled={!writable || busy !== null} title={writable ? undefined : roTitle}>Cancel {cfg.noun}</Button>
              )}
            </>
          }
        />
        <ReadOnlyNotice />
        {actionError && <Alert tone="danger" title="That did not go through" className="mb-4">{actionError}</Alert>}
        {draft && (
          <Alert tone="info" className="mb-4" title="This is a draft">
            It has no number yet and is not in your books. Post it to record it; after that it cannot be edited, only cancelled with a reason.
          </Alert>
        )}

        {isNote && (
          <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Stat label={`${cfg.noun.charAt(0).toUpperCase()}${cfg.noun.slice(1)} total`} value={money(doc.grand_total)} />
            <Stat
              label={`Against ${cfg.note?.originalNoun}`}
              value={against?.href && against.number
                ? <Link href={against.href} className="text-brand-700 underline-offset-2 hover:underline">{against.number}</Link>
                : against?.number ?? "—"}
              hint={against?.date ? `Dated ${date(against.date)}` : undefined}
            />
            <Stat label="Reason" value={<span className="text-lg">{NOTE_REASONS.find((r) => r.value === doc.note_reason)?.label ?? "—"}</span>} />
          </div>
        )}
        {posted && !isNote && (
          <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Total" value={money(doc.grand_total)} />
            <Stat
              label={hasPostedNotes ? (direction === "sale" ? "Received + credit notes" : "Paid + debit notes") : direction === "sale" ? "Received" : "Paid"}
              value={money(doc.amount_paid)} hint={hasPostedNotes ? `Includes ${direction === "sale" ? "credit" : "debit"} notes applied to this ${cfg.noun}` : undefined}
            />
            <Stat label="Outstanding" value={money(doc.outstanding)} tone={doc.overdue ? "danger" : undefined} hint={doc.overdue && doc.due_date ? "Past the due date" : undefined} />
            <div className="rounded-[var(--radius-card)] border border-line bg-white p-4 shadow-[var(--shadow-card)]">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">Payment status</p>
              <p className="mt-2"><PaymentBadge status={doc.payment_status} overdue={doc.overdue} /></p>
              {can(`${cfg.settleKind}:view`) && (
                <Link href={`${direction === "sale" ? "/app/sales/receipts" : "/app/purchase/payments"}?party_id=${doc.party_id}`} className="mt-2 inline-block text-xs font-medium text-brand-700 underline underline-offset-2">
                  See {direction === "sale" ? "receipts from" : "payments to"} this {cfg.partyKind}
                </Link>
              )}
            </div>
          </div>
        )}
        {posted && !isNote && <NotesIssued doc={doc} />}
        {doc.status === "cancelled" && (
          <Alert tone="warning" title="This document is cancelled" className="mb-4">
            {doc.cancelled_at ? `Cancelled on ${dateTime(doc.cancelled_at)}. ` : ""}{doc.cancel_reason ? `Reason: ${doc.cancel_reason}` : ""}
          </Alert>
        )}
        <p className="mb-3 text-xs text-muted">
          Print / Save as PDF opens your browser&apos;s print dialog showing only the document below. Choose &ldquo;Save as PDF&rdquo; as the printer to keep a copy.
        </p>
      </div>

      <InvoicePaper doc={doc} direction={direction} against={against} />
    </>
  );
}

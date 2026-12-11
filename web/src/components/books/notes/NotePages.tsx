"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ErrorState } from "@/components/app/errors";
import { RequirePermission } from "@/components/app/helpers";
import { NOTE_CONFIG, type NoteKind } from "@/components/books/documents/config";
import { partyFromSnapshot } from "@/components/books/documents/formModel";
import { Alert, PageHeader, PageSpinner } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import type { Creditable, DocumentDetail, Party } from "@/lib/books/types";
import { NoteForm } from "./NoteForm";
import { emptyNote, noteFromCreditable, noteFromDraft } from "./noteModel";
import { useNoteItems } from "./useNoteItems";

const lead = (kind: NoteKind) => kind === "credit_note"
  ? "Correct a posted invoice: goods returned, a discount after the sale or a price correction. Save it as a draft, or post it to record it in your books."
  : "Correct a posted bill: goods sent back to the supplier or a price correction. Save it as a draft, or post it to record it in your books.";

/**
 * /new. `?invoice=<id>` (credit note) / `?bill=<id>` (debit note) pre-selects the document being corrected, and with it the party
 * and the lines. Without it the form starts empty: choose the party, then the document.
 */
export function NewNotePage({ kind }: { kind: NoteKind }) {
  const cfg = NOTE_CONFIG[kind];
  const info = cfg.note!;
  const originalId = useSearchParams().get(info.originalParam);
  const creditable = useApi<Creditable>(originalId ? `${cfg.apiPath}/creditable/${originalId}` : null);
  const partyId = creditable.data?.original.party_id;
  const party = useApi<Party>(partyId ? `${cfg.partyApiPath}/${partyId}` : null);
  const items = useNoteItems(creditable.data?.original);

  let body;
  if (!originalId) body = <NoteForm key="blank" kind={kind} mode="create" initial={emptyNote()} />;
  else if (creditable.error) {
    body = (
      <>
        <Alert tone="warning" title={`That ${info.originalNoun} cannot be corrected`} className="mb-4">{creditable.error.message} Choose another one below.</Alert>
        <NoteForm key="blank" kind={kind} mode="create" initial={emptyNote()} />
      </>
    );
  } else if (!creditable.data || !(party.data || party.error) || !items) body = <PageSpinner label={`Loading the ${info.originalNoun}…`} />;
  else {
    const c = creditable.data;
    const p = party.data ?? partyFromSnapshot(c.original);
    body = <NoteForm key={c.original.id} kind={kind} mode="create" initial={noteFromCreditable(c, p, items)} />;
  }

  return (
    <RequirePermission permission={`${cfg.permission}:create`} what={`creating ${cfg.nounPlural}`}>
      <PageHeader title={cfg.newTitle} description={lead(kind)} />
      {body}
    </RequirePermission>
  );
}

/** /[id]/edit: only a draft can be edited. */
export function EditNotePage({ kind, id }: { kind: NoteKind; id: string }) {
  const cfg = NOTE_CONFIG[kind];
  const info = cfg.note!;
  const detail = useApi<DocumentDetail>(`${cfg.apiPath}/${id}`);
  const originalId = detail.data?.status === "draft" ? detail.data.original_invoice_id : null;
  const creditable = useApi<Creditable>(originalId ? `${cfg.apiPath}/creditable/${originalId}` : null);
  const party = useApi<Party>(detail.data ? `${cfg.partyApiPath}/${detail.data.party_id}` : null);
  const items = useNoteItems(detail.data);

  let body;
  if (detail.error) body = <ErrorState error={detail.error} onRetry={() => void detail.mutate()} title={`We couldn't open this ${cfg.noun}`} />;
  else if (!detail.data) body = <PageSpinner />;
  else if (detail.data.status !== "draft") {
    body = (
      <Alert tone="warning" title="This note can no longer be edited" actions={<Link href={`${cfg.uiPath}/${id}`} className="text-sm font-medium text-brand-700 underline underline-offset-2">Open it</Link>}>
        Only a draft can be edited. A posted {cfg.noun} is cancelled with a reason, not changed.
      </Alert>
    );
  } else if (creditable.error) {
    body = (
      <Alert
        tone="danger" title={`The ${info.originalNoun} this draft corrects is not available`}
        actions={<Link href={`${cfg.uiPath}/${id}`} className="text-sm font-medium text-brand-700 underline underline-offset-2">Back to the draft</Link>}
      >
        {creditable.error.message} A draft cannot be posted against a {info.originalNoun} that is no longer posted. You can delete the draft from its page.
      </Alert>
    );
  } else if (!creditable.data || !(party.data || party.error) || !items) body = <PageSpinner />;
  else {
    const d = detail.data;
    const p = party.data ?? partyFromSnapshot(d);
    body = <NoteForm key={d.id} kind={kind} mode="edit" docId={d.id} initial={noteFromDraft(d, creditable.data, p, items)} />;
  }

  return (
    <RequirePermission permission={`${cfg.permission}:edit`} what={`editing ${cfg.nounPlural}`}>
      <PageHeader title={`Edit draft ${cfg.noun}`} description="Changes are saved to the draft. Post it when it is ready." />
      {body}
    </RequirePermission>
  );
}

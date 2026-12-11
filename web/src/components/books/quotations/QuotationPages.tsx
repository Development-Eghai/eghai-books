"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ErrorState } from "@/components/app/errors";
import { RequirePermission } from "@/components/app/helpers";
import { QUOTE_CONFIG as cfg } from "@/components/books/documents/config";
import { DocumentForm } from "@/components/books/documents/DocumentForm";
import { useDraftItems } from "@/components/books/documents/DocumentFormPages";
import { emptyForm, formFromDetail, partyFromSnapshot } from "@/components/books/documents/formModel";
import { Alert, PageHeader, PageSpinner } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import type { Party, QuotationDetail } from "@/lib/books/types";
import { quotationAsDocument } from "./shared";

/** /new: an empty quotation, optionally for the customer in `?party=<id>`. Valid-until starts empty (no expiry). */
export function NewQuotationPage() {
  const partyId = useSearchParams().get("party");
  const prefill = useApi<Party>(partyId ? `${cfg.partyApiPath}/${partyId}` : null);
  const party = prefill.data && prefill.data.is_active && prefill.data.kind === "customer" ? prefill.data : null;
  return (
    <RequirePermission permission="quotation:create" what="creating quotations">
      <PageHeader
        title="New quotation"
        description="A price offer for a customer. It gets its number when saved and does not touch your books or stock."
      />
      {partyId && prefill.isLoading ? <PageSpinner label="Loading the customer…" /> : (
        <DocumentForm
          key={party?.id ?? "blank"} direction="sale" mode="create" config={cfg}
          initial={{ ...emptyForm(party), dueDate: "", dueTouched: false }}
        />
      )}
    </RequirePermission>
  );
}

/** /[id]/edit: any quotation that has not been converted to a live invoice. */
export function EditQuotationPage({ id }: { id: string }) {
  const detail = useApi<QuotationDetail>(`${cfg.apiPath}/${id}`);
  const doc = detail.data ? quotationAsDocument(detail.data) : undefined;
  const party = useApi<Party>(detail.data ? `${cfg.partyApiPath}/${detail.data.party_id}` : null);
  const items = useDraftItems(doc);
  let body;
  if (detail.error) body = <ErrorState error={detail.error} onRetry={() => void detail.mutate()} title="We couldn't open this quotation" />;
  else if (!detail.data || !doc) body = <PageSpinner />;
  else if (detail.data.stage === "converted") {
    body = (
      <Alert tone="warning" title="This quotation can no longer be edited" actions={<Link href={`${cfg.uiPath}/${id}`} className="text-sm font-medium text-brand-700 underline underline-offset-2">Open it</Link>}>
        It has been converted to an invoice. Delete the draft invoice or cancel the posted one first if the quotation must change.
      </Alert>
    );
  } else if (!(party.data || party.error) || !items) body = <PageSpinner />;
  else {
    const p = party.data ?? partyFromSnapshot(doc);
    body = <DocumentForm key={doc.id} direction="sale" mode="edit" docId={doc.id} config={cfg} initial={formFromDetail(doc, p, items)} />;
  }
  return (
    <RequirePermission permission="quotation:edit" what="editing quotations">
      <PageHeader title={`Edit quotation${detail.data ? ` ${detail.data.number}` : ""}`} description="The number stays the same. Changes are saved when you click Save quotation." />
      {body}
    </RequirePermission>
  );
}

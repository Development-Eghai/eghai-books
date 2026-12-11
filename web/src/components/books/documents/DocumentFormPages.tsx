"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ErrorState } from "@/components/app/errors";
import { RequirePermission } from "@/components/app/helpers";
import { Alert, PageHeader, PageSpinner } from "@/components/ui/layout";
import { get, useApi } from "@/lib/api";
import type { DocDirection, DocumentDetail, Item, Party } from "@/lib/books/types";
import { DOC_CONFIG } from "./config";
import { DocumentForm } from "./DocumentForm";
import { emptyForm, formFromDetail, itemFromLine, partyFromSnapshot } from "./formModel";

/** /new: an empty form, optionally with the party chosen from `?party=<id>`. */
export function NewDocumentPage({ direction }: { direction: DocDirection }) {
  const cfg = DOC_CONFIG[direction];
  const partyId = useSearchParams().get("party");
  const prefill = useApi<Party>(partyId ? `${cfg.partyApiPath}/${partyId}` : null);

  return (
    <RequirePermission permission={`${cfg.permission}:create`} what={`creating ${cfg.nounPlural}`}>
      <PageHeader
        title={cfg.newTitle}
        description={direction === "sale"
          ? "Save it as a draft to come back to, or post it to record the sale in your books."
          : "Record a bill you received from a supplier. Save it as a draft, or post it to record the purchase in your books."}
      />
      {partyId && prefill.isLoading ? <PageSpinner label={`Loading the ${cfg.partyKind}…`} /> : (
        <DocumentForm
          key={prefill.data?.id ?? "blank"} direction={direction} mode="create"
          initial={emptyForm(prefill.data && prefill.data.is_active && prefill.data.kind === cfg.partyKind ? prefill.data : null)}
        />
      )}
    </RequirePermission>
  );
}

/** Items of a saved draft, so the item pickers can show their names. Best effort: a missing item falls back to the line's own text. */
export function useDraftItems(detail: DocumentDetail | undefined) {
  const [loaded, setLoaded] = useState<{ docId: string; items: Map<string, Item> } | null>(null);
  const docId = detail?.id;
  useEffect(() => {
    if (!detail || !docId) return;
    let cancelled = false;
    const wanted = [...new Set(detail.lines.map((l) => l.item_id).filter((x): x is string => !!x))];
    void Promise.allSettled(wanted.map((id) => get<Item>(`/app/items/${id}`))).then((results) => {
      if (cancelled) return;
      const items = new Map<string, Item>();
      results.forEach((r, i) => { if (r.status === "fulfilled") items.set(wanted[i], r.value); });
      for (const l of detail.lines) if (l.item_id && !items.has(l.item_id)) items.set(l.item_id, itemFromLine(l, detail.direction));
      setLoaded({ docId, items });
    });
    return () => { cancelled = true; };
  }, [docId]); // once per document, not on every revalidation of the same one
  return loaded && loaded.docId === docId ? loaded.items : null;
}

/** /[id]/edit: only a draft can be edited. */
export function EditDocumentPage({ direction, id }: { direction: DocDirection; id: string }) {
  const cfg = DOC_CONFIG[direction];
  const detail = useApi<DocumentDetail>(`${cfg.apiPath}/${id}`);
  const party = useApi<Party>(detail.data ? `${cfg.partyApiPath}/${detail.data.party_id}` : null);
  const items = useDraftItems(detail.data);
  const header = <PageHeader title={`Edit draft ${cfg.noun}`} description="Changes are saved to the draft. Post it when it is ready." />;

  let body;
  if (detail.error) body = <ErrorState error={detail.error} onRetry={() => void detail.mutate()} title={`We couldn't open this ${cfg.noun}`} />;
  else if (!detail.data) body = <PageSpinner />;
  else if (detail.data.status !== "draft") {
    body = (
      <Alert tone="warning" title="This document can no longer be edited" actions={<Link href={`${cfg.uiPath}/${id}`} className="text-sm font-medium text-brand-700 underline underline-offset-2">Open it</Link>}>
        Only a draft can be edited. A posted {cfg.noun} is cancelled with a reason, not changed.
      </Alert>
    );
  } else if (!(party.data || party.error) || !items) body = <PageSpinner />;
  else {
    const d = detail.data;
    const p = party.data ?? partyFromSnapshot(d);
    body = (
      <DocumentForm
        key={d.id} direction={direction} mode="edit" docId={d.id} initial={formFromDetail(d, p, items)}
        initialGrandTotal={direction === "purchase" ? d.grand_total : undefined}
      />
    );
  }

  return (
    <RequirePermission permission={`${cfg.permission}:edit`} what={`editing ${cfg.nounPlural}`}>
      {header}
      {body}
    </RequirePermission>
  );
}

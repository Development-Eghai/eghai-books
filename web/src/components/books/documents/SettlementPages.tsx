"use client";

import { useSearchParams } from "next/navigation";
import { RequirePermission } from "@/components/app/helpers";
import { PageHeader, PageSpinner } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import type { DocumentSummary, Party } from "@/lib/books/types";
import { SETTLE_CONFIG } from "./config";
import { SettlementForm } from "./SettlementForm";

/**
 * /new for a receipt or supplier payment. `?party=<id>` pre-selects the party and `?invoice=<id>` pre-selects that document
 * (the "Record receipt" / "Record payment" button on a posted invoice or bill links here with both).
 */
export function NewSettlementPage({ kind }: { kind: "receipt" | "payment" }) {
  const cfg = SETTLE_CONFIG[kind];
  const sp = useSearchParams();
  const partyParam = sp.get("party");
  const docId = sp.get("invoice");

  // with only ?invoice=, the party comes from the document itself
  const doc = useApi<DocumentSummary>(!partyParam && docId ? `${cfg.doc.apiPath}/${docId}` : null);
  const partyId = partyParam ?? doc.data?.party_id ?? null;
  const party = useApi<Party>(partyId ? `${cfg.doc.partyApiPath}/${partyId}` : null);
  const waiting = (!partyParam && !!docId && doc.isLoading) || (!!partyId && party.isLoading);
  const initialParty = party.data && party.data.is_active && party.data.kind === cfg.partyKind ? party.data : null;

  return (
    <RequirePermission permission={`${cfg.permission}:create`} what={`recording ${cfg.noun}s`}>
      <PageHeader
        title={cfg.newTitle}
        description={kind === "receipt"
          ? "Money received from a customer. Apply it to their open invoices, or keep it on account."
          : "Money paid to a supplier. Apply it to their open bills, or keep it on account."}
      />
      {waiting ? <PageSpinner label="Loading…" /> : (
        <SettlementForm key={initialParty?.id ?? "blank"} kind={kind} initialParty={initialParty} initialDocId={docId} />
      )}
    </RequirePermission>
  );
}

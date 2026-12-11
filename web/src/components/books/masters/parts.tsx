"use client";

/** Small pieces shared by the customer, supplier, item and ledger screens. */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { get } from "@/lib/api";
import type { DrCr, Page, Party } from "@/lib/books/types";
import { useReportError } from "@/components/app/errors";
import { DrCrText } from "@/components/books/shared";
import { isZeroAmount } from "./amount";
import { PARTY_CFG, partyHref, type PartyKind } from "./party-config";

/** Balance with a plain-words note when it sits on the unusual side (e.g. a customer who has paid in advance). */
export function PartyBalance({ kind, balance, align = "right" }: { kind: PartyKind; balance: DrCr | null | undefined; align?: "left" | "right" }) {
  const cfg = PARTY_CFG[kind];
  if (!balance) return <span className="text-muted">—</span>;
  const unusual = !isZeroAmount(balance.amount) && balance.side !== cfg.natural;
  return (
    <span className={align === "right" ? "block text-right" : "block text-left"}>
      <DrCrText value={balance} />
      {unusual && <span className="block text-xs font-normal text-muted">{cfg.oppositeNote}</span>}
    </span>
  );
}

export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-12" />)}
    </div>
  );
}

export type StatusFilter = "active" | "inactive" | "all";
export const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "all", label: "All" },
];

/** `active` query value for a status filter (undefined = no filter). */
export const activeParam = (s: StatusFilter): boolean | undefined => (s === "all" ? undefined : s === "active");

/**
 * Button that opens the customer / supplier page that owns a party ledger. The ledger list only knows the ledger id, so the
 * party is looked up by name and matched on `ledger_id` (no guessing: if there is no exact match it says so).
 */
export function PartyLedgerLink({ ledger, can }: { ledger: { id: string; name: string; group: { name: string } }; can: (p: string) => boolean }) {
  const router = useRouter();
  const toast = useToast();
  const report = useReportError();
  const [busy, setBusy] = useState(false);
  const kind: PartyKind | null = ledger.group.name === "Sundry Debtors" ? "customer" : ledger.group.name === "Sundry Creditors" ? "supplier" : null;
  if (!kind || !can(`${PARTY_CFG[kind].resource}:view`)) return null;
  const cfg = PARTY_CFG[kind];

  async function open() {
    if (!kind) return;
    setBusy(true);
    try {
      const r = await get<Page<Party>>(cfg.api, { params: { q: ledger.name, limit: 200 } });
      const hit = r.items.find((p) => p.ledger_id === ledger.id);
      if (hit) router.push(partyHref(kind, hit.id));
      else toast.error(`Couldn't find the ${cfg.one} for this ledger. Open it from the ${cfg.Ones} list.`);
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  return <Button size="sm" variant="ghost" loading={busy} aria-label={`View ${cfg.one} ${ledger.name}`} onClick={() => void open()}>View {cfg.one}</Button>;
}

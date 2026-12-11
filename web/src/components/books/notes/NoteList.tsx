"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import { ErrorState } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { PartyPicker, StatusBadge } from "@/components/books/shared";
import { NOTE_CONFIG, type NoteKind } from "@/components/books/documents/config";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { Card, EmptyState, PageHeader, PageSpinner, Pagination, Table, TableWrap, Td, Th, useDebounced } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import { NOTE_REASONS, type DocumentDetail, type DocumentSummary, type Page, type Party } from "@/lib/books/types";
import { date, money } from "@/lib/format";

const PAGE_SIZE = 25;
const STATUSES = ["draft", "posted", "cancelled"] as const;

/** `party`: undefined = not touched (use the ?party_id= deep link, if any), null = cleared. */
interface Filters { status: string; from: string; to: string; q: string; party: Party | null | undefined }

const REASON_LABEL: Record<string, string> = Object.fromEntries(NOTE_REASONS.map((r) => [r.value, r.label]));

/**
 * The list summary carries the id of the document a note corrects but not its number, so each distinct original is read once
 * (the cache shares it between rows). Without permission to open invoices / bills the cell stays "—".
 */
function AgainstCell({ kind, originalId }: { kind: NoteKind; originalId: string | null }) {
  const { can } = useWorkspace();
  const orig = NOTE_CONFIG[kind].note!.original;
  const allowed = !!originalId && can(`${orig.permission}:view`);
  const { data, error } = useApi<DocumentDetail>(allowed ? `${orig.apiPath}/${originalId}` : null);
  if (!allowed) return <span className="text-muted">—</span>;
  if (error) return <span className="text-muted" title={error.message}>Not available</span>;
  if (!data) return <span className="text-muted">…</span>;
  return (
    <Link href={`${orig.uiPath}/${data.id}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">
      {data.number ?? "Draft"}
    </Link>
  );
}

/** Credit notes / debit notes list: number, date, party, the document it corrects, reason, total and status. */
export function NoteList({ kind }: { kind: NoteKind }) {
  const cfg = NOTE_CONFIG[kind];
  const info = cfg.note!;
  const sp = useSearchParams();
  const { can, writable } = useWorkspace();
  const status = sp.get("status");
  const [filters, setFilters] = useState<Filters>({
    status: status && (STATUSES as readonly string[]).includes(status) ? status : "", from: sp.get("from") ?? "", to: sp.get("to") ?? "", q: sp.get("q") ?? "",
    party: undefined,
  });
  const [page, setPage] = useState(1);
  const linkedPartyId = sp.get("party_id");
  const linked = useApi<Party>(linkedPartyId ? `${cfg.partyApiPath}/${linkedPartyId}` : null);
  const partyFilter = filters.party !== undefined ? filters.party : linked.data ?? null;
  const partyId = filters.party !== undefined ? filters.party?.id : linkedPartyId ?? undefined;

  const q = useDebounced(filters.q.trim(), 300);
  const params = {
    status: filters.status || undefined, from: filters.from || undefined, to: filters.to || undefined, q: q || undefined, party_id: partyId,
    limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE,
  };
  const { data, error, isValidating, mutate } = useApi<Page<DocumentSummary>>(cfg.apiPath, { params, swr: { keepPreviousData: true } });

  const set = (patch: Partial<Filters>) => { setFilters((f) => ({ ...f, ...patch })); setPage(1); };
  const anyFilter = !!(filters.status || filters.from || filters.to || filters.q || partyId);
  const clear = () => { setFilters({ status: "", from: "", to: "", q: "", party: null }); setPage(1); };

  const canCreate = can(`${cfg.permission}:create`);
  const newButton = canCreate && (writable
    ? <ButtonLink href={`${cfg.uiPath}/new`} icon={<Plus size={16} aria-hidden />}>New {cfg.noun}</ButtonLink>
    : <Button disabled title="Your subscription is read-only, so nothing new can be created." icon={<Plus size={16} aria-hidden />}>New {cfg.noun}</Button>);

  return (
    <RequirePermission permission={`${cfg.permission}:view`} what={cfg.listTitle.toLowerCase()}>
      <PageHeader
        title={cfg.listTitle}
        description={kind === "credit_note"
          ? "Notes that reduce what a customer owes you: goods returned, discounts after the sale and price corrections. Each one corrects a posted invoice."
          : "Notes that reduce what you owe a supplier: goods sent back and price corrections. Each one corrects a posted bill."}
        actions={newButton || undefined}
      />
      <ReadOnlyNotice />

      <Card className="mb-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
          <Input label="Search" className="lg:col-span-4" value={filters.q} placeholder={`Number or ${cfg.partyKind} name`} onChange={(e) => set({ q: e.target.value })} />
          <div className="lg:col-span-4">
            <PartyPicker kind={cfg.partyKind} label={cfg.partyLabel} value={partyFilter} onChange={(p) => set({ party: p })} />
          </div>
          <Select label="Status" className="lg:col-span-4" value={filters.status} onChange={(e) => set({ status: e.target.value })}>
            <option value="">All</option>
            <option value="draft">Draft</option>
            <option value="posted">Posted</option>
            <option value="cancelled">Cancelled</option>
          </Select>
          <Input label="From" type="date" className="lg:col-span-4" value={filters.from} max={filters.to || undefined} onChange={(e) => set({ from: e.target.value })} />
          <Input label="To" type="date" className="lg:col-span-4" value={filters.to} min={filters.from || undefined} onChange={(e) => set({ to: e.target.value })} />
          <div className="flex items-end lg:col-span-4">
            {anyFilter && <Button variant="secondary" onClick={clear}>Clear filters</Button>}
          </div>
        </div>
      </Card>

      {error ? <ErrorState error={error} onRetry={() => void mutate()} title={`We couldn't load the ${cfg.nounPlural}`} />
        : !data ? <PageSpinner />
        : data.items.length === 0 ? (
          anyFilter ? (
            <EmptyState title={`No ${cfg.nounPlural} match these filters`} description="Try a different date range or clear the filters." action={<Button variant="secondary" onClick={clear}>Clear filters</Button>} />
          ) : (
            <EmptyState
              title={`No ${cfg.nounPlural} yet`}
              description={`Issue a ${cfg.noun} from a posted ${info.originalNoun}, or start one here. It records the correction in your books and reduces what is outstanding on the ${info.originalNoun}.`}
              action={canCreate && writable ? <ButtonLink href={`${cfg.uiPath}/new`} icon={<Plus size={16} aria-hidden />}>New {cfg.noun}</ButtonLink> : undefined}
            />
          )
        ) : (
          <div aria-busy={isValidating || undefined}>
            <TableWrap>
              <Table>
                <thead>
                  <tr>
                    <Th>Number</Th><Th>Date</Th><Th>{cfg.partyLabel}</Th><Th>Against {info.originalNoun}</Th><Th>Reason</Th><Th align="right">Total</Th><Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((d) => (
                    <tr key={d.id} className="hover:bg-canvas/60">
                      <Td>
                        <Link href={`${cfg.uiPath}/${d.id}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">
                          {d.number ?? <span className="italic text-muted">Draft</span>}
                        </Link>
                      </Td>
                      <Td className="whitespace-nowrap">{date(d.invoice_date)}</Td>
                      <Td>{d.party_name ?? "—"}</Td>
                      <Td className="whitespace-nowrap"><AgainstCell kind={kind} originalId={d.original_invoice_id} /></Td>
                      <Td>{d.note_reason ? REASON_LABEL[d.note_reason] ?? d.note_reason : <span className="text-muted">—</span>}</Td>
                      <Td align="right" num>{money(d.grand_total)}</Td>
                      <Td><StatusBadge status={d.status} /></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
            <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
          </div>
        )}
    </RequirePermission>
  );
}

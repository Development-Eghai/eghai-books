"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import { ErrorState } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { PartyPicker, StatusBadge } from "@/components/books/shared";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { Card, EmptyState, PageHeader, PageSpinner, Pagination, Table, TableWrap, Td, Th, useDebounced } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import type { Page, Party, VoucherSummary } from "@/lib/books/types";
import { date, money } from "@/lib/format";
import { SETTLE_CONFIG } from "./config";

const PAGE_SIZE = 25;

interface Filters { status: string; from: string; to: string; q: string; party: Party | null | undefined }

/** Customer receipts / supplier payments list. */
export function SettlementList({ kind }: { kind: "receipt" | "payment" }) {
  const cfg = SETTLE_CONFIG[kind];
  const sp = useSearchParams();
  const { can, writable } = useWorkspace();
  const [filters, setFilters] = useState<Filters>({
    status: ["posted", "cancelled"].includes(sp.get("status") ?? "") ? sp.get("status") ?? "" : "", from: sp.get("from") ?? "",
    to: sp.get("to") ?? "", q: sp.get("q") ?? "", party: undefined,
  });
  const [page, setPage] = useState(1);
  const linkedPartyId = sp.get("party_id");
  const linked = useApi<Party>(linkedPartyId ? `${cfg.doc.partyApiPath}/${linkedPartyId}` : null);
  const partyFilter = filters.party !== undefined ? filters.party : linked.data ?? null;
  const partyId = filters.party !== undefined ? filters.party?.id : linkedPartyId ?? undefined;

  const q = useDebounced(filters.q.trim(), 300);
  const params = {
    status: filters.status || undefined, from: filters.from || undefined, to: filters.to || undefined, q: q || undefined, party_id: partyId,
    limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE,
  };
  const { data, error, isValidating, mutate } = useApi<Page<VoucherSummary>>(cfg.apiPath, { params, swr: { keepPreviousData: true } });

  const set = (patch: Partial<Filters>) => { setFilters((f) => ({ ...f, ...patch })); setPage(1); };
  const anyFilter = !!(filters.status || filters.from || filters.to || filters.q || partyId);
  const clear = () => { setFilters({ status: "", from: "", to: "", q: "", party: null }); setPage(1); };

  const canCreate = can(`${cfg.permission}:create`);
  const newLabel = kind === "receipt" ? "Record receipt" : "Record payment";
  const newButton = canCreate && (writable
    ? <ButtonLink href={`${cfg.uiPath}/new`} icon={<Plus size={16} aria-hidden />}>{newLabel}</ButtonLink>
    : <Button disabled title="Your subscription is read-only, so nothing new can be recorded." icon={<Plus size={16} aria-hidden />}>{newLabel}</Button>);

  return (
    <RequirePermission permission={`${cfg.permission}:view`} what={cfg.title.toLowerCase()}>
      <PageHeader
        title={cfg.title}
        description={kind === "receipt" ? "Money received from customers, and which invoices it was applied to." : "Money paid to suppliers, and which bills it was applied to."}
        actions={newButton || undefined}
      />
      <ReadOnlyNotice />

      <Card className="mb-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
          <Input label="Search" className="lg:col-span-3" value={filters.q} placeholder={`Number, reference or ${cfg.partyKind} name`} onChange={(e) => set({ q: e.target.value })} />
          <div className="lg:col-span-3"><PartyPicker kind={cfg.partyKind} label={cfg.partyLabel} value={partyFilter} onChange={(p) => set({ party: p })} /></div>
          <Select label="Status" className="lg:col-span-2" value={filters.status} onChange={(e) => set({ status: e.target.value })}>
            <option value="">All</option>
            <option value="posted">Posted</option>
            <option value="cancelled">Cancelled</option>
          </Select>
          <Input label="From" type="date" className="lg:col-span-2" value={filters.from} max={filters.to || undefined} onChange={(e) => set({ from: e.target.value })} />
          <Input label="To" type="date" className="lg:col-span-2" value={filters.to} min={filters.from || undefined} onChange={(e) => set({ to: e.target.value })} />
        </div>
        {anyFilter && <div className="mt-3"><Button variant="secondary" size="sm" onClick={clear}>Clear filters</Button></div>}
      </Card>

      {error ? <ErrorState error={error} onRetry={() => void mutate()} title={`We couldn't load the ${cfg.title.toLowerCase()}`} />
        : !data ? <PageSpinner />
        : data.items.length === 0 ? (
          anyFilter ? (
            <EmptyState title={`No ${cfg.title.toLowerCase()} match these filters`} description="Try a different date range or clear the filters." action={<Button variant="secondary" onClick={clear}>Clear filters</Button>} />
          ) : (
            <EmptyState
              title={`No ${cfg.title.toLowerCase()} yet`}
              description={kind === "receipt" ? "When a customer pays you, record it here and apply it to their invoices." : "When you pay a supplier, record it here and apply it to their bills."}
              action={canCreate && writable ? <ButtonLink href={`${cfg.uiPath}/new`} icon={<Plus size={16} aria-hidden />}>{newLabel}</ButtonLink> : undefined}
            />
          )
        ) : (
          <div aria-busy={isValidating || undefined}>
            <TableWrap>
              <Table>
                <thead>
                  <tr><Th>Number</Th><Th>Date</Th><Th>{cfg.partyLabel}</Th><Th>Reference / note</Th><Th align="right">Amount</Th><Th>Status</Th></tr>
                </thead>
                <tbody>
                  {data.items.map((v) => (
                    <tr key={v.id} className="hover:bg-canvas/60">
                      <Td><Link href={`${cfg.uiPath}/${v.id}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">{v.number}</Link></Td>
                      <Td className="whitespace-nowrap">{date(v.date)}</Td>
                      <Td>{v.party_name ?? "—"}</Td>
                      <Td className="max-w-[16rem] truncate text-ink-soft"><span title={v.narration ?? undefined}>{v.reference ?? v.narration ?? "—"}</span></Td>
                      <Td align="right" num>{money(v.amount)}</Td>
                      <Td><StatusBadge status={v.status} /></Td>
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

"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import { ErrorState } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { PartyPicker } from "@/components/books/shared";
import { QUOTE_CONFIG as cfg } from "@/components/books/documents/config";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { Card, EmptyState, PageHeader, PageSpinner, Pagination, Table, TableWrap, Td, Th, useDebounced } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import type { Page, Party, QuotationSummary } from "@/lib/books/types";
import { date, money } from "@/lib/format";
import { STAGES, StageBadge } from "./shared";

const PAGE_SIZE = 25;

interface Filters { stage: string; from: string; to: string; q: string; party: Party | null | undefined }

export function QuotationList() {
  const sp = useSearchParams();
  const { can, writable } = useWorkspace();
  const initialStage = sp.get("stage") ?? "";
  const [filters, setFilters] = useState<Filters>({
    stage: STAGES.some((s) => s.value === initialStage) ? initialStage : "", from: "", to: "", q: sp.get("q") ?? "", party: undefined,
  });
  const [page, setPage] = useState(1);
  const linkedPartyId = sp.get("party_id");
  const linked = useApi<Party>(linkedPartyId ? `${cfg.partyApiPath}/${linkedPartyId}` : null);
  const partyFilter = filters.party !== undefined ? filters.party : linked.data ?? null;
  const partyId = filters.party !== undefined ? filters.party?.id : linkedPartyId ?? undefined;

  const q = useDebounced(filters.q.trim(), 300);
  const params = {
    stage: filters.stage || undefined, from: filters.from || undefined, to: filters.to || undefined, q: q || undefined, party_id: partyId,
    limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE,
  };
  const { data, error, isValidating, mutate } = useApi<Page<QuotationSummary>>(cfg.apiPath, { params, swr: { keepPreviousData: true } });

  const set = (patch: Partial<Filters>) => { setFilters((f) => ({ ...f, ...patch })); setPage(1); };
  const anyFilter = !!(filters.stage || filters.from || filters.to || filters.q || partyId);
  const clear = () => { setFilters({ stage: "", from: "", to: "", q: "", party: null }); setPage(1); };

  const canCreate = can("quotation:create");
  const newLink = <ButtonLink href={`${cfg.uiPath}/new`} icon={<Plus size={16} aria-hidden />}>New quotation</ButtonLink>;
  const newButton = canCreate && (writable ? newLink
    : <Button disabled title="Your subscription is read-only, so nothing new can be created." icon={<Plus size={16} aria-hidden />}>New quotation</Button>);

  return (
    <RequirePermission permission="quotation:view" what="quotations">
      <PageHeader
        title="Quotations"
        description="Price offers to customers. They do not touch your books or stock; convert one to an invoice when the customer agrees."
        actions={newButton || undefined}
      />
      <ReadOnlyNotice />

      <Card className="mb-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
          <Input label="Search" className="lg:col-span-3" value={filters.q} placeholder="Number, reference or customer" onChange={(e) => set({ q: e.target.value })} />
          <div className="lg:col-span-3">
            <PartyPicker kind="customer" label="Customer" value={partyFilter} onChange={(p) => set({ party: p })} />
          </div>
          <Select label="Status" className="lg:col-span-2" value={filters.stage} onChange={(e) => set({ stage: e.target.value })}>
            <option value="">All</option>
            {STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
          <Input label="From" type="date" className="lg:col-span-2" value={filters.from} max={filters.to || undefined} onChange={(e) => set({ from: e.target.value })} />
          <Input label="To" type="date" className="lg:col-span-2" value={filters.to} min={filters.from || undefined} onChange={(e) => set({ to: e.target.value })} />
          {anyFilter && <div className="lg:col-span-12"><Button variant="secondary" size="sm" onClick={clear}>Clear filters</Button></div>}
        </div>
      </Card>

      {error ? <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load the quotations" />
        : !data ? <PageSpinner />
        : data.items.length === 0 ? (
          anyFilter
            ? <EmptyState title="No quotations match these filters" description="Try a different status or date range, or clear the filters." action={<Button variant="secondary" onClick={clear}>Clear filters</Button>} />
            : <EmptyState title="No quotations yet" description="Send a customer a price before the sale. When they agree, convert it to an invoice in one click." action={canCreate && writable ? newLink : undefined} />
        ) : (
          <div aria-busy={isValidating || undefined}>
            <TableWrap>
              <Table>
                <thead>
                  <tr><Th>Number</Th><Th>Date</Th><Th>Customer</Th><Th align="right">Total</Th><Th>Valid until</Th><Th>Status</Th><Th>Invoice</Th></tr>
                </thead>
                <tbody>
                  {data.items.map((d) => (
                    <tr key={d.id} className="hover:bg-canvas/60">
                      <Td>
                        <Link href={`${cfg.uiPath}/${d.id}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">{d.number}</Link>
                        {d.reference_no && <span className="block text-xs text-muted">Ref {d.reference_no}</span>}
                      </Td>
                      <Td className="whitespace-nowrap">{date(d.invoice_date)}</Td>
                      <Td>{d.party_name ?? "—"}</Td>
                      <Td align="right" num>{money(d.grand_total)}</Td>
                      <Td className="whitespace-nowrap">{d.due_date ? date(d.due_date) : <span className="text-muted">—</span>}</Td>
                      <Td><StageBadge stage={d.stage} /></Td>
                      <Td>
                        {d.invoice ? (
                          can("sales_invoice:view")
                            ? <Link href={`/app/sales/invoices/${d.invoice.id}`} className="text-brand-700 underline-offset-2 hover:underline">{d.invoice.number ?? "Draft"}</Link>
                            : <span>{d.invoice.number ?? "Draft"}</span>
                        ) : <span className="text-muted">—</span>}
                      </Td>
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

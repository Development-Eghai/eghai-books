"use client";

import Link from "next/link";
import { useState } from "react";
import { Plus, SearchX, Users } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { EmptyState, PageHeader, Pagination, Table, TableWrap, Td, Th, Badge, useDebounced } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import type { Page, Party } from "@/lib/books/types";
import { ErrorState } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { activeParam, ListSkeleton, PartyBalance, STATUS_OPTIONS, type StatusFilter } from "./parts";
import { PARTY_CFG, partyHref, type PartyKind } from "./party-config";

const PAGE_SIZE = 25;

export function PartyList({ kind }: { kind: PartyKind }) {
  const cfg = PARTY_CFG[kind];
  return (
    <RequirePermission permission={`${cfg.resource}:view`} what={cfg.ones}>
      <Inner kind={kind} />
    </RequirePermission>
  );
}

function Inner({ kind }: { kind: PartyKind }) {
  const cfg = PARTY_CFG[kind];
  const { can, canEdit } = useWorkspace();
  const mayCreate = can(`${cfg.resource}:create`);
  const canAdd = canEdit(`${cfg.resource}:create`);

  const [text, setText] = useState("");
  const q = useDebounced(text, 300).trim();
  const [status, setStatus] = useState<StatusFilter>("active");
  const [page, setPage] = useState(1);

  const { data, error, isValidating, mutate } = useApi<Page<Party>>(cfg.api, {
    params: { q: q || undefined, active: activeParam(status), limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE },
    swr: { keepPreviousData: true },
  });

  const addButton = mayCreate ? (
    canAdd
      ? <ButtonLink href={`${cfg.href}/new`} icon={<Plus size={16} aria-hidden />}>Add {cfg.one}</ButtonLink>
      : <Button icon={<Plus size={16} aria-hidden />} disabled title="Your subscription is read-only, so new records can't be added.">Add {cfg.one}</Button>
  ) : null;

  const searching = q !== "";

  return (
    <>
      <PageHeader
        title={cfg.Ones}
        description={kind === "customer"
          ? "The people and businesses you sell to, with their GST details, credit terms and what they owe you."
          : "The people and businesses you buy from, with their GST details, payment terms and what you owe them."}
        actions={addButton}
      />
      <ReadOnlyNotice />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Input
          type="search" aria-label={`Search ${cfg.ones}`} placeholder={`Search by name, GSTIN, phone or email`} value={text} autoComplete="off"
          className="w-full sm:w-80" onChange={(e) => { setText(e.target.value); setPage(1); }}
        />
        <Select aria-label="Status" value={status} className="w-full sm:w-40" onChange={(e) => { setStatus(e.target.value as StatusFilter); setPage(1); }}>
          {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void mutate()} title={`We couldn't load your ${cfg.ones}`} />
      ) : !data ? (
        <ListSkeleton />
      ) : data.total === 0 ? (
        searching ? (
          <EmptyState
            icon={<SearchX size={28} aria-hidden />} title={`No ${cfg.ones} match "${q}"`}
            description="Check the spelling, or search by part of the name, GSTIN, phone number or email."
            action={<Button variant="secondary" onClick={() => { setText(""); setPage(1); }}>Clear search</Button>}
          />
        ) : status === "inactive" ? (
          <EmptyState icon={<Users size={28} aria-hidden />} title={`No inactive ${cfg.ones}`} description={`${cfg.Ones} you deactivate show up here.`} />
        ) : (
          <EmptyState
            icon={<Users size={28} aria-hidden />} title={`No ${cfg.ones} yet`}
            description={status === "active"
              ? `${cfg.Ones} you add appear here. If you deactivated all of them, choose "All" in the filter above to see them.`
              : `${cfg.Ones} you add appear here.`}
            action={mayCreate ? (canAdd ? <ButtonLink href={`${cfg.href}/new`} icon={<Plus size={16} aria-hidden />}>Add your first {cfg.one}</ButtonLink> : undefined) : undefined}
          />
        )
      ) : (
        <div className={isValidating ? "opacity-70 transition-opacity" : undefined} aria-busy={isValidating}>
          <TableWrap>
            <Table>
              <thead>
                <tr>
                  <Th>Name</Th><Th>GSTIN</Th><Th>State</Th><Th>Phone</Th>
                  <Th align="right">{cfg.balanceLabel}</Th><Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((p) => (
                  <tr key={p.id} className={p.is_active ? undefined : "bg-canvas/50 text-muted"}>
                    <Td>
                      <Link href={partyHref(kind, p.id)} className="font-medium text-brand-700 underline-offset-2 hover:underline">{p.name}</Link>
                      {p.contact_person && <span className="block text-xs text-muted">{p.contact_person}</span>}
                    </Td>
                    <Td className="whitespace-nowrap">
                      {p.gstin ? <span className="font-mono text-[13px]">{p.gstin}</span>
                        : <span className="text-muted">{p.gst_treatment === "consumer" ? "Consumer (no GSTIN)" : "Unregistered"}</span>}
                    </Td>
                    <Td>{p.state_name ?? <span className="text-muted">—</span>}</Td>
                    <Td className="whitespace-nowrap">{p.phone ?? <span className="text-muted">—</span>}</Td>
                    <Td align="right"><PartyBalance kind={kind} balance={p.balance} /></Td>
                    <Td>{p.is_active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
          <p className="px-1 text-xs text-muted">{cfg.balanceHelp}</p>
        </div>
      )}
    </>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { Alert, Badge, Card, ConfirmDialog, EmptyState, PageHeader, PageSpinner, Table, TableWrap, Td, Th, useDebounced } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { del, post, useApi } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { ErrorState, friendlyError, useReportError } from "./errors";
import { ReadOnlyNotice, RequirePermission } from "./helpers";
import { invalidate, useWorkspace } from "./workspace";

interface Entry {
  id: string; entity_type: string; type_label: string; entity_id: string; label: string; detail: string | null;
  deleted_by: string | null; deleted_at: string; expires_at: string; days_left: number; can_restore: boolean; rows: number;
}
interface BinList { items: Entry[]; total: number; retention_days: number; types: { value: string; label: string }[]; can_purge: boolean }

/** Refresh every list a restored record can appear in. */
function refreshAll() {
  return invalidate("/app/customers", "/app/suppliers", "/app/items", "/app/ledgers", "/app/account-groups", "/app/stock", "/app/sales/",
    "/app/purchases/", "/app/roles", "/app/dashboard", "/app/search");
}

export function RecycleBinPage() {
  const router = useRouter();
  const toast = useToast();
  const report = useReportError();
  const { writable } = useWorkspace();
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const query = useDebounced(q.trim(), 300);
  const { data, error, mutate, isValidating } = useApi<BinList>("/app/recycle-bin", { params: { type: type || undefined, q: query || undefined }, swr: { keepPreviousData: true } });
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ id: string; message: string } | null>(null);
  const [purging, setPurging] = useState<Entry | null>(null);
  const [emptying, setEmptying] = useState(false);
  const ro = "Your subscription is read-only, so changes are blocked.";

  async function restore(e: Entry) {
    setBusy(e.id);
    setProblem(null);
    try {
      const r = await post<{ href: string | null; label: string }>(`/app/recycle-bin/${e.id}/restore`);
      await Promise.all([mutate(), refreshAll()]);
      toast.success(`${e.label} restored.`);
      if (r.href) router.push(r.href);
    } catch (err) {
      setProblem({ id: e.id, message: friendlyError(err).message });
    } finally {
      setBusy(null);
    }
  }

  async function purge() {
    if (!purging) return;
    setBusy(purging.id);
    try {
      await del(`/app/recycle-bin/${purging.id}`);
      await mutate();
      toast.success(`${purging.label} deleted for good.`);
    } catch (err) {
      report(err);
    } finally {
      setBusy(null);
      setPurging(null);
    }
  }

  async function emptyBin() {
    setBusy("all");
    try {
      const r = await post<{ removed: number }>("/app/recycle-bin/empty");
      await mutate();
      toast.success(`${r.removed} item${r.removed === 1 ? "" : "s"} deleted for good.`);
    } catch (err) {
      report(err);
    } finally {
      setBusy(null);
      setEmptying(false);
    }
  }

  const days = data?.retention_days ?? 30;

  return (
    <RequirePermission permission="recycle_bin:view" what="the recycle bin">
      <PageHeader
        title="Recycle Bin"
        description={`Deleted customers, suppliers, products, ledgers, groups, quotations, draft documents and roles stay here for ${days} days. Restore puts them back exactly as they were.`}
        actions={data?.can_purge && data.total > 0 ? (
          <Button variant="danger" icon={<Trash2 size={16} aria-hidden />} disabled={!writable || busy !== null} title={writable ? undefined : ro}
            onClick={() => setEmptying(true)}>Empty recycle bin</Button>
        ) : undefined}
      />
      <ReadOnlyNotice />
      <Alert tone="info" className="mb-4">
        Posted invoices, bills, notes, receipts, payments and vouchers are never deleted: they are cancelled with a reason and stay on record.
        Every delete and restore is kept in the audit trail.
      </Alert>

      <Card className="mb-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
          <Input label="Search" className="lg:col-span-5" value={q} placeholder="Name, number or details" onChange={(e) => setQ(e.target.value)} />
          <Select label="Type" className="lg:col-span-4" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All types</option>
            {(data?.types ?? []).map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </Select>
        </div>
      </Card>

      {error ? <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't open the Recycle Bin" />
        : !data ? <PageSpinner />
        : data.items.length === 0 ? (
          <EmptyState icon={<Trash2 size={28} aria-hidden />} title={type || query ? "Nothing matches" : "The Recycle Bin is empty"}
            description={type || query ? "Try another search or type." : `When you delete something it waits here for ${days} days, in case you need it back.`} />
        ) : (
          <div aria-busy={isValidating || undefined}>
            <TableWrap>
              <Table>
                <thead>
                  <tr><Th>What</Th><Th>Type</Th><Th>Deleted</Th><Th>Kept for</Th><Th align="right"><span className="sr-only">Actions</span></Th></tr>
                </thead>
                <tbody>
                  {data.items.map((e) => (
                    <tr key={e.id} className="align-top">
                      <Td>
                        <span className="font-medium text-ink">{e.label}</span>
                        {e.detail && <span className="block text-xs text-muted">{e.detail}</span>}
                        {problem?.id === e.id && <Alert tone="danger" className="mt-2">{problem.message}</Alert>}
                      </Td>
                      <Td><Badge>{e.type_label}</Badge></Td>
                      <Td className="whitespace-nowrap">
                        {dateTime(e.deleted_at)}
                        {e.deleted_by && <span className="block text-xs text-muted">by {e.deleted_by}</span>}
                      </Td>
                      <Td className="whitespace-nowrap">
                        <Badge tone={e.days_left <= 3 ? "warning" : "neutral"}>{e.days_left === 0 ? "Less than a day" : `${e.days_left} more day${e.days_left === 1 ? "" : "s"}`}</Badge>
                      </Td>
                      <Td align="right">
                        <span className="flex flex-wrap justify-end gap-2">
                          {e.can_restore && (
                            <Button size="sm" variant="secondary" icon={<RotateCcw size={14} aria-hidden />} loading={busy === e.id && !purging}
                              disabled={!writable || busy !== null} title={writable ? undefined : ro} onClick={() => void restore(e)}>Restore</Button>
                          )}
                          {data.can_purge && (
                            <Button size="sm" variant="ghost" icon={<Trash2 size={14} aria-hidden />} disabled={!writable || busy !== null}
                              title={writable ? undefined : ro} onClick={() => setPurging(e)}>Delete for good</Button>
                          )}
                          {!e.can_restore && !data.can_purge && <span className="text-xs text-muted">Ask an administrator</span>}
                        </span>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </div>
        )}

      <ConfirmDialog
        open={!!purging} tone="danger" title="Delete for good?" confirmLabel="Delete for good" loading={!!purging && busy === purging.id}
        message={<><strong className="text-ink">{purging?.label}</strong> will be removed permanently and cannot be restored. The audit trail keeps a record that it was deleted.</>}
        onConfirm={() => void purge()} onCancel={() => setPurging(null)}
      />
      <ConfirmDialog
        open={emptying} tone="danger" title="Empty the Recycle Bin?" confirmLabel="Empty recycle bin" loading={busy === "all"}
        message={`All ${data?.total ?? 0} item${data?.total === 1 ? "" : "s"} you can see here will be removed permanently and cannot be restored.`}
        onConfirm={() => void emptyBin()} onCancel={() => setEmptying(false)}
      />
    </RequirePermission>
  );
}

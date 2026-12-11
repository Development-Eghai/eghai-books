"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { Alert, Badge, ConfirmDialog, EmptyState, PageHeader, Skeleton, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { patch, useApi } from "@/lib/api";
import { date } from "@/lib/format";
import { ErrorState, useReportError } from "./errors";
import { AddGstModal, EditGstModal } from "./GstRegistrationModals";
import { NoAccess, ReadOnlyNotice, useReference } from "./helpers";
import type { GstList, GstRegistration } from "./types";
import { invalidate, useWorkspace } from "./workspace";

export function GstSettings() {
  const { can, canEdit, writable, refresh } = useWorkspace();
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const report = useReportError();
  const { ref } = useReference();
  const allowed = can("gst_settings:view");
  const { data, error, isLoading, mutate } = useApi<GstList>(allowed ? "/app/gst-registrations" : null);

  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<GstRegistration | null>(null);
  const [cancelling, setCancelling] = useState<GstRegistration | null>(null);
  const [busy, setBusy] = useState(false);

  const canAdd = canEdit("gst_settings:create");
  const canChange = canEdit("gst_settings:edit");

  // "?add=1" (from the command palette) opens the add dialog once, then tidies the URL
  useEffect(() => {
    if (params.get("add") === "1" && canAdd && ref) {
      setAdding(true);
      router.replace("/app/settings/gst");
    }
  }, [params, canAdd, ref, router]);

  const refreshed = useCallback(async () => {
    await Promise.all([mutate(), invalidate("/app/dashboard"), refresh()]);
  }, [mutate, refresh]);

  async function change(reg: GstRegistration, body: Record<string, unknown>, message: string) {
    setBusy(true);
    try {
      await patch(`/app/gst-registrations/${reg.id}`, body);
      toast.success(message);
      setCancelling(null);
      await refreshed();
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }

  const header = (
    <PageHeader
      title="GST Configuration"
      description="The GST registrations for the current company. Filing frequency and default registration are used by GST features as they are released."
      actions={allowed && <Button icon={<Plus size={16} aria-hidden />} disabled={!canAdd || !ref} onClick={() => setAdding(true)}>Add registration</Button>}
    />
  );

  if (!allowed) return <>{header}<NoAccess what="GST settings" permission="gst_settings:view" /></>;
  const freqLabel = (v: string | null) => (v ? ref?.filing_frequencies.find((f) => f.value === v)?.label ?? v : "—");

  return (
    <>
      {header}
      <ReadOnlyNotice />
      {error ? <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load your GST registrations" /> : isLoading || !data ? (
        <div className="space-y-2" aria-busy="true"><Skeleton className="h-12" /><Skeleton className="h-12" /><Skeleton className="h-12" /></div>
      ) : (
        <>
          <Alert tone="info" className="mb-4" title="GSTINs are format-checked, not verified">{data.notice}</Alert>
          {data.items.length === 0 ? (
            <EmptyState
              title={data.gst_registered ? "No GST registrations to show" : "This company is not registered under GST"}
              description={data.gst_registered ? "Add a registration to record your GSTIN." : "That's fine: you can add a registration whenever you get one."}
              action={canAdd ? <Button icon={<Plus size={16} aria-hidden />} onClick={() => setAdding(true)} disabled={!ref}>Add registration</Button> : undefined}
            />
          ) : (
            <TableWrap>
              <Table>
                <thead>
                  <tr><Th>GSTIN</Th><Th>State</Th><Th>Type</Th><Th>Effective from</Th><Th>Filing</Th><Th>Default</Th><Th>Status</Th>{canChange && <Th align="right">Actions</Th>}</tr>
                </thead>
                <tbody>
                  {data.items.map((r) => {
                    const cancelled = r.status === "cancelled";
                    return (
                      <tr key={r.id} className={cancelled ? "bg-canvas/50 text-muted" : undefined}>
                        <Td className="whitespace-nowrap font-mono text-[13px]">{r.gstin ?? "—"}</Td>
                        <Td>{r.state_name || r.state_code}</Td>
                        <Td>{r.registration_type_label ?? r.registration_type}</Td>
                        <Td num className="whitespace-nowrap">{date(r.effective_from)}</Td>
                        <Td>{freqLabel(r.filing_frequency)}</Td>
                        <Td>{r.is_default ? <Badge tone="brand">Default</Badge> : "—"}</Td>
                        <Td>{cancelled ? <Badge tone="danger">Cancelled</Badge> : <Badge tone="success">Active</Badge>}</Td>
                        {canChange && (
                          <Td align="right" className="whitespace-nowrap">
                            <div className="flex justify-end gap-1">
                              {!cancelled && <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>Edit</Button>}
                              {!cancelled && !r.is_default && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void change(r, { is_default: true }, "Default registration updated.")}>Set default</Button>}
                              {!cancelled
                                ? <Button size="sm" variant="ghost" className="text-danger-700" onClick={() => setCancelling(r)}>Cancel</Button>
                                : <Button size="sm" variant="ghost" disabled={busy} onClick={() => void change(r, { status: "active" }, "Registration reactivated.")}>Reactivate</Button>}
                            </div>
                          </Td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </TableWrap>
          )}
          {!writable ? null : !canChange && data.items.length > 0 && <p className="mt-3 text-xs text-muted">You can view GST registrations but your role can&apos;t change them.</p>}
        </>
      )}

      {ref && <AddGstModal open={adding} onClose={() => setAdding(false)} reference={ref} onSaved={() => { setAdding(false); void refreshed(); }} />}
      {ref && <EditGstModal reg={editing} onClose={() => setEditing(null)} reference={ref} onSaved={() => { setEditing(null); void refreshed(); }} />}
      <ConfirmDialog
        open={!!cancelling} tone="danger" title="Cancel this GST registration?" confirmLabel="Yes, cancel registration" loading={busy}
        message={<>The registration <span className="font-mono font-medium">{cancelling?.gstin}</span> will be marked as cancelled. Existing records are kept, and you can reactivate it later.</>}
        onCancel={() => setCancelling(null)}
        onConfirm={() => cancelling && void change(cancelling, { status: "cancelled" }, "Registration cancelled.")}
      />
    </>
  );
}

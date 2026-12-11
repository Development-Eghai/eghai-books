"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus } from "lucide-react";
import { Alert, Badge, EmptyState, TableWrap, Td, Th } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { patch, post, useApi } from "@/lib/api";
import { limit as limitText, megabytes, money, number } from "@/lib/format";
import { useToast } from "@/components/ui/toast";
import { ConfirmActionDialog } from "./client-action-dialogs";
import { PlanFormModal, planToBody } from "./plan-form";
import { StatusBadge } from "./status-badge";
import { ErrorState, RequirePermission, TableSkeleton } from "./ui";
import { useAdminPerms, useRunner } from "./use-runner";
import type { AdminPlan, PlansResponse } from "./types";

export function PlansManager() {
  const { can } = useAdminPerms();
  const toast = useToast();
  const { data, error, mutate } = useApi<PlansResponse>("/admin/plans", { admin: true });
  const canManage = can("plans.manage");
  const [editing, setEditing] = useState<AdminPlan | "new" | null>(null);
  const [toggling, setToggling] = useState<AdminPlan | null>(null);
  const reorder = useRunner();

  const all = data?.plans ?? [];
  const system = all.filter((p) => p.code === "custom");
  const plans = all.filter((p) => p.code !== "custom");

  async function move(index: number, dir: -1 | 1) {
    const next = [...plans];
    const j = index + dir;
    if (j < 0 || j >= next.length) return;
    [next[index], next[j]] = [next[j], next[index]];
    const res = await reorder.run(() => post("/admin/plans/reorder", { ids: next.map((p) => p.id) }, { admin: true }));
    if (res.ok) { toast.success("Plan order saved."); await mutate(); }
  }

  return (
    <RequirePermission perm="plans.read">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold sm:text-2xl">Subscriptions &amp; Plans</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Plans define prices, limits and features for new subscriptions. Individual clients&apos; subscriptions are managed from their profile.
          </p>
        </div>
        {canManage && data && <Button icon={<Plus className="h-4 w-4" aria-hidden="true" />} onClick={() => setEditing("new")}>Create plan</Button>}
      </div>

      <Alert tone="info" className="mb-4" title="Edits apply to new subscriptions">
        Existing licences keep the entitlements they were issued with. To change one client, use Change plan or Modify limits on their profile.
      </Alert>

      {error ? (
        <ErrorState error={error} onRetry={() => void mutate()} />
      ) : !data ? (
        <TableSkeleton rows={5} cols={9} />
      ) : plans.length === 0 ? (
        <EmptyState title="No plans yet" description="Create the first plan to start selling." action={canManage ? <Button onClick={() => setEditing("new")}>Create plan</Button> : undefined} />
      ) : (
        <TableWrap>
          <table className="w-full min-w-[1180px] border-collapse text-left text-[13px]">
            <thead>
              <tr>
                {canManage && <Th>Order</Th>}
                <Th>Plan</Th><Th>Code</Th><Th>Type</Th><Th>Status</Th><Th align="right">Monthly</Th><Th align="right">Annual</Th>
                <Th align="right">Trial days</Th><Th>Limits (users / companies / branches / storage)</Th><Th align="right">Subscribers</Th>
                {canManage && <Th>Actions</Th>}
              </tr>
            </thead>
            <tbody>
              {plans.map((p, i) => (
                <tr key={p.id} className="hover:bg-canvas/60">
                  {canManage && (
                    <Td className="whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={() => void move(i, -1)} disabled={i === 0 || reorder.busy} aria-label={`Move ${p.name} up`}
                          className="rounded p-1 text-muted hover:bg-canvas hover:text-ink disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                        <button type="button" onClick={() => void move(i, 1)} disabled={i === plans.length - 1 || reorder.busy} aria-label={`Move ${p.name} down`}
                          className="rounded p-1 text-muted hover:bg-canvas hover:text-ink disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                        <span className="num ml-1 text-xs text-muted">{p.display_order}</span>
                      </div>
                    </Td>
                  )}
                  <Td className="min-w-[170px]">
                    <span className="font-medium">{p.name}</span>{p.is_featured && <Badge className="ml-2" tone="info">Featured</Badge>}
                    {p.tagline && <span className="block text-xs text-muted">{p.tagline}</span>}
                  </Td>
                  <Td className="font-mono text-xs">{p.code}</Td>
                  <Td><StatusBadge kind="plan_kind" value={p.kind} /></Td>
                  <Td><StatusBadge kind="plan_status" value={p.status} /></Td>
                  <Td align="right" num>{p.monthly_price === null ? <span className="text-muted">Not sold</span> : money(p.monthly_price, p.currency)}</Td>
                  <Td align="right" num>{p.annual_price === null ? <span className="text-muted">Not sold</span> : money(p.annual_price, p.currency)}</Td>
                  <Td align="right" num>{p.trial_days === null ? "—" : p.trial_days}</Td>
                  <Td className="whitespace-nowrap" num>
                    {limitText(p.limits.users)} / {limitText(p.limits.companies)} / {limitText(p.limits.branches)} / {megabytes(p.limits.storage_mb)}
                  </Td>
                  <Td align="right" num>{number(p.subscribers)}</Td>
                  {canManage && (
                    <Td className="whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <Button size="sm" variant="secondary" icon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />} onClick={() => setEditing(p)}>Edit</Button>
                        <Button size="sm" variant={p.status === "active" ? "ghost" : "secondary"} onClick={() => setToggling(p)}>
                          {p.status === "active" ? "Deactivate" : "Activate"}
                        </Button>
                      </div>
                    </Td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {reorder.message && <p role="alert" className="mt-2 text-sm text-danger-700">{reorder.message}</p>}

      {system.length > 0 && (
        <p className="mt-4 text-xs text-muted">
          A hidden system plan (&ldquo;Custom&rdquo;, {number(system[0].subscribers)} subscriber{system[0].subscribers === 1 ? "" : "s"}) carries entitlements granted with custom settings. It is never shown publicly and cannot be edited here.
        </p>
      )}

      {editing && data && (
        <PlanFormModal plan={editing === "new" ? undefined : editing} catalogue={data.catalogue} onClose={() => setEditing(null)} onSaved={() => void mutate()} />
      )}
      {toggling && (
        <ConfirmActionDialog
          title={toggling.status === "active" ? `Deactivate ${toggling.name}?` : `Activate ${toggling.name}?`}
          confirmLabel={toggling.status === "active" ? "Deactivate" : "Activate"} tone={toggling.status === "active" ? "danger" : "primary"}
          body={toggling.status === "active"
            ? <p>The plan disappears from the public pricing page and can no longer be chosen for new sign-ups. Existing subscribers keep their licences.</p>
            : <p>The plan becomes visible on the public pricing page and available for new sign-ups. Check its prices, limits and features first.</p>}
          successMessage={toggling.status === "active" ? "Plan deactivated." : "Plan activated."}
          request={() => patch(`/admin/plans/${toggling.id}`, planToBody(toggling, { status: toggling.status === "active" ? "inactive" : "active" }), { admin: true })}
          onDone={() => void mutate()} onClose={() => setToggling(null)}
        />
      )}
    </RequirePermission>
  );
}

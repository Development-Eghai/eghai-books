"use client";

import Link from "next/link";
import { useState } from "react";
import { Plus, ShieldCheck } from "lucide-react";
import { Alert, Badge, Card, CardHeader, ConfirmDialog, EmptyState, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, del } from "@/lib/api";
import { useReportError } from "./errors";
import { PermissionMatrix } from "./PermissionMatrix";
import { RoleEditor } from "./RoleEditor";
import type { Catalogue, RoleRow } from "./types";
import { useWorkspace } from "./workspace";

function SystemRole({ role, catalogue, total }: { role: RoleRow; catalogue: Catalogue; total: number }) {
  const [open, setOpen] = useState(false);
  const all = role.permissions.includes("*");
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">{role.label}<Badge>Built-in</Badge></p>
          <p className="mt-0.5 text-sm text-muted">{role.description}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="num text-xs text-muted">{all ? "All permissions" : `${role.permissions.length} of ${total} permissions`}</span>
          <Button size="sm" variant="secondary" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? "Hide permissions" : "View permissions"}</Button>
        </div>
      </div>
      {open && <div className="mt-3"><PermissionMatrix catalogue={catalogue} value={role.permissions} idPrefix={`sys-${role.key}`} /></div>}
    </li>
  );
}

export function RolesTab({ roles, catalogue, onChanged }: { roles: RoleRow[]; catalogue: Catalogue; onChanged: () => void }) {
  const { ws, can, canEdit } = useWorkspace();
  const toast = useToast();
  const report = useReportError();
  const entitled = ws.license.features["feature.custom_roles"] === true;
  const [editing, setEditing] = useState<RoleRow | "new" | null>(null);
  const [deleting, setDeleting] = useState<RoleRow | null>(null);
  const [busy, setBusy] = useState(false);

  const system = roles.filter((r) => r.system);
  const custom = roles.filter((r) => !r.system);
  const total = catalogue.resources.length * catalogue.actions.length;

  async function remove(r: RoleRow) {
    if (!r.id) return;
    setBusy(true);
    try {
      await del(`/app/roles/${r.id}`);
      toast.success(`Role "${r.label}" moved to the Recycle Bin.`);
      setDeleting(null);
      onChanged();
    } catch (e) {
      // the API answers a generic 409 when a pending invitation still points at the role
      if (e instanceof ApiError && e.status === 409 && e.code === "conflict" && !e.message.includes("user(s)")) {
        toast.error("This role can't be deleted while users or pending invitations still use it. Move those users to another role or revoke the invitations first.");
      } else report(e);
      setDeleting(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Built-in roles" description="Available on every plan. They can't be edited, but you can build your own roles when your plan includes custom roles." />
        <ul className="divide-y divide-line-soft">
          {system.map((r) => <SystemRole key={r.key} role={r} catalogue={catalogue} total={total} />)}
        </ul>
      </Card>

      <Card>
        <CardHeader
          title="Custom roles"
          description="Roles you define yourself, with exactly the permissions you choose."
          actions={entitled && can("roles:create") ? <Button size="sm" icon={<Plus size={15} aria-hidden />} disabled={!canEdit("roles:create")} onClick={() => setEditing("new")}>Create role</Button> : undefined}
        />
        {!entitled ? (
          <Alert tone="info" title="Custom roles are a plan feature"
            actions={can("subscription:view") ? <Link href="/app/settings/subscription" className="text-sm font-semibold text-brand-700 underline underline-offset-2">View your plan</Link> : undefined}>
            Your current plan ({ws.license.plan_name ?? "no plan"}) doesn&apos;t include custom roles. You can still assign any built-in role to your users.
          </Alert>
        ) : custom.length === 0 ? (
          <EmptyState icon={<ShieldCheck size={26} aria-hidden />} title="No custom roles yet" description="Create a role when the built-in ones don't fit, for example a billing clerk who can create invoices but not see reports." />
        ) : (
          <TableWrap>
            <Table>
              <thead><tr><Th>Role</Th><Th>Description</Th><Th align="right">Users</Th><Th align="right">Permissions</Th>{can("roles:edit") && <Th align="right">Actions</Th>}</tr></thead>
              <tbody>
                {custom.map((r) => (
                  <tr key={r.key}>
                    <Td className="font-medium">{r.label}</Td>
                    <Td className="text-muted">{r.description ?? "—"}</Td>
                    <Td align="right" num>{r.members ?? 0}</Td>
                    <Td align="right" num>{r.permissions.length}</Td>
                    {can("roles:edit") && (
                      <Td align="right" className="whitespace-nowrap">
                        <Button size="sm" variant="ghost" disabled={!canEdit("roles:edit")} onClick={() => setEditing(r)}>Edit</Button>
                        <Button size="sm" variant="ghost" className="text-danger-700" disabled={!canEdit("roles:manage")} onClick={() => setDeleting(r)}>Delete</Button>
                      </Td>
                    )}
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        )}
      </Card>

      {editing && <RoleEditor role={editing} catalogue={catalogue} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }} />}
      <ConfirmDialog
        open={!!deleting} tone="danger" title="Delete this role?" confirmLabel="Delete role" loading={busy}
        message={<>The role <strong>{deleting?.label}</strong> will be removed. It moves to the Recycle Bin and can be restored for 30 days. This isn&apos;t possible while users still have it: move them to another role first.</>}
        onCancel={() => setDeleting(null)} onConfirm={() => deleting && void remove(deleting)}
      />
    </div>
  );
}

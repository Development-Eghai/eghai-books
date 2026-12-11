"use client";

import { useState } from "react";
import { Pencil, UserPlus } from "lucide-react";
import { Alert, Badge, EmptyState, TableWrap, Td, Th } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { patch, post, useApi } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { useToast } from "@/components/ui/toast";
import { ActionModal } from "./action-modal";
import { StatusBadge } from "./status-badge";
import { ErrorState, RequirePermission, TableSkeleton } from "./ui";
import { useAdminPerms, useRunner } from "./use-runner";
import type { StaffResponse, StaffUser } from "./types";

function InviteDialog({ roles, onClose, onDone }: { roles: Record<string, string>; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { busy, message, fields, run } = useRunner();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState(Object.keys(roles).find((r) => r !== "super_admin") ?? Object.keys(roles)[0] ?? "");
  const [errs, setErrs] = useState<Record<string, string>>({});
  const err = (k: string) => errs[k] ?? fields[k];

  async function submit() {
    const e: Record<string, string> = {};
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) e.email = "Enter a valid email address.";
    if (name.trim().length < 2) e.full_name = "Enter the person's full name.";
    if (!role) e.role = "Choose a role.";
    setErrs(e);
    if (Object.keys(e).length) return;
    const res = await run(() => post("/admin/admin-users", { email: email.trim(), full_name: name.trim(), role }, { admin: true }));
    if (res.ok) { toast.success(`Invitation sent to ${email.trim()}.`); onDone(); onClose(); }
  }

  return (
    <ActionModal title="Invite staff member" confirmLabel="Send invitation" busy={busy} message={message} onSubmit={() => void submit()} onClose={onClose}
      description="They receive an email with a link to set their first password, and must then enrol in two-step sign-in.">
      <Input label="Full name" required value={name} onChange={(e) => setName(e.target.value)} error={err("full_name")} autoComplete="off" />
      <Input label="Work email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={err("email")} autoComplete="off" inputMode="email" />
      <Select label="Role" required value={role} onChange={(e) => setRole(e.target.value)} error={err("role")}
        hint="Roles decide what this person can see and do. Super Admin can do everything, including managing staff and lifetime grants.">
        {Object.entries(roles).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </Select>
    </ActionModal>
  );
}

function EditDialog({ user, roles, onClose, onDone }: { user: StaffUser; roles: Record<string, string>; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { busy, message, fields, run } = useRunner();
  const [role, setRole] = useState(user.role);
  const [status, setStatus] = useState(user.status);
  const unchanged = role === user.role && status === user.status;

  async function submit() {
    const body: Record<string, string> = {};
    if (role !== user.role) body.role = role;
    if (status !== user.status) body.status = status;
    const res = await run(() => patch(`/admin/admin-users/${user.id}`, body, { admin: true }));
    if (res.ok) { toast.success(`${user.full_name} updated.`); onDone(); onClose(); }
  }

  return (
    <ActionModal title={`Edit ${user.full_name}`} confirmLabel="Save changes" busy={busy} message={message} disabled={unchanged} onSubmit={() => void submit()} onClose={onClose}
      description={user.email}>
      <Select label="Role" value={role} onChange={(e) => setRole(e.target.value)} error={fields.role}>
        {Object.entries(roles).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </Select>
      <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} error={fields.status}
        hint="A disabled account cannot sign in. There must always be at least one active Super Admin.">
        <option value="active">Active</option>
        <option value="disabled">Disabled</option>
      </Select>
    </ActionModal>
  );
}

export function StaffManager() {
  const { admin } = useAdminPerms();
  const { data, error, mutate } = useApi<StaffResponse>("/admin/admin-users", { admin: true });
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<StaffUser | null>(null);

  return (
    <RequirePermission perm="admins.manage">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold sm:text-2xl">Staff</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">eGhai staff who can sign in to this console. Role and status changes are audited.</p>
        </div>
        {data && <Button icon={<UserPlus className="h-4 w-4" aria-hidden="true" />} onClick={() => setInviting(true)}>Invite staff</Button>}
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void mutate()} />
      ) : !data ? (
        <TableSkeleton rows={5} cols={6} />
      ) : data.items.length === 0 ? (
        <EmptyState title="No staff accounts" />
      ) : (
        <TableWrap>
          <table className="w-full min-w-[820px] border-collapse text-left text-[13px]">
            <thead><tr><Th>Name</Th><Th>Email</Th><Th>Role</Th><Th>Status</Th><Th>Two-step sign-in</Th><Th>Last sign-in</Th><Th>Actions</Th></tr></thead>
            <tbody>
              {data.items.map((u) => {
                const self = u.id === admin?.id;
                return (
                  <tr key={u.id} className="hover:bg-canvas/60">
                    <Td className="font-medium">{u.full_name}{self && <Badge className="ml-2" tone="info">You</Badge>}</Td>
                    <Td><span className="break-all">{u.email}</span></Td>
                    <Td>{u.role_label}</Td>
                    <Td><StatusBadge kind="admin" value={u.status} /></Td>
                    <Td>{u.totp_enabled ? <Badge tone="success">On</Badge> : <Badge tone="warning">Not set up</Badge>}</Td>
                    <Td className="whitespace-nowrap" num>{u.last_login_at ? dateTime(u.last_login_at) : "Never"}</Td>
                    <Td>
                      <Button size="sm" variant="secondary" icon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />} disabled={self}
                        title={self ? "You cannot change your own role or status." : undefined} onClick={() => setEditing(u)}>Edit</Button>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
      <Alert tone="info" className="mt-4">
        New staff set their own password from the invitation email. Nobody, including a Super Admin, can see or set another person&apos;s password.
      </Alert>

      {inviting && data && <InviteDialog roles={data.roles} onClose={() => setInviting(false)} onDone={() => void mutate()} />}
      {editing && data && <EditDialog user={editing} roles={data.roles} onClose={() => setEditing(null)} onDone={() => void mutate()} />}
    </RequirePermission>
  );
}

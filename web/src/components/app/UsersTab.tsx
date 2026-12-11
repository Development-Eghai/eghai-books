"use client";

import Link from "next/link";
import { useState } from "react";
import { UserPlus } from "lucide-react";
import { Alert, Badge, ConfirmDialog, EmptyState, Modal, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, del, patch } from "@/lib/api";
import { dateTime, limit } from "@/lib/format";
import { friendlyError, useReportError } from "./errors";
import { InviteModal, RoleChoice } from "./InviteModal";
import type { Invitation, Member, RoleRow, UsersResponse } from "./types";
import { useWorkspace } from "./workspace";

export function UsersTab({
  data, roles, onChanged, inviteOpen, setInviteOpen,
}: { data: UsersResponse; roles: RoleRow[]; onChanged: () => void; inviteOpen: boolean; setInviteOpen: (v: boolean) => void }) {
  const { ws, user, can, canEdit } = useWorkspace();
  const toast = useToast();
  const report = useReportError();
  const [roleFor, setRoleFor] = useState<Member | null>(null);
  const [toggling, setToggling] = useState<Member | null>(null);
  const [revoking, setRevoking] = useState<Invitation | null>(null);
  const [busy, setBusy] = useState(false);

  const u = ws.license.usage;
  const max = ws.license.limits["limit.users"];
  const atLimit = max !== null && max !== undefined && u.users_total >= max;
  const canInvite = canEdit("users:create");
  const canChange = canEdit("users:edit");

  async function setStatus(m: Member, status: "active" | "disabled") {
    setBusy(true);
    try {
      await patch(`/app/users/${m.id}`, { status });
      toast.success(status === "disabled" ? `${m.name} was disabled.` : `${m.name} was enabled.`);
      setToggling(null);
      onChanged();
    } catch (e) {
      report(e);
      setToggling(null);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(i: Invitation) {
    setBusy(true);
    try {
      await del(`/app/users/invitations/${i.id}`);
      toast.success(`Invitation to ${i.email} was revoked.`);
      setRevoking(null);
      onChanged();
    } catch (e) {
      report(e);
      setRevoking(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft">
          <span className="num font-semibold text-ink">{u.users_total}</span> of <span className="num font-semibold text-ink">{limit(max)}</span> users in your plan
          <span className="text-muted"> ({u.users_active} active, {u.users_pending} invited)</span>
        </p>
        {can("users:create") && (
          <Button icon={<UserPlus size={16} aria-hidden />} disabled={!canInvite} onClick={() => setInviteOpen(true)}>Invite user</Button>
        )}
      </div>
      {atLimit && (
        <Alert tone="warning" title="You've reached your plan's user limit"
          actions={can("subscription:view") ? <Link href="/app/settings/subscription" className="text-sm font-semibold text-brand-700 underline underline-offset-2">View plan</Link> : undefined}>
          Invitations count towards the limit. Upgrade your plan or remove a user or invitation to add someone new.
        </Alert>
      )}

      <section aria-labelledby="members-h">
        <h2 id="members-h" className="mb-2 text-base font-semibold">Members <span className="num text-sm font-normal text-muted">({data.members.length})</span></h2>
        <TableWrap>
          <Table>
            <thead><tr><Th>Name</Th><Th>Role</Th><Th>Status</Th><Th>Last sign-in</Th>{can("users:edit") && <Th align="right">Actions</Th>}</tr></thead>
            <tbody>
              {data.members.map((m) => {
                const self = m.user_id === user.id;
                return (
                  <tr key={m.id} className={m.status !== "active" ? "text-muted" : undefined}>
                    <Td>
                      <p className="font-medium">{m.name}{self && <span className="ml-1.5 text-xs font-normal text-muted">(you)</span>}</p>
                      <p className="text-xs text-muted">{m.email}</p>
                    </Td>
                    <Td><Badge tone={m.is_owner ? "brand" : "neutral"}>{m.role_label}</Badge></Td>
                    <Td>{m.status === "active" ? <Badge tone="success">Active</Badge> : <Badge tone="warning">Disabled</Badge>}</Td>
                    <Td num className="whitespace-nowrap">{m.last_login_at ? dateTime(m.last_login_at) : "Never"}</Td>
                    {can("users:edit") && (
                      <Td align="right" className="whitespace-nowrap">
                        {m.is_owner ? <span className="text-xs text-muted">Owner is protected</span>
                          : self ? <span className="text-xs text-muted">You can&apos;t edit yourself</span>
                          : (
                            <>
                              <Button size="sm" variant="ghost" disabled={!canChange} onClick={() => setRoleFor(m)}>Change role</Button>
                              {m.status === "active"
                                ? <Button size="sm" variant="ghost" className="text-danger-700" disabled={!canChange} onClick={() => setToggling(m)}>Disable</Button>
                                : <Button size="sm" variant="ghost" disabled={!canChange || busy} onClick={() => setToggling(m)}>Enable</Button>}
                            </>
                          )}
                      </Td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </TableWrap>
      </section>

      <section aria-labelledby="invites-h">
        <h2 id="invites-h" className="mb-2 text-base font-semibold">Pending invitations <span className="num text-sm font-normal text-muted">({data.invitations.length})</span></h2>
        {data.invitations.length === 0 ? (
          <EmptyState title="No pending invitations" description="People you invite appear here until they accept." />
        ) : (
          <TableWrap>
            <Table>
              <thead><tr><Th>Invited</Th><Th>Role</Th><Th>Sent</Th><Th>Expires</Th>{can("users:edit") && <Th align="right">Actions</Th>}</tr></thead>
              <tbody>
                {data.invitations.map((i) => (
                  <tr key={i.id}>
                    <Td><p className="font-medium">{i.name ?? i.email}</p>{i.name && <p className="text-xs text-muted">{i.email}</p>}</Td>
                    <Td><Badge>{i.role_label}</Badge></Td>
                    <Td num className="whitespace-nowrap">{dateTime(i.created_at)}</Td>
                    <Td num className="whitespace-nowrap">{dateTime(i.expires_at)}</Td>
                    {can("users:edit") && <Td align="right"><Button size="sm" variant="ghost" className="text-danger-700" disabled={!canChange} onClick={() => setRevoking(i)}>Revoke</Button></Td>}
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        )}
      </section>

      <InviteModal open={inviteOpen} onClose={() => setInviteOpen(false)} roles={roles} onInvited={() => { setInviteOpen(false); onChanged(); }} />
      {roleFor && <ChangeRoleModal key={roleFor.id} member={roleFor} roles={roles} onClose={() => setRoleFor(null)} onSaved={() => { setRoleFor(null); onChanged(); }} />}
      <ConfirmDialog
        open={!!toggling} tone={toggling?.status === "active" ? "danger" : "primary"} loading={busy}
        title={toggling?.status === "active" ? "Disable this user?" : "Enable this user?"}
        confirmLabel={toggling?.status === "active" ? "Disable user" : "Enable user"}
        message={toggling?.status === "active"
          ? <><strong>{toggling?.name}</strong> will no longer be able to sign in to this business. Their history is kept and you can enable them again.</>
          : <><strong>{toggling?.name}</strong> will be able to sign in again. Enabling counts towards your plan&apos;s user limit.</>}
        onCancel={() => setToggling(null)} onConfirm={() => toggling && void setStatus(toggling, toggling.status === "active" ? "disabled" : "active")}
      />
      <ConfirmDialog
        open={!!revoking} tone="danger" title="Revoke this invitation?" confirmLabel="Revoke invitation" loading={busy}
        message={<>The link sent to <strong>{revoking?.email}</strong> will stop working. You can invite them again later.</>}
        onCancel={() => setRevoking(null)} onConfirm={() => revoking && void revoke(revoking)}
      />
    </div>
  );
}

function ChangeRoleModal({ member, roles, onClose, onSaved }: { member: Member; roles: RoleRow[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [role, setRole] = useState(member.role);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const assignable = roles.filter((r) => r.key !== "owner");

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await patch(`/app/users/${member.id}`, { role });
      toast.success(`${member.name}'s role was updated.`);
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError && e.fields.role ? e.fields.role : friendlyError(e).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open onClose={onClose} title={`Change role for ${member.name}`} description={member.email}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={role === member.role} onClick={() => void save()}>Save role</Button></>}
    >
      <div className="space-y-3">
        {error && <Alert tone="danger">{error}</Alert>}
        <RoleChoice name="change-role" roles={assignable} value={role} onChange={setRole} />
        <p className="text-xs text-muted">The new role applies the next time they open or refresh the app.</p>
      </div>
    </Modal>
  );
}

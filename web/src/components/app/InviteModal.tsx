"use client";

import clsx from "clsx";
import Link from "next/link";
import { useState } from "react";
import { Alert, Modal } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, post } from "@/lib/api";
import { limit } from "@/lib/format";
import { friendlyError } from "./errors";
import type { RoleRow } from "./types";
import { useWorkspace } from "./workspace";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Radio list of assignable roles, each with its description. */
export function RoleChoice({ roles, value, onChange, error, name }: { roles: RoleRow[]; value: string; onChange: (k: string) => void; error?: string; name: string }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-ink">Role<span className="ml-0.5 text-danger-600" aria-hidden>*</span></legend>
      <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-md border border-line p-1.5">
        {roles.map((r) => (
          <label key={r.key} className={clsx("flex cursor-pointer items-start gap-2.5 rounded-md px-2.5 py-2 text-sm", value === r.key ? "bg-brand-50 ring-1 ring-brand-300" : "hover:bg-canvas")}>
            <input type="radio" name={name} value={r.key} checked={value === r.key} onChange={() => onChange(r.key)} className="mt-1 accent-brand-600" />
            <span>
              <span className="block font-medium text-ink">{r.label}{!r.system && <span className="ml-1.5 text-xs font-normal text-muted">custom</span>}</span>
              {r.description && <span className="block text-xs text-muted">{r.description}</span>}
            </span>
          </label>
        ))}
      </div>
      {error && <p role="alert" className="mt-1 text-xs font-medium text-danger-600">{error}</p>}
    </fieldset>
  );
}

export function InviteModal({ open, onClose, roles, onInvited }: { open: boolean; onClose: () => void; roles: RoleRow[]; onInvited: () => void }) {
  const { ws, can } = useWorkspace();
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [limitHit, setLimitHit] = useState(false);

  const assignable = roles.filter((r) => r.key !== "owner");
  const u = ws.license.usage;
  const max = ws.license.limits["limit.users"];

  function close() {
    setEmail(""); setName(""); setRole(""); setFields({}); setGeneral(null); setLimitHit(false);
    onClose();
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const local: Record<string, string> = {};
    if (!EMAIL_RE.test(email.trim())) local.email = "Enter a valid email address.";
    if (!role) local.role = "Choose a role for this person.";
    setFields(local);
    setGeneral(null);
    setLimitHit(false);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      await post("/app/users/invite", { email: email.trim(), full_name: name.trim() || null, role });
      toast.success(`Invitation sent to ${email.trim().toLowerCase()}.`);
      setEmail(""); setName(""); setRole("");
      onInvited();
    } catch (e) {
      if (e instanceof ApiError && e.code === "limit_reached") setLimitHit(true);
      else if (e instanceof ApiError && Object.keys(e.fields).length) { setFields(e.fields); setGeneral(e.fields._ ?? null); }
      else setGeneral(friendlyError(e).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open} onClose={close} size="md" title="Invite a user"
      description={`Plan usage: ${u.users_total} of ${limit(max)} users (${u.users_active} active, ${u.users_pending} invited).`}
      footer={<><Button variant="secondary" onClick={close}>Cancel</Button><Button type="submit" form="invite-form" loading={busy}>Send invitation</Button></>}
    >
      <form id="invite-form" onSubmit={submit} noValidate className="space-y-4">
        {limitHit && (
          <Alert tone="warning" title="You've reached your plan's user limit"
            actions={can("subscription:view") ? <Link href="/app/settings/subscription" className="text-sm font-semibold text-brand-700 underline underline-offset-2">Upgrade your plan</Link> : undefined}>
            Your plan allows {limit(max)} users, including pending invitations. Upgrade your plan or remove a user or invitation to add someone new.
          </Alert>
        )}
        {general && <Alert tone="danger">{general}</Alert>}
        <Input label="Email address" type="email" required autoComplete="off" value={email} error={fields.email} hint="They'll get an email with a link to join. It expires in 7 days." onChange={(e) => setEmail(e.target.value)} />
        <Input label="Name" autoComplete="off" value={name} error={fields.full_name} hint="Optional. Used in the invitation email." maxLength={200} onChange={(e) => setName(e.target.value)} />
        <RoleChoice name="invite-role" roles={assignable} value={role} onChange={setRole} error={fields.role} />
      </form>
    </Modal>
  );
}

"use client";

import { useState } from "react";
import { Alert, Modal } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, post, put } from "@/lib/api";
import { friendlyError } from "./errors";
import { PermissionMatrix } from "./PermissionMatrix";
import type { Catalogue, RoleRow } from "./types";

/** Create (role = null) or edit a custom role. Mounted only while open, so state always starts fresh. */
export function RoleEditor({
  role, catalogue, onClose, onSaved,
}: { role: RoleRow | "new"; catalogue: Catalogue; onClose: () => void; onSaved: () => void }) {
  const existing = role === "new" ? null : role;
  const toast = useToast();
  const [name, setName] = useState(existing?.label ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [perms, setPerms] = useState<string[]>(existing?.permissions ?? []);
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (name.trim().length < 2) { setFields({ name: "Enter a role name (at least 2 characters)." }); return; }
    setBusy(true);
    setFields({});
    setGeneral(null);
    const body = { name: name.trim(), description: description.trim() || null, permissions: perms };
    try {
      if (existing?.id) await put(`/app/roles/${existing.id}`, body);
      else await post("/app/roles", body);
      toast.success(existing ? "Role updated." : "Role created.");
      onSaved();
    } catch (e) {
      const f = friendlyError(e);
      if (e instanceof ApiError && Object.keys(e.fields).length) {
        setFields(e.fields);
        if (e.fields.permissions) setGeneral(e.fields.permissions);
      } else setGeneral(f.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open onClose={onClose} size="xl" title={existing ? `Edit role: ${existing.label}` : "Create custom role"}
      description="Choose exactly what people with this role can do. Changes apply to everyone who has the role."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="role-form" loading={busy}>{existing ? "Save role" : "Create role"}</Button></>}
    >
      <form id="role-form" onSubmit={submit} noValidate className="space-y-4">
        {general && <Alert tone="danger">{general}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Role name" required value={name} maxLength={80} error={fields.name} hint="For example: Store Keeper, Billing Clerk." onChange={(e) => setName(e.target.value)} />
          <Input label="Description" value={description} maxLength={300} error={fields.description} hint="Optional. Helps others pick the right role." onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div>
          <p className="mb-1.5 text-sm font-medium text-ink">Permissions <span className="num font-normal text-muted">· {perms.length} selected</span></p>
          <PermissionMatrix catalogue={catalogue} value={perms} onChange={setPerms} idPrefix="role-edit" />
          <p className="mt-2 text-xs text-muted">
            &ldquo;Manage&rdquo; includes every other action for that area.
          </p>
        </div>
      </form>
    </Modal>
  );
}

"use client";

import { useState } from "react";
import { Alert, ConfirmDialog, Modal } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, del, post, put } from "@/lib/api";
import { friendlyError } from "@/components/app/errors";
import { invalidate } from "@/components/app/workspace";
import { describeError, NATURE_LABEL, NATURE_ORDER, NATURE_PLURAL } from "./common";
import type { AccountGroupRow } from "./types";

/** "Current Assets › Bank Accounts" */
export function groupPath(g: AccountGroupRow, byId: Map<string, AccountGroupRow>): string {
  const parts = [g.name];
  let cur = g;
  for (let i = 0; i < 8 && cur.parent_id; i++) {
    const parent = byId.get(cur.parent_id);
    if (!parent) break;
    parts.unshift(parent.name);
    cur = parent;
  }
  return parts.join(" › ");
}

type Fields = Record<string, string>;

/** Split a failed save into messages for known form fields and everything else. */
function splitErrors(e: unknown, known: string[]): { fields: Fields; general: string | null } {
  if (e instanceof ApiError && Object.keys(e.fields).length) {
    const fields: Fields = {};
    const other: string[] = [];
    for (const [k, v] of Object.entries(e.fields)) {
      if (known.includes(k)) fields[k] = v; else other.push(v);
    }
    return { fields, general: other.length ? other.join(" ") : null };
  }
  return { fields: {}, general: friendlyError(e).message };
}

// ------------------------------------------------------------------------------------------------ add
/** Mount only while wanted: the form starts fresh each time. */
export function AddGroupModal({ groups, partyIds, defaultParentId, onClose, onSaved }: {
  groups: AccountGroupRow[];
  /** Groups under which the server refuses new groups (Sundry Debtors / Creditors and what is inside them). */
  partyIds: Set<string>;
  defaultParentId?: string;
  onClose: () => void;
  onSaved: (parentId: string) => void;
}) {
  const toast = useToast();
  const byId = new Map(groups.map((g) => [g.id, g]));
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState(defaultParentId && !partyIds.has(defaultParentId) ? defaultParentId : "");
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Fields>({});
  const [general, setGeneral] = useState<string | null>(null);
  const parent = byId.get(parentId);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const local: Fields = {};
    const trimmed = name.trim();
    if (trimmed.length < 2) local.name = "Enter a group name (at least 2 characters).";
    else if (trimmed.length > 120) local.name = "Use at most 120 characters.";
    if (!parentId) local.parent_id = "Choose the group this one belongs under.";
    setFields(local);
    setGeneral(null);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      await post("/app/account-groups", { name: trimmed, parent_id: parentId });
      await invalidate("/app/account-groups");
      toast.success(`Group "${trimmed}" added.`);
      onSaved(parentId);
    } catch (e) {
      const r = splitErrors(e, ["name", "parent_id"]);
      setFields(r.fields);
      setGeneral(r.general ?? (Object.keys(r.fields).length ? null : describeError(e)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open onClose={onClose} title="Add account group"
      description="Groups organise your ledgers (accounts) in reports such as the balance sheet and the profit and loss account."
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" form="add-group-form" loading={busy}>Add group</Button></>}
    >
      <form id="add-group-form" onSubmit={submit} noValidate className="space-y-4">
        {general && <Alert tone="danger">{general}</Alert>}
        <Input label="Group name" required autoComplete="off" value={name} error={fields.name} onChange={(e) => setName(e.target.value)}
          hint="Must be unique among your groups." placeholder="e.g. Marketing Expenses" />
        <Select label="Belongs under" required value={parentId} error={fields.parent_id} onChange={(e) => setParentId(e.target.value)}
          hint={parent
            ? <>The new group will be an <strong>{NATURE_LABEL[parent.nature].toLowerCase()}</strong> group, the same as {parent.name}. A group always takes the nature of the group it sits under.</>
            : "A new group takes its nature (asset, liability, capital, income or expense) from the group it sits under."}>
          <option value="" disabled>Choose a group…</option>
          {NATURE_ORDER.map((n) => {
            const list = groups.filter((g) => g.nature === n).sort((a, b) => groupPath(a, byId).localeCompare(groupPath(b, byId)));
            return list.length ? (
              <optgroup key={n} label={NATURE_PLURAL[n]}>
                {list.map((g) => (
                  <option key={g.id} value={g.id} disabled={partyIds.has(g.id)}>
                    {groupPath(g, byId)}{partyIds.has(g.id) ? " (customers and suppliers only)" : ""}
                  </option>
                ))}
              </optgroup>
            ) : null;
          })}
        </Select>
        <p className="text-xs text-muted">
          Customers and suppliers are kept in Sundry Debtors and Sundry Creditors. Add them from the Customers and Suppliers pages, so those groups can&apos;t be chosen here.
        </p>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ rename
export function RenameGroupModal({ group, onClose, onSaved }: { group: AccountGroupRow; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(group.name);
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Fields>({});
  const [general, setGeneral] = useState<string | null>(null);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const trimmed = name.trim();
    const local: Fields = {};
    if (trimmed.length < 2) local.name = "Enter a group name (at least 2 characters).";
    else if (trimmed.length > 120) local.name = "Use at most 120 characters.";
    setFields(local);
    setGeneral(null);
    if (Object.keys(local).length) return;
    if (trimmed === group.name) { onClose(); return; }
    if (!group.parent_id) { setGeneral("This group can't be renamed."); return; }
    setBusy(true);
    try {
      // The API takes the group's current parent along with the new name (the parent is not changed).
      await put(`/app/account-groups/${group.id}`, { name: trimmed, parent_id: group.parent_id });
      await invalidate("/app/account-groups", "/app/ledgers");
      toast.success("Group renamed.");
      onSaved();
    } catch (e) {
      const r = splitErrors(e, ["name"]);
      setFields(r.fields);
      setGeneral(r.general ?? (Object.keys(r.fields).length ? null : describeError(e)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open onClose={onClose} size="sm" title="Rename group"
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" form="rename-group-form" loading={busy}>Save name</Button></>}
    >
      <form id="rename-group-form" onSubmit={submit} noValidate className="space-y-4">
        {general && <Alert tone="danger">{general}</Alert>}
        <Input label="Group name" required autoComplete="off" value={name} error={fields.name} onChange={(e) => setName(e.target.value)}
          hint="Only the name changes. Its ledgers and place in the hierarchy stay as they are." />
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ delete
export function DeleteGroupDialog({ group, onClose, onDeleted }: { group: AccountGroupRow | null; onClose: () => void; onDeleted: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close() {
    setError(null);
    onClose();
  }

  async function confirm() {
    if (!group) return;
    setBusy(true);
    setError(null);
    try {
      await del(`/app/account-groups/${group.id}`);
      await invalidate("/app/account-groups", "/app/ledgers");
      toast.success(`Group "${group.name}" moved to the Recycle Bin.`);
      onDeleted();
    } catch (e) {
      // 409 when the group still has ledgers or sub-groups: show the server's own explanation here, in the dialog.
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      open={!!group} tone="danger" title="Delete this group?" confirmLabel="Yes, delete group" loading={busy}
      message={
        <div className="space-y-3">
          <p>
            <span className="font-medium text-ink">{group?.name}</span> will be removed from your chart of accounts. Only a group with no ledgers and no
            sub-groups can be deleted. Standard groups can&apos;t be deleted. It moves to the Recycle Bin and can be restored for 30 days.
          </p>
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
      }
      onCancel={close}
      onConfirm={() => void confirm()}
    />
  );
}

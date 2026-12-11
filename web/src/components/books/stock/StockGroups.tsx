"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { FolderTree, Pencil, Plus, Trash2 } from "lucide-react";
import { Alert, EmptyState, Modal, PageHeader, PageSpinner, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, del, post, put, useApi } from "@/lib/api";
import type { StockGroup, StockGroupList } from "@/lib/books/types";
import { ErrorState, friendlyError } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { invalidate, useWorkspace } from "@/components/app/workspace";

const GROUPS_API = "/app/stock/groups";
const link = "font-medium text-brand-700 underline-offset-2 hover:underline";

/** Groups in tree order (parents before children, siblings by name) with their depth. */
export function groupTree(groups: StockGroup[]): { g: StockGroup; depth: number }[] {
  const kids = new Map<string | null, StockGroup[]>();
  for (const g of groups) kids.set(g.parent_id, [...(kids.get(g.parent_id) ?? []), g]);
  for (const list of kids.values()) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const out: { g: StockGroup; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const g of kids.get(parent) ?? []) { out.push({ g, depth }); walk(g.id, depth + 1); }
  };
  walk(null, 0);
  return out;
}

/** Options for a "stock group" <Select>: Primary (no group) first, then the tree, indented. */
export function GroupOptions({ groups, exclude, primaryLabel = "Primary (no group)" }: { groups: StockGroup[]; exclude?: Set<string>; primaryLabel?: string }) {
  return (
    <>
      <option value="">{primaryLabel}</option>
      {groupTree(groups).filter(({ g }) => !exclude?.has(g.id)).map(({ g, depth }) => (
        <option key={g.id} value={g.id}>{`${"   ".repeat(depth)}${g.name}`}</option>
      ))}
    </>
  );
}

export function StockGroupsPage() {
  return (
    <RequirePermission permission="product:view" what="stock groups">
      <Groups />
    </RequirePermission>
  );
}

type Editing = { id: string | null; name: string; parent: string };

function Groups() {
  const toast = useToast();
  const { canEdit } = useWorkspace();
  const mayCreate = canEdit("product:create");
  const mayEdit = canEdit("product:edit");
  const { data, error, mutate } = useApi<StockGroupList>(GROUPS_API);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<StockGroup | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const tree = useMemo(() => groupTree(data?.items ?? []), [data]);
  // a group cannot go under itself or one of its own sub-groups
  const exclude = useMemo(() => {
    const out = new Set<string>();
    if (!editing?.id || !data) return out;
    const todo = [editing.id];
    while (todo.length) {
      const id = todo.pop()!;
      out.add(id);
      for (const g of data.items) if (g.parent_id === id) todo.push(g.id);
    }
    return out;
  }, [editing?.id, data]);

  function open(e: Editing) { setFields({}); setFormError(null); setEditing(e); }

  async function save() {
    if (!editing) return;
    const name = editing.name.trim();
    if (name.length < 2) { setFields({ name: "Enter a name of at least 2 characters." }); return; }
    setBusy(true);
    setFields({});
    setFormError(null);
    try {
      const body = { name, parent_id: editing.parent || null };
      const saved = editing.id ? await put<StockGroup>(`${GROUPS_API}/${editing.id}`, body) : await post<StockGroup>(GROUPS_API, body);
      await mutate();
      void invalidate("/app/items");
      void invalidate("/app/stock");
      toast.success(editing.id ? `Stock group "${saved.name}" saved.` : `Stock group "${saved.name}" added.`);
      setEditing(null);
    } catch (e) {
      if (e instanceof ApiError && e.fields && Object.keys(e.fields).length) setFields(e.fields);
      else setFormError(friendlyError(e).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    setDeleteError(null);
    try {
      await del(`${GROUPS_API}/${deleting.id}`);
      await mutate();
      toast.success(`Stock group "${deleting.name}" moved to the Recycle Bin.`);
      setDeleting(null);
    } catch (e) {
      setDeleteError(friendlyError(e).message);
    } finally {
      setBusy(false);
    }
  }

  const header = (
    <PageHeader
      title="Stock Groups"
      description="File your products under groups (for example Electronics › Mobiles) to see group-wise stock totals. Groups can sit under other groups."
      actions={mayCreate ? <Button icon={<Plus size={16} aria-hidden />} onClick={() => open({ id: null, name: "", parent: "" })}>New group</Button> : undefined}
    />
  );
  if (error) return <>{header}<ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load your stock groups" /></>;
  if (!data) return <>{header}<PageSpinner label="Loading stock groups…" /></>;

  return (
    <>
      {header}
      <ReadOnlyNotice />
      {tree.length === 0 ? (
        <EmptyState icon={<FolderTree size={28} aria-hidden />} title="No stock groups yet"
          description="Products without a group sit directly under Primary. Add a group, then pick it on each product."
          action={mayCreate ? <Button icon={<Plus size={16} aria-hidden />} onClick={() => open({ id: null, name: "", parent: "" })}>New group</Button> : undefined} />
      ) : (
        <TableWrap>
          <Table>
            <caption className="sr-only">Stock groups</caption>
            <thead><tr><Th>Group</Th><Th align="right">Products</Th><Th align="right">Sub-groups</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
            <tbody>
              {tree.map(({ g, depth }) => (
                <tr key={g.id}>
                  <Td>
                    <span style={{ paddingLeft: `${depth * 1.25}rem` }} className="inline-flex items-center gap-2">
                      <FolderTree size={14} aria-hidden className="shrink-0 text-muted" />
                      <Link href={`/app/inventory/stock?group=${g.id}`} className={link} title="View the stock of this group">{g.name}</Link>
                    </span>
                    {depth > 0 && <span className="sr-only"> (under {g.path.split(" › ").slice(0, -1).join(" › ")})</span>}
                  </Td>
                  <Td align="right" num>{g.item_count}</Td>
                  <Td align="right" num>{g.child_count}</Td>
                  <Td align="right">
                    {mayEdit && (
                      <span className="inline-flex gap-1">
                        <Button size="sm" variant="ghost" icon={<Pencil size={14} aria-hidden />} aria-label={`Edit ${g.name}`}
                          onClick={() => open({ id: g.id, name: g.name, parent: g.parent_id ?? "" })}>Edit</Button>
                        <Button size="sm" variant="ghost" icon={<Trash2 size={14} aria-hidden />} aria-label={`Delete ${g.name}`}
                          onClick={() => { setDeleteError(null); setDeleting(g); }}>Delete</Button>
                      </span>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      )}
      <p className="mt-3 text-sm text-muted">
        {data.ungrouped_count === 1 ? "1 product is" : `${data.ungrouped_count} products are`} not in any group (shown under Primary).
        {" "}Pick a group on the <Link href="/app/inventory/products" className={link}>product</Link> page to file it.
      </p>

      <Modal open={editing !== null} onClose={() => setEditing(null)} size="sm"
        title={editing?.id ? "Edit stock group" : "New stock group"}
        footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button loading={busy} onClick={() => void save()}>Save</Button></>}>
        {editing && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {formError && <Alert tone="danger">{formError}</Alert>}
            <Input label="Name" required autoFocus maxLength={120} value={editing.name} error={fields.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            <Select label="Under" value={editing.parent} error={fields.parent_id} onChange={(e) => setEditing({ ...editing, parent: e.target.value })}>
              <GroupOptions groups={data.items} exclude={exclude} primaryLabel="Primary (top level)" />
            </Select>
          </form>
        )}
      </Modal>

      <Modal open={deleting !== null} onClose={() => setDeleting(null)} size="sm" title={`Delete "${deleting?.name ?? ""}"?`}
        description="Only an empty group can be deleted: move its products and sub-groups elsewhere first."
        footer={<><Button variant="secondary" onClick={() => setDeleting(null)}>Keep it</Button><Button variant="danger" loading={busy} onClick={() => void remove()}>Delete group</Button></>}>
        {deleteError ? <Alert tone="danger">{deleteError}</Alert> : <p className="text-sm text-muted">It moves to the Recycle Bin and can be restored for 30 days. Nothing else changes.</p>}
      </Modal>
    </>
  );
}

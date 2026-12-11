"use client";

import Link from "next/link";
import clsx from "clsx";
import { useMemo, useState } from "react";
import { ChevronRight, FolderTree, Plus, SearchX } from "lucide-react";
import { Alert, Badge, EmptyState, PageHeader, Skeleton } from "@/components/ui/layout";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { useApi } from "@/lib/api";
import { number } from "@/lib/format";
import type { Ledger, Page } from "@/lib/books/types";
import { ErrorState } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { DrCrText } from "@/components/books/shared";
import { NatureBadge, PARTY_GROUP_NAMES } from "./common";
import { AddGroupModal, DeleteGroupDialog, RenameGroupModal } from "./GroupModals";
import type { AccountGroupRow } from "./types";

/** `/app/accounting/chart-of-accounts` */
export function ChartOfAccountsPage() {
  return (
    <RequirePermission permission="ledger:view" what="the chart of accounts">
      <Inner />
    </RequirePermission>
  );
}

// ------------------------------------------------------------------------------------------------ tree
interface GroupNode { group: AccountGroupRow; children: GroupNode[]; ledgers: Ledger[] }

function buildTree(groups: AccountGroupRow[], ledgers: Ledger[]): GroupNode[] {
  const nodes = new Map<string, GroupNode>(groups.map((g) => [g.id, { group: g, children: [], ledgers: [] }]));
  const roots: GroupNode[] = [];
  for (const g of groups) {
    const node = nodes.get(g.id);
    if (!node) continue;
    const parent = g.parent_id ? nodes.get(g.parent_id) : undefined;
    if (parent) parent.children.push(node); else roots.push(node);
  }
  for (const l of ledgers) nodes.get(l.group.id)?.ledgers.push(l);
  return roots;
}

/** Keep the branches that contain a match. A group whose own name matches keeps everything beneath it. */
function filterTree(nodes: GroupNode[], q: string): GroupNode[] {
  const out: GroupNode[] = [];
  for (const n of nodes) {
    if (n.group.name.toLowerCase().includes(q)) { out.push(n); continue; }
    const children = filterTree(n.children, q);
    const ledgers = n.ledgers.filter((l) => l.name.toLowerCase().includes(q));
    if (children.length || ledgers.length) out.push({ group: n.group, children, ledgers });
  }
  return out;
}

function countMatches(nodes: GroupNode[]): { groups: number; ledgers: number } {
  return nodes.reduce((acc, n) => {
    const c = countMatches(n.children);
    return { groups: acc.groups + 1 + c.groups, ledgers: acc.ledgers + n.ledgers.length + c.ledgers };
  }, { groups: 0, ledgers: 0 });
}

/** Ids of Sundry Debtors / Sundry Creditors and every group inside them. */
function partyGroupIds(groups: AccountGroupRow[]): Set<string> {
  const childrenOf = new Map<string, string[]>();
  for (const g of groups) if (g.parent_id) childrenOf.set(g.parent_id, [...(childrenOf.get(g.parent_id) ?? []), g.id]);
  const out = new Set<string>();
  const walk = (id: string) => { if (out.has(id)) return; out.add(id); (childrenOf.get(id) ?? []).forEach(walk); };
  groups.filter((g) => PARTY_GROUP_NAMES.includes(g.name)).forEach((g) => walk(g.id));
  return out;
}

interface Ctx {
  searching: boolean;
  isOpen: (id: string, depth: number) => boolean;
  toggle: (id: string, depth: number) => void;
  canReport: boolean;
  mayCreate: boolean;
  mayEdit: boolean;
  writable: boolean;
  partyIds: Set<string>;
  ledgersFailed: boolean;
  ledgersTruncated: boolean;
  onAdd: (parentId: string) => void;
  onRename: (g: AccountGroupRow) => void;
  onDelete: (g: AccountGroupRow) => void;
}

const READ_ONLY_TITLE = "Your subscription is read-only, so changes are blocked.";

function Inner() {
  const { can, canEdit, writable } = useWorkspace();
  const groupsRes = useApi<{ items: AccountGroupRow[] }>("/app/account-groups");
  const ledgersRes = useApi<Page<Ledger>>("/app/ledgers", { params: { limit: 500 } });

  const [text, setText] = useState("");
  const q = text.trim().toLowerCase();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState<{ parentId?: string } | null>(null);
  const [renaming, setRenaming] = useState<AccountGroupRow | null>(null);
  const [deleting, setDeleting] = useState<AccountGroupRow | null>(null);

  const groups = useMemo(() => groupsRes.data?.items ?? [], [groupsRes.data]);
  const ledgers = useMemo(() => ledgersRes.data?.items ?? [], [ledgersRes.data]);
  const tree = useMemo(() => buildTree(groups, ledgers), [groups, ledgers]);
  const visible = useMemo(() => (q ? filterTree(tree, q) : tree), [tree, q]);
  const partyIds = useMemo(() => partyGroupIds(groups), [groups]);
  const shown = useMemo(() => countMatches(visible), [visible]);

  const mayCreate = can("ledger:create");
  const mayEdit = can("ledger:edit");
  const canAdd = canEdit("ledger:create");
  const totalLedgers = groups.reduce((sum, g) => sum + g.ledger_count, 0);

  const ctx: Ctx = {
    searching: q !== "",
    isOpen: (id, depth) => (q ? true : expanded[id] ?? depth === 0),
    toggle: (id, depth) => setExpanded((prev) => ({ ...prev, [id]: !(prev[id] ?? depth === 0) })),
    canReport: can("report_financial:view"),
    mayCreate, mayEdit, writable,
    partyIds,
    ledgersFailed: !!ledgersRes.error && !ledgersRes.data,
    ledgersTruncated: !!ledgersRes.data && ledgersRes.data.total > ledgersRes.data.items.length,
    onAdd: (parentId) => setAdding({ parentId }),
    onRename: setRenaming,
    onDelete: setDeleting,
  };

  function setAll(open: boolean) {
    setExpanded(Object.fromEntries(groups.map((g) => [g.id, open])));
  }

  /** Open a group and everything above it, so a freshly added sub-group is in view. */
  function reveal(id: string) {
    const byId = new Map(groups.map((g) => [g.id, g]));
    setExpanded((prev) => {
      const next = { ...prev };
      let cur = byId.get(id);
      for (let i = 0; cur && i < 10; i++) { next[cur.id] = true; cur = cur.parent_id ? byId.get(cur.parent_id) : undefined; }
      return next;
    });
  }

  const header = (
    <PageHeader
      title="Chart of Accounts"
      description="Your account groups and the ledgers inside them, as they appear in your reports. Standard Indian groups are already set up for you."
      actions={
        <>
          <ButtonLink href="/app/accounting/ledgers" variant="secondary">Manage ledgers</ButtonLink>
          {mayCreate && (
            <Button icon={<Plus size={16} aria-hidden />} disabled={!canAdd || groups.length === 0} title={canAdd ? undefined : READ_ONLY_TITLE} onClick={() => setAdding({})}>
              Add group
            </Button>
          )}
        </>
      }
    />
  );

  if (groupsRes.error && !groupsRes.data) {
    return <>{header}<ErrorState error={groupsRes.error} onRetry={() => void groupsRes.mutate()} title="We couldn't load your account groups" /></>;
  }

  return (
    <>
      {header}
      <ReadOnlyNotice />

      <p className="mb-4 max-w-3xl text-sm text-muted">
        Every account belongs to one of five natures: <strong className="font-medium text-ink-soft">Assets</strong> (what you own or are owed),{" "}
        <strong className="font-medium text-ink-soft">Liabilities</strong> (what you owe), <strong className="font-medium text-ink-soft">Capital and reserves</strong> (the owners&apos; stake),{" "}
        <strong className="font-medium text-ink-soft">Income</strong> (what you earn) and <strong className="font-medium text-ink-soft">Expenses</strong> (what you spend).
        A group takes the nature of the group it sits under.
      </p>

      {groupsRes.isLoading || !groupsRes.data || (ledgersRes.isLoading && !ledgersRes.data) ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading chart of accounts">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-11" />)}
        </div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <Input
              type="search" aria-label="Search groups and ledgers" placeholder="Search groups and ledgers by name" autoComplete="off"
              value={text} className="w-full sm:w-96" onChange={(e) => setText(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted" role="status">
                {q
                  ? `${number(shown.groups)} ${shown.groups === 1 ? "group" : "groups"} and ${number(shown.ledgers)} ${shown.ledgers === 1 ? "ledger" : "ledgers"} match`
                  : `${number(groups.length)} groups · ${number(totalLedgers)} ledgers`}
              </span>
              {!q && <>
                <Button size="sm" variant="secondary" onClick={() => setAll(true)}>Expand all</Button>
                <Button size="sm" variant="secondary" onClick={() => setAll(false)}>Collapse all</Button>
              </>}
            </div>
          </div>

          {ctx.ledgersFailed && ledgersRes.error && (
            <div className="mb-3"><ErrorState error={ledgersRes.error} onRetry={() => void ledgersRes.mutate()} title="We couldn't load the ledgers, so only the groups are shown" /></div>
          )}
          {ctx.ledgersTruncated && ledgersRes.data && (
            <Alert tone="warning" className="mb-3">
              Showing the first {number(ledgersRes.data.items.length)} of {number(ledgersRes.data.total)} ledgers. Open{" "}
              <Link href="/app/accounting/ledgers" className="font-medium text-brand-700 underline underline-offset-2">Ledgers</Link> to search the rest.
            </Alert>
          )}

          {groups.length === 0 ? (
            <EmptyState icon={<FolderTree size={28} aria-hidden />} title="No account groups yet" description="The standard groups are created with your business. If you see this, please contact support." />
          ) : visible.length === 0 ? (
            <EmptyState
              icon={<SearchX size={28} aria-hidden />} title="Nothing matches your search" description="Try a different name."
              action={<Button variant="secondary" onClick={() => setText("")}>Clear search</Button>}
            />
          ) : (
            <div className="rounded-[var(--radius-card)] border border-line bg-white p-2 shadow-[var(--shadow-card)] sm:p-3">
              <ul className="space-y-0.5">
                {visible.map((n) => <GroupItem key={n.group.id} node={n} depth={0} ctx={ctx} />)}
              </ul>
            </div>
          )}
          <p className="mt-3 text-xs text-muted">Dr = debit balance, Cr = credit balance. Balances include every posted entry. Standard groups can&apos;t be renamed or deleted because the books rely on them.</p>
        </>
      )}

      {adding && (
        <AddGroupModal
          groups={groups} partyIds={partyIds} defaultParentId={adding.parentId}
          onClose={() => setAdding(null)} onSaved={(parentId) => { setAdding(null); reveal(parentId); void groupsRes.mutate(); }}
        />
      )}
      {renaming && <RenameGroupModal group={renaming} onClose={() => setRenaming(null)} onSaved={() => { setRenaming(null); void groupsRes.mutate(); void ledgersRes.mutate(); }} />}
      <DeleteGroupDialog group={deleting} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); void groupsRes.mutate(); }} />
    </>
  );
}

// ------------------------------------------------------------------------------------------------ rows
function plural(n: number, one: string, many: string): string {
  return `${number(n)} ${n === 1 ? one : many}`;
}

function GroupItem({ node, depth, ctx }: { node: GroupNode; depth: number; ctx: Ctx }) {
  const g = node.group;
  const open = ctx.isOpen(g.id, depth);
  const panelId = `coa-${g.id}`;
  const custom = !g.is_system;
  const underParty = ctx.partyIds.has(g.id);
  const empty = node.children.length === 0 && node.ledgers.length === 0;

  return (
    <li>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-1 py-1.5 hover:bg-canvas sm:px-2">
        <button
          type="button" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => ctx.toggle(g.id, depth)}
          className="flex min-w-0 items-center gap-1.5 rounded text-left"
        >
          <ChevronRight size={16} aria-hidden className={clsx("shrink-0 text-muted transition-transform", open && "rotate-90")} />
          <span className="min-w-0 wrap-break-word text-[15px] font-semibold text-ink">{g.name}</span>
        </button>
        <NatureBadge nature={g.nature} />
        {g.is_system && <Badge>Standard</Badge>}
        <span className="text-xs text-muted">
          {plural(g.ledger_count, "ledger", "ledgers")}
          {g.child_count > 0 && <> · {plural(g.child_count, "sub-group", "sub-groups")}</>}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-1">
          {ctx.mayCreate && !underParty && (
            <Button size="sm" variant="ghost" disabled={!ctx.writable} title={ctx.writable ? undefined : READ_ONLY_TITLE} onClick={() => ctx.onAdd(g.id)}>
              Add sub-group<span className="sr-only"> under {g.name}</span>
            </Button>
          )}
          {ctx.mayEdit && custom && g.parent_id && (
            <Button size="sm" variant="ghost" disabled={!ctx.writable} title={ctx.writable ? undefined : READ_ONLY_TITLE} onClick={() => ctx.onRename(g)}>
              Rename<span className="sr-only"> {g.name}</span>
            </Button>
          )}
          {ctx.mayEdit && custom && (
            <Button size="sm" variant="ghost" className="text-danger-700" disabled={!ctx.writable} title={ctx.writable ? undefined : READ_ONLY_TITLE} onClick={() => ctx.onDelete(g)}>
              Delete<span className="sr-only"> {g.name}</span>
            </Button>
          )}
        </span>
      </div>

      {open && (
        <div id={panelId} className="ml-3 border-l border-line-soft pl-2 sm:ml-5 sm:pl-3">
          {node.ledgers.length > 0 && (
            <ul>
              {node.ledgers.map((l) => <LedgerItem key={l.id} ledger={l} ctx={ctx} />)}
            </ul>
          )}
          {node.children.length > 0 && (
            <ul className="space-y-0.5">
              {node.children.map((c) => <GroupItem key={c.group.id} node={c} depth={depth + 1} ctx={ctx} />)}
            </ul>
          )}
          {empty && !ctx.searching && (
            <p className="px-2 py-1.5 text-sm text-muted">
              {g.ledger_count > 0 && ctx.ledgersFailed ? "Ledgers could not be loaded." : g.ledger_count > 0 && ctx.ledgersTruncated
                ? <>The ledgers of this group are not in the first part of the list. See them under <Link href="/app/accounting/ledgers" className="font-medium text-brand-700 underline underline-offset-2">Ledgers</Link>.</>
                : "No ledgers or sub-groups yet."}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

function LedgerItem({ ledger: l, ctx }: { ledger: Ledger; ctx: Ctx }) {
  const party = l.is_party_ledger;
  const kind = l.group.name === "Sundry Creditors" ? "supplier" : l.group.name === "Sundry Debtors" ? "customer" : null;
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 rounded-md px-1 py-1.5 hover:bg-canvas sm:px-2">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {ctx.canReport
            ? <Link href={`/app/accounting/ledgers/${l.id}`} className="wrap-break-word text-sm font-medium text-brand-700 underline-offset-2 hover:underline">{l.name}</Link>
            : <span className="wrap-break-word text-sm font-medium text-ink">{l.name}</span>}
          {l.is_system && <Badge>Standard</Badge>}
          {party && <Badge tone="info">{kind === "supplier" ? "Supplier" : kind === "customer" ? "Customer" : "Party"}</Badge>}
          {!l.is_active && <Badge tone="warning">Inactive</Badge>}
        </div>
        {party && (
          <p className="mt-0.5 text-xs text-muted">
            {kind === "supplier" ? "Created automatically when the supplier was added. " : kind === "customer" ? "Created automatically when the customer was added. " : "Created automatically with a customer or supplier. "}
            Manage it from{" "}
            <Link href={kind === "supplier" ? "/app/suppliers" : "/app/customers"} className="font-medium text-brand-700 underline underline-offset-2">
              {kind === "supplier" ? "Suppliers" : "Customers"}
            </Link>.
          </p>
        )}
      </div>
      <DrCrText value={l.balance} className="text-sm" />
    </li>
  );
}


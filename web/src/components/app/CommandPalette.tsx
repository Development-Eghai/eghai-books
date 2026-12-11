"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  BookOpen, CornerDownLeft, FileMinus, FilePlus, KeyRound, Loader2, LogOut, Package, ReceiptText, Search, ShieldCheck, Store, Truck, UserPlus, Users,
  type LucideIcon,
} from "lucide-react";
import { signOut } from "@/lib/session";
import { useApi } from "@/lib/api";
import { useDebounced } from "@/components/ui/layout";
import { ALL_ITEMS, QUICK_ACTIONS, groupOf } from "./modules";
import { useWorkspace } from "./workspace";

interface Entry {
  id: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  section: "Quick actions" | "Pages" | "Records";
  href?: string;
  run?: () => void;
  /** lowercase searchable text */
  haystack: string;
}

function norm(s: string) { return s.toLowerCase().replace(/[^a-z0-9& ]+/g, " "); }

/** Every token must occur; earlier/label matches rank higher. Returns -1 for no match. */
function score(e: Entry, tokens: string[]): number {
  if (tokens.length === 0) return 0;
  let total = 0;
  const label = norm(e.label);
  for (const t of tokens) {
    if (!e.haystack.includes(t)) return -1;
    if (label.startsWith(t)) total += 4;
    else if (label.includes(" " + t)) total += 3;
    else if (label.includes(t)) total += 2;
    else total += 1;
  }
  return total;
}

function useEntries(): Entry[] {
  const { can } = useWorkspace();
  return useMemo(() => {
    const out: Entry[] = [];
    const action = (id: string, label: string, icon: LucideIcon, permission: string | null, extra: Partial<Entry>, kw: string) => {
      if (permission && !can(permission)) return;
      out.push({ id, label, hint: "Action", icon, section: "Quick actions", haystack: norm(`${label} ${kw}`), ...extra });
    };
    action("act-invite", "Invite a user", UserPlus, "users:create", { href: "/app/settings/users?invite=1" }, "add team member staff");
    action("act-gst", "Add a GST registration", FilePlus, "gst_settings:create", { href: "/app/settings/gst?add=1" }, "gstin new");
    action("act-profile", "Edit business profile", Store, "company:edit", { href: "/app/settings/business" }, "address pan contact");
    action("act-password", "Change password", KeyRound, null, { href: "/app/settings/security" }, "security");
    action("act-2fa", "Set up two-factor authentication", ShieldCheck, null, { href: "/app/settings/security" }, "2fa authenticator totp security");
    action("act-signout", "Sign out", LogOut, null, { run: () => { void signOut(); } }, "log out logout");

    for (const it of ALL_ITEMS) {
      if (it.permission && !can(it.permission)) continue;
      const group = groupOf(it);
      out.push({
        id: `nav-${it.key}`, label: it.label, hint: group ? group.label : "Overview", icon: it.icon,
        section: "Pages", href: it.href,
        haystack: norm(`${it.label} ${group?.label ?? ""} ${it.summary} ${(it.keywords ?? []).join(" ")}`),
      });
    }
    for (const q of QUICK_ACTIONS) {
      if (q.permission && !can(q.permission)) continue;
      out.push({
        id: `qa-${q.key}`, label: q.label, hint: "Action", icon: q.icon, section: "Quick actions", href: q.href,
        haystack: norm(`${q.label} create new add record`),
      });
    }
    return out;
  }, [can]);
}

const SECTIONS: Entry["section"][] = ["Quick actions", "Pages", "Records"];

interface Hit { type: string; id: string; label: string; sub: string | null; href: string }
const HIT_ICON: Record<string, LucideIcon> = {
  customer: Users, supplier: Truck, item: Package, ledger: BookOpen, sales_invoice: ReceiptText, purchase_bill: FilePlus,
  credit_note: FileMinus, debit_note: FileMinus,
};
/** Shown before the hit's details when its label does not already say what it is (documents' labels do). */
const HIT_KIND: Record<string, string> = { customer: "Customer", supplier: "Supplier" };

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const entries = useEntries();
  const dq = useDebounced(query.trim(), 250);
  const records = useApi<{ results: Hit[] }>(open && dq.length >= 2 ? "/app/search" : null, { params: { q: dq }, swr: { keepPreviousData: true } });
  const loadingRecords = open && dq.length >= 2 && (records.isLoading || dq !== query.trim());

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) { setQuery(""); setCursor(0); d.showModal(); input.current?.focus(); }
    if (!open && d.open) d.close();
  }, [open]);

  const results = useMemo(() => {
    const tokens = norm(query).split(/\s+/).filter(Boolean);
    const scored = entries.map((e) => ({ e, s: score(e, tokens) })).filter((x) => x.s >= 0);
    // grouped by section (actions, then pages); best match first within each group
    scored.sort((a, b) => SECTIONS.indexOf(a.e.section) - SECTIONS.indexOf(b.e.section) || b.s - a.s);
    const local = scored.map((x) => x.e).slice(0, query.trim().length >= 2 ? 8 : 30);
    const hits: Entry[] = query.trim().length >= 2 && records.data
      ? records.data.results.map((h) => ({
          id: `rec-${h.type}-${h.id}`, label: h.label, hint: [HIT_KIND[h.type] ?? "", h.sub].filter(Boolean).join(" · "),
          icon: HIT_ICON[h.type] ?? Search, section: "Records" as const, href: h.href, haystack: "",
        }))
      : [];
    return [...local, ...hits];
  }, [entries, query, records.data]);

  const active = Math.min(cursor, Math.max(results.length - 1, 0));

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, results]);

  function choose(e: Entry | undefined) {
    if (!e) return;
    onClose();
    if (e.run) e.run();
    else if (e.href) router.push(e.href);
  }

  function onKeyDown(ev: React.KeyboardEvent) {
    if (ev.key === "ArrowDown") { ev.preventDefault(); setCursor((active + 1) % Math.max(results.length, 1)); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); setCursor((active - 1 + results.length) % Math.max(results.length, 1)); }
    else if (ev.key === "Home") { ev.preventDefault(); setCursor(0); }
    else if (ev.key === "End") { ev.preventDefault(); setCursor(Math.max(results.length - 1, 0)); }
    else if (ev.key === "Enter") { ev.preventDefault(); choose(results[active]); }
  }

  // group consecutive results by section for headings while keeping one flat index
  const rows: ReactNode[] = [];
  let lastSection = "";
  results.forEach((e, i) => {
    if (e.section !== lastSection) {
      lastSection = e.section;
      rows.push(<li key={`h-${e.section}`} role="presentation" className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-muted">{e.section}</li>);
    }
    const Icon = e.icon;
    rows.push(
      <li key={e.id} id={`cmd-opt-${i}`} role="option" aria-selected={i === active} data-index={i}
        onMouseMove={() => setCursor(i)} onClick={() => choose(e)}
        className={clsx("mx-1.5 flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 text-sm", i === active ? "bg-brand-50" : "hover:bg-canvas")}>
        <Icon size={16} className={clsx("shrink-0", i === active ? "text-brand-700" : "text-muted")} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className={clsx("block truncate", i === active ? "font-semibold text-brand-800" : "text-ink")}>{e.label}</span>
          <span className="block truncate text-xs text-muted">{e.hint}</span>
        </span>
        {i === active && <CornerDownLeft size={14} className="shrink-0 text-muted" aria-hidden />}
      </li>,
    );
  });

  return (
    <dialog
      ref={dialog} onClose={onClose} aria-label="Search and quick actions"
      onClick={(e) => { if (e.target === dialog.current) onClose(); }}
      className="m-auto mt-[8vh] w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-xl bg-white p-0 shadow-[var(--shadow-pop)] sm:mt-[12vh]"
    >
      {open && (
        <div onKeyDown={onKeyDown}>
          <div className="flex items-center gap-2 border-b border-line px-3">
            <Search size={18} className="shrink-0 text-muted" aria-hidden />
            <input
              ref={input} value={query} onChange={(e) => { setQuery(e.target.value); setCursor(0); }}
              role="combobox" aria-expanded="true" aria-controls="cmd-list" aria-autocomplete="list"
              aria-activedescendant={results.length ? `cmd-opt-${active}` : undefined}
              aria-label="Search pages, actions and records" placeholder="Search customers, items, invoices, ledgers, pages…" autoComplete="off" spellCheck={false}
              className="h-12 w-full bg-transparent text-sm text-ink placeholder:text-muted focus:outline-none"
            />
            {loadingRecords && <Loader2 size={16} className="shrink-0 animate-spin text-muted" aria-label="Searching records" />}
            <kbd className="hidden rounded border border-line bg-canvas px-1.5 py-0.5 font-sans text-[11px] text-muted sm:inline">Esc</kbd>
          </div>
          <ul id="cmd-list" ref={list} role="listbox" aria-label="Results" className="max-h-[50vh] overflow-y-auto pb-2">
            {rows}
            {results.length === 0 && !loadingRecords && (
              <li role="presentation" className="px-4 py-8 text-center text-sm text-muted">
                Nothing matches &ldquo;{query}&rdquo;. Search covers pages, actions, customers, suppliers, items, ledgers and invoice / bill / note numbers.
              </li>
            )}
          </ul>
          <div className="flex items-center justify-between border-t border-line-soft bg-canvas/60 px-3 py-2 text-xs text-muted">
            <span><kbd className="font-sans">↑↓</kbd> to move · <kbd className="font-sans">Enter</kbd> to open</span>
            <span>Esc to close</span>
          </div>
        </div>
      )}
    </dialog>
  );
}

"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { HelpRow, InfoButton } from "./Help";
import { useLocalState } from "./helpers";
import { DASHBOARD_ITEM, NAV_GROUPS, isItemActive, type NavGroup, type NavItem } from "./modules";
import { logoUrl } from "@/lib/types";
import { useWorkspace } from "./workspace";

/** Groups open by default: the everyday bookkeeping ones. The rest start collapsed. */
const DEFAULT_OPEN = ["sales", "purchase", "accounting"];

function NavLink({ it, active, onNavigate, rail }: { it: NavItem; active: boolean; onNavigate?: () => void; rail?: boolean }) {
  const Icon = it.icon;
  const link = (
    <Link
      href={it.href} onClick={onNavigate} aria-current={active ? "page" : undefined} title={rail ? it.label : undefined}
      className={clsx(
        "group flex items-center rounded-md text-sm transition-colors",
        rail ? "mx-auto h-9 w-10 justify-center" : "gap-2.5 px-2.5 py-1.5",
        active ? "bg-brand-50 font-semibold text-brand-800" : "text-ink-soft hover:bg-canvas hover:text-ink",
      )}
    >
      <Icon size={rail ? 18 : 16} className={clsx("shrink-0", active ? "text-brand-700" : "text-muted group-hover:text-ink-soft")} aria-hidden />
      <span className={rail ? "sr-only" : "truncate"}>{it.label}</span>
    </Link>
  );
  if (rail) return link;
  return (
    <HelpRow>
      <div className="min-w-0 flex-1">{link}</div>
      <InfoButton moduleKey={it.key} label={it.label} onNavigate={onNavigate} />
    </HelpRow>
  );
}

/** The navigation tree, shared by the desktop sidebar and the mobile drawer. */
export function SidebarNav({ onNavigate, rail = false }: { onNavigate?: () => void; rail?: boolean }) {
  const pathname = usePathname();
  const { can } = useWorkspace();
  // value = ids the user explicitly toggled: true => forced open, false => forced closed
  const [toggled, setToggled] = useLocalState<Record<string, boolean>>("eghai.nav.groups", {});

  const groups = useMemo(
    () => NAV_GROUPS
      .map((g): NavGroup => ({ ...g, items: g.items.filter((i) => !i.permission || can(i.permission)) }))
      .filter((g) => g.items.length > 0),
    [can],
  );
  const showDashboard = !DASHBOARD_ITEM.permission || can(DASHBOARD_ITEM.permission);

  // going to a page inside a section you had closed opens that section again
  const activeGroup = groups.find((g) => g.items.some((i) => isItemActive(i, pathname)))?.key;
  useEffect(() => {
    if (activeGroup) setToggled((t) => (t[activeGroup] === false ? { ...t, [activeGroup]: true } : t));
  }, [activeGroup, setToggled]);

  if (rail) {
    // icon strip: every screen one click away, group names kept for screen readers
    return (
      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-6 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {showDashboard && <NavLink it={DASHBOARD_ITEM} active={isItemActive(DASHBOARD_ITEM, pathname)} onNavigate={onNavigate} rail />}
        {groups.map((g) => (
          <div key={g.key} className="mt-2 border-t border-line-soft pt-1.5">
            <span className="sr-only">{g.label}</span>
            <span aria-hidden title={g.label} className="mb-1 block text-center text-[10px] font-semibold uppercase tracking-wider text-muted">
              {g.label.toUpperCase() === "GST" ? "GST" : g.label.slice(0, 3).toUpperCase()}
            </span>
            <ul className="space-y-0.5">
              {g.items.map((it) => (
                <li key={it.key}><NavLink it={it} active={isItemActive(it, pathname)} onNavigate={onNavigate} rail /></li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    );
  }

  return (
    <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-6 pt-2 [scrollbar-width:thin]">
      {showDashboard && (
        <div className="mb-2">
          <NavLink it={DASHBOARD_ITEM} active={isItemActive(DASHBOARD_ITEM, pathname)} onNavigate={onNavigate} />
        </div>
      )}
      {groups.map((g) => {
        const containsActive = g.items.some((i) => isItemActive(i, pathname));
        // the arrow always wins; with no choice made, the section of the current page and the everyday ones are open
        const open = toggled[g.key] ?? (containsActive || DEFAULT_OPEN.includes(g.key));
        const panelId = `nav-group-${g.key}`;
        return (
          <div key={g.key} className="mt-3">
            <button
              type="button" aria-expanded={open} aria-controls={panelId}
              onClick={() => setToggled((t) => ({ ...t, [g.key]: !open }))}
              className="flex w-full items-center justify-between rounded px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted hover:text-ink"
            >
              {g.label}
              <ChevronDown size={14} className={clsx("transition-transform", !open && "-rotate-90")} aria-hidden />
            </button>
            {open && (
              <ul id={panelId} className="mt-1 space-y-0.5">
                {g.items.map((it) => (
                  <li key={it.key}><NavLink it={it} active={isItemActive(it, pathname)} onNavigate={onNavigate} /></li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}

/* ------------------------------------------------------------------ collapsible desktop sidebar
 * "auto" (the default): full sidebar on wide screens (>= 1280px), icon strip on smaller ones.
 * The button at the top pins it open or collapsed; the choice is remembered on this device. */
type NavMode = "auto" | "expanded" | "collapsed";
const WIDE = "(min-width: 1280px)";
const subscribeWide = (cb: () => void) => {
  const m = window.matchMedia(WIDE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};

export function useSidebar() {
  const [mode, setMode] = useLocalState<NavMode>("eghai.nav.mode", "auto");
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => true);
  const collapsed = mode === "collapsed" || (mode === "auto" && !wide);
  // flip what the user sees; go back to "auto" whenever auto would give exactly that
  const toggle = useCallback(() => setMode(collapsed ? (wide ? "auto" : "expanded") : (wide ? "collapsed" : "auto")), [collapsed, wide, setMode]);
  return { collapsed, toggle };
}

/** The client's own logo and business name at the top of the menu (initials until a logo is uploaded). No eGhai logo inside the app. */
function BusinessBrand({ rail = false, onNavigate }: { rail?: boolean; onNavigate?: () => void }) {
  const { ws, canEdit } = useWorkspace();
  const name = ws.company?.name ?? ws.tenant.name;
  const src = logoUrl(ws.company);
  const [broken, setBroken] = useState<string | null>(null);
  const showLogo = !!src && broken !== src;
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  // eslint-disable-next-line @next/next/no-img-element -- private image served by our own API (cookie auth)
  const logo = (cls: string) => <img src={src!} alt={`${name} logo`} className={cls} onError={() => setBroken(src)} />;

  if (rail) {
    return (
      <Link href="/app" title={name} aria-label={`${name}: dashboard`}
        className="mx-auto mt-2 flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-line-soft bg-white">
        {showLogo ? logo("h-full w-full object-contain p-0.5") : <span className="text-xs font-bold text-brand-700">{initials}</span>}
      </Link>
    );
  }
  return (
    <div className={clsx("min-w-0 flex-1", !showLogo && "flex items-center gap-2.5")}>
      <Link href="/app" onClick={onNavigate} tabIndex={-1} aria-hidden className="block shrink-0">
        {showLogo ? logo("mb-1.5 h-10 w-auto max-w-[11rem] object-contain object-left")
          : <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 font-display text-sm font-bold text-brand-800">{initials}</span>}
      </Link>
      <div className="min-w-0">
        <Link href="/app" onClick={onNavigate} title={name} className="line-clamp-2 text-sm font-semibold leading-snug text-ink hover:text-brand-800">{name}</Link>
        {!src && canEdit("company:edit") && (
          <Link href="/app/settings/business" onClick={onNavigate} className="text-xs font-medium text-brand-700 hover:underline">Add your logo</Link>
        )}
      </div>
    </div>
  );
}

/** Fixed sidebar for >= lg screens. Collapsed, it is an icon strip that slides open over the page while hovered. */
export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const [peek, setPeek] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const justCollapsed = useRef(false);
  const open = !collapsed || peek;
  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <aside
      className={clsx(
        "no-print fixed inset-y-0 left-0 z-30 hidden flex-col overflow-hidden border-r border-line bg-white transition-[width,box-shadow] duration-200 lg:flex",
        open ? "w-64" : "w-16", collapsed && peek && "shadow-[var(--shadow-pop)]",
      )}
      onMouseEnter={() => { if (collapsed && !justCollapsed.current) timer.current = window.setTimeout(() => setPeek(true), 200); }}
      onMouseLeave={() => { window.clearTimeout(timer.current); justCollapsed.current = false; setPeek(false); }}
      onFocus={(e) => { if (collapsed && (e.target as HTMLElement).matches(":focus-visible")) setPeek(true); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPeek(false); }}
    >
      <div className={clsx("flex min-h-16 shrink-0 border-b border-line-soft", open ? "items-start justify-between gap-2 py-3 pl-4 pr-3" : "items-center justify-center px-2")}>
        {open && <BusinessBrand />}
        <button
          type="button" aria-label={collapsed ? "Keep the sidebar open" : "Collapse the sidebar"} title={collapsed ? "Keep the sidebar open" : "Collapse the sidebar"}
          onClick={() => { if (!collapsed) justCollapsed.current = true; window.clearTimeout(timer.current); setPeek(false); onToggle(); }}
          className="shrink-0 rounded-md p-2 text-muted hover:bg-canvas hover:text-ink"
        >
          {collapsed ? <PanelLeftOpen size={18} aria-hidden /> : <PanelLeftClose size={18} aria-hidden />}
        </button>
      </div>
      {!open && <BusinessBrand rail />}
      <SidebarNav rail={!open} />
    </aside>
  );
}

/** Off-canvas navigation for small screens. Native <dialog> = focus trap, Esc to close, inert background. */
export function MobileDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const first = useRef(pathname);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  // close after navigating
  useEffect(() => {
    if (first.current !== pathname) { first.current = pathname; onClose(); }
  }, [pathname, onClose]);

  return (
    <dialog
      ref={ref} onClose={onClose} aria-label="Navigation"
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="m-0 h-dvh max-h-none w-72 max-w-[85vw] bg-white p-0 shadow-[var(--shadow-pop)] lg:hidden"
    >
      {open && (
        <div className="flex h-full flex-col">
          <div className="flex min-h-16 shrink-0 items-start justify-between gap-2 border-b border-line-soft py-3 pl-4 pr-3">
            <BusinessBrand onNavigate={onClose} />
            <button type="button" onClick={onClose} aria-label="Close navigation" className="rounded p-1.5 text-muted hover:bg-canvas hover:text-ink">
              <X size={18} aria-hidden />
            </button>
          </div>
          <SidebarNav onNavigate={onClose} />
        </div>
      )}
    </dialog>
  );
}

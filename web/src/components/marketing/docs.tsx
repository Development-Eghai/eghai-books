"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, CornerDownLeft, Search } from "lucide-react";

/* ------------------------------------------------------------------------------------------------ shared shapes */
export interface DocLink { title: string; href: string; badge?: string; children?: DocLink[] }
export interface DocGroup { id: string; title: string; href?: string; links: DocLink[]; sub?: { title: string; links: DocLink[] }[] }
export interface SearchEntry { title: string; href: string; section: string; text: string; badge?: string }

const METHOD_CLS: Record<string, string> = {
  GET: "bg-info-50 text-info-600 ring-[#c9ddef]",
  POST: "bg-brand-50 text-brand-800 ring-brand-200",
  PUT: "bg-warn-50 text-warn-600 ring-[#f2dcae]",
};
export function MethodPill({ method, className }: { method: string; className?: string }) {
  return (
    <span className={clsx("inline-flex w-10 shrink-0 justify-center rounded px-1 py-px font-mono text-[10px] font-semibold ring-1 ring-inset", METHOD_CLS[method] ?? METHOD_CLS.GET, className)}>
      {method}
    </span>
  );
}

/* ------------------------------------------------------------------------------------------------ search */
function terms(q: string) { return q.toLowerCase().split(/\s+/).filter(Boolean); }

function rank(entries: SearchEntry[], q: string): SearchEntry[] {
  const t = terms(q);
  if (!t.length) return [];
  const scored: [number, SearchEntry][] = [];
  for (const e of entries) {
    const title = e.title.toLowerCase();
    const hay = `${title} ${e.section.toLowerCase()} ${e.text.toLowerCase()}`;
    if (!t.every((x) => hay.includes(x))) continue;
    let s = 0;
    for (const x of t) s += title.startsWith(x) ? 6 : title.includes(x) ? 4 : e.section.toLowerCase().includes(x) ? 2 : 1;
    scored.push([s, e]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, 8).map(([, e]) => e);
}

function Highlight({ text, q }: { text: string; q: string }) {
  const t = terms(q).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!t.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${t.join("|")})`, "ig"));
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i} className="rounded-sm bg-brand-100 px-0.5 text-ink">{p}</mark> : <Fragment key={i}>{p}</Fragment>))}</>;
}

function snippet(text: string, q: string) {
  const first = terms(q).map((x) => text.toLowerCase().indexOf(x)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, first - 40);
  const out = text.slice(start, start + 140);
  return (start > 0 ? "…" : "") + out + (start + 140 < text.length ? "…" : "");
}

/** Search box with a result list under it. Arrow keys move, Enter opens, Esc closes; "/" or Ctrl+K jump to it from anywhere. */
export function DocsSearch({ entries, placeholder, label, empty }: { entries: SearchEntry[]; placeholder: string; label: string; empty?: ReactNode }) {
  const router = useRouter();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const results = useMemo(() => rank(entries, q), [entries, q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => { window.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onDown); };
  }, []);

  function go(href: string) {
    setOpen(false);
    input.current?.blur();
    if (href.startsWith("#")) {
      const el = document.getElementById(href.slice(1));
      history.replaceState(null, "", href);
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      router.push(href);
    }
  }

  const show = open && q.trim().length > 0;
  return (
    <div ref={box} role="search" className="relative w-full">
      <label htmlFor={id} className="sr-only">{label}</label>
      <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" aria-hidden />
      <input
        ref={input} id={id} type="search" autoComplete="off" spellCheck={false} value={q} placeholder={placeholder}
        role="combobox" aria-expanded={show} aria-controls={`${id}-list`} aria-autocomplete="list"
        aria-activedescendant={show && results[active] ? `${id}-${active}` : undefined}
        onChange={(e) => { setQ(e.target.value); setActive(0); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, results.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && results[active]) { e.preventDefault(); go(results[active].href); }
          else if (e.key === "Escape") { if (q) setQ(""); else input.current?.blur(); setOpen(false); }
        }}
        className="block h-13 w-full rounded-xl border border-line bg-white pl-12 pr-16 text-base text-ink shadow-sm placeholder:text-muted/80 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100 [&::-webkit-search-cancel-button]:hidden"
      />
      <kbd className="pointer-events-none absolute right-4 top-1/2 hidden -translate-y-1/2 rounded border border-line bg-canvas px-1.5 py-0.5 font-sans text-xs text-muted sm:block">/</kbd>
      {show && (
        <div className="absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-xl border border-line bg-white shadow-(--shadow-pop)">
          {results.length ? (
            <ul id={`${id}-list`} role="listbox" aria-label="Results" className="max-h-[min(28rem,60vh)] overflow-y-auto py-1.5">
              {results.map((r, i) => (
                <li key={r.href} id={`${id}-${i}`} role="option" aria-selected={i === active}>
                  <a
                    href={r.href} onMouseEnter={() => setActive(i)}
                    onClick={(e) => { e.preventDefault(); go(r.href); }}
                    className={clsx("flex items-start gap-3 px-4 py-2.5", i === active ? "bg-brand-50" : "hover:bg-canvas")}
                  >
                    {r.badge && <MethodPill method={r.badge} className="mt-0.5" />}
                    <span className="min-w-0 flex-1">
                      <span className="block text-[11px] font-semibold uppercase tracking-wide text-muted">{r.section}</span>
                      <span className="block font-medium text-ink"><Highlight text={r.title} q={q} /></span>
                      <span className="mt-0.5 line-clamp-2 block text-sm text-ink-soft"><Highlight text={snippet(r.text, q)} q={q} /></span>
                    </span>
                    {i === active && <CornerDownLeft size={15} className="mt-1 shrink-0 text-muted" aria-hidden />}
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <div id={`${id}-list`} className="px-4 py-5 text-sm text-ink-soft">No results for &ldquo;{q.trim()}&rdquo;. {empty}</div>
          )}
          <div className="hidden items-center gap-4 border-t border-line-soft bg-canvas/60 px-4 py-2 text-xs text-muted sm:flex">
            <span><kbd className="font-sans">↑</kbd> <kbd className="font-sans">↓</kbd> to move</span><span><kbd className="font-sans">Enter</kbd> to open</span><span><kbd className="font-sans">Esc</kbd> to close</span>
          </div>
        </div>
      )}
      <p className="sr-only" role="status" aria-live="polite">{show ? `${results.length} results` : ""}</p>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ left menu */
function useScrollSpy(ids: string[], enabled: boolean) {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || !ids.length) return;
    let frame = 0;
    // the section in view is the last heading that has scrolled up past the line under the sticky header
    const update = () => {
      frame = 0;
      let cur = ids[0];
      for (const x of ids) {
        const el = document.getElementById(x);
        if (el && el.getBoundingClientRect().top <= 140) cur = x;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = ids[ids.length - 1];
      setActive(cur);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); cancelAnimationFrame(frame); };
  }, [ids, enabled]);
  return active;
}

function linkCls(active: boolean, depth = 0) {
  return clsx(
    "flex items-center gap-2 rounded-md py-1.5 pr-2 text-sm transition-colors",
    depth ? "pl-5" : "pl-3",
    active ? "bg-brand-50 font-semibold text-brand-800" : "text-ink-soft hover:bg-canvas hover:text-ink",
  );
}

/**
 * The topics menu. mode "route": each link is a page and the current page is marked. mode "spy": links are sections of
 * one long page and the section in view is marked as you scroll. variant "mobile" folds it into one "Browse" button.
 */
export function DocsNav({ groups, mode, variant = "side", label }: { groups: DocGroup[]; mode: "route" | "spy"; variant?: "side" | "mobile"; label: string }) {
  const pathname = usePathname();
  const ids = useMemo(() => groups.flatMap((g) => [...g.links, ...(g.sub ?? []).flatMap((s) => s.links)]
    .flatMap((l) => [l, ...(l.children ?? [])])).map((l) => l.href).filter((h) => h.startsWith("#")).map((h) => h.slice(1)), [groups]);
  const spied = useScrollSpy(ids, mode === "spy");
  const isActive = (href: string) => (mode === "route" ? pathname === href : spied === href.slice(1));
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const navRef = useRef<HTMLElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  // keep the marked entry in view inside a long menu
  useEffect(() => {
    if (variant !== "side") return;
    navRef.current?.querySelector<HTMLElement>("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [pathname, spied, variant]);
  useEffect(() => { setMenuOpen(false); }, [pathname]);

  const all = (g: DocGroup) => [...g.links, ...(g.sub ?? []).flatMap((s) => s.links)];
  const contains = (links: DocLink[]) => links.some((l) => isActive(l.href) || l.children?.some((c) => isActive(c.href)));
  const current = groups.flatMap(all).flatMap((l) => [l, ...(l.children ?? [])]).find((l) => isActive(l.href));

  const item = (l: DocLink, depth = 0) => (
    <li key={l.href}>
      <Link href={l.href} aria-current={isActive(l.href) ? "page" : undefined} className={linkCls(isActive(l.href), depth)}
        onClick={() => { if (variant === "mobile") setMenuOpen(false); }}>
        {l.badge && <MethodPill method={l.badge} />}
        <span className={clsx("min-w-0", l.badge ? "truncate font-mono text-[12.5px]" : "")}>{l.title}</span>
      </Link>
      {l.children && <ul className="mb-1 mt-0.5 space-y-px">{l.children.map((c) => item(c, depth + 1))}</ul>}
    </li>
  );

  const tree = (
    <nav ref={navRef} aria-label={label} className="space-y-1">
      {groups.map((g) => {
        const has = contains(all(g)) || (mode === "route" && g.href === pathname);
        const open = mode === "spy" || (toggled[g.id] ?? (has || all(g).length <= 6));
        return (
          <div key={g.id} className="pb-1">
            <div className="flex items-center">
              {g.href ? (
                <Link href={g.href} aria-current={pathname === g.href ? "page" : undefined}
                  className={clsx("flex-1 rounded-md px-3 py-1.5 text-[13px] font-semibold", pathname === g.href ? "bg-brand-50 text-brand-800" : "text-ink hover:text-brand-700")}>
                  {g.title}
                </Link>
              ) : <p className="flex-1 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">{g.title}</p>}
              {mode === "route" && (
                <button type="button" aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} ${g.title}`}
                  onClick={() => setToggled((t) => ({ ...t, [g.id]: !open }))} className="rounded p-1.5 text-muted hover:bg-canvas hover:text-ink">
                  <ChevronDown size={15} className={clsx("transition-transform", !open && "-rotate-90")} aria-hidden />
                </button>
              )}
            </div>
            {open && (
              <>
                {g.links.length > 0 && <ul className="mt-0.5 space-y-px border-l border-line-soft ml-3 pl-1">{g.links.map((l) => item(l))}</ul>}
                {g.sub?.map((s) => (
                  <div key={s.title} className="ml-3 mt-1.5 border-l border-line-soft pl-1">
                    <p className="px-3 pb-0.5 pt-1 text-[11px] font-semibold uppercase tracking-wider text-muted">{s.title}</p>
                    <ul className="space-y-px">{s.links.map((l) => item(l))}</ul>
                  </div>
                ))}
              </>
            )}
          </div>
        );
      })}
    </nav>
  );

  if (variant === "side") return tree;
  return (
    <div className="rounded-lg border border-line bg-white">
      <button type="button" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm">
        <span className="min-w-0"><span className="block text-xs text-muted">{label}</span><span className="block truncate font-medium text-ink">{current?.title ?? "Browse all topics"}</span></span>
        <ChevronDown size={18} className={clsx("shrink-0 text-muted transition-transform", menuOpen && "rotate-180")} aria-hidden />
      </button>
      {menuOpen && <div className="max-h-[60vh] overflow-y-auto border-t border-line-soft p-2">{tree}</div>}
    </div>
  );
}

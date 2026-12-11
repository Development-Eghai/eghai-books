"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CircleHelp, Info, SearchX, X } from "lucide-react";
import { EmptyState, Modal, PageHeader } from "@/components/ui/layout";
import { ButtonLink } from "@/components/ui/button";
import { HELP_GROUP_ORDER, MODULE_HELP, type ModuleHelp } from "@/lib/moduleHelp";
import { ALL_ITEMS, isItemActive } from "./modules";
import { useWorkspace } from "./workspace";

const HELP_HREF = "/app/help";

function GuideBody({ h, compact = false }: { h: ModuleHelp; compact?: boolean }) {
  return (
    <div className={clsx("space-y-3 text-sm text-ink-soft", compact && "space-y-2")}>
      <p>{h.what}</p>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Why it&apos;s here</p>
        <p>{h.why}</p>
      </div>
      {!compact && h.how.length > 0 && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">How to use it</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5">{h.how.map((s) => <li key={s}>{s}</li>)}</ol>
        </div>
      )}
      {!compact && h.terms && h.terms.length > 0 && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Words used here</p>
          <dl className="mt-1 space-y-1">{h.terms.map(([t, d]) => <div key={t}><dt className="inline font-medium text-ink">{t}: </dt><dd className="inline">{d}</dd></div>)}</dl>
        </div>
      )}
    </div>
  );
}

/** Small ⓘ next to a menu item: a short explanation, with a link to the full guide. */
export function InfoButton({ moduleKey, label, onNavigate }: { moduleKey: string; label: string; onNavigate?: () => void }) {
  const h = MODULE_HELP[moduleKey];
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!pos) return;
    const close = (e: Event) => {
      if (e.type === "keydown" && (e as KeyboardEvent).key !== "Escape") return;
      if (e.type === "mousedown" && (pop.current?.contains(e.target as Node) || btn.current?.contains(e.target as Node))) return;
      setPos(null);
      if (e.type === "keydown") btn.current?.focus();
    };
    const onScroll = () => setPos(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    window.addEventListener("resize", onScroll);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close);
      window.removeEventListener("resize", onScroll); document.removeEventListener("scroll", onScroll, true);
    };
  }, [pos]);

  if (!h) return null;
  const open = () => {
    const r = btn.current!.getBoundingClientRect();
    const width = 320;
    const left = Math.min(r.right + 8, window.innerWidth - width - 8);
    const top = Math.max(8, Math.min(r.top - 8, window.innerHeight - 280));
    setPos(pos ? null : { top, left: Math.max(8, left) });
  };
  return (
    <>
      <button ref={btn} type="button" onClick={open} aria-expanded={!!pos} aria-label={`What is ${label}?`} title={`What is ${label}?`}
        className="shrink-0 rounded p-1 text-muted opacity-0 transition-opacity hover:bg-white hover:text-brand-700 focus:opacity-100 group-hover/row:opacity-100 aria-expanded:opacity-100 [@media(hover:none)]:opacity-100">
        <Info size={14} aria-hidden />
      </button>
      {pos && createPortal(
        <div ref={pop} role="dialog" aria-label={`About ${h.title}`} style={{ top: pos.top, left: pos.left }}
          className="fixed z-[60] w-80 rounded-lg border border-line bg-white p-4 shadow-[var(--shadow-pop)]">
          <div className="mb-2 flex items-start justify-between gap-2">
            <p className="font-semibold text-ink">{h.title}</p>
            <button type="button" onClick={() => setPos(null)} aria-label="Close" className="rounded p-0.5 text-muted hover:text-ink"><X size={14} aria-hidden /></button>
          </div>
          <GuideBody h={h} compact />
          <Link href={`${HELP_HREF}#${moduleKey}`} onClick={() => { setPos(null); onNavigate?.(); }}
            className="mt-3 inline-block text-sm font-medium text-brand-700 underline-offset-2 hover:underline">How to use it, step by step →</Link>
        </div>,
        document.body,
      )}
    </>
  );
}

/** Top bar "?" button: the guide for the page you are on. */
export function PageHelpButton() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const item = useMemo(() => [...ALL_ITEMS].sort((a, b) => b.href.length - a.href.length).find((i) => isItemActive(i, pathname)), [pathname]);
  const h = item ? MODULE_HELP[item.key] : undefined;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={h ? `Help: ${h.title}` : "Help"} title={h ? `Help: what is ${h.title}?` : "Help"}
        className="flex h-9 w-9 items-center justify-center rounded-md text-muted transition-colors hover:bg-canvas hover:text-ink">
        <CircleHelp size={18} aria-hidden />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} size="md" title={h ? h.title : "Help"}
        description={h ? "What this page is for and how to use it." : undefined}
        footer={<ButtonLink href={item ? `${HELP_HREF}#${item.key}` : HELP_HREF} variant="secondary" onClick={() => setOpen(false)}>Open the full Help Guide</ButtonLink>}>
        {h ? <GuideBody h={h} /> : <p className="text-sm text-ink-soft">The Help Guide explains every screen in eGhai Books.</p>}
      </Modal>
    </>
  );
}

/** /app/help: every screen, what it is for, why it exists and how to use it. Searchable; #key jumps to one. */
export function HelpGuidePage() {
  const { can } = useWorkspace();
  const [q, setQ] = useState("");
  const hrefs = useMemo(() => Object.fromEntries(ALL_ITEMS.map((i) => [i.key, i])), []);
  const query = q.trim().toLowerCase();
  const groups = HELP_GROUP_ORDER.map((g) => ({
    g,
    items: Object.entries(MODULE_HELP).filter(([, h]) => h.group === g)
      .filter(([, h]) => !query || [h.title, h.what, h.why, ...h.how, ...(h.terms ?? []).flat()].join(" ").toLowerCase().includes(query)),
  })).filter((x) => x.items.length);

  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) return;
    const el = document.getElementById(`help-${id}`);
    if (el) { el.scrollIntoView({ block: "start" }); el.classList.add("ring-2", "ring-brand-300"); setTimeout(() => el.classList.remove("ring-2", "ring-brand-300"), 2500); }
  }, []);

  return (
    <>
      <PageHeader title="Help Guide" description="Every screen in eGhai Books: what it is, why it is there and how to use it. Click ⓘ next to any menu item, or ? at the top of a page, for the short version." />
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the guide, e.g. credit note, GST, opening stock" aria-label="Search the help guide"
        className="mb-6 block h-10 w-full max-w-xl rounded-md border border-line bg-white px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200" />
      {groups.length === 0 && <EmptyState icon={<SearchX size={28} aria-hidden />} title="Nothing matches" description="Try another word, or contact us from Help & Contact." />}
      <div className="space-y-8">
        {groups.map(({ g, items }) => (
          <section key={g} aria-labelledby={`help-group-${g}`}>
            <h2 id={`help-group-${g}`} className="mb-3 text-base font-semibold text-ink">{g}</h2>
            <div className="grid gap-4 lg:grid-cols-2">
              {items.map(([key, h]) => {
                const it = hrefs[key];
                const reachable = it && (!it.permission || can(it.permission));
                return (
                  <article key={key} id={`help-${key}`} className="scroll-mt-24 rounded-[var(--radius-card)] border border-line bg-white p-5 transition-shadow">
                    <div className="mb-2 flex items-start justify-between gap-3">
                      <h3 className="font-semibold text-ink">{h.title}</h3>
                      {reachable && it.href !== HELP_HREF && <Link href={it.href} className="shrink-0 text-sm font-medium text-brand-700 underline-offset-2 hover:underline">Open →</Link>}
                    </div>
                    <GuideBody h={h} />
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

export function HelpRow({ children }: { children: ReactNode }) {
  return <div className="group/row flex items-center gap-0.5">{children}</div>;
}

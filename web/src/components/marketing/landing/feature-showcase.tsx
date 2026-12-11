"use client";

import clsx from "clsx";
import Link from "next/link";
import { ArrowRight, Check, Info } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { FEATURE_SECTIONS } from "../content/features";

/**
 * The feature areas as tabs: a list on the left, the chosen area's capabilities on the right. It moves on by itself
 * while in view, until the visitor picks a tab; hovering pauses it, and with reduced motion it never moves.
 */
export function FeatureShowcase() {
  const uid = useId();
  const [active, setActive] = useState(0);
  const [auto, setAuto] = useState(true);
  const [inView, setInView] = useState(false);
  const [hover, setHover] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const s = FEATURE_SECTIONS[active];
  const Icon = s.icon;

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Keep the chosen tab visible in the scrolling row on small screens (scrolls the row only, never the page).
  useEffect(() => {
    const el = tabs.current[active];
    const row = el?.parentElement;
    if (el && row && row.scrollWidth > row.clientWidth) row.scrollTo({ left: el.offsetLeft - 16, behavior: "smooth" });
  }, [active]);

  const pick = (i: number, focus = false) => {
    setAuto(false);
    setActive(i);
    if (focus) tabs.current[i]?.focus();
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = FEATURE_SECTIONS.length;
    const map: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
    if (e.key in map) { e.preventDefault(); pick((i + map[e.key] + n) % n, true); }
    else if (e.key === "Home") { e.preventDefault(); pick(0, true); }
    else if (e.key === "End") { e.preventDefault(); pick(n - 1, true); }
  };

  return (
    <div
      ref={root}
      className={clsx("grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-8", (!inView || hover) && "eg-paused")}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
    >
      <div role="tablist" aria-label="Feature areas" aria-orientation="vertical"
        className="relative -mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0">
        {FEATURE_SECTIONS.map((f, i) => {
          const TabIcon = f.icon;
          const on = i === active;
          return (
            <button
              key={f.id} ref={(el) => { tabs.current[i] = el; }} type="button" role="tab"
              id={`${uid}-t${i}`} aria-selected={on} aria-controls={`${uid}-panel`} tabIndex={on ? 0 : -1}
              onClick={() => pick(i)} onKeyDown={(e) => onKey(e, i)}
              className={clsx(
                "group relative flex shrink-0 snap-start items-center gap-3 overflow-hidden rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition-all duration-300",
                on ? "border-brand-200 bg-white text-ink shadow-(--shadow-pop)" : "border-transparent text-ink-soft hover:bg-white/70 hover:text-ink",
              )}
            >
              <span className={clsx("inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors duration-300",
                on ? "bg-brand-600 text-white" : "bg-brand-50 text-brand-700 group-hover:bg-brand-100")}>
                <TabIcon className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="whitespace-nowrap">{f.title}</span>
              {on && auto && (
                <span aria-hidden="true" key={active} onAnimationEnd={() => setActive((a) => (a + 1) % FEATURE_SECTIONS.length)}
                  className="eg-progress absolute inset-x-0 bottom-0 h-0.5 bg-linear-to-r from-brand-500 to-gold-400" />
              )}
            </button>
          );
        })}
      </div>

      <div id={`${uid}-panel`} role="tabpanel" aria-labelledby={`${uid}-t${active}`} tabIndex={0}
        className="relative overflow-hidden rounded-2xl border border-line bg-white shadow-(--shadow-pop) focus-visible:outline-2 lg:min-h-136">
        <div aria-hidden="true" className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-brand-100/70 blur-3xl" />
        <div aria-hidden="true" className="absolute -bottom-32 left-1/3 h-64 w-64 rounded-full bg-gold-200/40 blur-3xl" />
        <div key={s.id} className="eg-rise relative p-6 sm:p-8" style={{ animationDuration: "0.5s" }}>
          <div className="flex items-start gap-4">
            <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-brand-500 to-brand-700 text-white shadow-lg shadow-brand-600/25">
              <Icon className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <h3 className="font-display text-xl font-semibold text-ink sm:text-2xl">{s.title}</h3>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-soft sm:text-base">{s.intro}</p>
            </div>
          </div>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {s.items.map((it) => (
              <li key={it.title} className="flex gap-3 rounded-xl border border-line-soft bg-white/80 p-3.5 transition-colors hover:border-brand-200 hover:bg-brand-50/50">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                <span>
                  <span className="block text-sm font-semibold text-ink">{it.title}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-ink-soft">{it.description}</span>
                </span>
              </li>
            ))}
          </ul>
          {s.note && (
            <p className="mt-5 flex gap-2 text-xs leading-relaxed text-muted">
              <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />{s.note}
            </p>
          )}
          <Link href={`/features#${s.id}`} className="mt-6 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 underline-offset-4 hover:underline">
            {s.title} in detail <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );
}

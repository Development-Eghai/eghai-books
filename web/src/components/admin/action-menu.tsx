"use client";

import clsx from "clsx";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

export interface MenuItem {
  key: string;
  label: ReactNode;
  onSelect: () => void;
  tone?: "danger";
  disabled?: boolean;
  /** Why the item is disabled (shown as a tooltip + sr text). */
  disabledReason?: string;
  hint?: string;
}
export interface MenuGroup { label?: string; items: MenuItem[] }

/** Dropdown menu with keyboard support (Enter/Space/Arrow to open, Arrow keys to move, Esc to close, Tab closes). */
export function ActionMenu({ label, groups, align = "right" }: { label: ReactNode; groups: MenuGroup[]; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const visible = groups.filter((g) => g.items.length > 0);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    const first = wrap.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
    first?.focus();
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function onMenuKey(e: React.KeyboardEvent) {
    const items = Array.from(wrap.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === "Home") { e.preventDefault(); items[0]?.focus(); }
    else if (e.key === "End") { e.preventDefault(); items[items.length - 1]?.focus(); }
    else if (e.key === "Escape") { e.preventDefault(); setOpen(false); btn.current?.focus(); }
    else if (e.key === "Tab") setOpen(false);
  }

  return (
    <div ref={wrap} className="relative">
      <button
        ref={btn} type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (e.key === "ArrowDown" && !open) { e.preventDefault(); setOpen(true); } }}
        className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-line bg-white px-4 text-sm font-medium text-ink shadow-sm hover:bg-canvas"
      >
        {label}
        <ChevronDown className={clsx("h-4 w-4 transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && (
        <div
          id={menuId} role="menu" aria-label="Client actions" onKeyDown={onMenuKey}
          className={clsx("absolute z-40 mt-1 max-h-[70vh] w-72 overflow-y-auto rounded-lg border border-line bg-white py-1.5 shadow-[var(--shadow-pop)]", align === "right" ? "right-0" : "left-0")}
        >
          {visible.map((g, gi) => (
            <div key={gi} className={clsx(gi > 0 && "mt-1 border-t border-line-soft pt-1")}>
              {g.label && <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{g.label}</p>}
              {g.items.map((it) => (
                <button
                  key={it.key} type="button" role="menuitem" disabled={it.disabled} title={it.disabled ? it.disabledReason : undefined}
                  onClick={() => { setOpen(false); it.onSelect(); }}
                  className={clsx(
                    "flex w-full flex-col items-start px-3 py-1.5 text-left text-sm focus:bg-canvas focus:outline-none enabled:hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-45",
                    it.tone === "danger" ? "text-danger-700" : "text-ink",
                  )}
                >
                  <span>{it.label}</span>
                  {(it.hint || (it.disabled && it.disabledReason)) && <span className="text-xs font-normal text-muted">{it.disabled ? it.disabledReason : it.hint}</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

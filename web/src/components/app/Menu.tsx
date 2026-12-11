"use client";

import clsx from "clsx";
import Link from "next/link";
import {
  createContext, useCallback, useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode,
} from "react";
import { Check, ChevronDown } from "lucide-react";

const MenuCtx = createContext<{ close: () => void } | null>(null);

/**
 * Small accessible dropdown (button + menu): Esc / outside click closes, Arrow keys/Home/End move between items,
 * focus returns to the trigger. Items are <MenuItem/> children.
 */
export function Menu({
  trigger, label, align = "left", triggerClassName, children, width = "w-64", chevron = true,
}: {
  trigger: ReactNode; label: string; align?: "left" | "right"; triggerClassName?: string; children: ReactNode;
  width?: string; chevron?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    // focus the checked item, else the first one
    const items = panel.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])');
    const checked = panel.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    (checked ?? items?.[0])?.focus();
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { e.stopPropagation(); close(); return; }
    if (e.key === "Tab") { setOpen(false); return; }
    const items = Array.from(panel.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? []);
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (e.key === "ArrowDown") next = (i + 1) % items.length;
    else if (e.key === "ArrowUp") next = (i - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    if (next >= 0) { e.preventDefault(); items[next].focus(); }
  };

  return (
    <div ref={root} className="relative" onKeyDown={onKeyDown}>
      <button
        ref={button} type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={label}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (e.key === "ArrowDown" && !open) { e.preventDefault(); setOpen(true); } }}
        className={clsx("inline-flex items-center gap-1.5 rounded-md text-sm transition-colors hover:bg-canvas", triggerClassName)}
      >
        {trigger}
        {chevron && <ChevronDown size={14} className="shrink-0 text-muted" aria-hidden />}
      </button>
      {open && (
        <div
          ref={panel} id={id} role="menu" aria-label={label}
          className={clsx(
            "absolute top-full z-50 mt-1 max-h-[70vh] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-lg border border-line bg-white py-1 shadow-[var(--shadow-pop)]",
            align === "right" ? "right-0" : "left-0", width,
          )}
        >
          <MenuCtx.Provider value={{ close: () => close(true) }}>{children}</MenuCtx.Provider>
        </div>
      )}
    </div>
  );
}

const itemClass =
  "flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-ink focus:bg-brand-50 focus:outline-none hover:bg-canvas aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

export function MenuHeading({ children }: { children: ReactNode }) {
  return <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted" role="presentation">{children}</p>;
}

export function MenuSeparator() {
  return <div className="my-1 border-t border-line-soft" role="separator" />;
}

export function MenuItem({
  children, onSelect, href, checked, disabled, danger,
}: {
  children: ReactNode; onSelect?: () => void; href?: string; checked?: boolean; disabled?: boolean; danger?: boolean;
}) {
  const ctx = useContext(MenuCtx);
  const role = checked === undefined ? "menuitem" : "menuitemradio";
  const cls = clsx(itemClass, danger && "text-danger-700");
  const mark = checked !== undefined && (
    <span className="flex h-4 w-4 shrink-0 items-center justify-center">{checked && <Check size={14} className="text-brand-700" aria-hidden />}</span>
  );
  if (href && !disabled) {
    return (
      <Link href={href} role={role} aria-checked={checked} tabIndex={-1} className={cls} onClick={() => ctx?.close()}>
        {mark}{children}
      </Link>
    );
  }
  return (
    <button
      type="button" role={role} aria-checked={checked} aria-disabled={disabled || undefined} tabIndex={-1} className={cls}
      onClick={() => { if (disabled) return; ctx?.close(); onSelect?.(); }}
    >
      {mark}{children}
    </button>
  );
}

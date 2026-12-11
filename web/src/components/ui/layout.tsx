"use client";

import clsx from "clsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Spinner } from "./button";

// ------------------------------------------------------------------ Card
export function Card({ className, children, padded = true }: { className?: string; children: ReactNode; padded?: boolean }) {
  return <div className={clsx("rounded-[var(--radius-card)] border border-line bg-white shadow-[var(--shadow-card)]", padded && "p-5", className)}>{children}</div>;
}

export function CardHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-ink sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ Badge / Alert / Stat
type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "brand";
const tones: Record<Tone, string> = {
  neutral: "bg-canvas text-ink-soft ring-line",
  success: "bg-brand-50 text-brand-800 ring-brand-200",
  brand: "bg-brand-600 text-white ring-brand-600",
  warning: "bg-warn-50 text-warn-600 ring-[#f2dcae]",
  danger: "bg-danger-50 text-danger-700 ring-[#f1c9c5]",
  info: "bg-info-50 text-info-600 ring-[#c9ddef]",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={clsx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", tones[tone], className)}>{children}</span>;
}

export function Alert({
  tone = "info", title, children, actions, className,
}: { tone?: Exclude<Tone, "neutral" | "brand">; title?: ReactNode; children?: ReactNode; actions?: ReactNode; className?: string }) {
  const palette = {
    info: "border-[#c9ddef] bg-info-50 text-info-600", success: "border-brand-200 bg-brand-50 text-brand-800",
    warning: "border-[#f2dcae] bg-warn-50 text-[#7a5212]", danger: "border-[#f1c9c5] bg-danger-50 text-danger-700",
  }[tone];
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={clsx("flex flex-wrap items-start justify-between gap-3 rounded-md border px-4 py-3 text-sm", palette, className)}>
      <div>
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={clsx(title && "mt-0.5", "text-ink-soft")}>{children}</div>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone }) {
  return (
    <Card className="!p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className={clsx("num mt-1 text-2xl font-semibold", tone === "danger" ? "text-danger-700" : tone === "warning" ? "text-warn-600" : "text-ink")}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </Card>
  );
}

export function EmptyState({ title, description, action, icon }: { title: string; description?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[var(--radius-card)] border border-dashed border-line bg-canvas/50 px-6 py-12 text-center">
      {icon && <div className="mb-3 text-brand-600">{icon}</div>}
      <p className="text-base font-semibold text-ink">{title}</p>
      {description && <p className="mt-1 max-w-md text-sm text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("animate-pulse rounded bg-line-soft", className)} />;
}

export function PageSpinner({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted" role="status">
      <Spinner className="h-5 w-5 text-brand-600" /> {label}
    </div>
  );
}

// ------------------------------------------------------------------ Tabs
export function Tabs<T extends string>({
  tabs, value, onChange, className,
}: { tabs: { key: T; label: ReactNode; count?: number }[]; value: T; onChange: (k: T) => void; className?: string }) {
  return (
    <div role="tablist" className={clsx("flex gap-1 overflow-x-auto border-b border-line", className)}>
      {tabs.map((t) => (
        <button
          key={t.key} role="tab" aria-selected={value === t.key} type="button" onClick={() => onChange(t.key)}
          className={clsx(
            "-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
            value === t.key ? "border-brand-600 text-brand-700" : "border-transparent text-muted hover:text-ink",
          )}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 rounded-full bg-canvas px-1.5 py-0.5 text-xs text-ink-soft">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Modal (native <dialog>: focus trap + Esc built in)
export function Modal({
  open, onClose, title, description, children, footer, size = "md",
}: {
  open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  const width = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" }[size];
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className={clsx("m-auto w-[calc(100%-2rem)] rounded-xl bg-white p-0 shadow-[var(--shadow-pop)]", width)}
    >
      {open && (
        <div className="flex max-h-[85vh] flex-col">
          <div className="border-b border-line-soft px-5 py-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold">{title}</h2>
                {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
              </div>
              <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-muted hover:bg-canvas hover:text-ink">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
          </div>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-line-soft bg-canvas/60 px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

/** Confirmation before irreversible operations. */
export function ConfirmDialog({
  open, title, message, confirmLabel = "Confirm", tone = "primary", loading, onConfirm, onCancel,
}: {
  open: boolean; title: string; message: ReactNode; confirmLabel?: string; tone?: "primary" | "danger"; loading?: boolean;
  onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <Modal
      open={open} onClose={onCancel} title={title} size="sm"
      footer={<><Button variant="secondary" onClick={onCancel}>Cancel</Button><Button variant={tone === "danger" ? "danger" : "primary"} loading={loading} onClick={onConfirm}>{confirmLabel}</Button></>}
    >
      <div className="text-sm text-ink-soft">{message}</div>
    </Modal>
  );
}

// ------------------------------------------------------------------ Table
export function TableWrap({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("relative overflow-x-auto rounded-[var(--radius-card)] border border-line bg-white", className)}>{children}</div>;
}
export function Table({ children }: { children: ReactNode }) {
  return <table className="w-full min-w-[640px] border-collapse text-left text-sm">{children}</table>;
}
export function Th({ children, className, align }: { children?: ReactNode; className?: string; align?: "right" }) {
  return <th scope="col" className={clsx("whitespace-nowrap border-b border-line bg-canvas px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted", align === "right" && "text-right", className)}>{children}</th>;
}
export function Td({ children, className, align, num }: { children?: ReactNode; className?: string; align?: "right"; num?: boolean }) {
  return <td className={clsx("border-b border-line-soft px-3 py-2.5 align-middle text-ink", align === "right" && "text-right", num && "num", className)}>{children}</td>;
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-1 py-3 text-sm text-muted">
      <span className="num">{from}–{to} of {total}</span>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <span className="num">Page {page} / {pages}</span>
        <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </div>
  );
}

/** Key/value rows for profile screens. */
export function DefList({ items }: { items: { label: ReactNode; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map((it, i) => (
        <div key={i}>
          <dt className="text-xs font-medium uppercase tracking-wide text-muted">{it.label}</dt>
          <dd className="mt-0.5 text-sm text-ink">{it.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Small hook: debounce a value (search boxes). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

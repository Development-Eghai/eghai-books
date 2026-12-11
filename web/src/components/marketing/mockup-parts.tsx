import clsx from "clsx";
import { Check } from "lucide-react";
import type { ReactNode } from "react";

/** Tiny presentational primitives for the illustrations. Placeholder bars stand in for text and numbers. */

export function Bar({ w = "60%", tone = "line", h = "h-2" }: { w?: string; tone?: "line" | "ink" | "brand"; h?: string }) {
  return (
    <span
      className={clsx("block rounded-full", h, tone === "line" && "bg-line", tone === "ink" && "bg-ink-soft/40", tone === "brand" && "bg-brand-300")}
      style={{ width: w }}
    />
  );
}

/** A labelled input look-alike. `value` is shown as muted placeholder text, never as real data. */
export function MField({ label, value, bar, wide }: { label: string; value?: string; bar?: string; wide?: boolean }) {
  return (
    <div className={clsx(wide && "col-span-2")}>
      <p className="mb-1 text-[11px] font-medium text-ink-soft">{label}</p>
      <div className="flex h-7 items-center rounded border border-line bg-white px-2">
        {value ? <span className="truncate text-[11px] text-muted">{value}</span> : <Bar w={bar ?? "50%"} />}
      </div>
    </div>
  );
}

export function MButton({ children, primary }: { children: ReactNode; primary?: boolean }) {
  return (
    <span className={clsx("inline-flex h-7 items-center rounded px-3 text-[11px] font-medium", primary ? "bg-brand-600 text-white" : "border border-line bg-white text-ink-soft")}>
      {children}
    </span>
  );
}

export function MTag({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "brand" | "warn" }) {
  return (
    <span
      className={clsx(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-medium",
        tone === "neutral" && "bg-canvas text-muted",
        tone === "brand" && "bg-brand-50 text-brand-800",
        tone === "warn" && "bg-warn-50 text-[#7a5212]",
      )}
    >
      {children}
    </span>
  );
}

export function MCheck({ done, children }: { done?: boolean; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2 py-1">
      <span
        className={clsx(
          "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
          done ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white",
        )}
      >
        {done && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
      </span>
      <span className={clsx("text-[11px]", done ? "text-ink" : "text-muted")}>{children}</span>
    </li>
  );
}

export function MPanel({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <div className={clsx("rounded-md border border-line-soft bg-white p-3", className)}>
      {title && <p className="mb-2 text-[11px] font-semibold text-ink">{title}</p>}
      {children}
    </div>
  );
}

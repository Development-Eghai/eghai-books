import clsx from "clsx";
import type { ReactNode } from "react";

export const MOCKUP_CAPTION = "Illustrative interface preview — not real data";

/**
 * A browser-style frame around a hand-built React/Tailwind illustration. The illustration is exposed to assistive
 * technology as a single image with `label`; its contents are placeholders, never real figures or company names.
 */
export function MockupFrame({
  title, label, caption = MOCKUP_CAPTION, extraCaption, children, className,
}: {
  title: string; label: string; caption?: string; extraCaption?: string; children: ReactNode; className?: string;
}) {
  return (
    <figure className={clsx("w-full", className)}>
      <div className="overflow-hidden rounded-xl border border-line bg-white shadow-[var(--shadow-pop)]">
        <div className="flex items-center gap-2 border-b border-line-soft bg-canvas px-3 py-2" aria-hidden="true">
          <span className="flex gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-line" />
            <span className="h-2.5 w-2.5 rounded-full bg-line" />
            <span className="h-2.5 w-2.5 rounded-full bg-line" />
          </span>
          <span className="mx-auto max-w-[70%] truncate rounded bg-white px-3 py-0.5 text-[11px] text-muted">{title}</span>
          <span className="w-9" />
        </div>
        <div role="img" aria-label={label} className="pointer-events-none select-none">
          {children}
        </div>
      </div>
      <figcaption className="mt-2 text-center text-xs text-muted">
        {caption}
        {extraCaption && <span className="block">{extraCaption}</span>}
      </figcaption>
    </figure>
  );
}

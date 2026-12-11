import clsx from "clsx";
import type { ReactNode } from "react";

/** Centred card used by every auth page (sign in, reset password, …). The register wizard uses its own wider shell. */
export function AuthCard({
  title, description, children, footer, className,
}: { title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; className?: string }) {
  return (
    <div className={clsx("w-full max-w-md", className)}>
      <div className="rounded-[var(--radius-card)] border border-line bg-white px-6 py-7 shadow-[var(--shadow-card)] sm:px-8">
        <h1 className="text-xl font-semibold text-ink sm:text-2xl">{title}</h1>
        {description && <p className="mt-1.5 text-sm text-muted">{description}</p>}
        <div className="mt-6">{children}</div>
      </div>
      {footer && <div className="mt-4 text-center text-sm text-muted">{footer}</div>}
    </div>
  );
}

import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";

export function Container({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={clsx("mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8", className)}>{children}</div>;
}

type Tone = "white" | "canvas" | "brand";
const tones: Record<Tone, string> = { white: "bg-white", canvas: "bg-canvas", brand: "bg-brand-50" };

export function Section({
  id, tone = "white", className, children, labelledBy,
}: { id?: string; tone?: Tone; className?: string; children: ReactNode; labelledBy?: string }) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={clsx("scroll-mt-20 py-14 sm:py-20", tones[tone], className)}>
      <Container>{children}</Container>
    </section>
  );
}

export function SectionHeading({
  id, eyebrow, title, description, align = "left", as: Tag = "h2", className,
}: {
  id?: string; eyebrow?: string; title: ReactNode; description?: ReactNode; align?: "left" | "center";
  as?: "h1" | "h2" | "h3"; className?: string;
}) {
  const size = Tag === "h1" ? "text-3xl sm:text-4xl" : Tag === "h2" ? "text-2xl sm:text-3xl" : "text-xl";
  return (
    <div className={clsx("max-w-3xl", align === "center" && "mx-auto text-center", className)}>
      {eyebrow && <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-brand-700">{eyebrow}</p>}
      <Tag id={id} className={clsx("font-semibold leading-tight text-ink", size)}>{title}</Tag>
      {description && <p className="mt-3 text-base leading-relaxed text-ink-soft sm:text-lg">{description}</p>}
    </div>
  );
}

/** Top-of-page hero used by every inner page. Renders the page's single <h1>. */
export function PageHero({
  eyebrow, title, description, actions, breadcrumb, children,
}: {
  eyebrow?: string; title: ReactNode; description?: ReactNode; actions?: ReactNode;
  breadcrumb?: { href: string; label: string }[]; children?: ReactNode;
}) {
  return (
    <section className="border-b border-line bg-brand-50/70 py-12 sm:py-16">
      <Container>
        {breadcrumb && (
          <nav aria-label="Breadcrumb" className="mb-4">
            <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
              {breadcrumb.map((b, i) => (
                <li key={b.href} className="flex items-center gap-1.5">
                  {i > 0 && <span aria-hidden="true">/</span>}
                  <Link href={b.href} className="underline-offset-4 hover:text-brand-700 hover:underline">{b.label}</Link>
                </li>
              ))}
              <li aria-current="page" className="flex items-center gap-1.5 text-ink-soft"><span aria-hidden="true">/</span>{title}</li>
            </ol>
          </nav>
        )}
        <div className="max-w-3xl">
          {eyebrow && <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-brand-700">{eyebrow}</p>}
          <h1 className="text-3xl font-semibold leading-tight text-ink sm:text-4xl">{title}</h1>
          {description && <p className="mt-4 text-base leading-relaxed text-ink-soft sm:text-lg">{description}</p>}
          {actions && <div className="mt-6 flex flex-wrap items-center gap-3">{actions}</div>}
        </div>
        {children}
      </Container>
    </section>
  );
}

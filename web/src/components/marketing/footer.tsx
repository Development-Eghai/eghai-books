import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { Container } from "./section";
import { FOOTER_GROUPS } from "./nav";

export function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="border-t border-line bg-canvas">
      <Container className="py-12">
        <div className="grid gap-10 lg:grid-cols-[1.3fr_repeat(4,1fr)]">
          <div>
            <Logo height={58} />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-ink-soft">
              Complete Business Accounting. One Simple Platform. Cloud accounting, GST and billing for Indian businesses.
            </p>
          </div>
          {FOOTER_GROUPS.map((g) => (
            <nav key={g.title} aria-label={g.title}>
              <h2 className="text-sm font-semibold text-ink">{g.title}</h2>
              <ul className="mt-3 space-y-2">
                {g.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="text-sm text-ink-soft underline-offset-4 hover:text-brand-700 hover:underline">{l.label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-10 border-t border-line pt-6 text-sm text-muted">
          <p>© {year} eGhai | ஈகை. All rights reserved.</p>
        </div>
      </Container>
    </footer>
  );
}

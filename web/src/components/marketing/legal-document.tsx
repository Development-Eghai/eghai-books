import Link from "next/link";
import { LEGAL_EFFECTIVE } from "./content/legal-entity";
import { Container, PageHero } from "./section";

export interface LegalSection {
  id: string;
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  /** Paragraphs shown after the bullet list. */
  after?: string[];
}

const RELATED = [
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms of Service" },
  { href: "/refund-policy", label: "Refund & Cancellation" },
  { href: "/data-protection", label: "Data Protection" },
];

/**
 * Shared layout for the four legal pages: effective date and version, table of contents and numbered sections.
 */
export function LegalDocument({
  title, intro, sections, current,
}: { title: string; intro: string; sections: LegalSection[]; current: string }) {
  return (
    <>
      <PageHero eyebrow="Legal" title={title} description={intro} />
      <Container className="py-10 sm:py-14">
        <p className="num text-sm text-muted">
          Effective from <time dateTime={LEGAL_EFFECTIVE.iso}>{LEGAL_EFFECTIVE.label}</time> · Version {LEGAL_EFFECTIVE.version}
        </p>

        <div className="mt-8 grid gap-10 lg:grid-cols-[16rem_1fr]">
          <nav aria-label="On this page" className="lg:sticky lg:top-24 lg:self-start">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">On this page</p>
            <ol className="mt-3 space-y-1.5 text-sm">
              {sections.map((s, i) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="text-ink-soft underline-offset-4 hover:text-brand-700 hover:underline">{i + 1}. {s.heading}</a>
                </li>
              ))}
            </ol>
            <p className="mt-6 text-xs font-semibold uppercase tracking-wide text-muted">Other legal pages</p>
            <ul className="mt-3 space-y-1.5 text-sm">
              {RELATED.filter((r) => r.href !== current).map((r) => (
                <li key={r.href}><Link href={r.href} className="text-ink-soft underline-offset-4 hover:text-brand-700 hover:underline">{r.label}</Link></li>
              ))}
            </ul>
          </nav>

          <article className="max-w-3xl">
            {sections.map((s, i) => (
              <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`} className="scroll-mt-24 border-b border-line-soft pb-8 pt-8 first:pt-0 last:border-b-0">
                <h2 id={`${s.id}-h`} className="text-xl font-semibold text-ink">{i + 1}. {s.heading}</h2>
                <div className="mt-3 space-y-3 text-base leading-relaxed text-ink-soft">
                  {s.paragraphs?.map((p, k) => <p key={k}>{p}</p>)}
                  {s.bullets && (
                    <ul className="list-disc space-y-1.5 pl-5">
                      {s.bullets.map((b, k) => <li key={k}>{b}</li>)}
                    </ul>
                  )}
                  {s.after?.map((p, k) => <p key={`a${k}`}>{p}</p>)}
                </div>
              </section>
            ))}
          </article>
        </div>
      </Container>
    </>
  );
}

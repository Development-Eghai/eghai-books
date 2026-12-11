import Link from "next/link";
import { Alert, Card } from "@/components/ui/layout";
import { CtaBand } from "@/components/marketing/cta-band";
import { FEATURE_SECTIONS } from "@/components/marketing/content/features";
import { MockupFrame } from "@/components/marketing/mockup-frame";
import { GstSummaryMockup, InvoiceMockup, ReportMockup } from "@/components/marketing/mockups-steps";
import { Container, PageHero, Section } from "@/components/marketing/section";
import { pageMetadata } from "@/components/marketing/seo";

export const metadata = pageMetadata({
  title: "Features",
  description:
    "Accounting, GST billing, purchase, reports, team access and data export in eGhai Books: cloud accounting, bookkeeping and GST-billing software for Indian businesses.",
  path: "/features",
});

/** Illustrations shown beside the section they belong to. Every one is labelled as an illustration by MockupFrame. */
const ILLUSTRATIONS: Record<string, { title: string; label: string; mockup: React.ReactNode }> = {
  sales: {
    title: "Sales invoice",
    label: "Illustration of the sales invoice screen with customer fields, a table of item lines and save draft and save and post buttons. Values are placeholders.",
    mockup: <InvoiceMockup />,
  },
  gst: {
    title: "GST summary",
    label: "Illustration of a GST summary showing output tax, input tax and the net for each tax head. Values are placeholders.",
    mockup: <GstSummaryMockup />,
  },
  reports: {
    title: "Trial balance",
    label: "Illustration of a trial balance report with opening, debit, credit and closing columns. Values are placeholders.",
    mockup: <ReportMockup />,
  },
};

export default function FeaturesPage() {
  return (
    <>
      <PageHero
        eyebrow="Features"
        title="What eGhai Books does"
        description="Cloud accounting, bookkeeping and GST billing for Indian businesses. Every capability below is in the product today."
      />

      <Container className="pt-8">
        <nav aria-label="Feature areas">
          <ul className="flex flex-wrap gap-2">
            {FEATURE_SECTIONS.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="inline-block rounded-full border border-line bg-white px-3 py-1.5 text-sm font-medium text-ink-soft hover:border-brand-300 hover:text-brand-700">
                  {s.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </Container>

      {FEATURE_SECTIONS.map((s, idx) => {
        const Icon = s.icon;
        const art = ILLUSTRATIONS[s.id];
        return (
          <Section key={s.id} id={s.id} tone={idx % 2 === 0 ? "white" : "canvas"} labelledBy={`${s.id}-heading`} className="py-10 sm:py-14">
            <div className="grid gap-8 lg:grid-cols-[1fr_2fr]">
              <div>
                <span className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-md bg-brand-50 text-brand-700">
                  <Icon className="h-6 w-6" aria-hidden="true" />
                </span>
                <h2 id={`${s.id}-heading`} className="text-2xl font-semibold text-ink">{s.title}</h2>
                <p className="mt-3 text-sm leading-relaxed text-ink-soft sm:text-base">{s.intro}</p>
                {art && (
                  <div className="mt-6 max-w-sm">
                    <MockupFrame title={art.title} label={art.label}>{art.mockup}</MockupFrame>
                  </div>
                )}
              </div>
              <div>
                <ul className="grid gap-4 sm:grid-cols-2">
                  {s.items.map((it) => (
                    <li key={it.title}>
                      <Card className="h-full">
                        <h3 className="text-base font-semibold text-ink">{it.title}</h3>
                        <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{it.description}</p>
                      </Card>
                    </li>
                  ))}
                </ul>
                {s.note && <Alert tone="info" className="mt-4">{s.note}</Alert>}
              </div>
            </div>
          </Section>
        );
      })}

      <Section tone="brand" className="py-10 sm:py-12">
        <p className="max-w-3xl text-sm leading-relaxed text-ink-soft sm:text-base">
          See the <Link href="/pricing" className="font-medium text-brand-700 underline underline-offset-4">pricing page</Link> for plans and limits, or the <Link href="/faq" className="font-medium text-brand-700 underline underline-offset-4">FAQ</Link> for plain answers about what eGhai Books does and does not do, GST and security.
        </p>
      </Section>

      <CtaBand secondary={{ href: "/demo", label: "See the product tour" }} />
    </>
  );
}

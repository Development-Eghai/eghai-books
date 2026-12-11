import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Alert, Card } from "@/components/ui/layout";
import { CtaBand } from "@/components/marketing/cta-band";
import { INDUSTRIES, getIndustry } from "@/components/marketing/content/industries";
import { PageHero, Section, SectionHeading } from "@/components/marketing/section";
import { pageMetadata } from "@/components/marketing/seo";

export const dynamicParams = false;

export function generateStaticParams() {
  return INDUSTRIES.map((i) => ({ slug: i.slug }));
}

export async function generateMetadata(props: PageProps<"/industries/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  const industry = getIndustry(slug);
  if (!industry) return { title: "Industry not found", robots: { index: false } };
  return pageMetadata({
    title: `eGhai Books for ${industry.name}`,
    description: `${industry.summary} See the typical challenges and how eGhai Books helps.`,
    path: `/industries/${industry.slug}`,
  });
}

export default async function IndustryPage(props: PageProps<"/industries/[slug]">) {
  const { slug } = await props.params;
  const industry = getIndustry(slug);
  if (!industry) notFound();

  const others = INDUSTRIES.filter((i) => i.slug !== industry.slug);

  return (
    <>
      <PageHero
        eyebrow="Industries"
        breadcrumb={[{ href: "/", label: "Home" }, { href: "/industries", label: "Industries" }]}
        title={industry.name}
        description={industry.tagline}
        actions={
          <>
            <ButtonLink href="/register" size="lg">Start Free Trial</ButtonLink>
            <ButtonLink href="/pricing" size="lg" variant="secondary">See pricing</ButtonLink>
          </>
        }
      />

      <Section labelledBy="who-heading">
        <SectionHeading id="who-heading" title="Who it is for" />
        {industry.whoFor.map((p) => <p key={p} className="mt-4 max-w-3xl text-base leading-relaxed text-ink-soft sm:text-lg">{p}</p>)}
      </Section>

      <Section tone="canvas" labelledBy="pain-heading">
        <SectionHeading id="pain-heading" title="Typical challenges" description="The problems we hear about most from businesses like yours." />
        <ul className="mt-8 grid gap-5 sm:grid-cols-2">
          {industry.painPoints.map((p) => (
            <li key={p.title}>
              <Card className="flex h-full gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warn-600" aria-hidden="true" />
                <div>
                  <h3 className="text-base font-semibold text-ink">{p.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink-soft">{p.text}</p>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      </Section>

      <Section labelledBy="help-heading">
        <SectionHeading id="help-heading" title="How eGhai Books helps" description="What you can do in eGhai Books today." />
        <ul className="mt-8 grid gap-5 sm:grid-cols-2">
          {industry.help.map((h) => (
            <li key={h.title}>
              <Card className="flex h-full flex-col">
                <h3 className="text-base font-semibold text-ink">{h.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{h.text}</p>
              </Card>
            </li>
          ))}
        </ul>
        <Alert tone="info" title="What eGhai Books does not do" className="mt-6 max-w-3xl">
          {industry.limit} See the <Link href="/features" className="font-medium underline underline-offset-4">features page</Link> for everything it does.
        </Alert>
      </Section>

      <Section tone="canvas" labelledBy="others-heading" className="py-10 sm:py-12">
        <h2 id="others-heading" className="text-lg font-semibold text-ink">Other industries</h2>
        <ul className="mt-4 flex flex-wrap gap-2">
          {others.map((o) => (
            <li key={o.slug}>
              <Link href={`/industries/${o.slug}`} className="inline-flex items-center gap-1 rounded-full border border-line bg-white px-3 py-1.5 text-sm font-medium text-ink-soft hover:border-brand-300 hover:text-brand-700">
                {o.name} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <CtaBand secondary={{ href: "/contact", label: "Talk to us" }} />
    </>
  );
}

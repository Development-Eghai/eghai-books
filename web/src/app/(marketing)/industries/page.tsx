import { CtaBand } from "@/components/marketing/cta-band";
import { INDUSTRIES } from "@/components/marketing/content/industries";
import { IndustryCard } from "@/components/marketing/industry-card";
import { PageHero, Section } from "@/components/marketing/section";
import { pageMetadata } from "@/components/marketing/seo";

export const metadata = pageMetadata({
  title: "Industries",
  description:
    "How eGhai Books fits retail, wholesale, distribution, electronics, CCTV and security, manufacturing and service businesses in India.",
  path: "/industries",
});

export default function IndustriesPage() {
  return (
    <>
      <PageHero
        eyebrow="Industries"
        title="Accounting that fits the way you trade"
        description="Different businesses need different things from their software. Pick yours to see the common problems, how eGhai Books helps, and what it does not do."
      />
      <Section>
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {INDUSTRIES.map((i) => (
            <li key={i.slug}><IndustryCard industry={i} /></li>
          ))}
        </ul>
      </Section>
      <CtaBand />
    </>
  );
}

import Link from "next/link";
import { CtaBand } from "@/components/marketing/cta-band";
import { FAQ_ITEMS } from "@/components/marketing/content/faq";
import { Faq } from "@/components/marketing/faq";
import { JsonLd } from "@/components/marketing/json-ld";
import { Container, PageHero } from "@/components/marketing/section";
import { pageMetadata } from "@/components/marketing/seo";

export const metadata = pageMetadata({
  title: "Frequently asked questions",
  description:
    "Plain answers about eGhai Books: what it does and does not do, GST support, multi-user access, your data and security, the free trial and pricing.",
  path: "/faq",
});

// Every answer in this structured data is rendered on the page (see <Faq items={FAQ_ITEMS} />).
const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ_ITEMS.map((f) => ({
    "@type": "Question",
    name: f.q,
    acceptedAnswer: { "@type": "Answer", text: f.a.join(" ") },
  })),
};

export default function FaqPage() {
  return (
    <>
      <JsonLd data={faqJsonLd} />
      <PageHero
        eyebrow="FAQ"
        title="Frequently asked questions"
        description="Straight answers, including what eGhai Books does not do."
      />
      <Container className="py-10 sm:py-14">
        <div className="max-w-3xl">
          <Faq items={FAQ_ITEMS} headingLevel="h2" />
          <p className="mt-6 text-sm text-ink-soft">
            Did not find your answer? Browse the <Link href="/help" className="font-medium text-brand-700 underline underline-offset-4">help centre</Link> or <Link href="/contact" className="font-medium text-brand-700 underline underline-offset-4">contact us</Link>.
          </p>
        </div>
      </Container>
      <CtaBand />
    </>
  );
}

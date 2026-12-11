import Link from "next/link";
import { Faq } from "@/components/marketing/faq";
import { faqById } from "@/components/marketing/content/faq";
import { CtaBand } from "@/components/marketing/cta-band";
import { PricingExplorer } from "@/components/marketing/pricing-explorer";
import { Container, PageHero } from "@/components/marketing/section";
import { pageMetadata } from "@/components/marketing/seo";

export const metadata = pageMetadata({
  title: "Pricing",
  description:
    "eGhai Books plans, limits and features, loaded live from our system. Start with a free trial. Paid plans are arranged with the eGhai team; no payment is taken on this website.",
  path: "/pricing",
});

export default function PricingPage() {
  return (
    <>
      <PageHero
        eyebrow="Pricing"
        title="Plans for every size of business"
        description="Compare users, storage and features. Everything on this page is loaded live from our system. Trials are free. Contact us to subscribe to a paid plan; no payment is taken on this website."
      />
      <Container className="py-10 sm:py-14">
        <PricingExplorer />

        <section aria-labelledby="pricing-faq" className="mt-16">
          <h2 id="pricing-faq" className="text-2xl font-semibold text-ink">Pricing questions</h2>
          <div className="mt-6 max-w-3xl">
            <Faq items={faqById(["free-trial", "pricing-billing", "multi-user"])} />
            <p className="mt-4 text-sm text-ink-soft">
              Something else? <Link href="/contact?topic=pricing" className="font-medium text-brand-700 underline underline-offset-4">Ask us about pricing</Link>.
            </p>
          </div>
        </section>
      </Container>
      <CtaBand />
    </>
  );
}

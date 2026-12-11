import { LegalDocument } from "@/components/marketing/legal-document";
import { REFUND_INTRO, REFUND_SECTIONS } from "@/components/marketing/content/legal-refund";
import { pageMetadata } from "@/components/marketing/seo";

export const metadata = pageMetadata({
  title: "Refund and Cancellation Policy",
  description:
    "How the free trial, payments, cancellation and refunds work for eGhai Books. No payment is taken on this website and nothing is charged automatically.",
  path: "/refund-policy",
});

export default function Page() {
  return <LegalDocument title="Refund & Cancellation Policy" intro={REFUND_INTRO} sections={REFUND_SECTIONS} current="/refund-policy" />;
}

import { LegalDocument } from "@/components/marketing/legal-document";
import { PRIVACY_INTRO, PRIVACY_SECTIONS } from "@/components/marketing/content/legal-privacy";
import { pageMetadata } from "@/components/marketing/seo";

export const metadata = pageMetadata({
  title: "Privacy Policy",
  description:
    "How eGhai Books collects, uses, shares, stores and protects personal data, how long it is kept, and your rights under India's DPDP Act 2023.",
  path: "/privacy",
});

export default function Page() {
  return <LegalDocument title="Privacy Policy" intro={PRIVACY_INTRO} sections={PRIVACY_SECTIONS} current="/privacy" />;
}

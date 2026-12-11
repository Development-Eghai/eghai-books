import { LegalDocument } from "@/components/marketing/legal-document";
import { DATA_PROTECTION_INTRO, DATA_PROTECTION_SECTIONS } from "@/components/marketing/content/legal-data-protection";
import { pageMetadata } from "@/components/marketing/seo";

export const metadata = pageMetadata({
  title: "Data Protection",
  description:
    "How eGhai Books protects business data: who controls which data, separation of each business's data, access control, audit trail, security measures and our commitments as a data processor.",
  path: "/data-protection",
});

export default function Page() {
  return <LegalDocument title="Data Protection" intro={DATA_PROTECTION_INTRO} sections={DATA_PROTECTION_SECTIONS} current="/data-protection" />;
}

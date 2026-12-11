import { LegalDocument } from "@/components/marketing/legal-document";
import { TERMS_INTRO, TERMS_SECTIONS } from "@/components/marketing/content/legal-terms";
import { pageMetadata } from "@/components/marketing/seo";

export const metadata = pageMetadata({
  title: "Terms of Service",
  description:
    "The terms for using eGhai Books: accounts, free trial, plans and fees, your data and responsibilities, acceptable use, liability and governing law.",
  path: "/terms",
});

export default function Page() {
  return <LegalDocument title="Terms of Service" intro={TERMS_INTRO} sections={TERMS_SECTIONS} current="/terms" />;
}

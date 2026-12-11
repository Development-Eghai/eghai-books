import type { Metadata } from "next";
import { Suspense } from "react";
import { NewQuotationPage } from "@/components/books/quotations/QuotationPages";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = { title: "New Quotation" };

// NewQuotationPage reads ?party=<id> to pre-select the customer, so it needs a Suspense boundary.
export default function Page() {
  return <Suspense fallback={<PageSpinner />}><NewQuotationPage /></Suspense>;
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { QuotationList } from "@/components/books/quotations/QuotationList";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Quotations" };

// QuotationList reads ?party_id= / ?stage= deep links, so it needs a Suspense boundary.
export default function Page() {
  return <Suspense fallback={<PageSpinner />}><QuotationList /></Suspense>;
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { NewSettlementPage } from "@/components/books/documents/SettlementPages";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Record Receipt" };

// NewSettlementPage reads ?party= and ?invoice= (from a document's "record" button), so it needs a Suspense boundary.
export default function Page() {
  return <Suspense fallback={<PageSpinner />}><NewSettlementPage kind="receipt" /></Suspense>;
}

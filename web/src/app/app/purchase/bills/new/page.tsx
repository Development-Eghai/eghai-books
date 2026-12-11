import type { Metadata } from "next";
import { Suspense } from "react";
import { NewDocumentPage } from "@/components/books/documents/DocumentFormPages";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = { title: "New Purchase Bill" };

// NewDocumentPage reads ?party=<id> to pre-select the party, so it needs a Suspense boundary.
export default function Page() {
  return <Suspense fallback={<PageSpinner />}><NewDocumentPage direction="purchase" /></Suspense>;
}

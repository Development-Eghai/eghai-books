import type { Metadata } from "next";
import { Suspense } from "react";
import { DocumentList } from "@/components/books/documents/DocumentList";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Sales Invoices" };

// DocumentList reads ?party_id= / ?status= deep links, so it needs a Suspense boundary.
export default function Page() {
  return <Suspense fallback={<PageSpinner />}><DocumentList direction="sale" /></Suspense>;
}

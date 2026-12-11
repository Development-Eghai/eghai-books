import type { Metadata } from "next";
import { Suspense } from "react";
import { SettlementList } from "@/components/books/documents/SettlementList";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Supplier Payments" };

// SettlementList reads ?party_id= deep links, so it needs a Suspense boundary.
export default function Page() {
  return <Suspense fallback={<PageSpinner />}><SettlementList kind="payment" /></Suspense>;
}

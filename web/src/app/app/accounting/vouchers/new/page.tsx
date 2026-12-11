import type { Metadata } from "next";
import { Suspense } from "react";
import { JournalForm } from "@/components/books/accounting/JournalForm";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = { title: "New Voucher" };

// JournalForm reads ?type=journal|contra, so it needs a Suspense boundary.
export default function Page() {
  return <Suspense fallback={<PageSpinner />}><JournalForm /></Suspense>;
}

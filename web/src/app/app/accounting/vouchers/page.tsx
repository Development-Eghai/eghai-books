import type { Metadata } from "next";
import { Suspense } from "react";
import { VoucherList } from "@/components/books/accounting/VoucherList";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Day Book & Vouchers" };

// VoucherList keeps its filters in the URL (useSearchParams), so it needs a Suspense boundary.
export default function Page() {
  return <Suspense fallback={<PageSpinner />}><VoucherList mode="daybook" /></Suspense>;
}

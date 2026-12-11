import type { Metadata } from "next";
import { Suspense } from "react";
import { VoucherList } from "@/components/books/accounting/VoucherList";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Expenses" };

// The expense list is the voucher list restricted to type=expense; its filters live in the URL, hence Suspense.
export default function Page() {
  return <Suspense fallback={<PageSpinner />}><VoucherList mode="expenses" /></Suspense>;
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { VoucherSettings } from "@/components/books/setup/VoucherSettings";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Voucher Settings" };

// VoucherSettings reads ?tab=years, so it needs a Suspense boundary.
export default function Page() {
  return <Suspense fallback={<PageSpinner />}><VoucherSettings /></Suspense>;
}

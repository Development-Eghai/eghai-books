import type { Metadata } from "next";
import { QuotationView } from "@/components/books/quotations/QuotationView";

export const metadata: Metadata = { title: "Quotation" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <QuotationView id={id} />;
}

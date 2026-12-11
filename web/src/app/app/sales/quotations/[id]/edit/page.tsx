import type { Metadata } from "next";
import { EditQuotationPage } from "@/components/books/quotations/QuotationPages";

export const metadata: Metadata = { title: "Edit Quotation" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditQuotationPage id={id} />;
}

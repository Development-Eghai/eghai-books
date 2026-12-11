import type { Metadata } from "next";
import { AdjustmentDetailPage } from "@/components/books/stock/StockPages";

export const metadata: Metadata = { title: "Stock adjustment" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AdjustmentDetailPage id={id} />;
}

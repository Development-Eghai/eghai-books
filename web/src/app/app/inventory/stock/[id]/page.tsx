import type { Metadata } from "next";
import { StockItemPage } from "@/components/books/stock/StockPages";

export const metadata: Metadata = { title: "Stock movements" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <StockItemPage id={id} />;
}

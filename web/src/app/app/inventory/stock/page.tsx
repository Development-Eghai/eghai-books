import type { Metadata } from "next";
import { StockSummaryPage } from "@/components/books/stock/StockPages";

export const metadata: Metadata = { title: "Stock Summary" };

// Next 16: `searchParams` is a Promise.
export default async function Page({ searchParams }: { searchParams: Promise<{ as_of?: string; group?: string }> }) {
  const { as_of, group } = await searchParams;
  return <StockSummaryPage asOf={typeof as_of === "string" ? as_of : undefined} group={typeof group === "string" ? group : undefined} />;
}

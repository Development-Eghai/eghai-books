import type { Metadata } from "next";
import { AdjustmentNewPage } from "@/components/books/stock/StockPages";

export const metadata: Metadata = { title: "Adjust stock" };

export default async function Page({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  return <AdjustmentNewPage kind={typeof kind === "string" ? kind : undefined} />;
}

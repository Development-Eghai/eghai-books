import type { Metadata } from "next";
import { AdjustmentListPage } from "@/components/books/stock/StockPages";

export const metadata: Metadata = { title: "Stock Adjustments" };

export default function Page() {
  return <AdjustmentListPage />;
}

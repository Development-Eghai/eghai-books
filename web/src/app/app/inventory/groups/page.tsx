import type { Metadata } from "next";
import { StockGroupsPage } from "@/components/books/stock/StockGroups";

export const metadata: Metadata = { title: "Stock Groups" };

export default function Page() {
  return <StockGroupsPage />;
}

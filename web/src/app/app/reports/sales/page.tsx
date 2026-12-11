import type { Metadata } from "next";
import { TradeReports } from "@/components/books/reports/TradeReports";

export const metadata: Metadata = { title: "Sales Reports" };

export default function Page() {
  return <TradeReports direction="sale" />;
}

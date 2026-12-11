import type { Metadata } from "next";
import { TradeReports } from "@/components/books/reports/TradeReports";

export const metadata: Metadata = { title: "Purchase Reports" };

export default function Page() {
  return <TradeReports direction="purchase" />;
}

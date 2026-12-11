import type { Metadata } from "next";
import { HsnSummary } from "@/components/books/reports/HsnSummary";

export const metadata: Metadata = { title: "HSN / SAC Summary" };

export default function Page() {
  return <HsnSummary />;
}

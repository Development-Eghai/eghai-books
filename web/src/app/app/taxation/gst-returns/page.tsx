import type { Metadata } from "next";
import { GstReturns } from "@/components/books/reports/GstReturns";

export const metadata: Metadata = { title: "GST Returns" };

export default function Page() {
  return <GstReturns />;
}

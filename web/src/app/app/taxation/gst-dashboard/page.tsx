import type { Metadata } from "next";
import { GstDashboard } from "@/components/books/reports/GstDashboard";

export const metadata: Metadata = { title: "GST Dashboard" };

export default function Page() {
  return <GstDashboard />;
}

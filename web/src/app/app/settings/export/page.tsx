import type { Metadata } from "next";
import { ExportPage } from "@/components/books/export/ExportPage";

export const metadata: Metadata = { title: "Export Data" };

export default function Page() {
  return <ExportPage />;
}

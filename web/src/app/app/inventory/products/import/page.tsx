import type { Metadata } from "next";
import { ItemImportPage } from "@/components/books/masters/ItemImport";

export const metadata: Metadata = { title: "Import products and services" };

export default function Page() {
  return <ItemImportPage />;
}

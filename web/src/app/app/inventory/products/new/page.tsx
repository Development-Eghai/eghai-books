import type { Metadata } from "next";
import { ItemNewPage } from "@/components/books/masters/ItemForm";

export const metadata: Metadata = { title: "Add product or service" };

export default function Page() {
  return <ItemNewPage />;
}

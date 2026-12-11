import type { Metadata } from "next";
import { ItemList } from "@/components/books/masters/ItemList";

export const metadata: Metadata = { title: "Products & Services" };

export default function Page() {
  return <ItemList />;
}

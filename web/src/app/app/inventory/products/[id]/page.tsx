import type { Metadata } from "next";
import { ItemDetailPage } from "@/components/books/masters/ItemForm";

export const metadata: Metadata = { title: "Product or service" };

// Next 16: `params` is a Promise.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ItemDetailPage id={id} />;
}

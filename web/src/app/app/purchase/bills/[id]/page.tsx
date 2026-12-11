import type { Metadata } from "next";
import { DocumentView } from "@/components/books/documents/DocumentView";

export const metadata: Metadata = { title: "Purchase Bill" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DocumentView direction="purchase" id={id} />;
}

import type { Metadata } from "next";
import { EditDocumentPage } from "@/components/books/documents/DocumentFormPages";

export const metadata: Metadata = { title: "Edit Purchase Bill" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditDocumentPage direction="purchase" id={id} />;
}

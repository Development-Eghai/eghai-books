import type { Metadata } from "next";
import { DocumentView } from "@/components/books/documents/DocumentView";

export const metadata: Metadata = { title: "Credit Note" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DocumentView direction="sale" kind="credit_note" id={id} />;
}

import type { Metadata } from "next";
import { DocumentView } from "@/components/books/documents/DocumentView";

export const metadata: Metadata = { title: "Sales Invoice" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DocumentView direction="sale" id={id} />;
}

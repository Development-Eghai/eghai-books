import type { Metadata } from "next";
import { EditNotePage } from "@/components/books/notes/NotePages";

export const metadata: Metadata = { title: "Edit Credit Note" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditNotePage kind="credit_note" id={id} />;
}

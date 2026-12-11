import type { Metadata } from "next";
import { Suspense } from "react";
import { NewNotePage } from "@/components/books/notes/NotePages";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = { title: "New Debit Note" };

// NewNotePage reads ?bill=<id> to pre-select the bill being corrected, so it needs a Suspense boundary.
export default function Page() {
  return <Suspense fallback={<PageSpinner />}><NewNotePage kind="debit_note" /></Suspense>;
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { NewNotePage } from "@/components/books/notes/NotePages";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = { title: "New Credit Note" };

// NewNotePage reads ?invoice=<id> to pre-select the invoice being corrected, so it needs a Suspense boundary.
export default function Page() {
  return <Suspense fallback={<PageSpinner />}><NewNotePage kind="credit_note" /></Suspense>;
}

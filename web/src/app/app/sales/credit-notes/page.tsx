import type { Metadata } from "next";
import { Suspense } from "react";
import { NoteList } from "@/components/books/notes/NoteList";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Credit Notes" };

// NoteList reads ?party_id= / ?status= deep links, so it needs a Suspense boundary.
export default function Page() {
  return <Suspense fallback={<PageSpinner />}><NoteList kind="credit_note" /></Suspense>;
}

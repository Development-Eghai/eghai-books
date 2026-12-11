import type { Metadata } from "next";
import { LedgerList } from "@/components/books/masters/LedgerList";

export const metadata: Metadata = { title: "Ledgers" };

export default function Page() {
  return <LedgerList />;
}

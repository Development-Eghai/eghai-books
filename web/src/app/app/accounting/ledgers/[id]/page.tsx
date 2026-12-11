import type { Metadata } from "next";
import { LedgerStatementPage } from "@/components/books/masters/LedgerStatementView";

export const metadata: Metadata = { title: "Ledger statement" };

// Next 16: `params` is a Promise.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LedgerStatementPage id={id} />;
}

import type { Metadata } from "next";
import { BankReconcilePage } from "@/components/books/setup/BankReconcile";

export const metadata: Metadata = { title: "Bank reconciliation" };

// Next 16: `params` is a Promise.
export default async function Page({ params }: { params: Promise<{ ledgerId: string }> }) {
  const { ledgerId } = await params;
  return <BankReconcilePage ledgerId={ledgerId} />;
}

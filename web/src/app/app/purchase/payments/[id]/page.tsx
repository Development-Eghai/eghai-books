import type { Metadata } from "next";
import { SettlementView } from "@/components/books/documents/SettlementView";

export const metadata: Metadata = { title: "Supplier Payment" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SettlementView kind="payment" id={id} />;
}

import type { Metadata } from "next";
import { PartyDetail } from "@/components/books/masters/PartyDetail";

export const metadata: Metadata = { title: "Customer" };

// Next 16: `params` is a Promise.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PartyDetail kind="customer" id={id} />;
}

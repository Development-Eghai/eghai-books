import type { Metadata } from "next";
import { PartyEditPage } from "@/components/books/masters/PartyForm";

export const metadata: Metadata = { title: "Edit customer" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PartyEditPage kind="customer" id={id} />;
}

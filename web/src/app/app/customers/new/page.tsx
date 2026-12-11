import type { Metadata } from "next";
import { PartyNewPage } from "@/components/books/masters/PartyForm";

export const metadata: Metadata = { title: "Add customer" };

export default function Page() {
  return <PartyNewPage kind="customer" />;
}

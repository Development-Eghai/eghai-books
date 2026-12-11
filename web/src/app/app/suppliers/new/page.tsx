import type { Metadata } from "next";
import { PartyNewPage } from "@/components/books/masters/PartyForm";

export const metadata: Metadata = { title: "Add supplier" };

export default function Page() {
  return <PartyNewPage kind="supplier" />;
}

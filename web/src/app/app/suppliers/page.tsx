import type { Metadata } from "next";
import { PartyList } from "@/components/books/masters/PartyList";

export const metadata: Metadata = { title: "Suppliers" };

export default function Page() {
  return <PartyList kind="supplier" />;
}

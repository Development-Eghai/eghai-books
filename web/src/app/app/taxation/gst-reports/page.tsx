import type { Metadata } from "next";
import { GstRegisters } from "@/components/books/reports/GstRegisters";

export const metadata: Metadata = { title: "Sales & Purchase Registers" };

export default function Page() {
  return <GstRegisters />;
}

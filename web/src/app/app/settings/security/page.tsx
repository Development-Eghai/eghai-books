import type { Metadata } from "next";
import { SecurityPage } from "@/components/app/SecurityPage";

export const metadata: Metadata = { title: "Security" };

export default function Page() {
  return <SecurityPage />;
}

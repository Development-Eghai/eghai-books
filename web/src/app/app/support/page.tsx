import type { Metadata } from "next";
import { SupportPage } from "@/components/app/SupportPage";

export const metadata: Metadata = { title: "Support" };

export default function Page() {
  return <SupportPage />;
}

import type { Metadata } from "next";
import { HelpGuidePage } from "@/components/app/Help";

export const metadata: Metadata = { title: "Help Guide" };

export default function Page() {
  return <HelpGuidePage />;
}

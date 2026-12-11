import type { Metadata } from "next";
import { BusinessProfile } from "@/components/app/BusinessProfile";

export const metadata: Metadata = { title: "Business Profile" };

export default function Page() {
  return <BusinessProfile />;
}

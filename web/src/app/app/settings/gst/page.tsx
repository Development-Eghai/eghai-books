import type { Metadata } from "next";
import { Suspense } from "react";
import { GstSettings } from "@/components/app/GstSettings";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = { title: "GST Configuration" };

// GstSettings reads ?add=1 (command palette quick action), so it needs a Suspense boundary.
export default function Page() {
  return <Suspense fallback={<PageSpinner />}><GstSettings /></Suspense>;
}

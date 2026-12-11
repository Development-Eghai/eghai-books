import type { Metadata } from "next";
import { SubscriptionPage } from "@/components/app/SubscriptionPage";

export const metadata: Metadata = { title: "Subscription" };

export default function Page() {
  return <SubscriptionPage />;
}

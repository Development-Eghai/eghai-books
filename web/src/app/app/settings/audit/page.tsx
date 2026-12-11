import type { Metadata } from "next";
import { AuditPage } from "@/components/app/AuditPage";

export const metadata: Metadata = { title: "Audit Trail" };

export default function Page() {
  return <AuditPage />;
}

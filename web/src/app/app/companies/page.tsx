import type { Metadata } from "next";
import { CompaniesPage } from "@/components/app/CompaniesBranches";

export const metadata: Metadata = { title: "Companies" };

export default function Page() {
  return <CompaniesPage />;
}

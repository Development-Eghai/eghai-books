import type { Metadata } from "next";
import { BranchesPage } from "@/components/app/CompaniesBranches";

export const metadata: Metadata = { title: "Branches" };

export default function Page() {
  return <BranchesPage />;
}

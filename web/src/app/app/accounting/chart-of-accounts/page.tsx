import type { Metadata } from "next";
import { ChartOfAccountsPage } from "@/components/books/setup/ChartOfAccounts";

export const metadata: Metadata = { title: "Chart of Accounts" };

export default function Page() {
  return <ChartOfAccountsPage />;
}

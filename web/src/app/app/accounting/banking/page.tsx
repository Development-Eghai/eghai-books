import type { Metadata } from "next";
import { BankAccountsPage } from "@/components/books/setup/BankAccounts";

export const metadata: Metadata = { title: "Banking" };

export default function Page() {
  return <BankAccountsPage />;
}

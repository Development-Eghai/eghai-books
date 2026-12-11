import type { Metadata } from "next";
import { ExpenseForm } from "@/components/books/accounting/ExpenseForm";

export const metadata: Metadata = { title: "Record Expense" };

export default function Page() {
  return <ExpenseForm />;
}

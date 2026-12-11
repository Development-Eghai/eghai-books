import type { Metadata } from "next";
import { VoucherDetailView } from "@/components/books/accounting/VoucherDetailView";

export const metadata: Metadata = { title: "Voucher" };

type Props = { params: Promise<{ id: string }> };

export default async function Page({ params }: Props) {
  const { id } = await params;
  return <VoucherDetailView id={id} />;
}

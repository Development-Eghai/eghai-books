import type { Metadata } from "next";
import { RecycleBinPage } from "@/components/app/RecycleBinPage";

export const metadata: Metadata = { title: "Recycle Bin" };

export default function Page() {
  return <RecycleBinPage />;
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { UsersAndRoles } from "@/components/app/UsersAndRoles";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Users & Roles" };

// UsersAndRoles reads ?invite=1 (command palette quick action), so it needs a Suspense boundary.
export default function Page() {
  return <Suspense fallback={<PageSpinner />}><UsersAndRoles /></Suspense>;
}

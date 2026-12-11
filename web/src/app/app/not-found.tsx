import { Compass } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/layout";

export default function AppNotFound() {
  return (
    <EmptyState
      icon={<Compass size={32} aria-hidden />}
      title="We couldn't find that page"
      description="The address may be mistyped, or the page may not exist yet. Use the menu or search (Ctrl+K) to find what you need."
      action={<ButtonLink href="/app">Back to dashboard</ButtonLink>}
    />
  );
}

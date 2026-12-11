import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/layout";

/** Icon + title + description. Server component. */
export function FeatureCard({
  icon: Icon, title, description, headingLevel: H = "h3", children,
}: {
  icon: LucideIcon; title: string; description: ReactNode; headingLevel?: "h3" | "h4"; children?: ReactNode;
}) {
  return (
    <Card className="group flex h-full flex-col transition duration-300 hover:-translate-y-1 hover:border-brand-300 hover:shadow-(--shadow-pop)">
      <span className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700 transition-colors duration-300 group-hover:bg-brand-600 group-hover:text-white">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <H className="text-base font-semibold text-ink">{title}</H>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{description}</p>
      {children}
    </Card>
  );
}

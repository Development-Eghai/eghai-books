"use client";

import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import { Badge, Card, CardHeader } from "@/components/ui/layout";
import type { ChecklistItem } from "./types";

/** Every step links to the screen that does it. Progress is the share of steps that are done. */
export function SetupChecklist({ items }: { items: ChecklistItem[] }) {
  const done = items.filter((i) => i.status === "done").length;
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;
  const complete = items.length > 0 && done === items.length;

  return (
    <Card>
      <CardHeader
        title="Setup checklist"
        description={complete ? "Everything is set up." : "Finish these to get your books ready."}
        actions={<span className="num text-sm font-medium text-ink-soft">{done} of {items.length} done</span>}
      />
      <div className="mb-4 h-2 overflow-hidden rounded-full bg-line-soft" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Setup progress">
        <div className="h-full rounded-full bg-brand-600 transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      <ul className="divide-y divide-line-soft">
        {items.map((it) => {
          const Icon = it.status === "done" ? CheckCircle2 : Circle;
          const body = (
            <>
              <Icon size={18} aria-hidden className={it.status === "done" ? "mt-0.5 shrink-0 text-brand-600" : "mt-0.5 shrink-0 text-muted"} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-ink">{it.title}</span>
                <span className="block text-xs text-muted">{it.description}</span>
              </span>
              {it.status === "done" ? <Badge tone="success">Done</Badge> : <Badge tone="warning">To do</Badge>}
            </>
          );
          return (
            <li key={it.key}>
              {it.href ? (
                <Link href={it.href} className="flex items-start gap-3 rounded px-1 py-3 hover:bg-canvas">{body}</Link>
              ) : (
                <div className="flex items-start gap-3 px-1 py-3">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

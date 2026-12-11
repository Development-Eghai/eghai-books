"use client";

import { Button, ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/layout";

/** Last-resort boundary for a crashed screen inside the app shell (the shell itself stays usable). */
export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-lg py-10">
      <Alert tone="danger" title="This screen hit a problem"
        actions={<div className="flex gap-2"><Button size="sm" variant="secondary" onClick={reset}>Try again</Button><ButtonLink size="sm" variant="ghost" href="/app">Dashboard</ButtonLink></div>}>
        Something went wrong while showing this page. Your data is safe. Try again, or go back to the dashboard.
      </Alert>
    </div>
  );
}

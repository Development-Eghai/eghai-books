"use client";

import { BookOpen, Mail } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/layout";
import { useWorkspace } from "./workspace";

export function SupportPage() {
  const { ws } = useWorkspace();
  return (
    <>
      <PageHeader title="Support" description="How to get help with eGhai Books." />
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <BookOpen size={22} className="text-brand-700" aria-hidden />
          <h2 className="mt-3 text-base font-semibold">Help Centre</h2>
          <p className="mt-1 text-sm text-muted">Guides and answers to common questions about setup, users and subscriptions.</p>
          <div className="mt-4"><ButtonLink href="/help" variant="secondary">Open Help Centre</ButtonLink></div>
        </Card>
        <Card>
          <Mail size={22} className="text-brand-700" aria-hidden />
          <h2 className="mt-3 text-base font-semibold">Contact eGhai</h2>
          <p className="mt-1 text-sm text-muted">Send a message to the eGhai team about your account, subscription or a problem you found.</p>
          <p className="mt-2 text-xs text-muted">Please mention your client code <span className="num font-medium text-ink-soft">{ws.tenant.client_code}</span> so we can find your account quickly.</p>
          <div className="mt-4"><ButtonLink href="/contact">Contact us</ButtonLink></div>
        </Card>
      </div>
    </>
  );
}

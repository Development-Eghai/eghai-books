"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/layout";
import { ApiError, post } from "@/lib/api";

export const CONTACT_TOPICS = [
  { value: "general", label: "General question" },
  { value: "demo", label: "Product walkthrough or question" },
  { value: "pricing", label: "Pricing and plans" },
  { value: "enterprise", label: "Enterprise or custom plan" },
  { value: "support", label: "Help using eGhai Books" },
  { value: "feedback", label: "Feedback or feature suggestion" },
] as const;

const schema = z.object({
  name: z.string().trim().min(2, "Please enter your name (at least 2 characters)."),
  email: z.string().trim().pipe(z.email("Enter a valid email address, for example name@company.in.")),
  phone: z
    .string()
    .trim()
    .refine((v) => v === "" || /^[0-9+\-() ]{7,20}$/.test(v), "Use digits, spaces, + or - only, for example +91 98765 43210."),
  topic: z.string(),
  message: z.string().trim().min(10, "Please write at least 10 characters so we can help.").max(4000, "Please keep your message under 4000 characters."),
  website: z.string(),
});
type FormValues = z.infer<typeof schema>;
type FieldName = keyof FormValues;

const FIELD_NAMES: FieldName[] = ["name", "email", "phone", "topic", "message", "website"];

export function ContactForm() {
  const params = useSearchParams();
  const requested = params.get("topic") ?? "";
  const initialTopic = CONTACT_TOPICS.some((t) => t.value === requested) ? requested : "general";

  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register, handleSubmit, setError, reset, formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", email: "", phone: "", topic: initialTopic, message: "", website: "" },
  });

  async function onSubmit(values: FormValues) {
    setFormError(null);
    try {
      await post("/public/contact", {
        name: values.name,
        email: values.email,
        phone: values.phone || undefined,
        topic: values.topic || undefined,
        message: values.message,
        website: values.website, // honeypot: stays empty for real visitors
      });
      setSent(true);
      reset({ name: "", email: "", phone: "", topic: initialTopic, message: "", website: "" });
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.status === 422) {
          let shown = 0;
          for (const [field, message] of Object.entries(e.fields)) {
            if ((FIELD_NAMES as string[]).includes(field)) {
              setError(field as FieldName, { type: "server", message });
              shown++;
            }
          }
          if (shown === 0) setFormError(e.message);
          return;
        }
        if (e.status === 429) {
          setFormError("You have sent several messages recently. Please wait a while before trying again.");
          return;
        }
        setFormError(e.message);
        return;
      }
      setFormError("Something went wrong. Please try again.");
    }
  }

  if (sent) {
    return (
      <div aria-live="polite">
        <Alert tone="success" title="Thank you, your message has been received">
          We will read it and reply to the email address you gave. In the meantime, the <Link href="/help" className="font-medium underline underline-offset-4">help centre</Link> and <Link href="/faq" className="font-medium underline underline-offset-4">FAQ</Link> answer many common questions.
        </Alert>
        <Button className="mt-4" variant="secondary" onClick={() => setSent(false)}>Send another message</Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4" aria-describedby={formError ? "contact-form-error" : undefined}>
      <div aria-live="assertive">
        {formError && <div id="contact-form-error"><Alert tone="danger" title="We could not send your message">{formError}</Alert></div>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Your name" required autoComplete="name" error={errors.name?.message} {...register("name")} />
        <Input label="Email" type="email" required autoComplete="email" inputMode="email" hint="We reply to this address." error={errors.email?.message} {...register("email")} />
        <Input label="Phone (optional)" type="tel" autoComplete="tel" inputMode="tel" hint="Include the country code if outside India." error={errors.phone?.message} {...register("phone")} />
        <Select label="What is this about?" error={errors.topic?.message} {...register("topic")}>
          {CONTACT_TOPICS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </Select>
      </div>
      <Textarea
        label="Message" required rows={6}
        hint="Tell us about your business and what you would like to know."
        error={errors.message?.message}
        {...register("message")}
      />

      {/* Honeypot: invisible to people, tempting to bots. Must stay empty. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input type="text" tabIndex={-1} autoComplete="off" {...register("website")} />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" loading={isSubmitting}>{isSubmitting ? "Sending…" : "Send message"}</Button>
        <p className="text-xs text-muted">
          By sending this you agree that we may use your details to reply. See the <Link href="/privacy" className="underline underline-offset-4">Privacy Policy</Link>.
        </p>
      </div>
    </form>
  );
}

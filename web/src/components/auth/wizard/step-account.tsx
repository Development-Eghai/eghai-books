"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Checkbox, Input } from "@/components/ui/form";
import { Alert } from "@/components/ui/layout";
import { ApiError, post } from "@/lib/api";
import type { Me } from "@/lib/types";
import { showApiError } from "../form-errors";
import { PasswordField, PasswordHint, passwordProblem } from "../password";
import { loginLinkWithNext } from "../safe-next";
import { StepFooter, StepHeading } from "./common";
import type { Wizard } from "./use-onboarding";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[0-9+\-() ]{7,20}$/;

const schema = z
  .object({
    full_name: z.string().trim().min(2, "Enter your full name.").max(200, "Use at most 200 characters."),
    email: z.string().trim().min(1, "Enter your email address.").refine((v) => EMAIL_RE.test(v), "Enter a valid email address, like name@company.com."),
    mobile: z.string().trim().refine((v) => v === "" || PHONE_RE.test(v), "Enter a valid mobile number, like 98765 43210."),
    password: z.string().min(1, "Choose a password."),
    confirm_password: z.string().min(1, "Enter the password again to confirm."),
    accept_terms: z.boolean().refine((v) => v, "Please accept the Terms and Privacy Policy to continue."),
  })
  .superRefine((v, ctx) => {
    const problem = passwordProblem(v.password, { email: v.email, name: v.full_name });
    if (v.password && problem) ctx.addIssue({ code: "custom", path: ["password"], message: problem });
    if (v.confirm_password && v.password !== v.confirm_password) ctx.addIssue({ code: "custom", path: ["confirm_password"], message: "The two passwords do not match." });
  });
type Values = z.infer<typeof schema>;
const FIELD_ORDER = ["full_name", "email", "mobile", "password", "confirm_password", "accept_terms"] as const;

export function StepAccount({ wiz, next }: { wiz: Wizard; next: string | null }) {
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { full_name: "", email: "", mobile: "", password: "", confirm_password: "", accept_terms: false },
  });
  const { register, handleSubmit, watch, formState: { errors, isSubmitting } } = form;
  const [formError, setFormError] = useState<string | null>(null);
  const [emailTaken, setEmailTaken] = useState(false);
  const [name, email, password] = watch(["full_name", "email", "password"]);
  const signInHref = next ? loginLinkWithNext(next) : "/login";

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    setEmailTaken(false);
    try {
      const me = await post<Me>("/auth/register", {
        full_name: v.full_name.trim(),
        email: v.email.trim(),
        mobile: v.mobile.trim() || null,
        password: v.password,
        confirm_password: v.confirm_password,
        country: "IN",
        accept_terms: v.accept_terms,
      });
      await wiz.registered(me);
    } catch (e) {
      if (e instanceof ApiError && e.code === "email_taken") setEmailTaken(true);
      setFormError(showApiError(e, form, FIELD_ORDER));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <StepHeading title="Create your account" description="This is how you will sign in. Next we will confirm your email, then set up your business." focus={wiz.navigated} />
      {wiz.sessionEnded && (
        <Alert tone="warning" className="mb-5" title="Your session has ended">
          For your security you were signed out. <Link href={signInHref} className="font-medium text-brand-700 underline">Sign in</Link> to carry on where you left off.
        </Alert>
      )}
      {formError && <div className="mb-5"><Alert tone="danger">{formError}</Alert></div>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Full name" autoComplete="name" placeholder="e.g. Ravi Kumar" required disabled={isSubmitting}
          error={errors.full_name?.message} {...register("full_name")}
        />
        <div>
          <Input
            label="Email address" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
            placeholder="name@company.com" required disabled={isSubmitting} error={errors.email?.message}
            hint="We will send a verification code to this address." {...register("email")}
          />
          {emailTaken && (
            <p className="mt-1.5 text-xs text-ink-soft">
              Already registered? <Link href={signInHref} className="font-medium text-brand-700 underline">Sign in</Link> or{" "}
              <Link href="/forgot-password" className="font-medium text-brand-700 underline">reset your password</Link>.
            </p>
          )}
        </div>
        <Input
          label="Mobile number (optional)" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" disabled={isSubmitting}
          hint="Helps our team reach you about your account." error={errors.mobile?.message} {...register("mobile")}
        />
        <Input
          label="Country" value="India" readOnly disabled id="register-country"
          hint="eGhai Books currently supports businesses in India only."
        />
        <PasswordField
          label="Password" autoComplete="new-password" required disabled={isSubmitting} error={errors.password?.message}
          below={<PasswordHint password={password ?? ""} ctx={{ email: email ?? "", name: name ?? "" }} />} {...register("password")}
        />
        <PasswordField
          label="Confirm password" autoComplete="new-password" required disabled={isSubmitting}
          error={errors.confirm_password?.message} {...register("confirm_password")}
        />
      </div>

      <Checkbox
        className="mt-5" disabled={isSubmitting} error={errors.accept_terms?.message}
        label={
          <>
            I agree to the{" "}
            <Link href="/terms" target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline">Terms of Service</Link>{" "}
            and{" "}
            <Link href="/privacy" target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline">Privacy Policy</Link>{" "}
            <span className="text-xs text-muted">(open in a new tab)</span>
          </>
        }
        {...register("accept_terms")}
      />

      <StepFooter submitLabel={isSubmitting ? "Creating account…" : "Create account"} saving={isSubmitting} saveLater={false} />
      <p className="mt-4 text-center text-sm text-muted">
        Already have an account?{" "}
        <Link href={signInHref} className="font-medium text-brand-700 hover:underline">Sign in</Link>
      </p>
    </form>
  );
}

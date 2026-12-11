"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/layout";
import { ApiError, post } from "@/lib/api";
import { showApiError } from "./form-errors";
import { PasswordField, PasswordHint, passwordProblem } from "./password";

const schema = z
  .object({ password: z.string().min(1, "Choose a new password."), confirm_password: z.string().min(1, "Enter the password again to confirm.") })
  .superRefine((v, ctx) => {
    const problem = passwordProblem(v.password);
    if (v.password && problem) ctx.addIssue({ code: "custom", path: ["password"], message: problem });
    if (v.confirm_password && v.password !== v.confirm_password) ctx.addIssue({ code: "custom", path: ["confirm_password"], message: "The two passwords do not match." });
  });
type Values = z.infer<typeof schema>;

export function ResetPasswordForm() {
  const token = useSearchParams().get("token")?.trim() ?? "";
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { password: "", confirm_password: "" } });
  const { register, handleSubmit, watch, formState: { errors, isSubmitting } } = form;
  const [done, setDone] = useState(false);
  const [invalid, setInvalid] = useState(!token);
  const [error, setError] = useState<string | null>(null);
  const password = watch("password");

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      await post("/auth/reset-password", { token, password: v.password });
      setDone(true);
    } catch (e) {
      if (e instanceof ApiError && e.code === "invalid_token") {
        setInvalid(true);
        return;
      }
      if (e instanceof ApiError && e.status === 422) {
        const rest = showApiError(e, form, ["password", "confirm_password"]);
        if (rest) setError(rest);
        return;
      }
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
    }
  });

  if (done) {
    return (
      <div className="space-y-4">
        <Alert tone="success" title="Your password has been changed">
          For your security you have been signed out on all devices. Sign in with your new password.
        </Alert>
        <ButtonLink href="/login" size="lg" className="w-full">Go to sign in</ButtonLink>
      </div>
    );
  }

  if (invalid) {
    return (
      <div className="space-y-4">
        <Alert tone="warning" title="This reset link cannot be used">
          {token ? "It may have expired or already been used." : "The link is incomplete."} Request a new link and use it within the time shown in the email.
        </Alert>
        <ButtonLink href="/forgot-password" size="lg" className="w-full">Request a new link</ButtonLink>
        <p className="text-center text-sm text-muted"><Link href="/login" className="font-medium text-brand-700 hover:underline">Back to sign in</Link></p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <PasswordField
        label="New password" autoComplete="new-password" required error={errors.password?.message} disabled={isSubmitting}
        below={<PasswordHint password={password ?? ""} />} {...register("password")}
      />
      <PasswordField
        label="Confirm new password" autoComplete="new-password" required error={errors.confirm_password?.message} disabled={isSubmitting}
        {...register("confirm_password")}
      />
      <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>{isSubmitting ? "Saving…" : "Set new password"}</Button>
    </form>
  );
}

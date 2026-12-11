"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Alert, PageSpinner } from "@/components/ui/layout";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { ApiError, errorMessage, post } from "@/lib/api";
import { AuthShell } from "@/components/admin/auth-shell";

const schema = z.object({
  password: z.string().min(10, "Use at least 10 characters."),
  confirm: z.string(),
}).refine((v) => v.password === v.confirm, { path: ["confirm"], message: "The two passwords do not match." });
type Values = z.infer<typeof schema>;

function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const [done, setDone] = useState(false);
  const [error, setError] = useState<{ message: string; invalidToken: boolean } | null>(null);
  const { register, handleSubmit, setError: setFieldError, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema), defaultValues: { password: "", confirm: "" },
  });

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      await post("/admin/auth/reset-password", { token, password: v.password }, { admin: true });
      setDone(true);
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.fields.password) { setFieldError("password", { message: e.fields.password }); return; }
        setError({ message: e.message, invalidToken: e.code === "invalid_token" });
        return;
      }
      setError({ message: errorMessage(e), invalidToken: false });
    }
  });

  if (!token) {
    return (
      <AuthShell title="Reset link missing" footer={<Link href="/admin/login" className="hover:text-white hover:underline">Back to sign in</Link>}>
        <Alert tone="warning" title="This page needs a reset link">
          Open the link from your email, or request a new one.
        </Alert>
        <ButtonLink href="/admin/forgot-password" className="mt-4 w-full">Request a reset link</ButtonLink>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Choose a password"
      subtitle="This is also how newly invited staff set their first password."
      footer={<Link href="/admin/login" className="underline-offset-2 hover:text-white hover:underline">Back to sign in</Link>}
    >
      {done ? (
        <div className="space-y-4">
          <Alert tone="success" title="Password saved">Your password has been set and other sessions were signed out. You can sign in now.</Alert>
          <ButtonLink href="/admin/login" className="w-full">Go to sign in</ButtonLink>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          {error && (
            <Alert tone="danger" title={error.invalidToken ? "This link is not valid" : undefined}
              actions={error.invalidToken ? <ButtonLink href="/admin/forgot-password" size="sm" variant="secondary">New link</ButtonLink> : undefined}>
              {error.message}
            </Alert>
          )}
          <Input
            label="New password" type="password" autoComplete="new-password" autoFocus required error={errors.password?.message}
            hint="At least 10 characters, mixing 3 of: lowercase, uppercase, digits, symbols. Do not include your name or email." {...register("password")}
          />
          <Input label="Confirm new password" type="password" autoComplete="new-password" required error={errors.confirm?.message} {...register("confirm")} />
          <Button type="submit" className="w-full" loading={isSubmitting}>Save password</Button>
        </form>
      )}
    </AuthShell>
  );
}

export default function AdminResetPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#161c22] pt-24"><PageSpinner label="Loading…" /></div>}>
      <ResetForm />
    </Suspense>
  );
}

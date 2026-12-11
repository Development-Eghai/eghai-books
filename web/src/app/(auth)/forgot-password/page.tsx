import type { Metadata } from "next";
import { AuthCard } from "@/components/auth/auth-card";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";

export const metadata: Metadata = {
  title: "Forgot password",
  description: "Reset your eGhai Books password.",
};

export default function ForgotPasswordPage() {
  return (
    <AuthCard title="Forgot your password?" description="Enter the email address you registered with and we will send you a link to reset it.">
      <ForgotPasswordForm />
    </AuthCard>
  );
}

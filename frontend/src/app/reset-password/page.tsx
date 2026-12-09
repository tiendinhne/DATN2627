import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthLayout, ResetPasswordForm } from "@/features/auth";

export const metadata: Metadata = {
  title: "Đặt lại mật khẩu - RusSra",
};

export default function ResetPasswordPage() {
  return (
    <AuthLayout mode="forgot-password">
      <Suspense fallback={null}>
        <ResetPasswordForm />
      </Suspense>
    </AuthLayout>
  );
}

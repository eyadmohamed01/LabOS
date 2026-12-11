import type { Metadata } from "next";
import { AuthLayout } from "../../../components/auth/AuthLayout";
import { LoginForm } from "../../../components/auth/LoginForm";
import { RedirectIfAuthenticated } from "../../../components/auth/RedirectIfAuthenticated";

export const metadata: Metadata = {
  title: "Sign in · LabOS",
  description: "Sign in to your LabOS workspace.",
};

export default function LoginPage() {
  // LocaleProvider and AuthProvider are supplied by the root layout.
  return (
    <RedirectIfAuthenticated>
      <AuthLayout>
        <LoginForm />
      </AuthLayout>
    </RedirectIfAuthenticated>
  );
}

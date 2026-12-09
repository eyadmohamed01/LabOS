import type { Metadata } from "next";
import { AuthLayout } from "../../components/auth/AuthLayout";
import { LoginForm } from "../../components/auth/LoginForm";
import { AuthProvider } from "../../components/providers/AuthProvider";
import { LocaleProvider } from "../../components/providers/LocaleProvider";

export const metadata: Metadata = {
  title: "Sign in · LabOS",
  description: "Sign in to your LabOS workspace.",
};

export default function LoginPage() {
  return (
    <LocaleProvider>
      <AuthProvider>
        <AuthLayout>
          <LoginForm />
        </AuthLayout>
      </AuthProvider>
    </LocaleProvider>
  );
}

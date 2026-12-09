import type { Metadata } from "next";
import { AuthLayout } from "../../components/auth/AuthLayout";
import { RegisterForm } from "../../components/auth/RegisterForm";
import { AuthProvider } from "../../components/providers/AuthProvider";
import { LocaleProvider } from "../../components/providers/LocaleProvider";

export const metadata: Metadata = {
  title: "Create account · LabOS",
  description: "Create your LabOS workspace account.",
};

export default function RegisterPage() {
  return (
    <LocaleProvider>
      <AuthProvider>
        <AuthLayout>
          <RegisterForm />
        </AuthLayout>
      </AuthProvider>
    </LocaleProvider>
  );
}

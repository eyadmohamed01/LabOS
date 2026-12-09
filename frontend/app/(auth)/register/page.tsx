import type { Metadata } from "next";
import { AuthLayout } from "../../../components/auth/AuthLayout";
import { RegisterForm } from "../../../components/auth/RegisterForm";
import { RedirectIfAuthenticated } from "../../../components/auth/RedirectIfAuthenticated";

export const metadata: Metadata = {
  title: "Create account · LabOS",
  description: "Create your LabOS workspace account.",
};

export default function RegisterPage() {
  // LocaleProvider and AuthProvider are supplied by the root layout.
  return (
    <RedirectIfAuthenticated>
      <AuthLayout>
        <RegisterForm />
      </AuthLayout>
    </RedirectIfAuthenticated>
  );
}

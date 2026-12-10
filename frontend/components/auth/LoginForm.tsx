"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import Link from "next/link";
import { AuthError, login } from "../../lib/auth";
import { overviewPath, registerPath } from "../../lib/workspaceRoutes";
import { useAuth } from "../providers/AuthProvider";
import { useLocale } from "../providers/LocaleProvider";
import { AuthField } from "./AuthField";

export function LoginForm() {
  const { t } = useLocale();
  const router = useRouter();
  const { applySession } = useAuth();
  // Unique, stable field ids so this form never collides with another form's.
  const fieldId = useId();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError(t("Enter your email and password."));
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const session = await login({ email: trimmedEmail, password });
      await applySession(session);
      router.replace(overviewPath);
    } catch (caught) {
      // The API returns 400 "Invalid login credentials" for a wrong password,
      // an unknown address, and an unconfirmed address alike. Show one message.
      if (caught instanceof AuthError && caught.status === 400) {
        setError(t("Invalid email or password."));
      } else if (caught instanceof AuthError && caught.status === 0) {
        setError(t("Cannot reach the server. Check your connection."));
      } else {
        setError(t("Something went wrong. Please try again."));
      }
      setSubmitting(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit} noValidate>
      <div className="auth-form-header">
        <p className="eyebrow">{t("Welcome back")}</p>
        <h1>{t("Sign in to LabOS")}</h1>
      </div>

      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}

      <AuthField
        id={`${fieldId}-email`}
        label={t("Email")}
        type="email"
        name="email"
        autoComplete="email"
        placeholder={t("you@university.edu")}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        disabled={submitting}
        autoFocus
        required
      />

      <AuthField
        id={`${fieldId}-password`}
        label={t("Password")}
        type="password"
        name="password"
        autoComplete="current-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        disabled={submitting}
        required
      />

      <button
        type="submit"
        className="button button-primary auth-submit"
        disabled={submitting}
      >
        {submitting ? t("Signing in…") : t("Sign in")}
      </button>

      <p className="auth-switch">
        {t("New to LabOS?")}{" "}
        <Link href={registerPath} className="auth-link">
          {t("Create an account")}
        </Link>
      </p>
    </form>
  );
}

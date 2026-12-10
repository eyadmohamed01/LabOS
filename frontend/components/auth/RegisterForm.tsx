"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { AuthError, register } from "../../lib/auth";
import { loginPath, overviewPath } from "../../lib/workspaceRoutes";
import { useAuth } from "../providers/AuthProvider";
import { useLocale } from "../providers/LocaleProvider";
import { AuthField } from "./AuthField";

export function RegisterForm() {
  const { t } = useLocale();
  const router = useRouter();
  const { applySession } = useAuth();
  // Unique, stable field ids so this form never collides with another form's.
  const fieldId = useId();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Set once the account is created but email confirmation is still pending.
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);
  // Focused when the confirmation view appears so keyboard and screen-reader
  // users land on the result instead of focus falling back to BODY (blocker 09).
  const confirmHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (confirmEmail) confirmHeadingRef.current?.focus();
  }, [confirmEmail]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const trimmedEmail = email.trim();
    // The field-level check is a convenience only; the API enforces the real
    // rules and returns 422 for a password shorter than six characters.
    if (!trimmedEmail || !password) {
      setError(t("Enter your email and password."));
      return;
    }
    if (password.length < 6) {
      setError(t("Password must be at least 6 characters."));
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const result = await register({ email: trimmedEmail, password });
      if (result.confirmation_required || !result.session) {
        // Email confirmation is on: no session yet. Tell the user to confirm.
        setConfirmEmail(trimmedEmail);
        return;
      }
      // Confirmation disabled: the response already carries a usable session.
      await applySession(result.session);
      router.replace(overviewPath);
    } catch (caught) {
      if (caught instanceof AuthError && caught.code === "weak_password") {
        setError(t("Password must be at least 6 characters."));
      } else if (caught instanceof AuthError && caught.code === "email_in_use") {
        setError(t("This email is already registered."));
      } else if (caught instanceof AuthError && caught.status === 0) {
        setError(t("Cannot reach the server. Check your connection."));
      } else {
        setError(t("Something went wrong. Please try again."));
      }
      setSubmitting(false);
    }
  }

  // Confirmation screen: shown after a successful register when the address
  // still needs to be confirmed before the first sign in.
  if (confirmEmail) {
    return (
      <div className="auth-form" role="status" aria-live="polite">
        <div className="auth-form-header">
          <p className="eyebrow">{t("Get started")}</p>
          <h1 ref={confirmHeadingRef} tabIndex={-1}>
            {t("Check your inbox")}
          </h1>
        </div>
        <p className="auth-note">
          {t(
            "We sent a confirmation link to {email}. Confirm your address, then sign in.",
            { email: confirmEmail },
          )}
        </p>
        <Link href={loginPath} className="button button-primary auth-submit">
          {t("Go to sign in")}
        </Link>
      </div>
    );
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit} noValidate>
      <div className="auth-form-header">
        <p className="eyebrow">{t("Get started")}</p>
        <h1>{t("Create your LabOS account")}</h1>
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
        autoComplete="new-password"
        placeholder={t("At least 6 characters")}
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
        {submitting ? t("Creating account…") : t("Create an account")}
      </button>

      <p className="auth-switch">
        {t("Already have an account?")}{" "}
        <Link href={loginPath} className="auth-link">
          {t("Sign in")}
        </Link>
      </p>
    </form>
  );
}

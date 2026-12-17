"use client";

import type { InputHTMLAttributes } from "react";

interface AuthFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: string;
}

// A labelled input used by every auth form. Keeping it here means the login and
// register forms render identical fields without repeating markup.
export function AuthField({ id, label, ...inputProps }: AuthFieldProps) {
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} {...inputProps} />
    </div>
  );
}

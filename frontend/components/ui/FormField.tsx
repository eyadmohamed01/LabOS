"use client";

import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import { useLocale } from "../providers/LocaleProvider";
import { Icon } from "./Icon";

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "className">;

export interface TextFieldProps extends InputProps {
  id: string;
  label: string;
  hint?: ReactNode;
  // Already translated message; marks the input invalid when present.
  error?: string;
  optional?: boolean;
  trailing?: ReactNode;
  className?: string;
}

// Labelled text input with hint and inline error, wired for assistive technology.
export function TextField({
  id,
  label,
  hint,
  error,
  optional = false,
  trailing,
  className,
  ...input
}: TextFieldProps) {
  const { t } = useLocale();
  const describedBy =
    [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") ||
    undefined;

  return (
    <div className={`form-field${className ? ` ${className}` : ""}`}>
      <label htmlFor={id}>
        {label}
        {optional && <span className="field-optional">{t("Optional")}</span>}
      </label>
      <div className={`form-control${trailing ? " form-control-trailing" : ""}`}>
        <input
          id={id}
          className="form-input"
          aria-invalid={error ? true : undefined}
          aria-required={optional ? undefined : true}
          aria-describedby={describedBy}
          {...input}
        />
        {trailing}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="field-error">
          <Icon name="warning" size={13} />
          {error}
        </p>
      )}
    </div>
  );
}

// Password input with a show/hide toggle. The value stays in the caller's transient state.
export function PasswordField(props: Omit<TextFieldProps, "type" | "trailing">) {
  const { t } = useLocale();
  const [visible, setVisible] = useState(false);
  const label = t(visible ? "Hide password" : "Show password");

  return (
    <TextField
      {...props}
      type={visible ? "text" : "password"}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      trailing={
        <button
          type="button"
          className="icon-button field-toggle"
          onClick={() => setVisible((current) => !current)}
          aria-label={label}
          title={label}
          aria-pressed={visible}
          aria-controls={props.id}
          disabled={props.disabled}
        >
          <Icon name={visible ? "eyeOff" : "eye"} size={17} />
        </button>
      }
    />
  );
}

"use client";

import { useState, type FormEvent } from "react";
import { useSubmission } from "../../hooks/useSubmission";
import { useUnsavedChanges } from "../../hooks/useUnsavedChanges";
import {
  hasErrors,
  minimumPasswordLength,
  validatePasswordChange,
  type PasswordField as PasswordFieldName,
} from "../../lib/profile";
import { useLocale } from "../providers/LocaleProvider";
import { useProfile } from "../providers/ProfileProvider";
import { useWorkspace } from "../providers/WorkspaceProvider";
import { PasswordField } from "../ui/FormField";
import { Icon } from "../ui/Icon";
import { FormActions, ProfileSection } from "./ProfileSection";

type Draft = Record<PasswordFieldName, string>;
const emptyDraft: Draft = { currentPassword: "", newPassword: "", confirmPassword: "" };

// Passwords live only in this component's state and are cleared after submission or on leave.
export function ChangePasswordForm() {
  const { t } = useLocale();
  const { changePassword } = useProfile();
  const { showNotice } = useWorkspace();
  const { submitting, failed, submit, clearFailure } = useSubmission();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [touched, setTouched] = useState<Partial<Record<PasswordFieldName, boolean>>>({});

  const errors = validatePasswordChange(draft);
  const dirty = Object.values(draft).some(Boolean);
  useUnsavedChanges(dirty, submitting);

  function update(field: PasswordFieldName, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    clearFailure();
  }

  function errorFor(field: PasswordFieldName) {
    const key = errors[field];
    return touched[field] && key ? t(key, { count: minimumPasswordLength }) : undefined;
  }

  function reset() {
    setDraft(emptyDraft);
    setTouched({});
    clearFailure();
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched({ currentPassword: true, newPassword: true, confirmPassword: true });
    if (hasErrors(errors)) return;
    const { currentPassword, newPassword } = draft;
    await submit(
      () => changePassword({ currentPassword, newPassword }),
      () => {
        reset();
        showNotice("Password change simulated. Your current password was not checked and no account password was changed.");
      },
    );
  }

  const requirements = [
    {
      met: draft.newPassword.length >= minimumPasswordLength,
      label: t("At least {count} characters", { count: minimumPasswordLength }),
    },
    {
      met: draft.newPassword !== "" && draft.newPassword !== draft.currentPassword,
      label: t("Different from your current password"),
    },
    {
      met: draft.confirmPassword !== "" && draft.confirmPassword === draft.newPassword,
      label: t("Confirmation matches"),
    },
  ];

  function field(name: PasswordFieldName, label: string, autoComplete: string) {
    return (
      <PasswordField
        id={`profile-${name}`}
        label={label}
        autoComplete={autoComplete}
        value={draft[name]}
        onChange={(event) => update(name, event.target.value)}
        onBlur={() => setTouched((current) => ({ ...current, [name]: true }))}
        error={errorFor(name)}
        readOnly={submitting}
      />
    );
  }

  return (
    <ProfileSection
      id="password"
      title={t("Password")}
      description={t("Change the password you use to sign in to LabOS.")}
    >
      <form noValidate onSubmit={onSubmit} aria-labelledby="password-heading">
        <div className="form-body">
          <div className="form-grid form-grid-passwords">
            {field("currentPassword", t("Current password"), "current-password")}
            {field("newPassword", t("New password"), "new-password")}
            {field("confirmPassword", t("Confirm new password"), "new-password")}
          </div>
          <ul className="password-requirements" aria-label={t("Password requirements")}>
            {requirements.map(({ met, label }) => (
              <li key={label} className={met ? "requirement-met" : undefined}>
                <Icon name={met ? "check" : "info"} size={13} />
                <span>{label}</span>
                <span className="sr-only">{t(met ? "Met" : "Not met yet")}</span>
              </li>
            ))}
          </ul>
          <p className="form-note">
            <Icon name="info" size={15} />
            <span>
              {t(
                "Password changes are simulated in this preview. Your current password is not checked and your sign-in password stays the same.",
              )}
            </span>
          </p>
        </div>
        <FormActions
          submitLabel={t("Update password")}
          canSubmit={dirty && !hasErrors(errors)}
          canCancel={dirty}
          submitting={submitting}
          failed={failed}
          onCancel={reset}
        />
      </form>
    </ProfileSection>
  );
}

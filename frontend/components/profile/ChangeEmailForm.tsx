"use client";

import { useRef, useState, type FormEvent } from "react";
import { useSubmission } from "../../hooks/useSubmission";
import { useUnsavedChanges } from "../../hooks/useUnsavedChanges";
import { validateEmailChange } from "../../lib/profile";
import type { UserProfile } from "../../types/profile";
import { useLocale } from "../providers/LocaleProvider";
import { useProfile } from "../providers/ProfileProvider";
import { useWorkspace } from "../providers/WorkspaceProvider";
import { TextField } from "../ui/FormField";
import { Icon } from "../ui/Icon";
import { FormActions, ProfileSection } from "./ProfileSection";

export function ChangeEmailForm({ profile }: { profile: UserProfile }) {
  const { t } = useLocale();
  const { requestEmailChange, cancelEmailChange } = useProfile();
  const { showNotice } = useWorkspace();
  const request = useSubmission();
  const withdrawal = useSubmission();
  const [newEmail, setNewEmail] = useState("");
  const [touched, setTouched] = useState(false);
  // Requesting and withdrawing both change `pendingEmail`, so only one may run at a time.
  const emailOperation = useRef(false);
  const busy = request.submitting || withdrawal.submitting;

  const error = validateEmailChange(newEmail, profile);
  const dirty = newEmail.trim() !== "";
  useUnsavedChanges(dirty, busy);

  async function exclusively(operation: () => Promise<unknown>) {
    if (emailOperation.current) return;
    emailOperation.current = true;
    try {
      await operation();
    } finally {
      emailOperation.current = false;
    }
  }

  function reset() {
    setNewEmail("");
    setTouched(false);
    request.clearFailure();
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (!dirty || error) return;
    await exclusively(() =>
      request.submit(
        () => requestEmailChange({ newEmail: newEmail.trim() }),
        () => {
          reset();
          showNotice("Email change requested for this session. No confirmation email was sent.");
        },
      ),
    );
  }

  async function withdraw() {
    await exclusively(() =>
      withdrawal.submit(
        () => cancelEmailChange(),
        () => showNotice("Pending email change withdrawn."),
      ),
    );
  }

  return (
    <ProfileSection
      id="email-address"
      title={t("Email address")}
      description={t("The address you use to sign in and receive notifications.")}
    >
      <form noValidate onSubmit={onSubmit} aria-labelledby="email-address-heading">
        <div className="form-body">
          <dl className="profile-facts">
            <div>
              <dt>{t("Current email address")}</dt>
              <dd>
                <span className="profile-email">{profile.email}</span>
                <span
                  className={`project-status${profile.emailVerified ? "" : " project-status-warning"}`}
                >
                  <span />
                  {t(profile.emailVerified ? "Verified" : "Not verified")}
                </span>
              </dd>
            </div>
            {profile.pendingEmail && (
              <div>
                <dt>{t("Requested new address")}</dt>
                <dd>
                  <span className="profile-email">{profile.pendingEmail}</span>
                  <span className="project-status project-status-warning">
                    <span />
                    {t("Awaiting confirmation")}
                  </span>
                  <button
                    type="button"
                    className="text-button"
                    onClick={withdraw}
                    disabled={busy}
                  >
                    {t(withdrawal.submitting ? "Withdrawing…" : "Withdraw request")}
                  </button>
                </dd>
                {withdrawal.failed && (
                  <p className="field-error" role="alert">
                    <Icon name="warning" size={13} />
                    {t("The request could not be withdrawn. Try again.")}
                  </p>
                )}
              </div>
            )}
          </dl>
          <div className="form-grid">
            <TextField
              id="profile-new-email"
              label={t("New email address")}
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={254}
              value={newEmail}
              onChange={(event) => {
                setNewEmail(event.target.value);
                request.clearFailure();
              }}
              onBlur={() => setTouched(dirty)}
              error={touched && error ? t(error) : undefined}
              readOnly={busy}
            />
          </div>
          <p className="form-note">
            <Icon name="info" size={15} />
            <span>
              {t(
                "If confirmation is required, a link is sent to the new address. Your current address stays in use until the new one is confirmed. In this preview, no email is sent.",
              )}
            </span>
          </p>
        </div>
        <FormActions
          submitLabel={t("Request email change")}
          canSubmit={dirty && !error && !withdrawal.submitting}
          canCancel={dirty}
          submitting={request.submitting}
          failed={request.failed}
          onCancel={reset}
        />
      </form>
    </ProfileSection>
  );
}

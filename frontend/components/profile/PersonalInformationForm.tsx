"use client";

import { useState, type FormEvent } from "react";
import { useSubmission } from "../../hooks/useSubmission";
import { useUnsavedChanges } from "../../hooks/useUnsavedChanges";
import type { TranslationKey } from "../../lib/i18n";
import {
  formatDisplayName,
  hasErrors,
  maximumNameLength,
  profileInitials,
  validatePersonalInformation,
  type PersonalField,
} from "../../lib/profile";
import type { AvatarChange, UserProfile } from "../../types/profile";
import { useLocale } from "../providers/LocaleProvider";
import { useProfile } from "../providers/ProfileProvider";
import { useWorkspace } from "../providers/WorkspaceProvider";
import { TextField } from "../ui/FormField";
import { FormActions, ProfileSection } from "./ProfileSection";
import { ProfilePictureField } from "./ProfilePictureField";

type Draft = Record<PersonalField, string>;

function draftFrom(profile: UserProfile): Draft {
  return {
    academicTitle: profile.academicTitle,
    firstName: profile.firstName,
    lastName: profile.lastName,
  };
}

export function PersonalInformationForm({ profile }: { profile: UserProfile }) {
  const { t } = useLocale();
  const { updatePersonalInformation } = useProfile();
  const { showNotice } = useWorkspace();
  const { submitting, failed, submit, clearFailure } = useSubmission();
  const [draft, setDraft] = useState<Draft>(() => draftFrom(profile));
  const [avatar, setAvatar] = useState<AvatarChange>({ kind: "keep" });
  const [avatarError, setAvatarError] = useState<TranslationKey | null>(null);
  const [touched, setTouched] = useState<Partial<Record<PersonalField, boolean>>>({});

  const saved = draftFrom(profile);
  const errors = validatePersonalInformation(draft);
  const dirty =
    avatar.kind !== "keep" ||
    (Object.keys(saved) as PersonalField[]).some(
      (field) => draft[field].trim() !== saved[field].trim(),
    );
  useUnsavedChanges(dirty, submitting);

  function update(field: PersonalField, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    clearFailure();
  }

  function errorFor(field: PersonalField) {
    const key = errors[field];
    return touched[field] && key ? t(key, { count: maximumNameLength }) : undefined;
  }

  function reset(next: UserProfile) {
    setDraft(draftFrom(next));
    setAvatar({ kind: "keep" });
    setAvatarError(null);
    setTouched({});
    clearFailure();
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched({ academicTitle: true, firstName: true, lastName: true });
    if (!dirty || hasErrors(errors)) return;
    await submit(
      () => updatePersonalInformation({ ...draft, avatar }),
      (saved) => {
        reset(saved);
        showNotice("Personal information saved for this session. No account data was changed.");
      },
    );
  }

  const previewName = formatDisplayName(draft) || formatDisplayName(profile);

  return (
    <ProfileSection
      id="personal-information"
      title={t("Personal information")}
      description={t("Your name and picture identify you in the workspace.")}
    >
      <form noValidate onSubmit={onSubmit} aria-labelledby="personal-information-heading">
        <div className="form-body">
          <ProfilePictureField
            name={previewName}
            initials={profileInitials(draft.firstName || profile.firstName, draft.lastName || profile.lastName)}
            savedUrl={profile.avatarUrl}
            change={avatar}
            error={avatarError}
            disabled={submitting}
            onChange={(change) => {
              setAvatar(change);
              clearFailure();
            }}
            onError={setAvatarError}
          />
          <div className="form-grid form-grid-names">
            <TextField
              id="profile-academic-title"
              label={t("Academic title")}
              optional
              value={draft.academicTitle}
              onChange={(event) => update("academicTitle", event.target.value)}
              onBlur={() => setTouched((current) => ({ ...current, academicTitle: true }))}
              error={errorFor("academicTitle")}
              hint={t("For example Dr. or Prof. Dr.")}
              autoComplete="honorific-prefix"
              maxLength={maximumNameLength}
              readOnly={submitting}
            />
            <TextField
              id="profile-first-name"
              label={t("First name")}
              value={draft.firstName}
              onChange={(event) => update("firstName", event.target.value)}
              onBlur={() => setTouched((current) => ({ ...current, firstName: true }))}
              error={errorFor("firstName")}
              autoComplete="given-name"
              maxLength={maximumNameLength}
              readOnly={submitting}
            />
            <TextField
              id="profile-last-name"
              label={t("Last name")}
              value={draft.lastName}
              onChange={(event) => update("lastName", event.target.value)}
              onBlur={() => setTouched((current) => ({ ...current, lastName: true }))}
              error={errorFor("lastName")}
              autoComplete="family-name"
              maxLength={maximumNameLength}
              readOnly={submitting}
            />
          </div>
        </div>
        <FormActions
          submitLabel={t("Save changes")}
          canSubmit={dirty && !hasErrors(errors)}
          canCancel={dirty || avatarError !== null}
          submitting={submitting}
          failed={failed}
          onCancel={() => reset(profile)}
        />
      </form>
    </ProfileSection>
  );
}

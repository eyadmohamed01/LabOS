"use client";

import { useState, type FormEvent } from "react";
import { useSubmission } from "../../hooks/useSubmission";
import { useUnsavedChanges } from "../../hooks/useUnsavedChanges";
import {
  hasErrors,
  maximumProfessionalLength,
  validateProfessionalInformation,
  type ProfessionalField,
} from "../../lib/profile";
import type { UserProfile } from "../../types/profile";
import { useLocale } from "../providers/LocaleProvider";
import { useProfile } from "../providers/ProfileProvider";
import { useWorkspace } from "../providers/WorkspaceProvider";
import { TextField } from "../ui/FormField";
import { FormActions, ProfileSection } from "./ProfileSection";

type Draft = Record<ProfessionalField, string>;

function draftFrom(profile: UserProfile): Draft {
  return {
    professionalRole: profile.professionalRole,
    researchGroup: profile.researchGroup,
  };
}

// Descriptive identification only: these fields do not grant permissions or group membership.
export function ProfessionalInformationForm({ profile }: { profile: UserProfile }) {
  const { t } = useLocale();
  const { updateProfessionalInformation } = useProfile();
  const { showNotice } = useWorkspace();
  const { submitting, failed, submit, clearFailure } = useSubmission();
  const [draft, setDraft] = useState<Draft>(() => draftFrom(profile));
  const [touched, setTouched] = useState<Partial<Record<ProfessionalField, boolean>>>({});

  const saved = draftFrom(profile);
  const errors = validateProfessionalInformation(draft);
  const dirty = (Object.keys(saved) as ProfessionalField[]).some(
    (field) => draft[field].trim() !== saved[field].trim(),
  );
  useUnsavedChanges(dirty, submitting);

  function update(field: ProfessionalField, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    clearFailure();
  }

  function errorFor(field: ProfessionalField) {
    const key = errors[field];
    return touched[field] && key ? t(key, { count: maximumProfessionalLength }) : undefined;
  }

  function reset(next: UserProfile) {
    setDraft(draftFrom(next));
    setTouched({});
    clearFailure();
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched({ professionalRole: true, researchGroup: true });
    if (!dirty || hasErrors(errors)) return;
    await submit(
      () => updateProfessionalInformation(draft),
      (saved) => {
        reset(saved);
        showNotice("Professional information saved for this session. No account data was changed.");
      },
    );
  }

  return (
    <ProfileSection
      id="professional-information"
      title={t("Professional information")}
      description={t("Describes your position so colleagues can identify you. It does not change your access or permissions.")}
    >
      <form noValidate onSubmit={onSubmit} aria-labelledby="professional-information-heading">
        <div className="form-body">
          <div className="form-grid">
            <TextField
              id="profile-professional-role"
              label={t("Professional role")}
              value={draft.professionalRole}
              onChange={(event) => update("professionalRole", event.target.value)}
              onBlur={() => setTouched((current) => ({ ...current, professionalRole: true }))}
              error={errorFor("professionalRole")}
              hint={t("For example Professor, PhD Student or Research Assistant.")}
              autoComplete="organization-title"
              maxLength={maximumProfessionalLength}
              readOnly={submitting}
            />
            <TextField
              id="profile-research-group"
              label={t("Research group")}
              optional
              value={draft.researchGroup}
              onChange={(event) => update("researchGroup", event.target.value)}
              onBlur={() => setTouched((current) => ({ ...current, researchGroup: true }))}
              error={errorFor("researchGroup")}
              hint={t("The group or lab you work in, as you would like it shown.")}
              autoComplete="organization"
              maxLength={maximumProfessionalLength}
              readOnly={submitting}
            />
          </div>
        </div>
        <FormActions
          submitLabel={t("Save changes")}
          canSubmit={dirty && !hasErrors(errors)}
          canCancel={dirty}
          submitting={submitting}
          failed={failed}
          onCancel={() => reset(profile)}
        />
      </form>
    </ProfileSection>
  );
}

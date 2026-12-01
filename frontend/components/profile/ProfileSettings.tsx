"use client";

import { useLocale } from "../providers/LocaleProvider";
import { useProfile } from "../providers/ProfileProvider";
import { Icon } from "../ui/Icon";
import { ChangeEmailForm } from "./ChangeEmailForm";
import { ChangePasswordForm } from "./ChangePasswordForm";
import { PersonalInformationForm } from "./PersonalInformationForm";
import { ProfessionalInformationForm } from "./ProfessionalInformationForm";

export function ProfileSettings() {
  const { t } = useLocale();
  const { profile, status, reload } = useProfile();

  if (!profile)
    return (
      <div className="panel profile-state" role={status === "error" ? "alert" : "status"}>
        {status === "error" ? (
          <>
            <Icon name="warning" size={18} />
            <p>{t("Your profile could not be loaded. The rest of the workspace is still available.")}</p>
            <button type="button" className="button button-primary" onClick={reload}>
              {t("Try again")}
            </button>
          </>
        ) : (
          <>
            <span className="form-spinner" aria-hidden="true" />
            <p>{t("Loading profile…")}</p>
          </>
        )}
      </div>
    );

  return (
    <div className="profile-settings">
      <p className="form-note profile-simulation-note">
        <Icon name="info" size={15} />
        <span>
          {t(
            "Profile settings are a preview. Changes are simulated, last until you refresh the page and do not update a real account.",
          )}
        </span>
      </p>
      <PersonalInformationForm profile={profile} />
      <ProfessionalInformationForm profile={profile} />
      <ChangeEmailForm profile={profile} />
      <ChangePasswordForm />
    </div>
  );
}

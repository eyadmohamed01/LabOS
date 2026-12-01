"use client";

import type { ReactNode } from "react";
import { useLocale } from "../providers/LocaleProvider";
import { Icon } from "../ui/Icon";

export function ProfileSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="profile-section" aria-labelledby={`${id}-heading`}>
      <div className="section-heading">
        <div>
          <h2 id={`${id}-heading`}>
            <span className="section-marker marker-violet" />
            {title}
          </h2>
          <p>{description}</p>
        </div>
      </div>
      <div className="panel form-panel">{children}</div>
    </section>
  );
}

export function FormActions({
  submitLabel,
  canSubmit,
  canCancel,
  submitting,
  failed,
  onCancel,
}: {
  submitLabel: string;
  canSubmit: boolean;
  canCancel: boolean;
  submitting: boolean;
  failed: boolean;
  onCancel: () => void;
}) {
  const { t } = useLocale();
  return (
    <div className="form-actions">
      <div className="form-status" aria-live="polite">
        {submitting && (
          <span className="form-status-pending">
            <span className="form-spinner" aria-hidden="true" />
            {t("Saving…")}
          </span>
        )}
        {failed && !submitting && (
          <span className="form-status-error" role="alert">
            <Icon name="warning" size={14} />
            {t("The simulated request failed. Your entries are kept, so you can try again.")}
          </span>
        )}
      </div>
      <div className="form-buttons">
        <button
          type="button"
          className="button"
          onClick={onCancel}
          disabled={!canCancel || submitting}
        >
          {t("Cancel")}
        </button>
        <button
          type="submit"
          className="button button-primary"
          disabled={!canSubmit || submitting}
        >
          {submitLabel}
        </button>
      </div>
    </div>
  );
}

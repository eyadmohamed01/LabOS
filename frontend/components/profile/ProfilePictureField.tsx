"use client";

import { useEffect, useRef } from "react";
import { useObjectUrl } from "../../hooks/useObjectUrl";
import { profileImageTypes, validateProfileImage } from "../../lib/profile";
import type { TranslationKey } from "../../lib/i18n";
import type { AvatarChange } from "../../types/profile";
import { useLocale } from "../providers/LocaleProvider";
import { Icon } from "../ui/Icon";
import { Avatar } from "../ui/Primitives";

// Catches corrupted or mislabelled files that pass the type and size checks.
async function canDecodeImage(file: File): Promise<boolean> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image.naturalWidth > 0 && image.naturalHeight > 0;
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ProfilePictureField({
  name,
  initials,
  savedUrl,
  change,
  error,
  disabled,
  onChange,
  onError,
}: {
  name: string;
  initials: string;
  savedUrl: string | null;
  change: AvatarChange;
  error: TranslationKey | null;
  disabled: boolean;
  onChange: (change: AvatarChange) => void;
  onError: (error: TranslationKey | null) => void;
}) {
  const { t } = useLocale();
  const inputRef = useRef<HTMLInputElement>(null);
  // Ignores the result of an earlier selection once a newer file has been chosen.
  const selection = useRef(0);
  // Any change from the form, such as Cancel or a completed save, invalidates a pending check.
  useEffect(() => {
    selection.current += 1;
  }, [change]);
  // The preview URL is released when the selection is replaced, cancelled, saved or unmounted.
  const previewUrl = useObjectUrl(change.kind === "replace" ? change.file : null);
  const shownUrl =
    change.kind === "replace" ? previewUrl : change.kind === "remove" ? null : savedUrl;
  const hasPicture = change.kind === "replace" || (change.kind === "keep" && savedUrl !== null);

  async function select(file: File | undefined) {
    if (!file) return;
    const current = ++selection.current;
    const problem = validateProfileImage(file);
    if (problem) {
      onError(problem);
      return;
    }
    const readable = await canDecodeImage(file);
    if (current !== selection.current) return;
    if (!readable) {
      onError("The image could not be read. Choose a different file.");
      return;
    }
    onError(null);
    onChange({ kind: "replace", file });
  }

  function remove() {
    selection.current += 1;
    onError(null);
    onChange(savedUrl ? { kind: "remove" } : { kind: "keep" });
  }

  const status =
    change.kind === "replace"
      ? t("New picture selected. Save to apply it.")
      : change.kind === "remove"
        ? t("The picture will be removed when you save.")
        : null;

  return (
    <div className="profile-picture">
      <Avatar
        name={name}
        initials={initials}
        tone="violet"
        imageSrc={shownUrl}
        className="avatar-large"
      />
      <div className="profile-picture-body">
        <span className="profile-picture-label" id="profile-picture-label">
          {t("Profile picture")}
        </span>
        <div className="profile-picture-actions">
          <input
            ref={inputRef}
            id="profile-picture-input"
            type="file"
            accept={profileImageTypes.join(",")}
            className="sr-only"
            tabIndex={-1}
            aria-labelledby="profile-picture-label"
            disabled={disabled}
            onChange={(event) => {
              void select(event.target.files?.[0]);
              // Allow choosing the same file again after cancelling.
              event.target.value = "";
            }}
          />
          <button
            type="button"
            className="button"
            onClick={() => inputRef.current?.click()}
            disabled={disabled}
            aria-describedby="profile-picture-hint"
          >
            <Icon name="plus" size={15} />
            {t(hasPicture ? "Change picture" : "Upload picture")}
          </button>
          {hasPicture && (
            <button type="button" className="text-button" onClick={remove} disabled={disabled}>
              {t("Remove picture")}
            </button>
          )}
        </div>
        <p id="profile-picture-hint" className="field-hint">
          {t("JPEG, PNG or WebP, up to 2 MB. Without a picture, your initials are shown.")}
        </p>
        {status && (
          <p className="field-hint profile-picture-status" aria-live="polite">
            {status}
          </p>
        )}
        {error && (
          <p className="field-error" role="alert">
            <Icon name="warning" size={13} />
            {t(error)}
          </p>
        )}
      </div>
    </div>
  );
}

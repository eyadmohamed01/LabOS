import type { TranslationKey } from "./i18n";
import type { UserProfile } from "../types/profile";

// Matches the current Supabase Authentication rule (PR #7). Align with the final policy during backend integration.
export const minimumPasswordLength = 6;
export const maximumNameLength = 80;
export const maximumProfessionalLength = 120;
export const maximumProfileImageBytes = 2 * 1024 * 1024;
export const profileImageTypes = ["image/jpeg", "image/png", "image/webp"] as const;

export type FieldErrors<Field extends string> = Partial<Record<Field, TranslationKey>>;

export function profileInitials(firstName: string, lastName: string): string {
  const initial = (value: string) => Array.from(value.trim())[0]?.toLocaleUpperCase() ?? "";
  return initial(firstName) + initial(lastName) || "?";
}

export function formatDisplayName(
  profile: Pick<UserProfile, "academicTitle" | "firstName" | "lastName">,
): string {
  return [profile.academicTitle, profile.firstName, profile.lastName]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
}

export type PersonalField = "firstName" | "lastName" | "academicTitle";

export function validatePersonalInformation(values: {
  firstName: string;
  lastName: string;
  academicTitle: string;
}): FieldErrors<PersonalField> {
  const errors: FieldErrors<PersonalField> = {};
  if (!values.firstName.trim()) errors.firstName = "Enter your first name.";
  else if (values.firstName.trim().length > maximumNameLength)
    errors.firstName = "Use at most {count} characters.";
  if (!values.lastName.trim()) errors.lastName = "Enter your last name.";
  else if (values.lastName.trim().length > maximumNameLength)
    errors.lastName = "Use at most {count} characters.";
  if (values.academicTitle.trim().length > maximumNameLength)
    errors.academicTitle = "Use at most {count} characters.";
  return errors;
}

export type ProfessionalField = "professionalRole" | "researchGroup";

export function validateProfessionalInformation(values: {
  professionalRole: string;
  researchGroup: string;
}): FieldErrors<ProfessionalField> {
  const errors: FieldErrors<ProfessionalField> = {};
  if (!values.professionalRole.trim()) errors.professionalRole = "Enter your professional role.";
  else if (values.professionalRole.trim().length > maximumProfessionalLength)
    errors.professionalRole = "Use at most {count} characters.";
  if (values.researchGroup.trim().length > maximumProfessionalLength)
    errors.researchGroup = "Use at most {count} characters.";
  return errors;
}

export function validateProfileImage(file: { type: string; size: number }): TranslationKey | null {
  if (!(profileImageTypes as readonly string[]).includes(file.type))
    return "Choose a JPEG, PNG or WebP image.";
  if (file.size > maximumProfileImageBytes) return "Choose an image smaller than 2 MB.";
  if (file.size === 0) return "The selected file is empty.";
  return null;
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function validateEmailChange(
  newEmail: string,
  profile: Pick<UserProfile, "email" | "pendingEmail">,
): TranslationKey | null {
  const normalized = normalizeEmail(newEmail);
  if (!normalized) return "Enter a new email address.";
  if (normalized.length > 254 || !emailPattern.test(normalized))
    return "Enter a valid email address, for example name@university.edu.";
  if (normalized === normalizeEmail(profile.email))
    return "This is already your current email address.";
  if (profile.pendingEmail && normalized === normalizeEmail(profile.pendingEmail))
    return "A confirmation for this address is already pending.";
  return null;
}

export type PasswordField = "currentPassword" | "newPassword" | "confirmPassword";

export function validatePasswordChange(values: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}): FieldErrors<PasswordField> {
  const errors: FieldErrors<PasswordField> = {};
  if (!values.currentPassword) errors.currentPassword = "Enter your current password.";
  if (!values.newPassword) errors.newPassword = "Enter a new password.";
  else if (values.newPassword.length < minimumPasswordLength)
    errors.newPassword = "Use at least {count} characters.";
  else if (values.newPassword === values.currentPassword)
    errors.newPassword = "Choose a password that differs from your current one.";
  if (!values.confirmPassword) errors.confirmPassword = "Confirm your new password.";
  else if (values.newPassword && values.confirmPassword !== values.newPassword)
    errors.confirmPassword = "The passwords do not match.";
  return errors;
}

export function hasErrors(errors: object): boolean {
  return Object.values(errors).some(Boolean);
}

// Account-level profile of the signed-in user. Passwords are never part of it.
export interface UserProfile {
  id: string;
  firstName: string;
  lastName: string;
  academicTitle: string;
  avatarUrl: string | null;
  professionalRole: string;
  researchGroup: string;
  email: string;
  emailVerified: boolean;
  // Requested address awaiting confirmation. It never replaces `email` on its own.
  pendingEmail: string | null;
}

export type AvatarChange =
  | { kind: "keep" }
  | { kind: "remove" }
  | { kind: "replace"; file: File };

export interface PersonalInformationUpdate {
  firstName: string;
  lastName: string;
  academicTitle: string;
  avatar: AvatarChange;
}

export interface ProfessionalInformationUpdate {
  professionalRole: string;
  researchGroup: string;
}

export interface EmailChangeRequest {
  newEmail: string;
}

export interface PasswordChange {
  currentPassword: string;
  newPassword: string;
}

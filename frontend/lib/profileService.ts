import type {
  EmailChangeRequest,
  PasswordChange,
  PersonalInformationUpdate,
  ProfessionalInformationUpdate,
  UserProfile,
} from "../types/profile";

// The UI depends only on this interface. A REST adapter using `resolveApiBaseUrl()` from
// `lib/api.ts` can replace the mock once the authentication and profile endpoints exist.
export interface ProfileService {
  getProfile(): Promise<UserProfile>;
  updatePersonalInformation(update: PersonalInformationUpdate): Promise<UserProfile>;
  updateProfessionalInformation(update: ProfessionalInformationUpdate): Promise<UserProfile>;
  requestEmailChange(request: EmailChangeRequest): Promise<UserProfile>;
  cancelEmailChange(): Promise<UserProfile>;
  changePassword(change: PasswordChange): Promise<void>;
}

export type ProfileOperation =
  | "getProfile"
  | "updatePersonalInformation"
  | "updateProfessionalInformation"
  | "requestEmailChange"
  | "cancelEmailChange"
  | "changePassword";

export class ProfileServiceError extends Error {
  readonly operation: ProfileOperation;

  constructor(operation: ProfileOperation) {
    super(`Simulated profile request failed: ${operation}`);
    this.name = "ProfileServiceError";
    this.operation = operation;
  }
}

export interface MockProfileServiceOptions {
  initialProfile: UserProfile;
  delayMs?: number;
  // Shorter simulated latency for the initial load, so the sidebar is not left waiting.
  loadDelayMs?: number;
  // Deterministic failure switch for tests and the development `?profileMock=fail` override.
  shouldFail?: (operation: ProfileOperation) => boolean;
  createImageUrl?: (file: File) => string;
}

// Development-only override, read per request so it never fails during normal use.
export function readProfileMockFailure(search: string, development: boolean): boolean {
  return development && new URLSearchParams(search).get("profileMock") === "fail";
}

export function createMockProfileService({
  initialProfile,
  delayMs = 700,
  loadDelayMs = Math.min(delayMs, 150),
  shouldFail = () => false,
  createImageUrl = (file) => URL.createObjectURL(file),
}: MockProfileServiceOptions): ProfileService {
  // Server-side copy. Each update patches only its own fields at completion time,
  // so concurrent requests from different forms cannot overwrite each other.
  let stored: UserProfile = { ...initialProfile };

  async function respond<T>(operation: ProfileOperation, apply: () => T): Promise<T> {
    const delay = operation === "getProfile" ? loadDelayMs : delayMs;
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    if (shouldFail(operation)) throw new ProfileServiceError(operation);
    return apply();
  }

  function patch(changes: Partial<UserProfile>): UserProfile {
    stored = { ...stored, ...changes };
    return { ...stored };
  }

  return {
    getProfile: () => respond("getProfile", () => ({ ...stored })),

    updatePersonalInformation: ({ firstName, lastName, academicTitle, avatar }) =>
      respond("updatePersonalInformation", () =>
        patch({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          academicTitle: academicTitle.trim(),
          ...(avatar.kind === "remove" ? { avatarUrl: null } : {}),
          ...(avatar.kind === "replace" ? { avatarUrl: createImageUrl(avatar.file) } : {}),
        }),
      ),

    updateProfessionalInformation: ({ professionalRole, researchGroup }) =>
      respond("updateProfessionalInformation", () =>
        patch({
          professionalRole: professionalRole.trim(),
          researchGroup: researchGroup.trim(),
        }),
      ),

    // Requesting a change never replaces or verifies the current address.
    requestEmailChange: ({ newEmail }) =>
      respond("requestEmailChange", () => patch({ pendingEmail: newEmail.trim() })),

    cancelEmailChange: () =>
      respond("cancelEmailChange", () => patch({ pendingEmail: null })),

    // Simulated only: the current password is not verified and nothing is stored.
    changePassword: ({ currentPassword, newPassword }) =>
      respond("changePassword", () => {
        if (!currentPassword || !newPassword) throw new ProfileServiceError("changePassword");
      }),
  };
}

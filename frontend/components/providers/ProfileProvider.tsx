"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { sampleProfile } from "../../lib/profileData";
import {
  createMockProfileService,
  readProfileMockFailure,
  type ProfileService,
} from "../../lib/profileService";
import type {
  EmailChangeRequest,
  PasswordChange,
  PersonalInformationUpdate,
  ProfessionalInformationUpdate,
  UserProfile,
} from "../../types/profile";

type ProfileStatus = "loading" | "ready" | "error";

interface ProfileContextValue {
  profile: UserProfile | null;
  status: ProfileStatus;
  reload: () => void;
  // Each action rejects on failure so the calling form can show its own error.
  updatePersonalInformation: (update: PersonalInformationUpdate) => Promise<UserProfile>;
  updateProfessionalInformation: (update: ProfessionalInformationUpdate) => Promise<UserProfile>;
  requestEmailChange: (request: EmailChangeRequest) => Promise<UserProfile>;
  cancelEmailChange: () => Promise<UserProfile>;
  changePassword: (change: PasswordChange) => Promise<void>;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

function createSessionProfileService(): ProfileService {
  return createMockProfileService({
    initialProfile: sampleProfile,
    shouldFail: () =>
      readProfileMockFailure(
        window.location.search,
        process.env.NODE_ENV === "development",
      ),
  });
}

// Account-level profile of the signed-in user. It sits above the dashboard preview,
// so both previews share one identity, and it outlives navigation between workspace routes.
export function ProfileProvider({ children }: { children: ReactNode }) {
  const [service] = useState(createSessionProfileService);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [status, setStatus] = useState<ProfileStatus>("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setStatus("loading");
    service.getProfile().then(
      (loaded) => {
        if (!active) return;
        setProfile((current) => current ?? loaded);
        setStatus("ready");
      },
      () => {
        if (active) setStatus("error");
      },
    );
    return () => {
      active = false;
    };
  }, [service, loadAttempt]);

  // Saved pictures are owned here; unsaved previews are released by the form that created them.
  // The previous saved picture is released once it is replaced or removed.
  const savedAvatar = profile?.avatarUrl ?? null;
  const previousAvatar = useRef<string | null>(null);
  useEffect(() => {
    const previous = previousAvatar.current;
    previousAvatar.current = savedAvatar;
    if (previous && previous !== savedAvatar) releaseImageUrl(previous);
  }, [savedAvatar]);

  // Release the current saved picture when the provider unmounts. Release is deferred and
  // cancelled on remount, so React Strict Mode's simulated unmount never revokes an avatar in use.
  const mounted = useRef(false);
  const pendingRelease = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    mounted.current = true;
    if (pendingRelease.current) clearTimeout(pendingRelease.current);
    pendingRelease.current = null;
    return () => {
      mounted.current = false;
      const current = previousAvatar.current;
      if (current) pendingRelease.current = setTimeout(() => releaseImageUrl(current), 0);
    };
  }, []);

  // Merge only the fields owned by the completed operation, so concurrent
  // requests from different forms cannot overwrite each other's saved changes.
  const commit = useCallback(
    <Field extends keyof UserProfile>(result: UserProfile, fields: readonly Field[]) => {
      // A save that finishes after the provider is gone must not leak its new picture.
      if (!mounted.current) {
        if (fields.includes("avatarUrl" as Field) && result.avatarUrl) releaseImageUrl(result.avatarUrl);
        return result;
      }
      setProfile((current) => {
        const next = { ...(current ?? result) };
        for (const field of fields) next[field] = result[field];
        return next;
      });
      return result;
    },
    [],
  );

  const reload = useCallback(() => setLoadAttempt((attempt) => attempt + 1), []);

  const value = useMemo<ProfileContextValue>(
    () => ({
      profile,
      status,
      reload,
      updatePersonalInformation: async (update) =>
        commit(await service.updatePersonalInformation(update), [
          "firstName",
          "lastName",
          "academicTitle",
          "avatarUrl",
        ] as const),
      updateProfessionalInformation: async (update) =>
        commit(await service.updateProfessionalInformation(update), [
          "professionalRole",
          "researchGroup",
        ] as const),
      requestEmailChange: async (request) =>
        commit(await service.requestEmailChange(request), [
          "email",
          "emailVerified",
          "pendingEmail",
        ] as const),
      cancelEmailChange: async () =>
        commit(await service.cancelEmailChange(), [
          "email",
          "emailVerified",
          "pendingEmail",
        ] as const),
      changePassword: (change) => service.changePassword(change),
    }),
    [profile, status, reload, commit, service],
  );

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

function releaseImageUrl(url: string) {
  if (url.startsWith("blob:")) URL.revokeObjectURL(url);
}

export function useProfile() {
  const context = useContext(ProfileContext);
  if (!context) throw new Error("useProfile requires a ProfileProvider.");
  return context;
}

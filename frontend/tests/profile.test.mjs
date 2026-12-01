import test from "node:test";
import assert from "node:assert/strict";
import {
  formatDisplayName,
  maximumProfileImageBytes,
  minimumPasswordLength,
  profileInitials,
  validateEmailChange,
  validatePasswordChange,
  validatePersonalInformation,
  validateProfessionalInformation,
  validateProfileImage,
} from "../lib/profile.ts";
import {
  createMockProfileService,
  ProfileServiceError,
  readProfileMockFailure,
} from "../lib/profileService.ts";

const profile = Object.freeze({
  id: "elena",
  firstName: "Elena",
  lastName: "Park",
  academicTitle: "Dr.",
  avatarUrl: null,
  professionalRole: "Principal investigator",
  researchGroup: "Human–AI Interaction Lab",
  email: "elena.park@example.edu",
  emailVerified: true,
  pendingEmail: null,
});

function service(options = {}) {
  return createMockProfileService({
    initialProfile: profile,
    delayMs: 0,
    createImageUrl: () => "blob:test-avatar",
    ...options,
  });
}

test("initials and display names come from the profile names", () => {
  assert.equal(profileInitials("Elena", "Park"), "EP");
  assert.equal(profileInitials(" élodie ", "ünal"), "ÉÜ");
  assert.equal(profileInitials("", ""), "?");
  assert.equal(formatDisplayName(profile), "Dr. Elena Park");
  assert.equal(formatDisplayName({ ...profile, academicTitle: " " }), "Elena Park");
});

test("first and last name are required, the academic title is optional", () => {
  assert.deepEqual(
    validatePersonalInformation({ firstName: "Elena", lastName: "Park", academicTitle: "" }),
    {},
  );
  const errors = validatePersonalInformation({ firstName: " ", lastName: "", academicTitle: "" });
  assert.equal(errors.firstName, "Enter your first name.");
  assert.equal(errors.lastName, "Enter your last name.");
  assert.equal(errors.academicTitle, undefined);
});

test("the professional role is required free text and the research group is optional", () => {
  assert.deepEqual(
    validateProfessionalInformation({ professionalRole: "PhD Student", researchGroup: "" }),
    {},
  );
  assert.equal(
    validateProfessionalInformation({ professionalRole: "", researchGroup: "Lab" }).professionalRole,
    "Enter your professional role.",
  );
});

test("profile pictures accept JPEG, PNG and WebP up to the size limit", () => {
  assert.equal(validateProfileImage({ type: "image/png", size: 1024 }), null);
  assert.equal(validateProfileImage({ type: "image/webp", size: maximumProfileImageBytes }), null);
  assert.equal(validateProfileImage({ type: "image/svg+xml", size: 100 }), "Choose a JPEG, PNG or WebP image.");
  assert.equal(validateProfileImage({ type: "application/pdf", size: 100 }), "Choose a JPEG, PNG or WebP image.");
  assert.equal(
    validateProfileImage({ type: "image/jpeg", size: maximumProfileImageBytes + 1 }),
    "Choose an image smaller than 2 MB.",
  );
  assert.equal(validateProfileImage({ type: "image/jpeg", size: 0 }), "The selected file is empty.");
});

test("email changes require a valid, different address", () => {
  assert.equal(validateEmailChange("", profile), "Enter a new email address.");
  assert.equal(
    validateEmailChange("not-an-email", profile),
    "Enter a valid email address, for example name@university.edu.",
  );
  assert.equal(
    validateEmailChange(" Elena.Park@Example.edu ", profile),
    "This is already your current email address.",
  );
  assert.equal(
    validateEmailChange("new@example.edu", { ...profile, pendingEmail: "new@example.edu" }),
    "A confirmation for this address is already pending.",
  );
  assert.equal(validateEmailChange("e.park@example.edu", profile), null);
});

test("password changes require all fields, the minimum length and a matching confirmation", () => {
  assert.equal(minimumPasswordLength, 6);
  const empty = validatePasswordChange({ currentPassword: "", newPassword: "", confirmPassword: "" });
  assert.deepEqual(Object.keys(empty).sort(), ["confirmPassword", "currentPassword", "newPassword"]);
  assert.equal(
    validatePasswordChange({ currentPassword: "old-secret", newPassword: "short", confirmPassword: "short" })
      .newPassword,
    "Use at least {count} characters.",
  );
  assert.equal(
    validatePasswordChange({ currentPassword: "same-value", newPassword: "same-value", confirmPassword: "same-value" })
      .newPassword,
    "Choose a password that differs from your current one.",
  );
  assert.equal(
    validatePasswordChange({ currentPassword: "old-secret", newPassword: "new-secret", confirmPassword: "new-secreT" })
      .confirmPassword,
    "The passwords do not match.",
  );
  assert.deepEqual(
    validatePasswordChange({ currentPassword: "old-secret", newPassword: "new-secret", confirmPassword: "new-secret" }),
    {},
  );
});

test("the mock service returns copies and never mutates the seed profile", async () => {
  const api = service();
  const loaded = await api.getProfile();
  assert.deepEqual(loaded, profile);
  assert.notEqual(loaded, profile);
  await api.updatePersonalInformation({
    firstName: " Ana ",
    lastName: "Silva",
    academicTitle: "",
    avatar: { kind: "keep" },
  });
  assert.equal(profile.firstName, "Elena");
  const updated = await api.getProfile();
  assert.equal(updated.firstName, "Ana");
  assert.equal(updated.academicTitle, "");
});

test("the mock service replaces and removes the profile picture", async () => {
  const api = service();
  const file = new File(["image"], "me.png", { type: "image/png" });
  const replaced = await api.updatePersonalInformation({ ...profile, avatar: { kind: "replace", file } });
  assert.equal(replaced.avatarUrl, "blob:test-avatar");
  const kept = await api.updatePersonalInformation({ ...profile, avatar: { kind: "keep" } });
  assert.equal(kept.avatarUrl, "blob:test-avatar");
  const removed = await api.updatePersonalInformation({ ...profile, avatar: { kind: "remove" } });
  assert.equal(removed.avatarUrl, null);
});

test("concurrent updates from different sections keep each other's changes", async () => {
  const api = createMockProfileService({ initialProfile: profile, delayMs: 5 });
  const [personal, professional] = await Promise.all([
    api.updatePersonalInformation({ ...profile, firstName: "Ana", avatar: { kind: "keep" } }),
    api.updateProfessionalInformation({ professionalRole: "Professor", researchGroup: "Systems Lab" }),
  ]);
  assert.equal(personal.firstName, "Ana");
  assert.equal(professional.professionalRole, "Professor");
  const latest = await api.getProfile();
  assert.equal(latest.firstName, "Ana");
  assert.equal(latest.researchGroup, "Systems Lab");
});

test("requesting an email change neither replaces nor verifies the current address", async () => {
  const api = service();
  const requested = await api.requestEmailChange({ newEmail: "e.park@example.edu" });
  assert.equal(requested.email, profile.email);
  assert.equal(requested.emailVerified, true);
  assert.equal(requested.pendingEmail, "e.park@example.edu");
  const withdrawn = await api.cancelEmailChange();
  assert.equal(withdrawn.pendingEmail, null);
  assert.equal(withdrawn.email, profile.email);
});

test("simulated password changes keep no password in the profile", async () => {
  const api = service();
  const result = await api.changePassword({ currentPassword: "old-secret", newPassword: "new-secret" });
  assert.equal(result, undefined);
  const serialized = JSON.stringify(await api.getProfile());
  assert.ok(!serialized.includes("old-secret"));
  assert.ok(!serialized.includes("new-secret"));
  assert.ok(!/password/i.test(serialized));
});

test("failures are deterministic and leave the stored profile unchanged", async () => {
  const api = service({ shouldFail: (operation) => operation === "updateProfessionalInformation" });
  await assert.rejects(
    api.updateProfessionalInformation({ professionalRole: "Professor", researchGroup: "" }),
    ProfileServiceError,
  );
  assert.equal((await api.getProfile()).professionalRole, profile.professionalRole);
  assert.equal(
    (await api.updatePersonalInformation({ ...profile, firstName: "Ana", avatar: { kind: "keep" } })).firstName,
    "Ana",
  );
});

test("the failure override works only in development", () => {
  assert.equal(readProfileMockFailure("?profileMock=fail", true), true);
  assert.equal(readProfileMockFailure("?profileMock=fail", false), false);
  assert.equal(readProfileMockFailure("?dashboard=empty", true), false);
  assert.equal(readProfileMockFailure("", true), false);
});

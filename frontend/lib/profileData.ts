import type { UserProfile } from "../types/profile";
import { currentUserId } from "./dashboardData";

// Fictional account profile for the frontend-only phase. It is shared by both dashboard previews.
export const sampleProfile: UserProfile = {
  id: currentUserId,
  firstName: "Elena",
  lastName: "Park",
  academicTitle: "Dr.",
  avatarUrl: null,
  professionalRole: "Principal investigator",
  researchGroup: "Human–AI Interaction Lab",
  email: "elena.park@example.edu",
  emailVerified: true,
  pendingEmail: null,
};

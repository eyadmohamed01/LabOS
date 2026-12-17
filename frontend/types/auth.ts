// Auth data contracts shared by the login client, token storage and providers.
// The shapes mirror the FastAPI auth endpoints documented in the backend guide.

export interface AuthUser {
  id: string;
  // The backend permits a null email, so mirror that here rather than assuming
  // a string (blocker 08). The UI shows a neutral label when it is missing.
  email: string | null;
}

// The token set returned by POST /api/auth/login and inside a register response
// when email confirmation is disabled. `expires_at` is a Unix timestamp
// (seconds). The backend's AuthSession.expires_at is nullable, so it may be
// absent; the client guarantees a numeric value at the persistence boundary.
export interface AuthSession {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  expires_at: number | null;
  user: AuthUser;
}

// POST /api/auth/register either returns a usable session (confirmation disabled)
// or no session with confirmation_required set (confirmation enabled).
export interface RegisterResult {
  user: AuthUser;
  session: AuthSession | null;
  confirmation_required: boolean;
}

// The client-side token bundle we persist. Kept separate from AuthSession so
// storage does not depend on fields the app never reads back.
//
// `sessionId` is an opaque, origin-wide identity for one signed-in session. It
// is minted fresh on every sign-in and never changes while that session lives,
// so any tab or in-flight request can tell "the same session, newer tokens"
// (a rotation) apart from "a different session" (a sign-out then sign-in, or an
// account swap in a peer tab). `revision` advances by one on every token
// rotation within a session and lets a caller holding an older pair detect that
// a newer pair already exists for the same session.
export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  sessionId: string;
  revision: number;
}

export interface AuthCredentials {
  email: string;
  password: string;
}

// The response of GET /api/auth/session: the backend's view of the current
// bearer token. Shape differs from AuthUser (user_id instead of id).
export interface SessionInfo {
  user_id: string;
  // Nullable to match the backend; the sidebar falls back to a neutral label.
  email: string | null;
  role: string;
  expires_at: number;
}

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
export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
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

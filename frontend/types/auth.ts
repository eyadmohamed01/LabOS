// Auth data contracts shared by the login client, token storage and providers.
// The shapes mirror the FastAPI auth endpoints documented in the backend guide.

export interface AuthUser {
  id: string;
  email: string;
}

// The token set returned by POST /api/auth/login and inside a register response
// when email confirmation is disabled. `expires_at` is a Unix timestamp (seconds).
export interface AuthSession {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  expires_at: number;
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
  email: string;
  role: string;
  expires_at: number;
}

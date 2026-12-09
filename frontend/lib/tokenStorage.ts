import type { AuthSession, StoredTokens } from "../types/auth";

// Tokens live in localStorage so a page refresh keeps the user signed in.
// Access is wrapped in try/catch because storage can be blocked (private mode,
// disabled cookies) without breaking the auth flow in memory.
//
// SECURITY NOTE: localStorage is readable by any JavaScript on this origin, so
// both the access token and the (higher-value) refresh token are exposed to
// XSS. This matches the documented backend contract, which returns both tokens
// to the client for the client to store. The stronger option — the backend
// issuing the refresh token as an HttpOnly, SameSite cookie the browser never
// exposes to JS — is a backend change and is deliberately out of scope here.
// If that lands, this module's refresh-token handling should move to the
// cookie and only the short-lived access token would remain in memory/storage.
const tokenStorageKey = "labos.auth.tokens";

export function readTokens(): StoredTokens | null {
  try {
    const raw = localStorage.getItem(tokenStorageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTokens>;
    if (
      typeof parsed.accessToken === "string" &&
      typeof parsed.refreshToken === "string" &&
      typeof parsed.expiresAt === "number"
    ) {
      return {
        accessToken: parsed.accessToken,
        refreshToken: parsed.refreshToken,
        expiresAt: parsed.expiresAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeTokens(tokens: StoredTokens): void {
  try {
    localStorage.setItem(tokenStorageKey, JSON.stringify(tokens));
  } catch {
    /* In-memory auth state still works when storage is unavailable. */
  }
}

export function clearTokens(): void {
  try {
    localStorage.removeItem(tokenStorageKey);
  } catch {
    /* Nothing persisted means nothing to clear. */
  }
}

// Convert the API session payload into the slimmer bundle we persist.
export function tokensFromSession(session: AuthSession): StoredTokens {
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt: session.expires_at,
  };
}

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

// A monotonically increasing version written alongside the tokens. Peer tabs
// read it on a storage event to tell a real change from an echo of their own
// write and to drop work bound to a superseded token pair.
let lastVersion = 0;

export function readTokens(): StoredTokens | null {
  try {
    const raw = localStorage.getItem(tokenStorageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTokens> & {
      version?: number;
    };
    if (
      typeof parsed.accessToken === "string" &&
      typeof parsed.refreshToken === "string" &&
      typeof parsed.expiresAt === "number"
    ) {
      if (typeof parsed.version === "number") lastVersion = parsed.version;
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
    lastVersion += 1;
    localStorage.setItem(
      tokenStorageKey,
      JSON.stringify({ ...tokens, version: lastVersion }),
    );
  } catch {
    /* In-memory auth state still works when storage is unavailable. */
  }
}

export function clearTokens(): void {
  try {
    // Removing the key fires a storage event in peer tabs (newValue === null),
    // which they read as a sign-out broadcast.
    localStorage.removeItem(tokenStorageKey);
  } catch {
    /* Nothing persisted means nothing to clear. */
  }
}

// Subscribe to same-origin token changes made by other tabs. The callback runs
// with the freshly re-read tokens (or null on sign-out). Returns an unsubscribe
// function. No-op on the server.
export function subscribeToTokenChanges(
  onChange: (tokens: StoredTokens | null) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: StorageEvent) => {
    // Only react to our own key (event.key is null when storage is cleared).
    if (event.key !== null && event.key !== tokenStorageKey) return;
    onChange(readTokens());
  };
  window.addEventListener("storage", handler);
  return () => window.removeEventListener("storage", handler);
}

// Convert the API session payload into the slimmer bundle we persist,
// guaranteeing a numeric expiry at this boundary (blocker 08). The backend's
// expires_at is nullable: when it is missing, derive the absolute expiry from
// expires_in; if that is also unusable, expire immediately so the next call
// refreshes rather than trusting an unknown lifetime.
export function tokensFromSession(session: AuthSession): StoredTokens {
  let expiresAt: number;
  if (typeof session.expires_at === "number" && Number.isFinite(session.expires_at)) {
    expiresAt = session.expires_at;
  } else if (
    typeof session.expires_in === "number" &&
    Number.isFinite(session.expires_in)
  ) {
    expiresAt = Math.floor(Date.now() / 1000) + session.expires_in;
  } else {
    expiresAt = Math.floor(Date.now() / 1000);
  }
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt,
  };
}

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

// Name of the origin-wide lock (Web Locks API) that serializes token refresh
// across every same-origin tab. Only one tab can hold it at a time, so two tabs
// restoring the same near-expiry session take turns: the first refreshes, the
// rest re-read storage under the lock and reuse the newer pair (finding 04).
const refreshLockName = "labos.auth.refresh";

// A second, short lock held only around the ownership check plus the token
// write-or-clear. Network waits stay outside it, so holding it never blocks on
// I/O (finding 04, ownership).
const commitLockName = "labos.auth.commit";

// A monotonically increasing version written alongside the tokens. Peer tabs
// read it on a storage event to tell a real change from an echo of their own
// write. Session identity (sessionId/revision) is the authoritative signal for
// coordination; this counter remains only as a cheap same-value echo filter.
let lastVersion = 0;

// Mint an opaque, hard-to-guess session identifier. Prefer the platform UUID,
// and fall back to timestamp+random so the id is still unique where
// crypto.randomUUID is unavailable (older browsers, non-secure contexts).
function createSessionId(): string {
  try {
    if (
      typeof crypto !== "undefined" &&
      typeof crypto.randomUUID === "function"
    ) {
      return `sess-${crypto.randomUUID()}`;
    }
  } catch {
    /* Fall through to the non-crypto id below. */
  }
  const rand = Math.random().toString(36).slice(2);
  const rand2 = Math.random().toString(36).slice(2);
  return `sess-${Date.now().toString(36)}-${rand}${rand2}`;
}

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
      typeof parsed.expiresAt === "number" &&
      typeof parsed.sessionId === "string" &&
      typeof parsed.revision === "number"
    ) {
      if (typeof parsed.version === "number") lastVersion = parsed.version;
      return {
        accessToken: parsed.accessToken,
        refreshToken: parsed.refreshToken,
        expiresAt: parsed.expiresAt,
        sessionId: parsed.sessionId,
        revision: parsed.revision,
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

// True when `a` and `b` identify the same signed-in session (same opaque id).
// Tokens may differ: a rotation keeps the id and advances the revision.
export function isSameSession(
  a: Pick<StoredTokens, "sessionId"> | null | undefined,
  b: Pick<StoredTokens, "sessionId"> | null | undefined,
): boolean {
  return !!a && !!b && a.sessionId === b.sessionId;
}

// True when `candidate` is a newer pair for the SAME session as `reference`
// (same id, strictly higher revision). Used to reuse a peer tab's fresher
// token instead of spending another refresh.
export function isNewerForSameSession(
  candidate: StoredTokens | null | undefined,
  reference: Pick<StoredTokens, "sessionId" | "revision"> | null | undefined,
): boolean {
  return (
    !!candidate &&
    !!reference &&
    candidate.sessionId === reference.sessionId &&
    candidate.revision > reference.revision
  );
}

// The decision a session mutation reaches once it holds the commit lock and has
// re-read persisted storage. `origin` is the pair the operation started from
// (captured before any network wait); `persisted` is what storage holds now.
//   - "stale": the session disappeared or changed — discard the result.
//   - "reuse": the same session advanced past origin — adopt the stored pair.
//   - "write": we hold the newest pair — write at persisted.revision + 1.
export type CommitDecision =
  | { kind: "stale" }
  | { kind: "reuse"; pair: StoredTokens }
  | { kind: "write"; nextRevision: number };

// Decide what a refresh/sign-in commit should do against persisted storage.
// Keeping this pure makes the race-sensitive ordering rule testable without a
// browser and shared by every caller (blockers 01 and 02).
export function decideCommit(
  origin: Pick<StoredTokens, "sessionId" | "revision">,
  persisted: StoredTokens | null,
): CommitDecision {
  // Session cleared (peer logout) or replaced (different account): our result
  // is stale and must not touch storage.
  if (!persisted || persisted.sessionId !== origin.sessionId) {
    return { kind: "stale" };
  }
  // Same session already advanced past the pair we started from: a peer (or
  // this tab's subscriber) rotated while we worked. Reuse the stored pair
  // rather than exchange again or overwrite it.
  if (persisted.revision > origin.revision) {
    return { kind: "reuse", pair: persisted };
  }
  // We hold the newest pair: write one revision beyond what is stored.
  return { kind: "write", nextRevision: persisted.revision + 1 };
}

// Whether a failed refresh for `origin` may clear persisted storage. Only when
// storage still holds that same session at or below the revision the refresh
// started from: a peer that signed in a new account (different id) or already
// advanced the session (higher revision) owns storage now, and a stale failure
// must not clear it (blocker 01, failure case).
export function shouldClearAfterFailedRefresh(
  origin: Pick<StoredTokens, "sessionId" | "revision">,
  persisted: StoredTokens | null,
): boolean {
  if (!persisted) return true; // nothing (or already cleared): safe to clear
  return (
    persisted.sessionId === origin.sessionId &&
    persisted.revision <= origin.revision
  );
}

// Whether this browser can coordinate refresh across tabs. When false, callers
// must avoid a blind second token exchange and surface a recoverable state
// instead (finding 04, ownership).
export function canCoordinateAcrossTabs(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.locks !== "undefined" &&
    typeof navigator.locks.request === "function"
  );
}

// Run `fn` while holding the origin-wide refresh lock, so only one tab refreshes
// a given session at a time. Falls back to running `fn` directly where the Web
// Locks API is unavailable; callers gate that path with canCoordinateAcrossTabs
// so they do not perform an uncoordinated exchange.
export function withRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  if (!canCoordinateAcrossTabs()) return fn();
  return navigator.locks.request(refreshLockName, fn) as Promise<T>;
}

// Run `fn` while holding the short commit lock. `fn` must not await the network:
// it only re-reads storage, checks ownership, and writes or clears tokens.
export function withCommitLock<T>(fn: () => Promise<T>): Promise<T> {
  if (!canCoordinateAcrossTabs()) return fn();
  return navigator.locks.request(commitLockName, fn) as Promise<T>;
}

// Convert the API session payload into the slimmer bundle we persist,
// guaranteeing a numeric expiry at this boundary (blocker 08). The backend's
// expires_at is nullable: when it is missing, derive the absolute expiry from
// expires_in; if that is also unusable, expire immediately so the next call
// refreshes rather than trusting an unknown lifetime.
//
// `identity` carries the session this pair belongs to. A sign-in mints a new
// id at revision 0 (omit `identity`); a rotation keeps the id and passes the
// next revision so peers can order the pairs.
export function tokensFromSession(
  session: AuthSession,
  identity?: { sessionId: string; revision: number },
): StoredTokens {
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
    sessionId: identity?.sessionId ?? createSessionId(),
    revision: identity?.revision ?? 0,
  };
}

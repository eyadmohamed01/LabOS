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
import type { AuthSession, AuthUser, StoredTokens } from "../../types/auth";
import {
  AuthError,
  getSession,
  logout as logoutApi,
  refresh,
} from "../../lib/auth";
import {
  canCoordinateAcrossTabs,
  clearTokens,
  isNewerForSameSession,
  isSameSession,
  readTokens,
  subscribeToTokenChanges,
  tokensFromSession,
  withCommitLock,
  withRefreshLock,
  writeTokens,
} from "../../lib/tokenStorage";

// "verifying" means tokens exist but the backend has not confirmed them yet;
// the workspace guard must stay closed until "authenticated". "error" is a
// recoverable connection failure during verification, with a retry offered.
type AuthStatus =
  | "loading"
  | "verifying"
  | "authenticated"
  | "unauthenticated"
  | "error";

// Refresh this many seconds before the token actually expires, so an in-flight
// request does not race the expiry boundary.
const refreshSkewSeconds = 30;

// Identity of the token pair a caller actually sent. Captured before dispatch
// so a delayed 401 can confirm the original session still owns the request and
// reuse the right newer token (findings 04 and 07).
export interface TokenHandle {
  token: string;
  sessionId: string;
  revision: number;
}

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  // Persist a session from login (or a confirmation-free registration).
  applySession: (session: AuthSession) => void;
  // Return a valid access token. Refreshes first if the token is near expiry,
  // or unconditionally when `force` is set (used after a 401 so a server-side
  // revocation is not papered over by the client clock still looking valid).
  // Pass the handle the caller originally sent so a forced refresh can reuse a
  // newer pair for the SAME session (from a peer tab or a concurrent request)
  // instead of spending another refresh, and so a token from a superseded
  // session never drives a refresh of the current one. Returns null if there
  // is no session, the original session is gone, or the refresh fails.
  getAccessToken: (options?: {
    force?: boolean;
    forSession?: Pick<TokenHandle, "sessionId" | "revision">;
  }) => Promise<string | null>;
  // Snapshot the current access token with its session identity, or null with
  // no session.
  peekToken: () => TokenHandle | null;
  // Whether `handle` still identifies the live session (same opaque id). A
  // request whose session no longer owns the client must not retry or sign out.
  ownsActiveSession: (
    handle: Pick<TokenHandle, "sessionId"> | null | undefined,
  ) => boolean;
  // Revoke the session on the server (best effort) and clear local tokens.
  signOut: () => Promise<void>;
  // Re-run verification after a recoverable "error" state.
  retryVerification: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<AuthUser | null>(null);
  // Tokens live in a ref so the async token getter always reads the latest set
  // without being captured in a stale closure, and in state for reactivity.
  // tokensRef.current.sessionId is the authoritative session identity shared
  // with peer tabs through storage.
  const tokensRef = useRef<StoredTokens | null>(null);
  // De-duplicates concurrent refreshes WITHIN this tab: the single-use refresh
  // token must not be spent by two requests at once. Cross-tab de-duplication
  // is handled by the origin-wide refresh lock in tokenStorage. Keyed by
  // session id so a stale in-tab promise from a prior session is never reused.
  const refreshPromiseRef = useRef<{
    sessionId: string;
    promise: Promise<string | null>;
  } | null>(null);
  // Bumped whenever the active session ends or changes (logout, account swap,
  // revocation, or a peer-tab change). Async work captures the generation it
  // started under and discards its result if the generation has moved on, so a
  // late refresh/verify never writes credentials or identity back into a newer
  // session. Guards blockers 01 and 04.
  const generationRef = useRef(0);

  const setTokens = useCallback((next: StoredTokens | null) => {
    tokensRef.current = next;
    if (next) {
      writeTokens(next);
    } else {
      clearTokens();
    }
  }, []);

  // End the current session locally and advance the generation so any in-flight
  // refresh/verify tied to it is ignored when it resolves.
  const clearSession = useCallback(() => {
    generationRef.current += 1;
    refreshPromiseRef.current = null;
    setTokens(null);
    setUser(null);
    setStatus("unauthenticated");
  }, [setTokens]);

  // Whether a handle still identifies the session this tab currently holds.
  const ownsActiveSession = useCallback(
    (handle: Pick<TokenHandle, "sessionId"> | null | undefined): boolean =>
      isSameSession(handle, tokensRef.current),
    [],
  );

  // Commit a refreshed session under the short commit lock, but only if the
  // original session still owns this tab. Holds no network wait: it re-reads
  // storage, checks ownership, and writes (or declines). Returns the access
  // token to use, or null if ownership was lost while the network ran.
  const commitRefresh = useCallback(
    (
      origin: Pick<StoredTokens, "sessionId" | "revision">,
      session: AuthSession,
      generation: number,
    ): Promise<string | null> =>
      withCommitLock(async () => {
        // The session ended or changed in this tab while the refresh was in
        // flight: drop the result without touching storage or identity.
        if (generation !== generationRef.current) return null;
        const current = tokensRef.current;
        if (!isSameSession(origin, current)) return null;

        // Persisted storage is authoritative for revision ordering. A peer tab
        // (or this tab's cross-tab subscriber, which adopts a newer pair into
        // tokensRef without a generation bump) may have advanced the revision
        // while our refresh was on the network. Compare our result against what
        // is actually stored, not against the possibly-stale `current`, so we
        // never write an older token under a higher revision number.
        const persisted = readTokens();
        if (isSameSession(origin, persisted) && persisted!.revision > origin.revision) {
          // Someone already rotated this session past the pair we started from.
          // Adopt the stored pair and discard our now-superseded exchange.
          setTokens(persisted!);
          return persisted!.accessToken;
        }

        // We hold the newest pair. Keep the session id and advance the revision
        // one beyond whatever is stored so peers can still order the pairs.
        const baseRevision =
          isSameSession(origin, persisted) &&
          typeof persisted!.revision === "number"
            ? persisted!.revision
            : origin.revision;
        const rotated = tokensFromSession(session, {
          sessionId: origin.sessionId,
          revision: baseRevision + 1,
        });
        setTokens(rotated);
        setUser(session.user);
        return rotated.accessToken;
      }),
    [setTokens],
  );

  // Spend the stored refresh token for a new session, coordinated across tabs.
  // The origin-wide refresh lock makes only one tab refresh a given session at
  // a time; after acquiring it we re-read storage and reuse any newer pair for
  // the same session instead of exchanging again (finding 04). Within this tab
  // a per-session promise coalesces a burst of callers into one network call.
  const runRefresh = useCallback(
    (origin: Pick<StoredTokens, "sessionId" | "revision">): Promise<string | null> => {
      const existing = refreshPromiseRef.current;
      if (existing && existing.sessionId === origin.sessionId) {
        return existing.promise;
      }

      const generation = generationRef.current;
      const promise = (async (): Promise<string | null> => {
        try {
          return await withRefreshLock(async () => {
            // Under the lock, re-read storage: a peer tab may have refreshed
            // the same session while we waited. Reuse its newer pair.
            if (generation !== generationRef.current) return null;
            const current = tokensRef.current;
            if (!isSameSession(origin, current)) return null;

            const persisted = readTokens();
            if (isNewerForSameSession(persisted, current)) {
              return await withCommitLock(async () => {
                if (generation !== generationRef.current) return null;
                if (!isSameSession(origin, tokensRef.current)) return null;
                setTokens(persisted!);
                return persisted!.accessToken;
              });
            }

            // Network wait stays OUTSIDE the commit lock.
            const refreshToken = current!.refreshToken;
            const session = await refresh(refreshToken);
            return await commitRefresh(origin, session, generation);
          });
        } catch {
          // Only clear if this refresh still belongs to the live session.
          if (
            generation === generationRef.current &&
            isSameSession(origin, tokensRef.current)
          ) {
            clearSession();
          }
          return null;
        } finally {
          if (refreshPromiseRef.current?.sessionId === origin.sessionId) {
            refreshPromiseRef.current = null;
          }
        }
      })();

      refreshPromiseRef.current = { sessionId: origin.sessionId, promise };
      return promise;
    },
    [setTokens, clearSession, commitRefresh],
  );

  // Return the current access token with its session identity, so a caller can
  // later confirm the same session still owns its request and detect rotation.
  const peekToken = useCallback((): TokenHandle | null => {
    const current = tokensRef.current;
    if (!current) return null;
    return {
      token: current.accessToken,
      sessionId: current.sessionId,
      revision: current.revision,
    };
  }, []);

  const getAccessToken = useCallback(
    async ({
      force = false,
      forSession,
    }: {
      force?: boolean;
      forSession?: Pick<TokenHandle, "sessionId" | "revision">;
    } = {}): Promise<string | null> => {
      const current = tokensRef.current;
      if (!current) return null;

      // A caller bound to a specific session must not drive a refresh of a
      // different one: if the live session is no longer theirs, refuse.
      if (forSession && !isSameSession(forSession, current)) {
        return null;
      }

      // A forced refresh after a 401: if a rotation already produced a newer
      // pair for the same session since the caller sent theirs, reuse it
      // instead of exchanging again (finding 07 / cross-tab reuse).
      if (
        force &&
        forSession &&
        isNewerForSameSession(current, forSession)
      ) {
        return current.accessToken;
      }

      // When a forced refresh is needed but the browser cannot coordinate
      // across tabs, refuse rather than risk a second concurrent exchange of a
      // single-use refresh token. The caller surfaces a recoverable state.
      if (force && !canCoordinateAcrossTabs()) {
        return null;
      }

      const now = Math.floor(Date.now() / 1000);
      const nearExpiry = now >= current.expiresAt - refreshSkewSeconds;
      if (!force && !nearExpiry) {
        return current.accessToken;
      }
      return runRefresh({
        sessionId: current.sessionId,
        revision: current.revision,
      });
    },
    [runRefresh],
  );

  const applySession = useCallback(
    (session: AuthSession) => {
      // A fresh login/registration is a new session: advance the generation so
      // nothing from a prior session can write over it, and mint a NEW session
      // id (tokensFromSession with no identity) so peers treat it as distinct.
      generationRef.current += 1;
      refreshPromiseRef.current = null;
      setTokens(tokensFromSession(session));
      setUser(session.user);
      setStatus("authenticated");
    },
    [setTokens],
  );

  // Confirm the stored tokens with the backend and load the real user before
  // reporting "authenticated". The workspace guard stays closed (status is
  // "verifying") until this resolves, so an unverified or revoked session never
  // opens the shell. Guards blocker 02.
  const verifySession = useCallback(async (): Promise<void> => {
    const stored = readTokens();
    tokensRef.current = stored;
    if (!stored) {
      setStatus("unauthenticated");
      return;
    }

    const generation = generationRef.current;
    const origin = { sessionId: stored.sessionId, revision: stored.revision };
    setStatus("verifying");

    const token = await getAccessToken({ forSession: origin });
    if (generation !== generationRef.current) return;
    if (!token) {
      // getAccessToken cleared the session on a failed refresh, refused to
      // refresh (no cross-tab coordination), or the session changed. Surface a
      // recoverable error unless we have already dropped to a guest state.
      if (tokensRef.current && isSameSession(origin, tokensRef.current)) {
        setStatus("error");
      }
      return;
    }
    try {
      const info = await getSession(token);
      if (generation !== generationRef.current) return;
      setUser({ id: info.user_id, email: info.email });
      setStatus("authenticated");
    } catch (caught) {
      if (generation !== generationRef.current) return;
      if (caught instanceof AuthError && caught.status === 401) {
        // Token is no longer valid: drop to a guest state.
        clearSession();
        return;
      }
      // Transient failure (offline, 5xx): surface a recoverable error so the
      // guard stays closed and the user can retry, rather than opening the
      // workspace with an unverified identity.
      setStatus("error");
    }
  }, [getAccessToken, clearSession]);

  const retryVerification = useCallback(() => {
    void verifySession();
  }, [verifySession]);

  // Restore any persisted session once, on the client, after hydration, and
  // keep this tab in sync with session changes made in other tabs.
  useEffect(() => {
    void verifySession();

    // Cross-tab sync (blocker 04): when a peer tab signs in, out, or renews,
    // re-read storage and re-verify so this tab does not lag behind.
    const unsubscribe = subscribeToTokenChanges((next) => {
      const current = tokensRef.current;
      const sameTokens =
        next &&
        current &&
        next.accessToken === current.accessToken &&
        next.refreshToken === current.refreshToken;
      if (sameTokens) return;

      // A newer pair for the SAME session (a peer rotated the token): adopt it
      // without a full re-verify or generation bump, so an in-flight request
      // here can still match and reuse it.
      if (isNewerForSameSession(next, current)) {
        tokensRef.current = next;
        return;
      }

      // A peer changed the session: invalidate any in-flight work here.
      generationRef.current += 1;
      refreshPromiseRef.current = null;

      if (!next) {
        // Peer signed out: stop protected work and become a guest immediately.
        tokensRef.current = null;
        setUser(null);
        setStatus("unauthenticated");
        return;
      }
      // Peer signed in or swapped accounts: adopt the new tokens and re-verify.
      tokensRef.current = next;
      void verifySession();
    });

    return unsubscribe;
  }, [verifySession]);

  const signOut = useCallback(async () => {
    const current = tokensRef.current;
    // Capture the generation, then clear locally (which advances it) so a late
    // refresh for this session cannot write credentials back after logout.
    const generation = generationRef.current;
    clearSession();
    if (!current) return;
    try {
      await logoutApi(current.accessToken);
    } catch (caught) {
      // If the access token was already expired, the guide says to refresh
      // once and then log out. Use the refresh token captured for THIS session
      // directly (not the shared coordinator, which now belongs to the new
      // guest generation) so revocation targets the session being ended.
      if (caught instanceof AuthError && caught.status === 401) {
        try {
          const session = await refresh(current.refreshToken);
          await logoutApi(session.access_token);
        } catch {
          /* Session already gone; tokens are already cleared. */
        }
      }
      // Any other failure (e.g. offline) leaves the refresh token valid on the
      // server until it expires on its own. The local tokens are already
      // cleared, so this device is signed out regardless.
    }
    // Suppress unused-variable lint while documenting intent: the captured
    // generation marks the session this logout revokes.
    void generation;
  }, [clearSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      applySession,
      getAccessToken,
      peekToken,
      ownsActiveSession,
      signOut,
      retryVerification,
    }),
    [
      status,
      user,
      applySession,
      getAccessToken,
      peekToken,
      ownsActiveSession,
      signOut,
      retryVerification,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("Auth components must be inside AuthProvider.");
  return context;
}

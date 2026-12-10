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
  decideCommit,
  isNewerForSameSession,
  isSameSession,
  readTokens,
  shouldClearAfterFailedRefresh,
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

  // Clear the persisted tokens under the shared commit lock, but ONLY if what
  // is actually stored still belongs to `origin` (the session being ended). A
  // late logout/502 cleanup for session A must not wipe session B's fresh login
  // written by a peer tab while A's network call was in flight (blocker 01).
  // The in-memory guest transition has already happened; this just avoids
  // clobbering storage that now belongs to someone else.
  const clearStoredSessionIfOwned = useCallback(
    (origin: Pick<StoredTokens, "sessionId">): Promise<void> =>
      withCommitLock(async () => {
        const persisted = readTokens();
        // Nothing stored, or storage already advanced to a different session:
        // the stored pair is not ours to clear.
        if (persisted && !isSameSession(origin, persisted)) return;
        // Only mutate the in-memory ref if it still reflects this session, so a
        // newer adopted pair is not dropped.
        if (isSameSession(origin, tokensRef.current)) {
          tokensRef.current = null;
        }
        clearTokens();
      }),
    [],
  );

  // End the current session locally and advance the generation so any in-flight
  // refresh/verify tied to it is ignored when it resolves. Storage is cleared
  // under the commit lock, guarded by session ownership, so this never erases a
  // newer login adopted from a peer tab (blocker 01). Returns the session id
  // that was ended, or null if there was none, so callers (logout) can target
  // their storage cleanup at that specific session.
  const clearSession = useCallback((): string | null => {
    const ending = tokensRef.current?.sessionId ?? null;
    generationRef.current += 1;
    refreshPromiseRef.current = null;
    tokensRef.current = null;
    setUser(null);
    setStatus("unauthenticated");
    if (ending) {
      void clearStoredSessionIfOwned({ sessionId: ending });
    } else {
      // No session to target: still make sure nothing stale lingers in storage.
      clearTokens();
    }
    return ending;
  }, [clearStoredSessionIfOwned]);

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
        // A same-tab sign-in/logout that happened while our refresh was in
        // flight advances the generation synchronously. Discard our result
        // before touching storage, so a late commit for the old session can
        // never overwrite a fresh login made in THIS tab (blocker 01,
        // same-tab re-login). Cross-tab changes are additionally caught by
        // decideCommit reading the peer's session from storage below.
        if (generation !== generationRef.current) return null;

        // Persisted storage is the single source of truth inside the lock. The
        // in-tab tokensRef can lag a peer change whose storage notification has
        // not been delivered yet, so ownership is decided by decideCommit
        // against what is actually stored, compared with the `origin` pair this
        // refresh started from (captured BEFORE waiting).
        const decision = decideCommit(origin, readTokens());
        switch (decision.kind) {
          case "stale":
            // Session disappeared (peer logout) or changed account: discard the
            // success so a late refresh for session A cannot overwrite session
            // B's login (blocker 01, success case).
            return null;
          case "reuse":
            // Session advanced past our pair (a peer, or this tab's subscriber,
            // already rotated): adopt the stored pair instead of writing an
            // older token under a higher revision (blocker 02).
            tokensRef.current = decision.pair;
            return decision.pair.accessToken;
          case "write": {
            // We hold the newest pair for a session that still owns storage.
            const rotated = tokensFromSession(session, {
              sessionId: origin.sessionId,
              revision: decision.nextRevision,
            });
            setTokens(rotated);
            setUser(session.user);
            return rotated.accessToken;
          }
        }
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
            // Under the refresh lock, re-read persisted storage and compare its
            // revision with `origin.revision` — the revision captured BEFORE we
            // waited for the lock. A peer that refreshed while we waited (and
            // whose storage event this tab may have already applied to
            // tokensRef) will have advanced the stored revision past origin.
            // Comparing against origin, not the possibly-updated tokensRef,
            // stops us from spending a refresh token that was already rotated
            // (blocker 02).
            const persisted = readTokens();

            // Session was replaced or cleared while we waited: abandon it
            // rather than exchange a token that no longer owns storage.
            if (!isSameSession(origin, persisted)) return null;

            // An advanced pair for the same session already exists: reuse it
            // and make no network call at all.
            if (persisted!.revision > origin.revision) {
              tokensRef.current = persisted!;
              return persisted!.accessToken;
            }

            // We are the one tab allowed to exchange. The network wait stays
            // OUTSIDE the commit lock; commitRefresh re-reads storage under the
            // commit lock before writing.
            const refreshToken = persisted!.refreshToken;
            const session = await refresh(refreshToken);
            return await commitRefresh(origin, session, generation);
          });
        } catch {
          // A failed network refresh (e.g. 502). Only end the session if it is
          // still this tab's live session AND storage still belongs to the pair
          // we tried to refresh: a peer may have signed in a new account
          // meanwhile, which this failure must not clear (blocker 01, failure
          // case). shouldClearAfterFailedRefresh encodes the storage check;
          // clearSession's own cleanup is additionally ownership-guarded under
          // the commit lock.
          if (
            generation === generationRef.current &&
            isSameSession(origin, tokensRef.current) &&
            shouldClearAfterFailedRefresh(origin, readTokens())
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

      const now = Math.floor(Date.now() / 1000);
      const nearExpiry = now >= current.expiresAt - refreshSkewSeconds;

      // A still-valid token needs no refresh regardless of coordination.
      if (!force && !nearExpiry) {
        return current.accessToken;
      }

      // A refresh is needed (proactive near-expiry OR a forced post-401), but
      // the browser has no Web Locks to coordinate one across tabs. Refuse the
      // uncoordinated exchange rather than risk two tabs each spending the
      // single-use refresh token (which the backend then rejects, blocker 02).
      // Returning null keeps the state recoverable: verifySession surfaces the
      // "error" status with a retry, instead of exchanging blindly.
      if (!canCoordinateAcrossTabs()) {
        return null;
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
      const fresh = tokensFromSession(session);
      // Persist SYNCHRONOUSLY. A sign-in is user-initiated and authoritative,
      // so it must land in storage atomically with the generation bump — not be
      // deferred behind an async lock turn, which would leave a window where a
      // concurrent refresh commit for the OLD session (holding the commit lock
      // first) reads stale storage, writes the old session back, and silently
      // clobbers this login (blocker 01, same-tab re-login). The generation
      // bump plus the new session id in storage make any such in-flight commit
      // discard itself (generation mismatch, or decideCommit -> "stale").
      setTokens(fresh);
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
    // Clear locally first (advances the generation and clears storage under the
    // commit lock, guarded by session ownership so a peer's newer login is not
    // wiped). The network revocation below runs OUTSIDE that lock.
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

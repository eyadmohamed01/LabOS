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
  clearTokens,
  readTokens,
  subscribeToTokenChanges,
  tokensFromSession,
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

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  // Persist a session from login (or a confirmation-free registration).
  applySession: (session: AuthSession) => void;
  // Return a valid access token. Refreshes first if the token is near expiry,
  // or unconditionally when `force` is set (used after a 401 so a server-side
  // revocation is not papered over by the client clock still looking valid).
  // Returns null if there is no session or the refresh fails.
  getAccessToken: (options?: { force?: boolean }) => Promise<string | null>;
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
  const tokensRef = useRef<StoredTokens | null>(null);
  // De-duplicates concurrent refreshes: the single-use refresh token must not
  // be spent by two requests at once.
  const refreshPromiseRef = useRef<Promise<string | null> | null>(null);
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

  // Spend the stored refresh token for a new session. Shared via a ref so a
  // burst of callers only triggers one network refresh (the token is single
  // use). Results that resolve after the session generation has changed are
  // discarded so a stale refresh cannot resurrect credentials.
  const runRefresh = useCallback(
    (refreshToken: string): Promise<string | null> => {
      if (!refreshPromiseRef.current) {
        const generation = generationRef.current;
        refreshPromiseRef.current = (async () => {
          try {
            const session = await refresh(refreshToken);
            // Session ended or changed while the refresh was in flight: drop
            // the result without touching storage or identity.
            if (generation !== generationRef.current) return null;
            setTokens(tokensFromSession(session));
            setUser(session.user);
            return session.access_token;
          } catch {
            // Only clear if this refresh still belongs to the live session.
            if (generation === generationRef.current) clearSession();
            return null;
          } finally {
            if (generation === generationRef.current) {
              refreshPromiseRef.current = null;
            }
          }
        })();
      }
      return refreshPromiseRef.current;
    },
    [setTokens, clearSession],
  );

  const getAccessToken = useCallback(
    async ({ force = false }: { force?: boolean } = {}): Promise<
      string | null
    > => {
      const current = tokensRef.current;
      if (!current) return null;

      const now = Math.floor(Date.now() / 1000);
      const nearExpiry = now >= current.expiresAt - refreshSkewSeconds;
      if (!force && !nearExpiry) {
        return current.accessToken;
      }
      return runRefresh(current.refreshToken);
    },
    [runRefresh],
  );

  const applySession = useCallback(
    (session: AuthSession) => {
      // A fresh login/registration is a new session: advance the generation so
      // nothing from a prior session can write over it.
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
    setStatus("verifying");

    const token = await getAccessToken();
    if (generation !== generationRef.current) return;
    if (!token) {
      // getAccessToken cleared the session on a failed refresh.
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
      // Peer signed in or renewed: adopt the new tokens and re-verify.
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
      signOut,
      retryVerification,
    }),
    [status, user, applySession, getAccessToken, signOut, retryVerification],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("Auth components must be inside AuthProvider.");
  return context;
}

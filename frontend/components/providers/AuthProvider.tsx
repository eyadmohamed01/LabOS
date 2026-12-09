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
  tokensFromSession,
  writeTokens,
} from "../../lib/tokenStorage";

type AuthStatus = "loading" | "authenticated" | "unauthenticated";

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

  const setTokens = useCallback((next: StoredTokens | null) => {
    tokensRef.current = next;
    if (next) {
      writeTokens(next);
    } else {
      clearTokens();
    }
  }, []);

  const clearSession = useCallback(() => {
    setTokens(null);
    setUser(null);
    setStatus("unauthenticated");
  }, [setTokens]);

  // Spend the stored refresh token for a new session. Shared via a ref so a
  // burst of callers only triggers one network refresh (the token is single
  // use). Returns the new access token, or null if the session is gone.
  const runRefresh = useCallback(
    (refreshToken: string): Promise<string | null> => {
      if (!refreshPromiseRef.current) {
        refreshPromiseRef.current = (async () => {
          try {
            const session = await refresh(refreshToken);
            setTokens(tokensFromSession(session));
            setUser(session.user);
            return session.access_token;
          } catch {
            clearSession();
            return null;
          } finally {
            refreshPromiseRef.current = null;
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
      setTokens(tokensFromSession(session));
      setUser(session.user);
      setStatus("authenticated");
    },
    [setTokens],
  );

  // Restore any persisted session once, on the client, after hydration. If
  // tokens exist, confirm them with the backend and load the real user before
  // reporting "authenticated", so a stored-but-revoked token does not flash the
  // app before bouncing to login, and so the app never relies on the login
  // response surviving navigation.
  useEffect(() => {
    const stored = readTokens();
    tokensRef.current = stored;
    if (!stored) {
      setStatus("unauthenticated");
      return;
    }

    let active = true;
    // One transient-failure retry so an offline restore does not strand the
    // session in "authenticated" with a null user and no way to recover.
    const confirm = async (retriesLeft: number): Promise<void> => {
      const token = await getAccessToken();
      if (!active) return;
      if (!token) {
        // getAccessToken already cleared the session on a failed refresh.
        return;
      }
      try {
        const info = await getSession(token);
        if (!active) return;
        setUser({ id: info.user_id, email: info.email });
        setStatus("authenticated");
      } catch (caught) {
        if (!active) return;
        if (caught instanceof AuthError && caught.status === 401) {
          // Token is no longer valid: drop to a guest state.
          clearSession();
          return;
        }
        // Transient failure (offline, 5xx): retry once after a short delay,
        // then give up and let the user proceed on the stored token — the
        // backend still enforces the bearer token on its own routes.
        if (retriesLeft > 0) {
          setTimeout(() => {
            if (active) void confirm(retriesLeft - 1);
          }, 2000);
        } else {
          setStatus("authenticated");
        }
      }
    };
    void confirm(1);

    return () => {
      active = false;
    };
  }, [getAccessToken, clearSession]);

  const signOut = useCallback(async () => {
    const current = tokensRef.current;
    // Clear locally first so the UI returns to a guest state immediately.
    clearSession();
    if (!current) return;
    try {
      await logoutApi(current.accessToken);
    } catch (caught) {
      // If the access token was already expired, the guide says to refresh
      // once and then log out; if that also fails the session is already
      // gone, so the local clear above is all that is needed.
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
    () => ({ status, user, applySession, getAccessToken, signOut }),
    [status, user, applySession, getAccessToken, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("Auth components must be inside AuthProvider.");
  return context;
}

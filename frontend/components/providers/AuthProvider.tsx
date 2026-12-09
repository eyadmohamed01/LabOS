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
import { AuthError, logout as logoutApi, refresh } from "../../lib/auth";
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
  // Return a valid access token, refreshing first if it is near expiry.
  // Returns null if there is no session or the refresh fails.
  getAccessToken: () => Promise<string | null>;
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

  // Restore any persisted session once, on the client, after hydration.
  useEffect(() => {
    const stored = readTokens();
    tokensRef.current = stored;
    setStatus(stored ? "authenticated" : "unauthenticated");
  }, []);

  const applySession = useCallback(
    (session: AuthSession) => {
      setTokens(tokensFromSession(session));
      setUser(session.user);
      setStatus("authenticated");
    },
    [setTokens],
  );

  const clearSession = useCallback(() => {
    setTokens(null);
    setUser(null);
    setStatus("unauthenticated");
  }, [setTokens]);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    const current = tokensRef.current;
    if (!current) return null;

    const now = Math.floor(Date.now() / 1000);
    if (now < current.expiresAt - refreshSkewSeconds) {
      return current.accessToken;
    }

    // Token is at or near expiry: refresh. Share one in-flight refresh so the
    // single-use refresh token is only spent once.
    if (!refreshPromiseRef.current) {
      refreshPromiseRef.current = (async () => {
        try {
          const session = await refresh(current.refreshToken);
          setTokens(tokensFromSession(session));
          setUser(session.user);
          return session.access_token;
        } catch {
          // Refresh failed: the session is gone. Drop to a guest state.
          clearSession();
          return null;
        } finally {
          refreshPromiseRef.current = null;
        }
      })();
    }
    return refreshPromiseRef.current;
  }, [setTokens, clearSession]);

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
      /* Any other failure: tokens are already cleared locally. */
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

"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { AuthSession, AuthUser, StoredTokens } from "../../types/auth";
import {
  clearTokens,
  readTokens,
  tokensFromSession,
  writeTokens,
} from "../../lib/tokenStorage";

type AuthStatus = "loading" | "authenticated" | "unauthenticated";

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  // Persist a session from login (or a confirmation-free registration).
  applySession: (session: AuthSession) => void;
  signOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tokens, setTokens] = useState<StoredTokens | null>(null);

  // Restore any persisted session once, on the client, after hydration.
  useEffect(() => {
    const stored = readTokens();
    if (stored) {
      setTokens(stored);
      setStatus("authenticated");
    } else {
      setStatus("unauthenticated");
    }
  }, []);

  const applySession = useCallback((session: AuthSession) => {
    const next = tokensFromSession(session);
    writeTokens(next);
    setTokens(next);
    setUser(session.user);
    setStatus("authenticated");
  }, []);

  const signOut = useCallback(() => {
    // Token revocation against the API is added with the logout flow later;
    // clearing the client tokens already returns the user to a guest state.
    clearTokens();
    setTokens(null);
    setUser(null);
    setStatus("unauthenticated");
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, applySession, signOut }),
    [status, user, applySession, signOut],
  );

  // `tokens` is held in state so future refresh/session calls can read it;
  // referenced here to keep it part of the provider's lifecycle.
  void tokens;

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("Auth components must be inside AuthProvider.");
  return context;
}

"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { AuthSession, AuthUser, StoredTokens } from "../../types/auth";
import { AuthError, getSession, logout, refresh } from "../../lib/auth";
import {
  canCoordinateAcrossTabs, clearTokens, isNewerForSameSession, isSameSession,
  readTokens, subscribeToTokenChanges, tokensFromSession, withCommitLock, withRefreshLock, writeTokens,
} from "../../lib/tokenStorage";

type AuthStatus = "loading" | "verifying" | "authenticated" | "unauthenticated" | "error";
type SessionIdentity = Pick<StoredTokens, "sessionId" | "revision">;

export interface TokenHandle extends SessionIdentity {
  token: string;
}

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  applySession: (session: AuthSession) => Promise<void>;
  getAccessToken: (options?: { force?: boolean; forSession?: SessionIdentity }) => Promise<string | null>;
  peekToken: () => TokenHandle | null;
  ownsActiveSession: (handle: Pick<TokenHandle, "sessionId"> | null | undefined) => boolean;
  signOut: (forSession?: SessionIdentity) => Promise<void>;
  retryVerification: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const refreshSkewSeconds = 30;

function terminalRefreshFailure(error: unknown): boolean {
  return error instanceof AuthError && (
    error.code === "invalid_session" || [400, 401, 403].includes(error.status)
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<AuthUser | null>(null);
  const tokens = useRef<StoredTokens | null>(null);
  const generation = useRef(0);
  const pending = useRef<{ sessionId: string; promise: Promise<string | null> } | null>(null);

  const invalidate = useCallback(() => {
    generation.current += 1;
    pending.current = null;
  }, []);

  const setGuest = useCallback(() => {
    invalidate();
    tokens.current = null;
    setUser(null);
    setStatus("unauthenticated");
  }, [invalidate]);

  const ownsActiveSession = useCallback(
    (handle: Pick<TokenHandle, "sessionId"> | null | undefined) =>
      isSameSession(handle, tokens.current) && isSameSession(handle, readTokens()),
    [],
  );

  const endSession = useCallback((origin: SessionIdentity, exact: boolean) =>
    withCommitLock(async () => {
      const current = readTokens();
      if (!current || !ownsActiveSession(origin) || (exact && current.revision !== origin.revision)) {
        return null;
      }
      clearTokens();
      setGuest();
      return current;
    }), [ownsActiveSession, setGuest]);

  const runRefresh = useCallback((origin: SessionIdentity): Promise<string | null> => {
    if (!canCoordinateAcrossTabs()) {
      if (ownsActiveSession(origin)) setStatus("error");
      return Promise.resolve(null);
    }
    const inFlight = pending.current;
    if (inFlight?.sessionId === origin.sessionId) return inFlight.promise;
    const started = generation.current;

    const promise = withRefreshLock(async () => {
      const saved = readTokens();
      if (!saved || started !== generation.current || !ownsActiveSession(origin)) return null;

      // A storage event may have updated this tab while its lock request was queued.
      // Compare against the caller's original revision before spending any token.
      if (isNewerForSameSession(saved, origin)) {
        tokens.current = saved;
        return saved.accessToken;
      }

      let session: AuthSession;
      try {
        session = await refresh(saved.refreshToken);
      } catch (error) {
        if (started !== generation.current) return null;
        if (terminalRefreshFailure(error)) {
          await endSession(origin, true);
        } else {
          await withCommitLock(async () => {
            if (ownsActiveSession(origin) && readTokens()?.revision === origin.revision) {
              setStatus("error");
            }
          });
        }
        return null;
      }

      return withCommitLock(async () => {
        const current = readTokens();
        if (!current || started !== generation.current || !ownsActiveSession(origin)) return null;
        if (isNewerForSameSession(current, origin)) {
          tokens.current = current;
          return current.accessToken;
        }
        const rotated = tokensFromSession(session, {
          sessionId: origin.sessionId,
          revision: origin.revision + 1,
        });
        writeTokens(rotated);
        tokens.current = rotated;
        setUser(session.user);
        return rotated.accessToken;
      });
    }).catch(() => {
      if (ownsActiveSession(origin)) setStatus("error");
      return null;
    }).finally(() => {
      if (pending.current?.promise === promise) pending.current = null;
    });
    pending.current = { sessionId: origin.sessionId, promise };
    return promise;
  }, [endSession, ownsActiveSession]);

  const peekToken = useCallback((): TokenHandle | null => {
    const current = tokens.current;
    return current ? {
      token: current.accessToken,
      sessionId: current.sessionId,
      revision: current.revision,
    } : null;
  }, []);

  const getAccessToken = useCallback(async (
    { force = false, forSession }: { force?: boolean; forSession?: SessionIdentity } = {},
  ) => {
    const origin = forSession ?? tokens.current;
    const saved = readTokens();
    if (!origin || !saved || !ownsActiveSession(origin)) return null;
    tokens.current = saved;
    if (force && isNewerForSameSession(saved, origin)) return saved.accessToken;
    const nearExpiry = Math.floor(Date.now() / 1000) >= saved.expiresAt - refreshSkewSeconds;
    return force || nearExpiry ? runRefresh(saved) : saved.accessToken;
  }, [ownsActiveSession, runRefresh]);

  const applySession = useCallback((session: AuthSession) =>
    withCommitLock(async () => {
      const next = tokensFromSession(session);
      writeTokens(next);
      if (!isSameSession(next, readTokens())) throw new AuthError("Session storage is unavailable", 0);
      invalidate();
      tokens.current = next;
      setUser(session.user);
      setStatus("authenticated");
    }), [invalidate]);

  const verifySession = useCallback(async () => {
    const stored = readTokens();
    tokens.current = stored;
    if (!stored) {
      setGuest();
      return;
    }
    const started = generation.current;
    setStatus("verifying");
    const access = await getAccessToken({ forSession: stored });
    if (started !== generation.current || !ownsActiveSession(stored)) return;
    if (!access) {
      setStatus("error");
      return;
    }
    let sent = peekToken();
    if (!sent) return;

    try {
      let info;
      try {
        info = await getSession(access);
      } catch (error) {
        if (!(error instanceof AuthError) || error.code !== "token_expired") throw error;
        const renewed = await getAccessToken({ force: true, forSession: sent });
        if (!renewed || started !== generation.current || !ownsActiveSession(sent)) return;
        sent = peekToken() ?? sent;
        info = await getSession(renewed);
      }
      if (started !== generation.current || !ownsActiveSession(sent)) return;
      setUser({ id: info.user_id, email: info.email });
      setStatus("authenticated");
    } catch (error) {
      if (started !== generation.current || !ownsActiveSession(sent)) return;
      if (error instanceof AuthError && error.status === 401) {
        const cleared = await endSession(sent, true);
        if (!cleared && ownsActiveSession(sent)) setStatus("error");
      } else {
        setStatus("error");
      }
    }
  }, [endSession, getAccessToken, ownsActiveSession, peekToken, setGuest]);

  useEffect(() => {
    void verifySession();
    return subscribeToTokenChanges((next) => {
      const current = tokens.current;
      if (!next) {
        setGuest();
      } else if (isSameSession(next, current)) {
        if (isNewerForSameSession(next, current)) tokens.current = next;
      } else {
        invalidate();
        setUser(null);
        void verifySession();
      }
    });
  }, [invalidate, setGuest, verifySession]);

  const signOut = useCallback(async (forSession?: SessionIdentity) => {
    const origin = forSession ?? tokens.current;
    if (!origin) return;
    const former = await endSession(origin, false);
    if (!former) return;
    try {
      await logout(former.accessToken);
    } catch (error) {
      if (error instanceof AuthError && error.code === "token_expired" && canCoordinateAcrossTabs()) {
        // Only revoke credentials captured for the former session.
        await withRefreshLock(async () => {
          try {
            const renewed = await refresh(former.refreshToken);
            await logout(renewed.access_token);
          } catch {
            // The former session may already have expired or been revoked.
          }
        });
      }
    }
  }, [endSession]);

  return (
    <AuthContext.Provider value={{
      status, user, applySession, getAccessToken, peekToken, ownsActiveSession, signOut,
      retryVerification: () => { void verifySession(); },
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth must be used within AuthProvider");
  return auth;
}

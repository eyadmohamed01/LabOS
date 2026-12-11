"use client";

import { useCallback } from "react";
import { resolveApiRequestUrl } from "../lib/api";
import { runProtectedRequest } from "../lib/protectedRequest";
import { useAuth } from "../components/providers/AuthProvider";

// Re-exported so existing importers of the client keep a single entry point.
export { ApiClientError, isReplayable } from "../lib/protectedRequest";

// A fetch wrapper for the app's protected API routes. Binds the auth context
// and the configured safeguards to the React-free runProtectedRequest flow: it
// validates the destination against the configured API origin, attaches the
// current bearer token, and on a 401 refreshes once and retries — but only for
// a safe read, and only while the original session still owns the request.
//
// Usage: const api = useApiClient(); const res = await api("/api/projects");
export function useApiClient() {
  const { getAccessToken, peekToken, ownsActiveSession, signOut } = useAuth();

  return useCallback(
    (path: string, init: RequestInit = {}): Promise<Response> => {
      const send = (url: string, token: string) => {
        const headers = new Headers(init.headers);
        headers.set("Authorization", `Bearer ${token}`);
        // Reject unexpected cross-origin redirects rather than following them
        // with the Authorization header attached.
        return fetch(url, { ...init, headers, redirect: "error" });
      };
      return runProtectedRequest(
        {
          auth: { getAccessToken, peekToken, ownsActiveSession, signOut },
          resolveUrl: resolveApiRequestUrl,
          send,
        },
        path,
        init,
      );
    },
    [getAccessToken, peekToken, ownsActiveSession, signOut],
  );
}

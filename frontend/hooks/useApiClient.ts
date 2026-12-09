"use client";

import { useCallback } from "react";
import { resolveApiRequestUrl } from "../lib/api";
import { useAuth } from "../components/providers/AuthProvider";

// Thrown before any fetch when a protected call targets a destination outside
// the configured API, or when there is no session to authorize it with.
export class ApiClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApiClientError";
  }
}

// A fetch wrapper for the app's protected API routes. It validates the
// destination against the configured API origin, attaches the current bearer
// token, and on a 401 refreshes once and retries. A request to a disallowed
// destination, or without a session, never reaches fetch.
//
// Usage: const api = useApiClient(); const res = await api("/api/projects");
export function useApiClient() {
  const { getAccessToken, signOut } = useAuth();

  return useCallback(
    async (path: string, init: RequestInit = {}): Promise<Response> => {
      // Only root-relative /api paths on the configured origin are allowed, so
      // a bearer token is never sent to an unexpected host.
      const url = resolveApiRequestUrl(path);
      if (!url) {
        throw new ApiClientError(
          `Refusing to call a destination outside the configured API: ${path}`,
        );
      }

      const send = (token: string) => {
        const headers = new Headers(init.headers);
        headers.set("Authorization", `Bearer ${token}`);
        // Reject unexpected cross-origin redirects rather than following them
        // with the Authorization header attached.
        return fetch(url, { ...init, headers, redirect: "error" });
      };

      // Fail early when a protected call has no session to authorize it.
      const token = await getAccessToken();
      if (!token) {
        throw new ApiClientError("No active session for a protected request.");
      }
      let response = await send(token);

      // A 401 can mean the token expired between the pre-flight check and the
      // call reaching the server, or that it was revoked server-side while the
      // client clock still considered it valid. Force a refresh (not just the
      // expiry-based check) so the retry uses a genuinely new token rather than
      // replaying the rejected one.
      if (response.status === 401) {
        const fresh = await getAccessToken({ force: true });
        if (fresh) {
          response = await send(fresh);
        }
        // Still unauthorized after a forced refresh: the session is no longer
        // valid, so return the user to a guest state.
        if (response.status === 401) {
          await signOut();
        }
      }

      return response;
    },
    [getAccessToken, signOut],
  );
}

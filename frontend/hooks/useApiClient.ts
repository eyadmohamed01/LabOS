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
  const { getAccessToken, peekToken, signOut } = useAuth();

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
      // Remember the version of the token we send, so a delayed 401 can tell
      // whether the token was already rotated by another request.
      const snapshot = peekToken();
      const token = snapshot?.token ?? (await getAccessToken());
      if (!token) {
        throw new ApiClientError("No active session for a protected request.");
      }
      const sentVersion = snapshot?.version;
      let response = await send(token);

      // A 401 can mean the token expired or was revoked. Resolve a fresh token
      // once: if a rotation already happened since we sent ours (another
      // request refreshed concurrently), getAccessToken reuses that newer token
      // via knownVersion; otherwise it performs the single shared refresh. So
      // staggered 401s share one rotation instead of each forcing their own
      // (blocker 07). The retry runs at most once.
      //
      // Note: this retry re-sends the original request. That is safe for
      // idempotent methods; a caller issuing a non-idempotent write that must
      // not be duplicated under a rotated token should handle replay/idempotency
      // explicitly (e.g. an idempotency key) rather than rely on this retry.
      if (response.status === 401) {
        const fresh = await getAccessToken({
          force: true,
          knownVersion: sentVersion,
        });
        if (fresh) {
          response = await send(fresh);
        }
        // Still unauthorized after one refreshed attempt: the session is no
        // longer valid, so return the user to a guest state.
        if (response.status === 401) {
          await signOut();
        }
      }

      return response;
    },
    [getAccessToken, peekToken, signOut],
  );
}

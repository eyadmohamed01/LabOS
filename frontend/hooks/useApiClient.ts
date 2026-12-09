"use client";

import { useCallback } from "react";
import { resolveApiBaseUrl } from "../lib/api";
import { useAuth } from "../components/providers/AuthProvider";

// A fetch wrapper for the app's protected API routes. It attaches the current
// bearer token (refreshing first if near expiry) and, when the backend reports
// an expired token mid-request, refreshes once and retries the call.
//
// Usage: const api = useApiClient(); const res = await api("/api/projects");
export function useApiClient() {
  const { getAccessToken, signOut } = useAuth();

  return useCallback(
    async (path: string, init: RequestInit = {}): Promise<Response> => {
      const base = resolveApiBaseUrl();
      const url = path.startsWith("http")
        ? path
        : `${base}${path.startsWith("/") ? "" : "/"}${path}`;

      const send = (token: string | null) => {
        const headers = new Headers(init.headers);
        if (token) headers.set("Authorization", `Bearer ${token}`);
        return fetch(url, { ...init, headers });
      };

      let token = await getAccessToken();
      let response = await send(token);

      // A 401 can mean the token expired between the pre-flight check and the
      // call reaching the server, or that it was revoked server-side while the
      // client clock still considered it valid. Force a refresh (not just the
      // expiry-based check) so the retry uses a genuinely new token rather than
      // replaying the rejected one.
      if (response.status === 401) {
        token = await getAccessToken({ force: true });
        if (token) {
          response = await send(token);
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

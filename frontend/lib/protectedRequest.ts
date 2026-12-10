import type { TokenHandle } from "../components/providers/AuthProvider";

// Thrown before any fetch when a protected call targets a destination outside
// the configured API, or when there is no session to authorize it with.
export class ApiClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApiClientError";
  }
}

// HTTP methods safe to replay automatically. A 401 retry re-sends the original
// request, which is only acceptable for reads with no side effects. Writes are
// left unreplayed by default (finding 07, replay rule); a caller that needs a
// write replayed must drive it with an idempotency contract itself.
const replayableMethods = new Set(["GET", "HEAD", "OPTIONS"]);

// Whether a request may be re-sent automatically after a 401. Defaults to GET
// when no method is given, matching fetch.
export function isReplayable(init: RequestInit): boolean {
  const method = (init.method ?? "GET").toUpperCase();
  return replayableMethods.has(method);
}

// The auth operations the protected-request flow depends on. Mirrors the subset
// of the AuthProvider context the client uses, so the flow can be driven in
// isolation under test.
export interface ProtectedRequestAuth {
  getAccessToken: (options?: {
    force?: boolean;
    forSession?: Pick<TokenHandle, "sessionId" | "revision">;
  }) => Promise<string | null>;
  peekToken: () => TokenHandle | null;
  ownsActiveSession: (
    handle: Pick<TokenHandle, "sessionId"> | null | undefined,
  ) => boolean;
  signOut: (forSession?: Pick<TokenHandle, "sessionId" | "revision">) => Promise<void>;
}

// Everything runProtectedRequest needs from its environment. Passed in so the
// flow carries no React or module-level coupling and can be exercised directly.
export interface ProtectedRequestDeps {
  auth: ProtectedRequestAuth;
  // Validate a caller path against the configured API origin, returning the
  // absolute URL or null for a disallowed destination.
  resolveUrl: (path: string) => string | null;
  // Perform the network call for a resolved URL with the given bearer token.
  send: (url: string, token: string) => Promise<Response>;
}

// Core of the authenticated fetch wrapper, independent of React. It validates
// the destination, attaches the current bearer token, and on a 401 refreshes
// once and retries — but only for a safe read, and only while the original
// session still owns the request (findings 04 and 07).
export async function runProtectedRequest(
  deps: ProtectedRequestDeps,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const { auth, resolveUrl, send } = deps;

  // Only root-relative /api paths on the configured origin are allowed, so a
  // bearer token is never sent to an unexpected host.
  const url = resolveUrl(path);
  if (!url) {
    throw new ApiClientError(
      `Refusing to call a destination outside the configured API: ${path}`,
    );
  }

  // Run the expiry check BEFORE dispatch: getAccessToken refreshes a
  // near-expiry token up front, so the request usually goes out with a valid
  // token rather than relying on the 401 path (finding 07).
  const initial = auth.peekToken();
  if (!initial) throw new ApiClientError("No active session for a protected request.");
  const freshToken = await auth.getAccessToken({ forSession: initial });
  if (!freshToken) {
    throw new ApiClientError("No active session for a protected request.");
  }

  // Capture the session identity of the token we actually send, so a delayed
  // 401 can confirm the ORIGINAL session still owns this request before
  // touching tokens or signing anyone out. A new sign-in or account swap
  // mid-flight changes the id, and any work bound to the old id stops.
  const sent = auth.peekToken();
  if (!sent || sent.sessionId !== initial.sessionId || !auth.ownsActiveSession(sent)) {
    throw new ApiClientError("No active session for a protected request.");
  }
  let response = await send(url, sent.token);

  // A 401 can mean the token expired or was revoked. Resolve a fresh token
  // once, bound to the session that owned the request.
  if (response.status === 401) {
    // The session that sent this request may have been replaced (peer-tab
    // sign-in, account swap) while the request was in flight. If so, this 401
    // belongs to a session that no longer owns the client: do not refresh,
    // retry, or sign out the new session (finding 07).
    if (!auth.ownsActiveSession(sent)) {
      return response;
    }

    // Only safe reads are replayed automatically. For a write, surface the 401
    // to the caller without re-sending it under a rotated token.
    if (!isReplayable(init)) {
      return response;
    }

    // Resolve a fresh token for THIS session only: getAccessToken reuses a
    // newer same-session pair if a rotation already happened (another request
    // or a peer tab), otherwise joins the single shared refresh. Staggered
    // 401s therefore share one rotation and retry at most once.
    const fresh = await auth.getAccessToken({ force: true, forSession: sent });

    // Re-check ownership before retrying: the session may have changed while
    // we refreshed. Only retry when the original session is still ours.
    if (fresh && auth.ownsActiveSession(sent)) {
      response = await send(url, fresh);
    }

    // Still unauthorized after one refreshed attempt, and the session that
    // failed is still the live one: the session is no longer valid, so return
    // the user to a guest state. If ownership moved on, leave the new session
    // untouched.
    if (fresh && response.status === 401 && auth.ownsActiveSession(sent)) {
      await auth.signOut(sent);
    }
  }

  if (response.ok && !auth.ownsActiveSession(sent)) {
    throw new ApiClientError("The session changed while the request was in progress.");
  }
  return response;
}

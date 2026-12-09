import { resolveApiBaseUrl } from "./api";
import type {
  AuthCredentials,
  AuthSession,
  RegisterResult,
  SessionInfo,
} from "../types/auth";

// Thrown for any non-2xx auth response. `status` lets callers distinguish
// validation errors (422) from rejected credentials (400) and others.
// A status of 0 means the request never reached the server.
export class AuthError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}

function authUrl(path: string): string {
  // resolveApiBaseUrl() returns "" in production so requests stay same-origin.
  return `${resolveApiBaseUrl()}/api/auth/${path}`;
}

// FastAPI returns errors as { detail: string } or { detail: [{ msg }] } (422).
async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      detail?: string | { msg?: string }[];
    };
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail) && body.detail[0]?.msg) {
      return body.detail[0].msg as string;
    }
  } catch {
    /* Fall through to a generic message when the body is not JSON. */
  }
  return "Something went wrong. Please try again.";
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  accessToken?: string;
}

// Low-level call to an /api/auth/* endpoint. Returns the parsed JSON body,
// or null for a 204 (used by logout). Throws AuthError on failure.
async function authRequest<T>(
  path: string,
  { method = "POST", body, accessToken }: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  let response: Response;
  try {
    response = await fetch(authUrl(path), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    // Network failure, CORS, or the API being unreachable.
    throw new AuthError("Cannot reach the server. Check your connection.", 0);
  }

  if (!response.ok) {
    throw new AuthError(await readErrorMessage(response), response.status);
  }

  // 204 No Content (logout) has no body to parse.
  if (response.status === 204) return null as T;
  return (await response.json()) as T;
}

export function login(credentials: AuthCredentials): Promise<AuthSession> {
  return authRequest<AuthSession>("login", { body: credentials });
}

export function register(
  credentials: AuthCredentials,
): Promise<RegisterResult> {
  return authRequest<RegisterResult>("register", { body: credentials });
}

// Exchange a refresh token for a new session. The backend invalidates the old
// refresh token, so the caller must store both new tokens from the response.
export function refresh(refreshToken: string): Promise<AuthSession> {
  return authRequest<AuthSession>("refresh", {
    body: { refresh_token: refreshToken },
  });
}

// Revoke the current session. Needs the access token; succeeds with 204.
export function logout(accessToken: string): Promise<null> {
  return authRequest<null>("logout", { accessToken });
}

// The backend's view of the current bearer token (current user / session).
export function getSession(accessToken: string): Promise<SessionInfo> {
  return authRequest<SessionInfo>("session", {
    method: "GET",
    accessToken,
  });
}

import { resolveApiBaseUrl } from "./api";
import type {
  AuthCredentials,
  AuthSession,
  RegisterResult,
} from "../types/auth";

// Thrown for any non-2xx auth response. `status` lets callers distinguish
// validation errors (422) from rejected credentials (400) and others.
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

async function postJson<T>(path: string, body: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(authUrl(path), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    // Network failure, CORS, or the API being unreachable.
    throw new AuthError("Cannot reach the server. Check your connection.", 0);
  }

  if (!response.ok) {
    throw new AuthError(await readErrorMessage(response), response.status);
  }

  return (await response.json()) as T;
}

export function login(credentials: AuthCredentials): Promise<AuthSession> {
  return postJson<AuthSession>("login", credentials);
}

export function register(
  credentials: AuthCredentials,
): Promise<RegisterResult> {
  return postJson<RegisterResult>("register", credentials);
}

// Thin fetch client for the backend's /api/calendar-sync routes. Types mirror backend/app/schemas/calendar_sync.py.

import { resolveApiBaseUrl } from "./api";
import { authorizationHeaders } from "./session";
import type { InviteRequest, ProviderGuess, SyncProvider } from "./calendarSync";
import type { TimelineItem } from "../types/dashboard";

export interface ProviderStatus {
  id: SyncProvider;
  label: string;
  /** The server has OAuth credentials for it. */
  configured: boolean;
  /** This user linked an account. */
  connected: boolean;
  account_email: string;
}

export interface ProvidersResponse {
  providers: ProviderStatus[];
  email_invites_configured: boolean;
}

export interface DetectResponse {
  provider: ProviderGuess;
  basis: "domain" | "mx" | "none";
  supported: boolean;
  message: string;
}

export interface PullResponse {
  provider: SyncProvider;
  events: TimelineItem[];
  skipped: number;
  truncated?: boolean;
}

export interface InviteResponse {
  method: SyncProvider | "email";
  sentTo: string[];
  externalId?: string | null;
  warnings: string[];
  rejected?: string[];
}

export class SyncError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${resolveApiBaseUrl()}/api/calendar-sync${path}`, {
      ...init,
      credentials: "include", // The OAuth start route sets the cookie that the callback checks.
      headers: { "Content-Type": "application/json", ...(await authorizationHeaders()), ...init?.headers },
    });
  } catch {
    throw new SyncError("The LabOS server could not be reached.", 0);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { detail?: unknown } | null;
    throw new SyncError(typeof body?.detail === "string" ? body.detail : "Calendar sync failed.", response.status);
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

export const calendarSyncApi = {
  providers: () => call<ProvidersResponse>("/providers"),
  detect: (email: string) => call<DetectResponse>("/detect", post({ email })),
  authorizationUrl: (provider: SyncProvider, email: string) =>
    call<{ authorization_url: string }>(`/oauth/${provider}/start?email=${encodeURIComponent(email)}`).then(
      (result) => result.authorization_url,
    ),
  disconnect: (provider: SyncProvider) => call<void>(`/connections/${provider}`, { method: "DELETE" }),
  pull: (provider: SyncProvider, start: string, end: string) =>
    call<PullResponse>("/pull", post({ provider, start, end })),
  invite: (request: InviteRequest) => call<InviteResponse>("/invites", post(request)),
};

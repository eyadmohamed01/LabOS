// Thin fetch client for the backend's /api/calendar-sync routes. Types mirror backend/app/schemas/calendar_sync.py.

import { resolveApiBaseUrl } from "./api";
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
}

export interface InviteResponse {
  method: SyncProvider | "email";
  sentTo: string[];
  externalId?: string | null;
  warnings: string[];
}

export class SyncError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(path: string, userId: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${resolveApiBaseUrl()}/api/calendar-sync${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", "X-LabOS-User": userId, ...init?.headers },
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
  providers: (user: string) => call<ProvidersResponse>("/providers", user),
  detect: (user: string, email: string) => call<DetectResponse>("/detect", user, post({ email })),
  authorizationUrl: (user: string, provider: SyncProvider, email: string) =>
    call<{ authorization_url: string }>(
      `/oauth/${provider}/start?email=${encodeURIComponent(email)}`,
      user,
    ).then((result) => result.authorization_url),
  disconnect: (user: string, provider: SyncProvider) =>
    call<void>(`/connections/${provider}`, user, { method: "DELETE" }),
  pull: (user: string, provider: SyncProvider, start: string, end: string) =>
    call<PullResponse>("/pull", user, post({ provider, start, end })),
  invite: (user: string, request: InviteRequest) => call<InviteResponse>("/invites", user, post(request)),
};

export function getConfiguredApiBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");
}

export function resolveApiBaseUrl(): string {
  const configured = getConfiguredApiBaseUrl();
  if (!configured || typeof window === "undefined") {
    return configured;
  }

  const hostname = window.location.hostname;
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return configured;
  }

  try {
    const url = new URL(configured);
    url.hostname = hostname;
    return url.origin;
  } catch {
    return configured;
  }
}

// Resolve a caller-supplied API path against the configured API origin and
// confirm the result stays on that origin under the `/api` prefix. Returns the
// absolute URL for an allowed destination, or null for anything else.
//
// Only root-relative `/api/...` paths are accepted. Absolute URLs, other-origin
// hosts, and paths outside `/api` are rejected so a bearer token is never
// attached to an unexpected destination (used by the authenticated fetch
// wrapper). When no API base is configured, requests are same-origin and
// validated against the page origin.
export function resolveApiRequestUrl(path: string): string | null {
  // Reject anything that is not a root-relative path (absolute URLs,
  // protocol-relative "//host", and empty input all fail this check).
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) {
    return null;
  }

  const base = resolveApiBaseUrl();
  // Same-origin in production (no base configured) needs a page origin to
  // resolve against; on the server there is no origin, so reject.
  const origin =
    base || (typeof window !== "undefined" ? window.location.origin : "");
  if (!origin) return null;

  let resolved: URL;
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
    resolved = new URL(path, originUrl);
  } catch {
    return null;
  }

  // The normalized path must stay on the API origin and under `/api`. Resolving
  // `path` against the origin collapses any `..` traversal before this check.
  if (resolved.origin !== originUrl.origin) return null;
  if (resolved.pathname !== "/api" && !resolved.pathname.startsWith("/api/")) {
    return null;
  }

  return resolved.toString();
}

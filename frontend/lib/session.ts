// Where API clients get the signed-in person's Supabase access token.
// The frontend has no sign-in screen yet. Whoever adds it registers the token source here, once.

type TokenSource = () => string | null | Promise<string | null>;

let source: TokenSource = () => null;

export function setAccessTokenSource(next: TokenSource): void {
  source = next;
}

export async function authorizationHeaders(): Promise<Record<string, string>> {
  const token = await source();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

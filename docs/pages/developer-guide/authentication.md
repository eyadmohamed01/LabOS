---
title: Authentication
---

# Authentication

LabOS accounts are email and password accounts in Supabase Auth. The FastAPI app exposes them at `/api/auth`. The browser does not have login screens yet. Call these routes from a future page, from Swagger, or with `curl`. The behavior those screens must show is in [Account access](../user-stories/account-access.md).

Supabase is the account server. LabOS data stays on the FastAPI routes. Do not send LabOS records through the Supabase Data API (`/rest/v1`).

## Configuration

Set these in `.env` at the repository root. Names and empty examples are in `.env.example`. See [Environment configuration](../getting-started/environment.md).

```bash
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Compose passes both values into the backend container. The frontend image does not receive them. Keep the publishable key out of any `NEXT_PUBLIC_` variable. Do not commit a secret key or a service-role key, and do not add either one to `.env`.

The API still starts when the values are empty. `GET /api/health` keeps working. Auth routes then return `503` with `Supabase auth is not configured`.

After changing `.env`, stop the stack and start it again. A running container keeps the environment it was given at startup.

In the Supabase dashboard, **Confirm email** changes registration:

- When confirmation is on, `POST /api/auth/register` creates the user and returns `confirmation_required: true` with `session: null`. Login answers `Invalid login credentials` until that address is confirmed.
- When confirmation is off, registration returns a session immediately.

## Where the code lives

| Path | What it does |
| --- | --- |
| `backend/app/api/auth.py` | Register, login, refresh, logout, and session routes. |
| `backend/app/api/deps.py` | `get_current_user`, for any route that needs a signed-in user. |
| `backend/app/core/jwt.py` | Checks the access-token signature against the project public keys. |
| `backend/app/services/supabase_auth.py` | Calls Supabase Auth. It does not read or write LabOS tables. |
| `backend/app/schemas/auth.py` | Request and response bodies. |
| `backend/app/core/errors.py` | Error codes, the error body, and redacted validation errors. |
| `backend/tests/test_auth.py` | Route and token tests. They do not create a user in the hosted project. |

## Register

`POST /api/auth/register`

```bash
curl -s -X POST http://localhost:8000/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@university.edu","password":"a-long-password"}'
```

In production the same path is `http://localhost/api/auth/register`, through Nginx.

The password must be at least 6 characters. A shorter one is rejected with `422` before Supabase is called. Supabase can still reject a longer password when the project rules are stricter. Both cases return the code `weak_password`. See [Errors](#errors) for the other codes.

When confirmation is off, the body contains a session:

```json
{
  "user": { "id": "user-uuid", "email": "ada@university.edu" },
  "session": {
    "access_token": "<jwt>",
    "refresh_token": "<refresh>",
    "token_type": "bearer",
    "expires_in": 3600,
    "expires_at": 1700000000,
    "user": { "id": "user-uuid", "email": "ada@university.edu" }
  },
  "confirmation_required": false
}
```

When confirmation is on, `session` is `null` and `confirmation_required` is `true`. The user object still has `id` and `email`. `email` can be `null` in any user object.

With confirmation on, Supabase answers an address that already has an account the same way as a new one, so the page cannot tell them apart. LabOS keeps that. With confirmation off, Supabase reports the duplicate and the route returns `email_already_registered`.

## Log in

`POST /api/auth/login`

```bash
curl -s -X POST http://localhost:8000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@university.edu","password":"a-long-password"}'
```

A successful body is the session object above: `access_token`, `refresh_token`, `token_type`, `expires_in`, `expires_at`, and `user`. Store the access token and the refresh token in the client. LabOS does not keep a second copy of the session.

A wrong password, an unknown address, and an unconfirmed address all return `400` with the code `invalid_credentials` and `Invalid login credentials`.

## Keep a session

The access token is a JWT. Every session that login, refresh, or registration returns has both fields:

- `expires_in` is the lifetime in seconds. It is always a positive integer.
- `expires_at` is the expiry as a Unix timestamp in seconds. It is never `null`.

LabOS keeps the `expires_at` that Supabase sends. When Supabase leaves it out, LabOS sets it to the backend's UTC Unix clock at the moment it received the session, plus `expires_in`. When Supabase sends neither a usable `expires_at` nor a positive `expires_in`, the route returns `502` with `auth_unavailable` and no tokens. A client whose clock is off should plan its refresh from `expires_in` rather than compare `expires_at` with its own clock.

Send it on later requests:

```http
Authorization: Bearer <access_token>
```

When a protected route returns `401` with the code `access_token_expired`, exchange the refresh token:

```bash
curl -s -X POST http://localhost:8000/api/auth/refresh \
  -H 'Content-Type: application/json' \
  -d '{"refresh_token":"<refresh>"}'
```

The response is a new session. Replace both stored tokens. Supabase accepts a refresh token once, so the previous refresh token cannot be sent again.

A client can refresh shortly before `expires_at`, or after the `401` above, and then retry the original request with the new access token. A refresh that returns `invalid_refresh_token` means the session is gone: sign the user out.

## Read the current user

`GET /api/auth/session`

```bash
curl -s http://localhost:8000/api/auth/session \
  -H 'Authorization: Bearer <access_token>'
```

```json
{
  "user_id": "user-uuid",
  "email": "ada@university.edu",
  "role": "authenticated",
  "expires_at": 1700000000
}
```

The values come from the verified token. This route does not load a database row.

## Log out

`POST /api/auth/logout` with the same `Authorization` header. A successful response is `204` and an empty body.

```bash
curl -s -o /dev/null -w '%{http_code}\n' \
  -X POST http://localhost:8000/api/auth/logout \
  -H 'Authorization: Bearer <access_token>'
```

That revokes the refresh token for this session. Sessions on other devices stay signed in. Discard both tokens in the client after the call.

The access token can still pass the signature check until `expires_at`. A refresh after logout fails, so the client cannot mint a new one.

If the access token is already expired, refresh once and then log out. A refresh that fails means the session is already gone.

Logout is idempotent. When the access token is still valid but Supabase no longer has its session, for example after a logout in another tab, the route still returns `204`.

## Protect an endpoint

Add `get_current_user` to the route. Register the router in `backend/app/api/router.py` the same way as the health route.

```python
from fastapi import APIRouter, Depends

from app.api.deps import AuthenticatedUser, get_current_user

router = APIRouter()


@router.get("/labs")
def list_labs(user: AuthenticatedUser = Depends(get_current_user)) -> dict[str, str]:
    return {"user_id": user.id}
```

Use `user.id` as the signed-in user. Do not accept a user id from the request body and treat it as already authenticated.

The dependency checks the bearer token locally:

| Result | Status | `code` | `detail` |
| --- | --- | --- | --- |
| Header missing | `401` | `invalid_access_token` | `Missing bearer token` |
| Signature, issuer, audience, or role rejected | `401` | `invalid_access_token` | `Invalid access token` |
| Expired | `401` | `access_token_expired` | `Access token expired` |
| `SUPABASE_URL` empty | `503` | `auth_unavailable` | `Supabase auth is not configured` |
| Public keys could not be fetched | `503` | `auth_unavailable` | `Could not verify access token` |

Every `401` from the dependency carries `WWW-Authenticate: Bearer`. A `503` does not.

The signature is checked against `{SUPABASE_URL}/auth/v1/.well-known/jwks.json`. The issuer must be `{SUPABASE_URL}/auth/v1`. The audience and the `role` claim must both be `authenticated`. Shared-secret tokens are rejected. The check caches the public keys for five minutes.

Ignore `user_metadata` when deciding what a user may do. In Supabase that object is editable by the user. Store authorization data somewhere the user cannot rewrite, such as a LabOS table keyed by `user.id`.

## Errors

Every error from an auth route has the same shape: a stable `code` to branch on and a `detail` to show or log. `detail` is a fixed LabOS sentence. The text Supabase sends is never forwarded.

```json
{ "code": "invalid_refresh_token", "detail": "Refresh token is invalid or expired" }
```

A request that fails validation on an auth route also has `errors`. Each entry holds only `loc`, `type`, and `msg`. Submitted values, including passwords and refresh tokens, are never in the response and are not logged:

```json
{
  "code": "weak_password",
  "detail": "Password does not meet the requirements",
  "errors": [{ "loc": ["body", "password"], "type": "string_too_short", "msg": "Too short" }]
}
```

Other routes keep the default FastAPI validation body.

| `code` | Status | When | Client action |
| --- | --- | --- | --- |
| `invalid_email` | `422` local, `400` from Supabase | The email field failed validation | Fix the field |
| `weak_password` | `422` | Registration password too short, too long, or rejected by the project rules | Fix the field |
| `email_already_registered` | `422` | Registration with confirmation off, and the address has an account | Offer login |
| `invalid_credentials` | `400` | Wrong password, unknown address, or unconfirmed address | Show one message for all three |
| `invalid_refresh_token` | `400` from Supabase, `422` local | Refresh token unknown, already used, revoked by logout, or malformed | Sign out |
| `access_token_expired` | `401` | Protected route with an expired access token | Refresh, then retry once |
| `invalid_access_token` | `401` | Protected route with a missing, malformed, or rejected access token | Sign out |
| `rate_limited` | `429` | Supabase rate limit | Retry later |
| `auth_unavailable` | `502` or `503` | Supabase or its public keys unreachable, not configured, or an unusable session | Retry later, keep the stored tokens |
| `validation_error` | `422` | Any other malformed auth request | Fix the request |
| `auth_request_failed` | Status from Supabase | A Supabase rejection LabOS does not map yet | Show a generic message |

## Try it

With `make dev` running and the two variables set, open http://localhost:8000/docs. In production, open http://localhost/docs. The **auth** tag lists the five routes. For logout and session, choose **Authorize** and paste the access token from login.

```bash
make test
```

`backend/tests/test_auth.py` covers registration, login, refresh, logout, and token checks with a stand-in for Supabase. `make test` does not need the hosted project.

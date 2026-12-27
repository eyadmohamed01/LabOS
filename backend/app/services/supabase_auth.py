"""Calls to Supabase Auth.

LabOS keeps its own REST API. These functions only create, refresh, and
revoke Auth sessions. They do not read or write database rows.
"""

import time

import httpx

from app.core import errors
from app.core.config import settings
from app.core.errors import ApiError
from app.schemas.auth import AuthSession, AuthUser, RegisterResponse

_SIGNUP = "signup"
_LOGIN = "login"
_REFRESH = "refresh"
_LOGOUT = "logout"

# Supabase `error_code` values (and OAuth `error` values) mapped to LabOS codes.
_PROVIDER_CODES = {
    "weak_password": errors.WEAK_PASSWORD,
    "user_already_exists": errors.EMAIL_ALREADY_REGISTERED,
    "email_exists": errors.EMAIL_ALREADY_REGISTERED,
    "email_address_invalid": errors.INVALID_EMAIL,
    "invalid_credentials": errors.INVALID_CREDENTIALS,
    # Keep Supabase's masking: an unconfirmed address looks like a wrong password.
    "email_not_confirmed": errors.INVALID_CREDENTIALS,
    "refresh_token_not_found": errors.INVALID_REFRESH_TOKEN,
    "refresh_token_already_used": errors.INVALID_REFRESH_TOKEN,
    "session_not_found": errors.INVALID_REFRESH_TOKEN,
    "session_expired": errors.INVALID_REFRESH_TOKEN,
    "over_request_rate_limit": errors.RATE_LIMITED,
    "over_email_send_rate_limit": errors.RATE_LIMITED,
}

# A generic rejection means different things per operation.
_GENERIC_REJECTION = {
    _LOGIN: errors.INVALID_CREDENTIALS,
    _REFRESH: errors.INVALID_REFRESH_TOKEN,
}


def register_with_password(email: str, password: str) -> RegisterResponse:
    payload = _post(_SIGNUP, "/signup", json={"email": email, "password": password})
    if _has_session(payload):
        session = _session_from(payload)
        return RegisterResponse(
            user=session.user,
            session=session,
            confirmation_required=False,
        )
    return RegisterResponse(
        user=_user_from(payload),
        session=None,
        confirmation_required=True,
    )


def login_with_password(email: str, password: str) -> AuthSession:
    payload = _post(
        _LOGIN,
        "/token",
        params={"grant_type": "password"},
        json={"email": email, "password": password},
    )
    return _session_from(payload)


def refresh_session(refresh_token: str) -> AuthSession:
    # Supabase rotates the refresh token. The caller must store the new one.
    payload = _post(
        _REFRESH,
        "/token",
        params={"grant_type": "refresh_token"},
        json={"refresh_token": refresh_token},
    )
    return _session_from(payload)


def logout(access_token: str) -> None:
    # local revokes the session for this access token only.
    # The access token itself stays valid until its exp claim.
    response = _request(
        "POST",
        "/logout",
        params={"scope": "local"},
        access_token=access_token,
    )
    # The access token already passed local verification. If Supabase no
    # longer knows its session (revoked in another tab, or already logged
    # out), the goal of logout is met, so treat it as success.
    if response.status_code in (401, 403, 404):
        return
    if response.status_code >= 400:
        raise _error_from(_LOGOUT, response)


def _post(operation: str, path: str, *, params: dict[str, str] | None = None, json: dict[str, str]) -> dict:
    response = _request("POST", path, params=params, json=json)
    if response.status_code >= 400:
        raise _error_from(operation, response)
    return _json_object(response)


def _request(
    method: str,
    path: str,
    *,
    params: dict[str, str] | None = None,
    json: dict[str, str] | None = None,
    access_token: str | None = None,
) -> httpx.Response:
    base_url, api_key = _configuration()
    headers = {"apikey": api_key, "Accept": "application/json"}
    if access_token is not None:
        headers["Authorization"] = f"Bearer {access_token}"
    try:
        with httpx.Client(timeout=10.0) as client:
            return client.request(
                method,
                f"{base_url}/auth/v1{path}",
                params=params,
                json=json,
                headers=headers,
            )
    except httpx.HTTPError as exc:
        raise ApiError(502, errors.AUTH_UNAVAILABLE) from exc


def _configuration() -> tuple[str, str]:
    base_url = settings.supabase_url.strip().rstrip("/")
    api_key = settings.supabase_publishable_key.strip()
    if not base_url or not api_key:
        raise ApiError(503, errors.AUTH_UNAVAILABLE, "Supabase auth is not configured")
    return base_url, api_key


def _error_from(operation: str, response: httpx.Response) -> ApiError:
    # Provider text is never forwarded. Only the mapped code picks the detail.
    if response.status_code >= 500:
        return ApiError(502, errors.AUTH_UNAVAILABLE)
    return ApiError(response.status_code, _provider_code(operation, response))


def _provider_code(operation: str, response: httpx.Response) -> str:
    try:
        payload = response.json()
    except ValueError:
        payload = None
    if not isinstance(payload, dict):
        payload = {}
    if isinstance(payload.get("weak_password"), dict):
        return errors.WEAK_PASSWORD
    for key in ("error_code", "error"):
        value = payload.get(key)
        if isinstance(value, str) and value in _PROVIDER_CODES:
            return _PROVIDER_CODES[value]
    if operation == _SIGNUP and payload.get("error_code") == "validation_failed" and _mentions_email(payload):
        return errors.INVALID_EMAIL
    if response.status_code == 429:
        return errors.RATE_LIMITED
    if operation in _GENERIC_REJECTION and response.status_code in (400, 401, 403, 404):
        return _GENERIC_REJECTION[operation]
    return errors.AUTH_REQUEST_FAILED


def _mentions_email(payload: dict) -> bool:
    message = payload.get("msg") or payload.get("error_description")
    return isinstance(message, str) and "email" in message.lower()


def _json_object(response: httpx.Response) -> dict:
    try:
        payload = response.json()
    except ValueError as exc:
        raise ApiError(502, errors.AUTH_UNAVAILABLE, "Supabase auth returned an unreadable response") from exc
    if not isinstance(payload, dict):
        raise ApiError(502, errors.AUTH_UNAVAILABLE, "Supabase auth returned an unreadable response")
    return payload


def _has_session(payload: dict) -> bool:
    access_token = payload.get("access_token")
    refresh_token = payload.get("refresh_token")
    return isinstance(access_token, str) and bool(access_token) and isinstance(refresh_token, str) and bool(refresh_token)


def _session_from(payload: dict) -> AuthSession:
    if not _has_session(payload):
        raise _incomplete("session")
    expires_in = payload.get("expires_in")
    if not _positive_int(expires_in):
        raise _incomplete("session")
    expires_at = payload.get("expires_at")
    if not _positive_int(expires_at):
        # Supabase omits expires_at in some responses. Derive it from the
        # server's UTC Unix clock at the moment the session was received.
        expires_at = _now() + expires_in
    token_type = payload.get("token_type")
    return AuthSession(
        access_token=payload["access_token"],
        refresh_token=payload["refresh_token"],
        token_type=token_type if isinstance(token_type, str) and token_type else "bearer",
        expires_in=expires_in,
        expires_at=expires_at,
        user=_user_from(payload),
    )


def _positive_int(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value > 0


def _now() -> int:
    return int(time.time())


def _incomplete(part: str) -> ApiError:
    return ApiError(502, errors.AUTH_UNAVAILABLE, f"Supabase auth returned an incomplete {part}")


def _user_from(payload: dict) -> AuthUser:
    source = payload["user"] if isinstance(payload.get("user"), dict) else payload
    user_id = source.get("id")
    if not isinstance(user_id, str) or not user_id:
        raise _incomplete("user")
    email = source.get("email")
    return AuthUser(id=user_id, email=email if isinstance(email, str) and email else None)

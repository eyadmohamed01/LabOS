import json
import logging
import time

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from jwt.exceptions import PyJWKClientConnectionError

from app.core.config import settings
from app.core.jwt import AccessTokenError, verify_access_token
from app.main import app
from app.schemas.auth import AuthSession, RegisterResponse

client = TestClient(app)
ISSUER = "https://example.supabase.co/auth/v1"


def test_health_stays_public() -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_openapi_contains_auth_routes() -> None:
    response = client.get("/openapi.json")
    assert response.status_code == 200
    paths = response.json()["paths"]
    assert "/api/auth/register" in paths
    assert "/api/auth/login" in paths
    assert "/api/auth/refresh" in paths
    assert "/api/auth/logout" in paths
    assert "/api/auth/session" in paths


def test_login_requires_configuration(monkeypatch) -> None:
    monkeypatch.setattr(settings, "supabase_url", "")
    monkeypatch.setattr(settings, "supabase_publishable_key", "")
    response = client.post(
        "/api/auth/login",
        json={"email": "ada@lab.test", "password": "secret12"},
    )
    assert response.status_code == 503
    assert response.json()["detail"] == "Supabase auth is not configured"


def test_register_rejects_a_short_password() -> None:
    response = client.post(
        "/api/auth/register",
        json={"email": "ada@lab.test", "password": "short"},
    )
    assert response.status_code == 422


def test_login_returns_the_session_without_user_metadata(monkeypatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/auth/v1/token"
        assert request.url.params["grant_type"] == "password"
        assert request.headers["apikey"] == "sb_publishable_test"
        assert "authorization" not in request.headers
        assert json.loads(request.content) == {"email": "ada@lab.test", "password": "secret12"}
        return httpx.Response(
            200,
            json={
                "access_token": "access-1",
                "refresh_token": "refresh-1",
                "token_type": "bearer",
                "expires_in": 3600,
                "expires_at": 1_700_000_000,
                "user": {
                    "id": "user-1",
                    "email": "ada@lab.test",
                    "app_metadata": {"provider": "email"},
                    "user_metadata": {"name": "Ada"},
                },
            },
        )

    _configure(monkeypatch)
    _transport(monkeypatch, handler)
    response = client.post(
        "/api/auth/login",
        json={"email": "ada@lab.test", "password": "secret12"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["access_token"] == "access-1"
    assert body["refresh_token"] == "refresh-1"
    assert body["expires_in"] == 3600
    assert body["user"] == {"id": "user-1", "email": "ada@lab.test"}
    assert "user_metadata" not in response.text
    assert "app_metadata" not in response.text


def test_login_reports_invalid_credentials(monkeypatch) -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            400,
            json={"error": "invalid_grant", "error_description": "Invalid login credentials"},
        )

    _configure(monkeypatch)
    _transport(monkeypatch, handler)
    response = client.post(
        "/api/auth/login",
        json={"email": "ada@lab.test", "password": "wrong-password"},
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "Invalid login credentials"


def test_register_without_a_session_requires_confirmation(monkeypatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/auth/v1/signup"
        return httpx.Response(
            200,
            json={
                "id": "user-2",
                "email": "ada@lab.test",
                "user_metadata": {"name": "Ada"},
            },
        )

    _configure(monkeypatch)
    _transport(monkeypatch, handler)
    response = client.post(
        "/api/auth/register",
        json={"email": "ada@lab.test", "password": "secret12"},
    )
    assert response.status_code == 200
    assert response.json() == {
        "user": {"id": "user-2", "email": "ada@lab.test"},
        "session": None,
        "confirmation_required": True,
    }


def test_register_returns_a_session_when_confirmation_is_off(monkeypatch) -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=_session_payload())

    _configure(monkeypatch)
    _transport(monkeypatch, handler)
    response = client.post(
        "/api/auth/register",
        json={"email": "ada@lab.test", "password": "secret12"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["confirmation_required"] is False
    assert body["session"]["access_token"] == "access-1"
    assert body["session"]["user"] == {"id": "user-1", "email": "ada@lab.test"}


def test_refresh_asks_supabase_to_rotate_the_token(monkeypatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.params["grant_type"] == "refresh_token"
        assert json.loads(request.content) == {"refresh_token": "refresh-1"}
        payload = _session_payload()
        payload["access_token"] = "access-2"
        payload["refresh_token"] = "refresh-2"
        return httpx.Response(200, json=payload)

    _configure(monkeypatch)
    _transport(monkeypatch, handler)
    response = client.post("/api/auth/refresh", json={"refresh_token": "refresh-1"})
    assert response.status_code == 200
    assert response.json()["access_token"] == "access-2"
    assert response.json()["refresh_token"] == "refresh-2"


def test_logout_revokes_only_the_current_session(monkeypatch) -> None:
    seen: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["path"] = request.url.path
        seen["scope"] = request.url.params["scope"]
        seen["authorization"] = request.headers["authorization"]
        return httpx.Response(204)

    _configure(monkeypatch)
    _transport(monkeypatch, handler)
    _accept_token(monkeypatch, user_id="user-1", email="ada@lab.test")
    response = client.post("/api/auth/logout", headers={"Authorization": "Bearer signed-token"})
    assert response.status_code == 204
    assert response.content == b""
    assert seen == {
        "path": "/auth/v1/logout",
        "scope": "local",
        "authorization": "Bearer signed-token",
    }


def test_logout_and_session_reject_a_missing_token() -> None:
    assert client.post("/api/auth/logout").status_code == 401
    assert client.get("/api/auth/session").status_code == 401
    assert client.get("/api/auth/session").json()["detail"] == "Missing bearer token"


def test_session_returns_verified_claims_only(monkeypatch) -> None:
    private_key = ec.generate_private_key(ec.SECP256R1())
    _trust(monkeypatch, private_key.public_key())
    token = _sign(private_key, user_metadata={"name": "Ada"})
    response = client.get("/api/auth/session", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 200
    body = response.json()
    assert body == {
        "user_id": "user-1",
        "email": "ada@lab.test",
        "role": "authenticated",
        "expires_at": body["expires_at"],
    }
    assert "user_metadata" not in body
    assert body["expires_at"] > int(time.time())


def test_session_rejects_a_token_signed_by_another_key(monkeypatch) -> None:
    trusted = ec.generate_private_key(ec.SECP256R1())
    attacker = ec.generate_private_key(ec.SECP256R1())
    _trust(monkeypatch, trusted.public_key())
    token = _sign(attacker)
    response = client.get("/api/auth/session", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid access token"


def test_session_reports_an_expired_token(monkeypatch) -> None:
    private_key = ec.generate_private_key(ec.SECP256R1())
    _trust(monkeypatch, private_key.public_key())
    token = _sign(private_key, exp=int(time.time()) - 60)
    response = client.get("/api/auth/session", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401
    assert response.json()["detail"] == "Access token expired"


def test_session_rejects_a_token_for_another_project(monkeypatch) -> None:
    private_key = ec.generate_private_key(ec.SECP256R1())
    _trust(monkeypatch, private_key.public_key())
    token = _sign(private_key, issuer="https://other.supabase.co/auth/v1")
    response = client.get("/api/auth/session", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401


def test_session_rejects_a_non_authenticated_role(monkeypatch) -> None:
    private_key = ec.generate_private_key(ec.SECP256R1())
    _trust(monkeypatch, private_key.public_key())
    token = _sign(private_key, role="anon")
    response = client.get("/api/auth/session", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401


def test_verifier_reports_when_the_jwks_cannot_be_fetched(monkeypatch) -> None:
    class OfflineClient:
        def get_signing_key_from_jwt(self, _token: str):
            raise PyJWKClientConnectionError("offline")

    monkeypatch.setattr(settings, "supabase_url", "https://example.supabase.co")
    monkeypatch.setattr("app.core.jwt.jwks_client_for", lambda _url: OfflineClient())
    try:
        verify_access_token("header.payload.signature")
    except AccessTokenError as exc:
        assert exc.status_code == 503
        assert exc.message == "Could not verify access token"
    else:
        raise AssertionError("expected AccessTokenError")


def test_upstream_failure_is_a_bad_gateway(monkeypatch) -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"msg": "internal"})

    _configure(monkeypatch)
    _transport(monkeypatch, handler)
    response = client.post(
        "/api/auth/login",
        json={"email": "ada@lab.test", "password": "secret12"},
    )
    assert response.status_code == 502
    assert response.json() == {"code": "auth_unavailable", "detail": "Supabase auth is unavailable"}
    assert "internal" not in response.text


# --- 01: validation errors never echo credentials -------------------------

SECRET_PASSWORD = "Synthetic-Secret-9f3k"
SECRET_REFRESH = "synthetic-refresh-" + "z" * 4096


@pytest.mark.parametrize(
    ("path", "body", "field", "error_type", "code"),
    [
        ("/api/auth/register", {"email": "ada@lab.test", "password": "Sy9f3"}, "password", "string_too_short", "weak_password"),
        ("/api/auth/register", {"email": "ada@lab.test", "password": SECRET_PASSWORD * 10}, "password", "string_too_long", "weak_password"),
        ("/api/auth/login", {"email": "ada@lab.test", "password": SECRET_PASSWORD * 10}, "password", "string_too_long", "validation_error"),
        ("/api/auth/login", {"email": "a", "password": SECRET_PASSWORD}, "email", "string_too_short", "invalid_email"),
        ("/api/auth/refresh", {"refresh_token": SECRET_REFRESH}, "refresh_token", "string_too_long", "invalid_refresh_token"),
    ],
)
def test_auth_validation_errors_omit_submitted_values(caplog, path, body, field, error_type, code) -> None:
    caplog.set_level(logging.DEBUG)
    response = client.post(path, json=body)
    assert response.status_code == 422
    payload = response.json()
    assert payload["code"] == code
    assert isinstance(payload["detail"], str)
    assert {"loc": ["body", field], "type": error_type, "msg": payload["errors"][0]["msg"]} in payload["errors"]
    for error in payload["errors"]:
        assert set(error) == {"loc", "type", "msg"}
    secrets = [value for key, value in body.items() if key in ("password", "refresh_token")]
    for secret in secrets:
        assert secret[:12] not in response.text
        assert secret[:12] not in caplog.text
    assert "input" not in response.text
    assert "ctx" not in response.text


def test_auth_validation_error_for_missing_fields_and_bad_json() -> None:
    response = client.post("/api/auth/login", json={"email": "ada@lab.test"})
    assert response.status_code == 422
    assert response.json()["errors"] == [{"loc": ["body", "password"], "type": "missing", "msg": "Field required"}]

    raw = '{"email": "ada@lab.test", "password": "' + SECRET_PASSWORD + '"'
    response = client.post("/api/auth/login", content=raw, headers={"Content-Type": "application/json"})
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    assert SECRET_PASSWORD not in response.text


def test_validation_on_other_routes_keeps_the_fastapi_shape() -> None:
    from fastapi import APIRouter
    from pydantic import BaseModel

    class Echo(BaseModel):
        value: int

    router = APIRouter()

    @router.post("/api/test-echo")
    def echo(body: Echo) -> dict:
        return {"value": body.value}

    app.include_router(router)
    try:
        response = client.post("/api/test-echo", json={"value": "not-a-number"})
    finally:
        app.router.routes = [route for route in app.router.routes if getattr(route, "path", "") != "/api/test-echo"]
    assert response.status_code == 422
    assert response.json()["detail"][0]["input"] == "not-a-number"


# --- 02: stable error codes -----------------------------------------------


@pytest.mark.parametrize(
    ("status", "provider", "expected_status", "code"),
    [
        (422, {"code": 422, "error_code": "user_already_exists", "msg": "User already registered"}, 422, "email_already_registered"),
        (422, {"code": 422, "error_code": "email_exists", "msg": "Email address already exists"}, 422, "email_already_registered"),
        (400, {"code": 400, "error_code": "email_address_invalid", "msg": "Email address \"x\" is invalid"}, 400, "invalid_email"),
        (400, {"code": 400, "error_code": "validation_failed", "msg": "Unable to validate email address: invalid format"}, 400, "invalid_email"),
        (
            422,
            {"code": 422, "error_code": "weak_password", "msg": "Password is known to be weak", "weak_password": {"reasons": ["pwned"]}},
            422,
            "weak_password",
        ),
        (429, {"code": 429, "error_code": "over_email_send_rate_limit", "msg": "rate limit"}, 429, "rate_limited"),
        (400, {"code": 400, "error_code": "something_new", "msg": "Provider says Synthetic-Secret-9f3k"}, 400, "auth_request_failed"),
        (400, ["not", "an", "object"], 400, "auth_request_failed"),
        (503, {"msg": "upstream down"}, 502, "auth_unavailable"),
    ],
)
def test_register_maps_provider_errors_to_codes(monkeypatch, status, provider, expected_status, code) -> None:
    _configure(monkeypatch)
    _transport(monkeypatch, lambda _request: httpx.Response(status, json=provider))
    response = client.post("/api/auth/register", json={"email": "ada@lab.test", "password": SECRET_PASSWORD})
    assert response.status_code == expected_status
    body = response.json()
    assert body["code"] == code
    assert body["detail"] == _safe_detail(code)
    assert SECRET_PASSWORD not in response.text
    assert "msg" not in body


def test_register_with_confirmation_keeps_provider_masking(monkeypatch) -> None:
    # With confirmation on, Supabase answers an existing address like a new one.
    _configure(monkeypatch)
    _transport(monkeypatch, lambda _request: httpx.Response(200, json={"id": "fake-user", "email": "ada@lab.test"}))
    response = client.post("/api/auth/register", json={"email": "ada@lab.test", "password": SECRET_PASSWORD})
    assert response.status_code == 200
    assert response.json()["confirmation_required"] is True
    assert response.json()["session"] is None


def test_register_without_confirmation_reports_a_duplicate(monkeypatch) -> None:
    _configure(monkeypatch)
    _transport(
        monkeypatch,
        lambda _request: httpx.Response(422, json={"code": 422, "error_code": "user_already_exists", "msg": "User already registered"}),
    )
    response = client.post("/api/auth/register", json={"email": "ada@lab.test", "password": SECRET_PASSWORD})
    assert response.status_code == 422
    assert response.json() == {"code": "email_already_registered", "detail": _safe_detail("email_already_registered")}


@pytest.mark.parametrize(
    "provider",
    [
        {"error": "invalid_grant", "error_description": "Invalid login credentials"},
        {"code": 400, "error_code": "invalid_credentials", "msg": "Invalid login credentials"},
        {"code": 400, "error_code": "email_not_confirmed", "msg": "Email not confirmed"},
    ],
)
def test_login_masks_the_failure_reason(monkeypatch, provider) -> None:
    _configure(monkeypatch)
    _transport(monkeypatch, lambda _request: httpx.Response(400, json=provider))
    response = client.post("/api/auth/login", json={"email": "ada@lab.test", "password": SECRET_PASSWORD})
    assert response.status_code == 400
    assert response.json() == {"code": "invalid_credentials", "detail": "Invalid login credentials"}


@pytest.mark.parametrize(
    "provider",
    [
        {"error": "invalid_grant", "error_description": "Invalid Refresh Token: Already Used"},
        {"code": 400, "error_code": "refresh_token_already_used", "msg": "Invalid Refresh Token: Already Used"},
        {"code": 400, "error_code": "refresh_token_not_found", "msg": "Invalid Refresh Token: Refresh Token Not Found"},
    ],
)
def test_refresh_rejection_has_its_own_code(monkeypatch, provider) -> None:
    _configure(monkeypatch)
    _transport(monkeypatch, lambda _request: httpx.Response(400, json=provider))
    response = client.post("/api/auth/refresh", json={"refresh_token": "synthetic-refresh"})
    assert response.status_code == 400
    assert response.json() == {"code": "invalid_refresh_token", "detail": _safe_detail("invalid_refresh_token")}
    assert "synthetic-refresh" not in response.text


def test_network_failure_is_auth_unavailable(monkeypatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("offline", request=request)

    _configure(monkeypatch)
    _transport(monkeypatch, handler)
    response = client.post("/api/auth/refresh", json={"refresh_token": "synthetic-refresh"})
    assert response.status_code == 502
    assert response.json() == {"code": "auth_unavailable", "detail": "Supabase auth is unavailable"}


def test_missing_configuration_is_auth_unavailable(monkeypatch) -> None:
    monkeypatch.setattr(settings, "supabase_url", "")
    monkeypatch.setattr(settings, "supabase_publishable_key", "")
    response = client.post("/api/auth/login", json={"email": "ada@lab.test", "password": SECRET_PASSWORD})
    assert response.status_code == 503
    assert response.json() == {"code": "auth_unavailable", "detail": "Supabase auth is not configured"}
    response = client.get("/api/auth/session", headers={"Authorization": "Bearer header.payload.signature"})
    assert response.status_code == 503
    assert response.json() == {"code": "auth_unavailable", "detail": "Supabase auth is not configured"}
    assert "www-authenticate" not in response.headers


def test_protected_route_codes_distinguish_expired_invalid_and_missing(monkeypatch) -> None:
    private_key = ec.generate_private_key(ec.SECP256R1())
    _trust(monkeypatch, private_key.public_key())
    cases = [
        ({}, "invalid_access_token", "Missing bearer token"),
        ({"Authorization": "Bearer not-a-jwt"}, "invalid_access_token", "Invalid access token"),
        (
            {"Authorization": f"Bearer {_sign(private_key, exp=int(time.time()) - 60)}"},
            "access_token_expired",
            "Access token expired",
        ),
    ]
    for headers, code, detail in cases:
        for method, path in (("GET", "/api/auth/session"), ("POST", "/api/auth/logout")):
            response = client.request(method, path, headers=headers)
            assert response.status_code == 401
            assert response.json() == {"code": code, "detail": detail}
            assert response.headers["www-authenticate"] == "Bearer"


def test_jwks_outage_is_auth_unavailable(monkeypatch) -> None:
    class OfflineClient:
        def get_signing_key_from_jwt(self, _token: str):
            raise PyJWKClientConnectionError("offline")

    monkeypatch.setattr(settings, "supabase_url", "https://example.supabase.co")
    monkeypatch.setattr("app.core.jwt.jwks_client_for", lambda _url: OfflineClient())
    response = client.get("/api/auth/session", headers={"Authorization": "Bearer header.payload.signature"})
    assert response.status_code == 503
    assert response.json() == {"code": "auth_unavailable", "detail": "Could not verify access token"}
    assert "www-authenticate" not in response.headers


@pytest.mark.parametrize(
    ("status", "provider"),
    [
        (401, {"code": 401, "error_code": "bad_jwt", "msg": "invalid JWT"}),
        (403, {"code": 403, "error_code": "session_not_found", "msg": "Session from session_id claim in JWT does not exist"}),
        (404, {"code": 404, "error_code": "user_not_found", "msg": "User not found"}),
    ],
)
def test_logout_of_an_already_ended_session_succeeds(monkeypatch, status, provider) -> None:
    _configure(monkeypatch)
    _transport(monkeypatch, lambda _request: httpx.Response(status, json=provider))
    _accept_token(monkeypatch, user_id="user-1", email="ada@lab.test")
    response = client.post("/api/auth/logout", headers={"Authorization": "Bearer signed-token"})
    assert response.status_code == 204
    assert response.content == b""


def test_logout_upstream_failure_is_auth_unavailable(monkeypatch) -> None:
    _configure(monkeypatch)
    _transport(monkeypatch, lambda _request: httpx.Response(500, json={"msg": "boom"}))
    _accept_token(monkeypatch, user_id="user-1", email="ada@lab.test")
    response = client.post("/api/auth/logout", headers={"Authorization": "Bearer signed-token"})
    assert response.status_code == 502
    assert response.json()["code"] == "auth_unavailable"


# --- 03: every issued session has a numeric expires_at -------------------

FIXED_NOW = 1_800_000_000


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("/api/auth/login", {"email": "ada@lab.test", "password": SECRET_PASSWORD}),
        ("/api/auth/refresh", {"refresh_token": "refresh-1"}),
        ("/api/auth/register", {"email": "ada@lab.test", "password": SECRET_PASSWORD}),
    ],
)
@pytest.mark.parametrize(
    ("upstream_expires_at", "expected"),
    [
        (1_700_000_000, 1_700_000_000),
        (None, FIXED_NOW + 3600),
        ("soon", FIXED_NOW + 3600),
        (0, FIXED_NOW + 3600),
        (True, FIXED_NOW + 3600),
    ],
)
def test_issued_sessions_always_have_expires_at(monkeypatch, path, body, upstream_expires_at, expected) -> None:
    payload = _session_payload()
    if upstream_expires_at is None:
        del payload["expires_at"]
    else:
        payload["expires_at"] = upstream_expires_at
    _configure(monkeypatch)
    _fix_clock(monkeypatch)
    _transport(monkeypatch, lambda _request: httpx.Response(200, json=payload))
    response = client.post(path, json=body)
    assert response.status_code == 200
    session = response.json()["session"] if path.endswith("/register") else response.json()
    assert session["expires_at"] == expected
    assert session["expires_in"] == 3600
    _assert_schema(path, response.json())


@pytest.mark.parametrize("expires_in", [None, 0, -60, "3600", 3600.5, True])
@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("/api/auth/login", {"email": "ada@lab.test", "password": SECRET_PASSWORD}),
        ("/api/auth/refresh", {"refresh_token": "refresh-1"}),
        ("/api/auth/register", {"email": "ada@lab.test", "password": SECRET_PASSWORD}),
    ],
)
def test_unusable_lifetime_without_expires_at_is_a_bad_gateway(monkeypatch, path, body, expires_in) -> None:
    payload = _session_payload()
    del payload["expires_at"]
    if expires_in is None:
        del payload["expires_in"]
    else:
        payload["expires_in"] = expires_in
    _configure(monkeypatch)
    _fix_clock(monkeypatch)
    _transport(monkeypatch, lambda _request: httpx.Response(200, json=payload))
    response = client.post(path, json=body)
    assert response.status_code == 502
    assert response.json() == {"code": "auth_unavailable", "detail": "Supabase auth returned an incomplete session"}
    assert "access-1" not in response.text


def test_session_keeps_a_null_email(monkeypatch) -> None:
    payload = _session_payload()
    payload["user"] = {"id": "user-1", "phone": "+10000000000"}
    del payload["expires_at"]
    _configure(monkeypatch)
    _fix_clock(monkeypatch)
    _transport(monkeypatch, lambda _request: httpx.Response(200, json=payload))
    response = client.post("/api/auth/login", json={"email": "ada@lab.test", "password": SECRET_PASSWORD})
    assert response.status_code == 200
    assert response.json()["user"] == {"id": "user-1", "email": None}
    assert response.json()["expires_at"] == FIXED_NOW + 3600


def test_register_with_confirmation_still_returns_a_null_session(monkeypatch) -> None:
    _configure(monkeypatch)
    _fix_clock(monkeypatch)
    _transport(monkeypatch, lambda _request: httpx.Response(200, json={"id": "user-2", "email": None}))
    response = client.post("/api/auth/register", json={"email": "ada@lab.test", "password": SECRET_PASSWORD})
    assert response.status_code == 200
    assert response.json() == {"user": {"id": "user-2", "email": None}, "session": None, "confirmation_required": True}
    _assert_schema("/api/auth/register", response.json())


def test_published_schema_requires_expires_at() -> None:
    schema = client.get("/openapi.json").json()["components"]["schemas"]["AuthSession"]
    assert "expires_at" in schema["required"]
    assert schema["properties"]["expires_at"]["type"] == "integer"


def _configure(monkeypatch) -> None:
    monkeypatch.setattr(settings, "supabase_url", "https://example.supabase.co")
    monkeypatch.setattr(settings, "supabase_publishable_key", "sb_publishable_test")


def _transport(monkeypatch, handler) -> None:
    transport = httpx.MockTransport(handler)
    original = httpx.Client

    def factory(*args, **kwargs):
        kwargs["transport"] = transport
        return original(*args, **kwargs)

    monkeypatch.setattr("app.services.supabase_auth.httpx.Client", factory)


def _accept_token(monkeypatch, *, user_id: str, email: str) -> None:
    def verify(token: str):
        from app.core.jwt import AccessTokenClaims

        assert token == "signed-token"
        return AccessTokenClaims(user_id=user_id, email=email, role="authenticated", expires_at=1_700_000_000)

    monkeypatch.setattr("app.api.deps.verify_access_token", verify)


def _trust(monkeypatch, public_key) -> None:
    monkeypatch.setattr(settings, "supabase_url", "https://example.supabase.co")

    class FakeKey:
        def __init__(self, key):
            self.key = key

    class FakeClient:
        def get_signing_key_from_jwt(self, _token: str):
            return FakeKey(public_key)

    monkeypatch.setattr("app.core.jwt.jwks_client_for", lambda _url: FakeClient())


def _sign(
    private_key,
    *,
    issuer: str = ISSUER,
    role: str = "authenticated",
    exp: int | None = None,
    user_metadata: dict | None = None,
) -> str:
    now = int(time.time())
    payload = {
        "iss": issuer,
        "sub": "user-1",
        "aud": "authenticated",
        "role": role,
        "email": "ada@lab.test",
        "exp": now + 3600 if exp is None else exp,
        "iat": now,
    }
    if user_metadata is not None:
        payload["user_metadata"] = user_metadata
    return jwt.encode(payload, private_key, algorithm="ES256")


def _session_payload() -> dict:
    return {
        "access_token": "access-1",
        "refresh_token": "refresh-1",
        "token_type": "bearer",
        "expires_in": 3600,
        "expires_at": 1_700_000_000,
        "user": {"id": "user-1", "email": "ada@lab.test"},
    }


def _fix_clock(monkeypatch) -> None:
    monkeypatch.setattr("app.services.supabase_auth._now", lambda: FIXED_NOW)


def _safe_detail(code: str) -> str:
    from app.core.errors import SAFE_DETAILS

    return SAFE_DETAILS[code]


def _assert_schema(path: str, body: dict) -> None:
    if path.endswith("/register"):
        RegisterResponse.model_validate(body, strict=True)
    else:
        AuthSession.model_validate(body, strict=True)

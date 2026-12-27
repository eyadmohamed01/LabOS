"""Error contract for the auth API.

Every auth error body has a stable machine-readable `code` and a safe,
human-readable `detail`. Validation errors on auth routes also carry
`errors`, a list of field diagnostics without the submitted values.
"""

from fastapi import FastAPI, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

AUTH_PATH_PREFIX = "/api/auth/"

# Codes the frontend can branch on.
INVALID_EMAIL = "invalid_email"
WEAK_PASSWORD = "weak_password"
EMAIL_ALREADY_REGISTERED = "email_already_registered"
INVALID_CREDENTIALS = "invalid_credentials"
INVALID_REFRESH_TOKEN = "invalid_refresh_token"
ACCESS_TOKEN_EXPIRED = "access_token_expired"
INVALID_ACCESS_TOKEN = "invalid_access_token"
RATE_LIMITED = "rate_limited"
AUTH_UNAVAILABLE = "auth_unavailable"
VALIDATION_ERROR = "validation_error"
AUTH_REQUEST_FAILED = "auth_request_failed"

SAFE_DETAILS = {
    INVALID_EMAIL: "Email address is invalid",
    WEAK_PASSWORD: "Password does not meet the requirements",
    EMAIL_ALREADY_REGISTERED: "An account with this email already exists",
    INVALID_CREDENTIALS: "Invalid login credentials",
    INVALID_REFRESH_TOKEN: "Refresh token is invalid or expired",
    ACCESS_TOKEN_EXPIRED: "Access token expired",
    INVALID_ACCESS_TOKEN: "Invalid access token",
    RATE_LIMITED: "Too many requests, try again later",
    AUTH_UNAVAILABLE: "Supabase auth is unavailable",
    VALIDATION_ERROR: "Request validation failed",
    AUTH_REQUEST_FAILED: "Authentication request failed",
}

# Request fields that may appear in a validation `loc`. Values are never echoed.
_SAFE_FIELDS = frozenset({"email", "password", "refresh_token"})

_SAFE_MESSAGES = {
    "missing": "Field required",
    "string_type": "Must be a string",
    "string_too_short": "Too short",
    "string_too_long": "Too long",
    "model_attributes_type": "Must be a JSON object",
    "dict_type": "Must be a JSON object",
    "json_invalid": "Body is not valid JSON",
}


class ApiError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        detail: str | None = None,
        headers: dict[str, str] | None = None,
    ):
        self.status_code = status_code
        self.code = code
        self.detail = detail or SAFE_DETAILS.get(code, SAFE_DETAILS[AUTH_REQUEST_FAILED])
        self.headers = headers
        super().__init__(self.detail)


def install_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(ApiError, _api_error_handler)
    app.add_exception_handler(RequestValidationError, _validation_error_handler)


async def _api_error_handler(_request: Request, exc: ApiError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"code": exc.code, "detail": exc.detail},
        headers=exc.headers,
    )


async def _validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    if not request.url.path.startswith(AUTH_PATH_PREFIX):
        return await request_validation_exception_handler(request, exc)
    errors = [_safe_error(error) for error in exc.errors()]
    code = _validation_code(request.url.path, errors)
    return JSONResponse(
        status_code=422,
        content={"code": code, "detail": SAFE_DETAILS[code], "errors": errors},
    )


def _safe_error(error: dict) -> dict:
    # Allowlist: location and error type only. `input`, `ctx`, and the
    # library message are dropped because they can contain submitted values.
    raw_loc = error.get("loc") or ()
    loc: list[str] = ["body"] if raw_loc[:1] == ("body",) else ["request"]
    if len(raw_loc) > 1 and raw_loc[1] in _SAFE_FIELDS:
        loc.append(raw_loc[1])
    error_type = error.get("type")
    if not isinstance(error_type, str) or error_type not in _SAFE_MESSAGES:
        return {"loc": loc, "type": "invalid", "msg": "Invalid value"}
    return {"loc": loc, "type": error_type, "msg": _SAFE_MESSAGES[error_type]}


def _validation_code(path: str, errors: list[dict]) -> str:
    fields = {error["loc"][1] for error in errors if len(error["loc"]) > 1}
    if "email" in fields:
        return INVALID_EMAIL
    if path.endswith("/register") and "password" in fields:
        return WEAK_PASSWORD
    if "refresh_token" in fields:
        return INVALID_REFRESH_TOKEN
    return VALIDATION_ERROR

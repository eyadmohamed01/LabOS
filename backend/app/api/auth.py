from fastapi import APIRouter, Depends, status

from app.api.auth_errors import AuthHTTPError
from app.api.deps import AuthenticatedUser, get_current_user
from app.schemas.auth import (
    AuthSession, LoginRequest, RefreshRequest, RegisterRequest, RegisterResponse, SessionResponse,
)
from app.services.supabase_auth import (
    SupabaseAuthError, login_with_password, logout, refresh_session, register_with_password,
)

router = APIRouter(prefix="/auth", tags=["auth"])

PROVIDER_CODES = {
    "user_already_exists": ("email_in_use", "This email is already registered"),
    "email_exists": ("email_in_use", "This email is already registered"),
    "email_address_invalid": ("invalid_email", "Invalid email address"),
    "weak_password": ("weak_password", "Password does not meet requirements"),
    "invalid_credentials": ("invalid_credentials", "Invalid login credentials"),
    "email_not_confirmed": ("invalid_credentials", "Invalid login credentials"),
    "refresh_token_not_found": ("invalid_session", "Session is no longer valid"),
    "refresh_token_already_used": ("invalid_session", "Session is no longer valid"),
    "session_not_found": ("invalid_session", "Session is no longer valid"),
    "session_expired": ("invalid_session", "Session is no longer valid"),
}


@router.post("/register", response_model=RegisterResponse)
def register(body: RegisterRequest) -> RegisterResponse:
    return _call(register_with_password, body.email, body.password)


@router.post("/login", response_model=AuthSession)
def login(body: LoginRequest) -> AuthSession:
    return _call(login_with_password, body.email, body.password)


@router.post("/refresh", response_model=AuthSession)
def refresh(body: RefreshRequest) -> AuthSession:
    return _call(refresh_session, body.refresh_token)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def sign_out(user: AuthenticatedUser = Depends(get_current_user)) -> None:
    _call(logout, user.access_token)


@router.get("/session", response_model=SessionResponse)
def session(user: AuthenticatedUser = Depends(get_current_user)) -> SessionResponse:
    return SessionResponse(
        user_id=user.id, email=user.email, role=user.role, expires_at=user.expires_at,
    )


def _call(func, *args):
    try:
        return func(*args)
    except SupabaseAuthError as exc:
        status_code = exc.status_code
        if status_code == 503 and exc.message == "Supabase auth is not configured":
            code, detail = "auth_unavailable", "Supabase auth is not configured"
        elif status_code >= 500:
            code, detail = "auth_unavailable", "Authentication service is unavailable"
        elif status_code == 429:
            code, detail = "rate_limited", "Too many authentication requests"
        elif exc.provider_code in PROVIDER_CODES:
            code, detail = PROVIDER_CODES[exc.provider_code]
        elif func is login_with_password and status_code in (400, 401, 403):
            code, detail = "invalid_credentials", "Invalid login credentials"
        elif func is refresh_session and status_code in (400, 401, 403):
            code, detail = "invalid_session", "Session is no longer valid"
        else:
            code, detail = "auth_failed", "Authentication request was rejected"
        raise AuthHTTPError(status_code, code, detail) from None

from dataclasses import dataclass

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.api.auth_errors import AuthHTTPError
from app.core.jwt import AccessTokenError, verify_access_token

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class AuthenticatedUser:
    id: str
    email: str | None
    role: str
    expires_at: int
    access_token: str


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> AuthenticatedUser:
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise AuthHTTPError(
            status_code=401,
            code="missing_token",
            detail="Missing bearer token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        claims = verify_access_token(credentials.credentials)
    except AccessTokenError as exc:
        headers = {"WWW-Authenticate": "Bearer"} if exc.status_code == 401 else None
        code = {
            "Access token expired": "token_expired",
            "Invalid access token": "invalid_token",
        }.get(exc.message, "auth_unavailable")
        raise AuthHTTPError(exc.status_code, code, exc.message, headers) from None
    return AuthenticatedUser(
        id=claims.user_id,
        email=claims.email,
        role=claims.role,
        expires_at=claims.expires_at,
        access_token=credentials.credentials,
    )

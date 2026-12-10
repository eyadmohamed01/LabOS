from fastapi import HTTPException, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response


class AuthHTTPError(HTTPException):
    def __init__(
        self, status_code: int, code: str, detail: str, headers: dict[str, str] | None = None
    ):
        super().__init__(status_code=status_code, detail=detail, headers=headers)
        self.code = code


async def auth_http_error(_request: Request, error: AuthHTTPError) -> JSONResponse:
    return JSONResponse(
        status_code=error.status_code,
        content={"code": error.code, "detail": error.detail},
        headers=error.headers,
    )


async def validate_request(request: Request, error: RequestValidationError) -> Response:
    if not request.url.path.startswith("/api/auth/"):
        return await request_validation_exception_handler(request, error)
    allowed_fields = {"email", "password", "refresh_token"}
    issues = []
    code = "invalid_auth_request"
    for issue in error.errors():
        field = issue["loc"][-1]
        if field in allowed_fields:
            issues.append({"loc": ["body", field], "msg": f"Invalid {field}"})
        if field == "password" and request.url.path == "/api/auth/register" and issue["type"] == "string_too_short":
            code = "weak_password"
    return JSONResponse(status_code=422, content={"code": code, "detail": issues})

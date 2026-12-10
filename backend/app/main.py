import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy.exc import IntegrityError, OperationalError

from app.api.auth_errors import AuthHTTPError, auth_http_error, validate_request
from app.api.router import api_router
from app.core.config import settings

logging.basicConfig(level=logging.INFO, format="%(levelname)s:%(name)s:%(message)s")
logger = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    logger.info("LabOS API starting (env=%s)", settings.app_env)
    yield
    logger.info("LabOS API shutting down")


app = FastAPI(title="LabOS API", version="0.1.0", lifespan=lifespan)
app.add_exception_handler(AuthHTTPError, auth_http_error)
app.add_exception_handler(RequestValidationError, validate_request)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(OperationalError)
async def unavailable(_request: Request, _error: OperationalError) -> JSONResponse:
    return JSONResponse(status_code=503, content={"detail": "Workspace data is unavailable"})


@app.exception_handler(IntegrityError)
async def conflicting_write(_request: Request, _error: IntegrityError) -> JSONResponse:
    return JSONResponse(status_code=409, content={"detail": "A related workspace record has changed"})


app.include_router(api_router, prefix="/api")


@app.get("/", include_in_schema=False)
def root() -> RedirectResponse:
    return RedirectResponse(url="/docs")

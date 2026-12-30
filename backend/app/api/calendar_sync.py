"""Calendar sync routes: connect Google / Outlook, pull events, send invitations.

Every route acts for the verified Supabase user (`get_current_user`). The OAuth callback is the one
exception: the provider redirects the browser there without an Authorization header, so it is tied to the
browser that started the flow through a one-time transaction and an HttpOnly cookie.

LabOS has no workspace membership model yet, so a connection is private to the user who created it.
"""

import secrets
from datetime import date
from urllib.parse import urlencode

from fastapi import APIRouter, Cookie, Depends, HTTPException, Query, Response
from fastapi.responses import RedirectResponse
from fastapi.security import HTTPAuthorizationCredentials

from app.api.deps import bearer_scheme, get_current_user
from app.core.config import settings
from app.schemas.calendar_sync import (
    AuthorizationResponse,
    DetectRequest,
    DetectResponse,
    InviteRequest,
    InviteResponse,
    ProvidersResponse,
    ProviderStatus,
    PullRequest,
    PullResponse,
)
from app.services import calendar_sync as sync
from app.services import mailer, oauth_state
from app.services.google_calendar import ProviderError
from app.services.provider_detection import detect_provider
from app.services.token_store import PersistenceDisabled, get_token_store, persistence_error

router = APIRouter(prefix="/calendar-sync", tags=["calendar-sync"])

BROWSER_COOKIE = "labos_oauth"
COOKIE_PATH = "/api/calendar-sync/oauth"


def current_user_id(credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme)) -> str:
    # Local demo only: development, no Supabase project configured and no token sent.
    if credentials is None and settings.app_env == "development" and not settings.supabase_url.strip():
        return settings.demo_user_id
    return get_current_user(credentials).id


@router.get("/providers", response_model=ProvidersResponse)
def providers(user_id: str = Depends(current_user_id)) -> ProvidersResponse:
    connected = get_token_store().providers(user_id)
    return ProvidersResponse(
        providers=[
            ProviderStatus(
                id=name,  # type: ignore[arg-type]
                label=sync.LABELS[name],
                configured=module.is_configured() and persistence_error() is None,
                connected=name in connected,
                account_email=connected[name].account_email if name in connected else "",
            )
            for name, module in sync.PROVIDERS.items()
        ],
        email_invites_configured=mailer.email_configured(),
    )


@router.post("/detect", response_model=DetectResponse)
def detect(body: DetectRequest, user_id: str = Depends(current_user_id)) -> DetectResponse:
    return detect_provider(body.email)


@router.get("/oauth/{provider}/start", response_model=AuthorizationResponse)
def oauth_start(
    provider: str,
    response: Response,
    email: str = "",
    user_id: str = Depends(current_user_id),
    browser: str | None = Cookie(default=None, alias=BROWSER_COOKIE),
) -> AuthorizationResponse:
    try:
        module = sync.provider_module(provider)
    except sync.NotConfigured as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    if problem := persistence_error():
        raise HTTPException(status_code=503, detail=problem)
    # Reused across tabs, so starting a second flow does not break the first one.
    browser = browser or secrets.token_urlsafe(32)
    state, challenge = oauth_state.begin(user_id, provider, browser)
    response.set_cookie(
        BROWSER_COOKIE,
        browser,
        max_age=oauth_state.STATE_TTL_SECONDS,
        path=COOKIE_PATH,
        httponly=True,
        samesite="lax",
        secure=settings.public_api_url.startswith("https://"),
    )
    return AuthorizationResponse(
        authorization_url=module.authorization_url(state, sync.redirect_uri(provider), email, challenge)
    )


@router.get("/oauth/{provider}/callback", include_in_schema=False)
def oauth_callback(
    provider: str,
    code: str | None = None,
    state: str = "",
    error: str | None = None,
    browser: str | None = Cookie(default=None, alias=BROWSER_COOKIE),
) -> RedirectResponse:
    """The provider sends the browser back here. The browser is then sent on to the calendar page."""
    target = f"{settings.frontend_url.rstrip('/')}/calendar"

    def back(**query: str) -> RedirectResponse:
        return RedirectResponse(f"{target}?{urlencode(query)}")

    transaction = oauth_state.consume(state, provider, browser or "")
    if error or not code or transaction is None:
        return back(sync="error", provider=provider)
    try:
        module = sync.provider_module(provider)
        tokens = module.exchange_code(code, sync.redirect_uri(provider), transaction.code_verifier)
        get_token_store().save_consent(transaction.user_id, provider, tokens)
    except (sync.NotConfigured, ProviderError, PersistenceDisabled):
        return back(sync="error", provider=provider)
    return back(sync="connected", provider=provider)


@router.delete("/connections/{provider}", status_code=204)
def disconnect(provider: str, user_id: str = Depends(current_user_id)) -> None:
    oauth_state.cancel(user_id, provider)  # A sign-in still in flight must not reconnect.
    get_token_store().delete(user_id, provider)


def _check_range(start: str, end: str) -> None:
    try:
        first, last = date.fromisoformat(start), date.fromisoformat(end)
    except ValueError as error:
        raise HTTPException(status_code=422, detail="Dates must look like YYYY-MM-DD.") from error
    if last < first or (last - first).days > 366:
        raise HTTPException(status_code=422, detail="Choose a range of at most one year.")


@router.post("/pull", response_model=PullResponse)
def pull(body: PullRequest, user_id: str = Depends(current_user_id)) -> PullResponse:
    _check_range(body.start, body.end)
    try:
        events, skipped, truncated = sync.pull_events(user_id, body.provider, body.start, body.end)
    except sync.NotConfigured as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except sync.NotConnected as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    except ProviderError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    return PullResponse(provider=body.provider, events=events, skipped=skipped, truncated=truncated)


@router.post("/invites", response_model=InviteResponse)
def invite(body: InviteRequest, user_id: str = Depends(current_user_id)) -> InviteResponse:
    try:
        return sync.send_invite(user_id, body)
    except sync.InvalidInvite as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except mailer.MailNotConfigured as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except sync.NotConfigured as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except sync.NotConnected as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    except ProviderError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    except OSError as error:  # smtplib errors are OSErrors
        raise HTTPException(status_code=502, detail="The invitation e-mail could not be sent.") from error

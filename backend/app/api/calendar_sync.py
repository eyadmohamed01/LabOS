"""Calendar sync routes: connect Google / Outlook, pull events, send invitations.

Everything here is attributed to ONE user. LabOS has no sign-in yet, so `current_user_id` reads the
`X-LabOS-User` header and, in development only, falls back to DEMO_USER_ID. Replace that dependency with the
real session user when authentication exists; no other code needs to change.
"""

from datetime import date
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import RedirectResponse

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
from app.services.token_store import get_token_store

router = APIRouter(prefix="/calendar-sync", tags=["calendar-sync"])


def current_user_id(x_labos_user: str | None = Header(default=None)) -> str:
    if x_labos_user:
        return x_labos_user
    if settings.app_env == "development":
        return settings.demo_user_id
    raise HTTPException(status_code=401, detail="Sign in required.")


@router.get("/providers", response_model=ProvidersResponse)
def providers(user_id: str = Depends(current_user_id)) -> ProvidersResponse:
    connected = get_token_store().providers(user_id)
    return ProvidersResponse(
        providers=[
            ProviderStatus(
                id=name,  # type: ignore[arg-type]
                label=sync.LABELS[name],
                configured=module.is_configured(),
                connected=name in connected,
                account_email=connected[name].account_email if name in connected else "",
            )
            for name, module in sync.PROVIDERS.items()
        ],
        email_invites_configured=mailer.email_configured(),
    )


@router.post("/detect", response_model=DetectResponse)
def detect(body: DetectRequest) -> DetectResponse:
    return detect_provider(body.email)


@router.get("/oauth/{provider}/start", response_model=AuthorizationResponse)
def oauth_start(provider: str, email: str = "", user_id: str = Depends(current_user_id)) -> AuthorizationResponse:
    try:
        module = sync.provider_module(provider)
    except sync.NotConfigured as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    state = oauth_state.create_state(user_id, provider)
    return AuthorizationResponse(
        authorization_url=module.authorization_url(state, sync.redirect_uri(provider), email)
    )


@router.get("/oauth/{provider}/callback", include_in_schema=False)
def oauth_callback(
    provider: str,
    code: str | None = None,
    state: str = "",
    error: str | None = None,
) -> RedirectResponse:
    """The provider sends the browser back here. The browser is then sent on to the calendar page."""
    target = f"{settings.frontend_url.rstrip('/')}/calendar"

    def back(**query: str) -> RedirectResponse:
        return RedirectResponse(f"{target}?{urlencode(query)}")

    claims = oauth_state.read_state(state)
    if error or not code or claims is None or claims.get("p") != provider:
        return back(sync="error", provider=provider)
    try:
        module = sync.provider_module(provider)
        tokens = module.exchange_code(code, sync.redirect_uri(provider))
    except (sync.NotConfigured, ProviderError):
        return back(sync="error", provider=provider)
    get_token_store().save(claims["u"], provider, tokens)
    return back(sync="connected", provider=provider)


@router.delete("/connections/{provider}", status_code=204)
def disconnect(provider: str, user_id: str = Depends(current_user_id)) -> None:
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
        events, skipped = sync.pull_events(user_id, body.provider, body.start, body.end)
    except sync.NotConfigured as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except sync.NotConnected as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    except ProviderError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    return PullResponse(provider=body.provider, events=events, skipped=skipped)


@router.post("/invites", response_model=InviteResponse)
def invite(body: InviteRequest, user_id: str = Depends(current_user_id)) -> InviteResponse:
    try:
        return sync.send_invite(user_id, body)
    except mailer.MailNotConfigured as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except OSError as error:  # smtplib errors are OSErrors
        raise HTTPException(status_code=502, detail="The invitation e-mail could not be sent.") from error

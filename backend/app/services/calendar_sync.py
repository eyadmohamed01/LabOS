"""Pull events from, and send invitations through, the connected calendars."""

import uuid
from datetime import UTC, date, datetime, timedelta
from types import ModuleType
from zoneinfo import ZoneInfo

import httpx

from app.core.config import settings
from app.schemas.calendar_sync import ExternalEvent, InviteRequest, InviteResponse
from app.services import google_calendar, ics, mailer, microsoft_calendar
from app.services.google_calendar import ProviderError
from app.services.token_store import Tokens, get_token_store

PROVIDERS: dict[str, ModuleType] = {"google": google_calendar, "outlook": microsoft_calendar}
LABELS = {"google": "Google Calendar", "outlook": "Outlook"}
BERLIN = ZoneInfo("Europe/Berlin")


class InvalidInvite(ValueError):
    pass


class NotConnected(RuntimeError):
    pass


class NotConfigured(RuntimeError):
    pass


def redirect_uri(provider: str) -> str:
    return f"{settings.public_api_url.rstrip('/')}/api/calendar-sync/oauth/{provider}/callback"


def provider_module(provider: str) -> ModuleType:
    module = PROVIDERS.get(provider)
    if module is None:
        raise NotConfigured(f"Unknown calendar provider: {provider}")
    if not module.is_configured():
        raise NotConfigured(f"{LABELS[provider]} is not configured on this server.")
    return module


def valid_tokens(user_id: str, provider: str) -> Tokens:
    """The user's tokens, refreshed first when they are about to expire."""
    module = provider_module(provider)
    store = get_token_store()
    for _ in range(3):
        tokens = store.get(user_id, provider)
        if tokens is None:
            raise NotConnected(f"{LABELS[provider]} is not connected.")
        if tokens.expires_at - timedelta(seconds=60) > datetime.now(UTC):
            return tokens
        if not tokens.refresh_token:
            raise NotConnected(f"{LABELS[provider]} access expired. Connect it again.")
        try:
            refreshed = module.refresh(tokens)
        except httpx.HTTPError as error:
            raise ProviderError(f"{LABELS[provider]} did not answer. Try again.") from error
        # False = disconnected, reconnected or refreshed meanwhile: discard ours and read again.
        store.save_refresh(user_id, provider, refreshed, tokens.version)
    raise ProviderError(f"{LABELS[provider]} changed while refreshing. Try again.")


def pull_events(user_id: str, provider: str, start: str, end: str) -> tuple[list[ExternalEvent], int, bool]:
    tokens = valid_tokens(user_id, provider)
    try:
        return PROVIDERS[provider].list_events(tokens, start, end)
    except httpx.HTTPError as error:
        raise ProviderError(f"{LABELS[provider]} did not answer. Try again.") from error


def check_times(request: InviteRequest) -> None:
    """Rejects malformed values, and clock times that are skipped or repeated by a DST change."""
    try:
        day = date.fromisoformat(request.date)
        times = [datetime.strptime(value, "%H:%M").time() for value in (request.start_time, request.end_time) if value]
    except ValueError as error:
        raise InvalidInvite("Dates must look like YYYY-MM-DD and times like HH:MM.") from error
    if not request.start_time:
        return
    for clock in times:
        local = datetime.combine(day, clock, tzinfo=BERLIN)
        if local.astimezone(UTC).astimezone(BERLIN).replace(tzinfo=None) != local.replace(tzinfo=None):
            raise InvalidInvite(f"{clock:%H:%M} does not exist on {day}: the clocks go forward.")
        if local.utcoffset() != local.replace(fold=1).utcoffset():
            raise InvalidInvite(f"{clock:%H:%M} happens twice on {day}: the clocks go back. Pick another time.")


def send_invite(user_id: str, request: InviteRequest) -> InviteResponse:
    """Invite attendees.

    With a connected provider the event is created in the organizer's calendar and the provider sends the
    invitations (so the event also exists on the organizer's side and updates flow through). Otherwise, or if
    that fails, an iCalendar e-mail goes to every attendee, which works for any calendar system.

    A meeting that already exists in a provider (external_id) is only ever updated there: creating or mailing
    a second copy would duplicate it.
    """
    check_times(request)
    if request.external_id:
        if not request.provider:
            raise InvalidInvite("An imported meeting can only be updated in the calendar it came from.")
        tokens = valid_tokens(user_id, request.provider)
        try:
            external_id = PROVIDERS[request.provider].update_event(tokens, request)
        except httpx.HTTPError as error:
            raise ProviderError(f"{LABELS[request.provider]} did not answer. Check the calendar before retrying.") from error
        return InviteResponse(method=request.provider, sent_to=request.attendee_emails, external_id=external_id)
    warnings: list[str] = []
    if request.provider:
        try:
            tokens = valid_tokens(user_id, request.provider)
            external_id = PROVIDERS[request.provider].create_event(tokens, request)
            return InviteResponse(
                method=request.provider,  # type: ignore[arg-type]
                sent_to=request.attendee_emails,
                external_id=external_id,
                warnings=warnings,
            )
        except httpx.ConnectError:  # Nothing reached the provider, so e-mail cannot duplicate anything.
            warnings.append(f"{LABELS[request.provider]} could not be reached. Sent by e-mail instead.")
        except httpx.HTTPError as error:  # The event may exist: do not send a second invitation.
            raise ProviderError(f"{LABELS[request.provider]} did not answer. Check the calendar before retrying.") from error
        except (NotConnected, NotConfigured, ProviderError) as error:
            warnings.append(f"{error} Sent by e-mail instead.")
    organizer = request.organizer_email or settings.smtp_from
    if not organizer:
        raise mailer.MailNotConfigured("Set the organizer e-mail or SMTP_FROM to send invitations by e-mail.")
    body = ics.build_invite_ics(
        uid=request.uid or uuid.uuid4().hex,
        title=request.title,
        day=request.date,
        start_time=request.start_time,
        end_time=request.end_time,
        location=request.location,
        description=request.description,
        organizer_email=organizer,
        attendees=request.attendee_emails,
    )
    when = f"{request.date} {request.start_time}" if request.start_time else f"{request.date} (all day)"
    text = f"You are invited: {request.title}\nWhen: {when} (Europe/Berlin)\n"
    if request.location:
        text += f"Where: {request.location}\n"
    if request.description:
        text += f"\n{request.description}\n"
    rejected = mailer.send_invite(
        to=request.attendee_emails, subject=f"Invitation: {request.title}", body=text, ics=body
    )
    if rejected:
        warnings.append(f"Not delivered to: {', '.join(rejected)}.")
    delivered = [email for email in request.attendee_emails if email not in rejected]
    return InviteResponse(method="email", sent_to=delivered, rejected=rejected, warnings=warnings)

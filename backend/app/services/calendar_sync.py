"""Pull events from, and send invitations through, the connected calendars."""

import uuid
from datetime import UTC, datetime, timedelta
from types import ModuleType

from app.core.config import settings
from app.schemas.calendar_sync import ExternalEvent, InviteRequest, InviteResponse
from app.services import google_calendar, ics, mailer, microsoft_calendar
from app.services.google_calendar import ProviderError
from app.services.token_store import Tokens, get_token_store

PROVIDERS: dict[str, ModuleType] = {"google": google_calendar, "outlook": microsoft_calendar}
LABELS = {"google": "Google Calendar", "outlook": "Outlook"}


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
    tokens = store.get(user_id, provider)
    if tokens is None:
        raise NotConnected(f"{LABELS[provider]} is not connected.")
    if tokens.expires_at - timedelta(seconds=60) <= datetime.now(UTC):
        if not tokens.refresh_token:
            raise NotConnected(f"{LABELS[provider]} access expired. Connect it again.")
        tokens = module.refresh(tokens)
        store.save(user_id, provider, tokens)
    return tokens


def pull_events(user_id: str, provider: str, start: str, end: str) -> tuple[list[ExternalEvent], int]:
    tokens = valid_tokens(user_id, provider)
    return PROVIDERS[provider].list_events(tokens, start, end)


def send_invite(user_id: str, request: InviteRequest) -> InviteResponse:
    """Invite attendees.

    With a connected provider the event is created in the organizer's calendar and the provider sends the
    invitations (so the event also exists on the organizer's side and updates flow through). Otherwise, or if
    that fails, an iCalendar e-mail goes to every attendee, which works for any calendar system.
    """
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
    mailer.send_invite(to=request.attendee_emails, subject=f"Invitation: {request.title}", body=text, ics=body)
    return InviteResponse(method="email", sent_to=request.attendee_emails, warnings=warnings)

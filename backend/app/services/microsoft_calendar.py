"""Outlook / Microsoft 365 calendars via Microsoft identity platform OAuth 2.0 and Microsoft Graph."""

from datetime import UTC, date, datetime, timedelta
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

from app.core.config import settings
from app.schemas.calendar_sync import ExternalEvent, InviteRequest
from app.services import http
from app.services.google_calendar import ProviderError
from app.services.token_store import Tokens

GRAPH = "https://graph.microsoft.com/v1.0"
SCOPES = "openid email offline_access User.Read Calendars.ReadWrite"
BERLIN = ZoneInfo("Europe/Berlin")
# Graph names zones the Windows way. Asking for this zone makes it return Berlin wall-clock times directly.
GRAPH_ZONE = "W. Europe Standard Time"


def _authority() -> str:
    return f"https://login.microsoftonline.com/{settings.microsoft_tenant or 'common'}/oauth2/v2.0"


def is_configured() -> bool:
    return bool(settings.microsoft_client_id and settings.microsoft_client_secret)


def authorization_url(state: str, redirect_uri: str, login_hint: str = "") -> str:
    params = {
        "client_id": settings.microsoft_client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "response_mode": "query",
        "scope": SCOPES,
        "state": state,
        "prompt": "select_account",
    }
    if login_hint:
        params["login_hint"] = login_hint
    return f"{_authority()}/authorize?{urlencode(params)}"


def _tokens(data: dict, previous_refresh: str = "", email: str = "") -> Tokens:
    return Tokens(
        access_token=data["access_token"],
        refresh_token=data.get("refresh_token", previous_refresh),
        expires_at=datetime.now(UTC) + timedelta(seconds=int(data.get("expires_in", 3600))),
        scope=data.get("scope", ""),
        account_email=email,
    )


def _token_request(form: dict) -> dict:
    with http.client() as client:
        response = client.post(
            f"{_authority()}/token",
            data={"client_id": settings.microsoft_client_id, "client_secret": settings.microsoft_client_secret,
                  "scope": SCOPES, **form},
        )
    if response.status_code != 200:
        raise ProviderError("Microsoft rejected the sign-in. Connect the calendar again.")
    return response.json()


def exchange_code(code: str, redirect_uri: str) -> Tokens:
    data = _token_request({"code": code, "redirect_uri": redirect_uri, "grant_type": "authorization_code"})
    with http.client() as client:
        me = client.get(f"{GRAPH}/me", headers={"Authorization": f"Bearer {data['access_token']}"})
    profile = me.json() if me.status_code == 200 else {}
    return _tokens(data, email=profile.get("mail") or profile.get("userPrincipalName") or "")


def refresh(tokens: Tokens) -> Tokens:
    data = _token_request({"refresh_token": tokens.refresh_token, "grant_type": "refresh_token"})
    return _tokens(data, previous_refresh=tokens.refresh_token, email=tokens.account_email)


def _wall(value: dict) -> datetime:
    """Graph times come as '2026-11-20T10:00:00.0000000' in the zone we asked for (Berlin)."""
    return datetime.fromisoformat(value["dateTime"][:19])


def normalize_event(raw: dict, account_email: str = "") -> ExternalEvent | None:
    if raw.get("isCancelled") or "id" not in raw or "start" not in raw:
        return None
    first = _wall(raw["start"])
    day = f"{first:%Y-%m-%d}"
    time = end_time = None
    if not raw.get("isAllDay"):
        time = f"{first:%H:%M}"
        if "end" in raw:
            last = _wall(raw["end"])
            end_time = f"{last:%H:%M}" if f"{last:%Y-%m-%d}" == day else None
    me = account_email.lower()
    emails = [
        a["emailAddress"]["address"]
        for a in raw.get("attendees", [])
        if a.get("emailAddress", {}).get("address") and a["emailAddress"]["address"].lower() != me
    ]
    return ExternalEvent(
        title=raw.get("subject") or "(no title)",
        date=day,
        time=time,
        end_time=end_time,
        location=(raw.get("location") or {}).get("displayName") or None,
        description=(raw.get("bodyPreview") or "").strip(),
        attendee_emails=emails,
        source="outlook",
        external_id=raw["id"],
    )


def list_events(tokens: Tokens, start: str, end: str) -> tuple[list[ExternalEvent], int]:
    first = datetime.fromisoformat(start).replace(tzinfo=BERLIN)
    last = datetime.fromisoformat(end).replace(tzinfo=BERLIN) + timedelta(days=1)
    url: str | None = f"{GRAPH}/me/calendarView"  # calendarView expands recurring events.
    params: dict | None = {
        "startDateTime": first.isoformat(),
        "endDateTime": last.isoformat(),
        "$top": 100,
        "$orderby": "start/dateTime",
        "$select": "id,subject,start,end,isAllDay,isCancelled,location,bodyPreview,attendees",
    }
    headers = {"Authorization": f"Bearer {tokens.access_token}", "Prefer": f'outlook.timezone="{GRAPH_ZONE}"'}
    events: list[ExternalEvent] = []
    skipped = 0
    with http.client() as client:
        for _ in range(25):  # At most 2500 events per pull.
            response = client.get(url, params=params, headers=headers)
            if response.status_code != 200:
                raise ProviderError("Outlook calendar could not be read.")
            body = response.json()
            for raw in body.get("value", []):
                event = normalize_event(raw, tokens.account_email)
                if event:
                    events.append(event)
                else:
                    skipped += 1
            url, params = body.get("@odata.nextLink"), None  # nextLink already contains the query.
            if not url:
                break
    return events, skipped


def create_event(tokens: Tokens, invite: InviteRequest) -> str:
    """Creates the event in the organizer's calendar. Graph e-mails the invitations to the attendees itself."""
    payload: dict = {
        "subject": invite.title,
        "body": {"contentType": "text", "content": invite.description or ""},
        "attendees": [{"emailAddress": {"address": email}, "type": "required"} for email in invite.attendee_emails],
    }
    if invite.location:
        payload["location"] = {"displayName": invite.location}
    if invite.start_time:
        end = invite.end_time if invite.end_time and invite.end_time > invite.start_time else None
        start_dt = datetime.fromisoformat(f"{invite.date}T{invite.start_time}")
        end_dt = datetime.fromisoformat(f"{invite.date}T{end}") if end else start_dt + timedelta(hours=1)
        payload["start"] = {"dateTime": start_dt.isoformat(), "timeZone": GRAPH_ZONE}
        payload["end"] = {"dateTime": end_dt.isoformat(), "timeZone": GRAPH_ZONE}
    else:
        payload["isAllDay"] = True  # Graph wants midnight-to-midnight in one zone for all-day events.
        payload["start"] = {"dateTime": f"{invite.date}T00:00:00", "timeZone": GRAPH_ZONE}
        payload["end"] = {
            "dateTime": f"{(date.fromisoformat(invite.date) + timedelta(days=1)).isoformat()}T00:00:00",
            "timeZone": GRAPH_ZONE,
        }
    with http.client() as client:
        response = client.post(f"{GRAPH}/me/events", json=payload,
                               headers={"Authorization": f"Bearer {tokens.access_token}"})
    if response.status_code not in (200, 201):
        raise ProviderError("Outlook could not create the event.")
    return response.json()["id"]

"""Google Calendar via OAuth 2.0 and the Calendar REST API (events.list / events.insert)."""

from datetime import UTC, date, datetime, timedelta
from urllib.parse import quote, urlencode
from zoneinfo import ZoneInfo

from app.core.config import settings
from app.schemas.calendar_sync import ExternalEvent, InviteRequest
from app.services import http
from app.services.token_store import Tokens

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events"
SCOPES = "openid email https://www.googleapis.com/auth/calendar.events"
BERLIN = ZoneInfo("Europe/Berlin")


class ProviderError(RuntimeError):
    pass


def is_configured() -> bool:
    return bool(settings.google_client_id and settings.google_client_secret)


def authorization_url(state: str, redirect_uri: str, login_hint: str = "", code_challenge: str = "") -> str:
    params = {
        "client_id": settings.google_client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": SCOPES,
        "access_type": "offline",  # Ask for a refresh token ...
        "prompt": "consent",  # ... Google only sends it when consent is shown.
        "include_granted_scopes": "true",
        "state": state,
    }
    if code_challenge:
        params["code_challenge"] = code_challenge
        params["code_challenge_method"] = "S256"
    if login_hint:
        params["login_hint"] = login_hint
    return f"{AUTH_URL}?{urlencode(params)}"


def _tokens(data: dict, previous_refresh: str = "", email: str = "", account_id: str = "") -> Tokens:
    return Tokens(
        access_token=data["access_token"],
        refresh_token=data.get("refresh_token", previous_refresh),
        expires_at=datetime.now(UTC) + timedelta(seconds=int(data.get("expires_in", 3600))),
        scope=data.get("scope", ""),
        account_email=email,
        account_id=account_id,
    )


def exchange_code(code: str, redirect_uri: str, code_verifier: str = "") -> Tokens:
    with http.client() as client:
        response = client.post(
            TOKEN_URL,
            data={
                "code": code,
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
                "code_verifier": code_verifier,
            },
        )
        if response.status_code != 200:
            raise ProviderError("Google rejected the sign-in code.")
        data = response.json()
        info = client.get(USERINFO_URL, headers={"Authorization": f"Bearer {data['access_token']}"})
        profile = info.json() if info.status_code == 200 else {}
    return _tokens(data, email=profile.get("email", ""), account_id=profile.get("sub", ""))


def refresh(tokens: Tokens) -> Tokens:
    with http.client() as client:
        response = client.post(
            TOKEN_URL,
            data={
                "refresh_token": tokens.refresh_token,
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "grant_type": "refresh_token",
            },
        )
    if response.status_code != 200:
        raise ProviderError("Google access expired. Connect the calendar again.")
    return _tokens(response.json(), previous_refresh=tokens.refresh_token, email=tokens.account_email,
                   account_id=tokens.account_id)


def _local(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(BERLIN)


def normalize_event(raw: dict, account_email: str = "") -> ExternalEvent | None:
    """Google event -> LabOS event (Europe/Berlin). None for cancelled or unreadable events."""
    if raw.get("status") == "cancelled" or "id" not in raw:
        return None
    start, end = raw.get("start", {}), raw.get("end", {})
    time = end_time = None
    if "dateTime" in start:
        first = _local(start["dateTime"])
        day, time = f"{first:%Y-%m-%d}", f"{first:%H:%M}"
        if "dateTime" in end:
            last = _local(end["dateTime"])
            # An event that ends on another day has no same-day end time; the calendar then assumes one hour.
            end_time = f"{last:%H:%M}" if f"{last:%Y-%m-%d}" == day else None
    elif "date" in start:
        day = start["date"]
    else:
        return None
    me = account_email.lower()
    emails = [
        a["email"]
        for a in raw.get("attendees", [])
        if a.get("email") and not a.get("self") and a["email"].lower() != me
    ]
    return ExternalEvent(
        title=raw.get("summary") or "(no title)",
        date=day,
        time=time,
        end_time=end_time,
        location=raw.get("location") or None,
        description=(raw.get("description") or "").strip(),
        attendee_emails=emails,
        source="google",
        external_id=raw["id"],
    )


def list_events(tokens: Tokens, start: str, end: str) -> tuple[list[ExternalEvent], int, bool]:
    first = datetime.fromisoformat(start).replace(tzinfo=BERLIN)
    last = datetime.fromisoformat(end).replace(tzinfo=BERLIN) + timedelta(days=1)
    params: dict[str, str | int] = {
        "timeMin": first.isoformat(),
        "timeMax": last.isoformat(),
        "singleEvents": "true",  # Expand recurring events into single occurrences.
        "orderBy": "startTime",
        "maxResults": 250,
    }
    events: list[ExternalEvent] = []
    skipped = 0
    with http.client() as client:
        for _ in range(10):  # At most 2500 events per pull.
            response = http.get_with_retry(client, EVENTS_URL, params=params, headers={"Authorization": f"Bearer {tokens.access_token}"})
            if response.status_code != 200:
                raise ProviderError("Google Calendar could not be read.")
            body = response.json()
            for raw in body.get("items", []):
                event = normalize_event(raw, tokens.account_email)
                if event:
                    events.append(event)
                else:
                    skipped += 1
            if not body.get("nextPageToken"):
                break
            params["pageToken"] = body["nextPageToken"]
    return events, skipped, bool(body.get("nextPageToken"))


def update_event(tokens: Tokens, invite: InviteRequest) -> str:
    """Changes the existing event (same id) and lets Google notify the guests. Only changed fields are sent."""
    url = f"{EVENTS_URL}/{quote(invite.external_id or '', safe='')}"
    headers = {"Authorization": f"Bearer {tokens.access_token}"}
    with http.client() as client:
        found = client.get(url, headers=headers)
        if found.status_code != 200:
            raise ProviderError("The meeting was not found in this Google Calendar.")
        raw = found.json()
        current = normalize_event(raw, tokens.account_email)
        if current is None:
            raise ProviderError("This meeting can no longer be changed.")
        if raw.get("organizer") and not raw["organizer"].get("self") and not raw.get("guestsCanModify"):
            raise ProviderError("Only the organizer can change this meeting.")
        wanted = _event_payload(invite)
        payload: dict = {}
        if invite.title != current.title:
            payload["summary"] = wanted["summary"]
        if (invite.location or "") != (current.location or ""):
            payload["location"] = wanted["location"]
        if (invite.description or "").strip() != current.description:
            payload["description"] = wanted["description"]
        if (invite.date, invite.start_time, invite.end_time) != (current.date, current.time, current.end_time):
            for side in ("start", "end"):  # null clears the other form when switching all-day on or off.
                payload[side] = {"date": None, "dateTime": None, **wanted[side]}
        # Keep each guest's answer, and the account owner's own entry.
        existing = {a["email"].lower(): a for a in raw.get("attendees", []) if a.get("email")}
        guests = [existing.get(email.lower(), {"email": email}) for email in invite.attendee_emails]
        me = tokens.account_email.lower()
        kept = {g["email"].lower() for g in guests}
        guests += [a for key, a in existing.items() if (a.get("self") or key == me) and key not in kept]
        payload["attendees"] = guests
        response = client.patch(url, params={"sendUpdates": "all"}, json=payload, headers=headers)
    if response.status_code != 200:
        raise ProviderError("Google Calendar could not update the event.")
    return raw["id"]


def _event_payload(invite: InviteRequest) -> dict:
    payload: dict = {
        "summary": invite.title,
        "location": invite.location or "",
        "description": invite.description or "",
        "attendees": [{"email": email} for email in invite.attendee_emails],
    }
    if invite.start_time:
        end = invite.end_time if invite.end_time and invite.end_time > invite.start_time else None
        start_dt = datetime.fromisoformat(f"{invite.date}T{invite.start_time}")
        end_dt = datetime.fromisoformat(f"{invite.date}T{end}") if end else start_dt + timedelta(hours=1)
        payload["start"] = {"dateTime": start_dt.isoformat(), "timeZone": "Europe/Berlin"}
        payload["end"] = {"dateTime": end_dt.isoformat(), "timeZone": "Europe/Berlin"}
    else:
        payload["start"] = {"date": invite.date}
        payload["end"] = {"date": (date.fromisoformat(invite.date) + timedelta(days=1)).isoformat()}
    return payload


def create_event(tokens: Tokens, invite: InviteRequest) -> str:
    """Creates the event in the organizer's primary calendar. Google e-mails the invitations itself."""
    payload = _event_payload(invite)
    with http.client() as client:
        response = client.post(
            EVENTS_URL,
            params={"sendUpdates": "all"},  # "all" = Google sends the invitation e-mails.
            json=payload,
            headers={"Authorization": f"Bearer {tokens.access_token}"},
        )
    if response.status_code not in (200, 201):
        raise ProviderError("Google Calendar could not create the event.")
    return response.json()["id"]

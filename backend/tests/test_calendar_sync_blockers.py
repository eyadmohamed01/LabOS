import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.jwt import AccessTokenClaims
from app.main import app
from app.services import http
from app.services.token_store import get_token_store
from tests.test_calendar_sync_api import INVITE, FakeSmtp, configure, configure_mail, connect, provider_api

client = TestClient(app)
API = "/api/calendar-sync"
RANGE = {"provider": "google", "start": "2026-11-01", "end": "2026-11-30"}


def sign_in(monkeypatch):
    """Bearer <name> is accepted as the user <name>."""
    monkeypatch.setattr(settings, "supabase_url", "https://example.supabase.co")
    monkeypatch.setattr(
        "app.api.deps.verify_access_token",
        lambda token: AccessTokenClaims(user_id=token, email=None, role="authenticated", expires_at=2_000_000_000),
    )


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", "/providers", None),
        ("GET", "/oauth/google/start", None),
        ("POST", "/detect", {"email": "a@gmail.com"}),
        ("POST", "/pull", RANGE),
        ("POST", "/invites", INVITE),
        ("DELETE", "/connections/google", None),
    ],
)
def test_production_rejects_anonymous_requests(monkeypatch, method, path, body):
    monkeypatch.setattr(settings, "app_env", "production")
    response = client.request(method, API + path, json=body, headers={"X-LabOS-User": "elena"})
    assert response.status_code == 401


def test_one_user_cannot_see_use_or_remove_anothers_connection(monkeypatch):
    configure(monkeypatch)
    sign_in(monkeypatch)
    connect("google")  # belongs to "elena"
    mallory = {"Authorization": "Bearer mallory", "X-LabOS-User": "elena"}
    assert not client.get(f"{API}/providers", headers=mallory).json()["providers"][0]["connected"]
    assert client.post(f"{API}/pull", json=RANGE, headers=mallory).status_code == 409
    assert client.delete(f"{API}/connections/google", headers=mallory).status_code == 204
    assert get_token_store().get("elena", "google") is not None


@pytest.mark.parametrize("action", ["disconnect", "switch"])
def test_refresh_in_flight_loses_against_disconnect_and_reconnect(monkeypatch, action):
    configure(monkeypatch)
    connect("google", expires_in=-10)

    def routes(request):
        if request.url.host == "oauth2.googleapis.com":
            get_token_store().delete("elena", "google")
            if action == "switch":
                connect("google", refresh="other-account")
            return httpx.Response(200, json={"access_token": "stale", "expires_in": 3600})
        assert request.headers["authorization"] != "Bearer stale"
        return httpx.Response(200, json={"items": []})

    provider_api(routes)
    response = client.post(f"{API}/pull", json=RANGE)
    saved = get_token_store().get("elena", "google")
    if action == "disconnect":
        assert response.status_code == 409 and saved is None
    else:
        assert response.status_code == 200 and saved.refresh_token == "other-account"


GOOGLE_EVENT = {
    "id": "g1", "summary": "Lab meeting", "location": "Hall B", "description": "Agenda",
    "organizer": {"self": True},
    "start": {"dateTime": "2026-11-20T10:00:00+01:00"}, "end": {"dateTime": "2026-11-20T11:00:00+01:00"},
    "attendees": [{"email": "elena@x.de", "self": True}, {"email": "a@gmail.com", "responseStatus": "accepted"}],
}
OUTLOOK_EVENT = {
    "id": "o1", "subject": "Lab meeting", "location": {"displayName": "Hall B"}, "bodyPreview": "Agenda",
    "isOrganizer": True, "start": {"dateTime": "2026-11-20T10:00:00.0000000"},
    "end": {"dateTime": "2026-11-20T11:00:00.0000000"},
    "attendees": [{"emailAddress": {"address": "a@gmail.com"}, "status": {"response": "accepted"}}],
}


@pytest.mark.parametrize(("provider", "event"), [("google", GOOGLE_EVENT), ("outlook", OUTLOOK_EVENT)])
def test_editing_an_imported_meeting_patches_it_and_creates_nothing(monkeypatch, provider, event):
    configure(monkeypatch)
    connect(provider)
    calls = provider_api(lambda request: httpx.Response(200, json=event))
    body = {**INVITE, "provider": provider, "external_id": event["id"], "title": "Renamed",
            "attendee_emails": ["a@gmail.com"]}
    response = client.post(f"{API}/invites", json=body)
    assert response.status_code == 200 and response.json()["externalId"] == event["id"]
    assert [c.method for c in calls] == ["GET", "PATCH"]
    sent = json.loads(calls[1].content)
    assert set(sent) == {"summary" if provider == "google" else "subject", "attendees"}  # unchanged fields left alone
    assert "accepted" in json.dumps(sent["attendees"])


def test_a_failed_update_never_falls_back_to_a_second_invitation(monkeypatch):
    configure(monkeypatch)
    configure_mail(monkeypatch)
    connect("google")
    provider_api(lambda request: httpx.Response(404))
    body = {**INVITE, "provider": "google", "external_id": "gone"}
    assert client.post(f"{API}/invites", json=body).status_code == 502
    assert client.post(f"{API}/invites", json={**body, "provider": None}).status_code == 422
    assert FakeSmtp.sent == []


@pytest.mark.parametrize("provider", ["google", "outlook"])
def test_partial_import_is_flagged(monkeypatch, provider):
    configure(monkeypatch)
    connect(provider)
    more = {"items": [], "nextPageToken": "x", "value": [], "@odata.nextLink": "https://graph.microsoft.com/v1.0/n"}
    provider_api(lambda request: httpx.Response(200, json=more))
    assert client.post(f"{API}/pull", json={**RANGE, "provider": provider}).json()["truncated"] is True


def test_reads_respect_retry_after_and_timeouts_are_reported(monkeypatch):
    configure(monkeypatch)
    connect("google")
    waits = []
    monkeypatch.setattr(http, "sleep", waits.append)
    replies = iter([httpx.Response(429, headers={"Retry-After": "3"}), httpx.Response(200, json={"items": []})])
    provider_api(lambda request: next(replies))
    assert client.post(f"{API}/pull", json=RANGE).status_code == 200 and waits == [3]

    def slow(request):
        raise httpx.ReadTimeout("slow", request=request)

    calls = provider_api(slow)
    assert client.post(f"{API}/pull", json=RANGE).status_code == 502
    configure_mail(monkeypatch)
    response = client.post(f"{API}/invites", json={**INVITE, "provider": "google"})
    assert response.status_code == 502 and FakeSmtp.sent == [] and len(calls) == 2


def test_rejected_recipients_are_not_reported_as_sent(monkeypatch):
    configure_mail(monkeypatch)
    monkeypatch.setattr(FakeSmtp, "send_message", lambda self, message: {"b@outlook.com": (550, b"no")})
    body = client.post(f"{API}/invites", json=INVITE).json()
    assert body["sentTo"] == ["a@gmail.com"] and body["rejected"] == ["b@outlook.com"] and body["warnings"]


@pytest.mark.parametrize(("day", "clock"), [("2027-03-28", "02:30"), ("2026-10-25", "02:30"), ("x", "10:00")])
def test_invite_times_are_checked_at_dst_changes(monkeypatch, day, clock):
    configure_mail(monkeypatch)
    body = {**INVITE, "date": day, "start_time": clock, "end_time": None}
    assert client.post(f"{API}/invites", json=body).status_code == 422

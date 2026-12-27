import json
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.services import http, mailer
from app.services.oauth_state import create_state
from app.services.token_store import Tokens, get_token_store

client = TestClient(app)


def configure(monkeypatch, google=True, outlook=True):
    if google:
        monkeypatch.setattr(settings, "google_client_id", "gid")
        monkeypatch.setattr(settings, "google_client_secret", "gsecret")
    if outlook:
        monkeypatch.setattr(settings, "microsoft_client_id", "mid")
        monkeypatch.setattr(settings, "microsoft_client_secret", "msecret")


def provider_api(routes):
    """Routes the backend's outgoing HTTP calls to `routes(request) -> httpx.Response` and records them."""
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return routes(request)

    http.set_transport_factory(lambda: httpx.MockTransport(handler))
    return calls


def connect(provider, expires_in=3600, refresh="refresh-1"):
    get_token_store().save(
        "elena", provider,
        Tokens("access-1", refresh, datetime.now(UTC) + timedelta(seconds=expires_in), "", "elena@x.de"),
    )


def test_providers_report_configuration_and_connection(monkeypatch):
    body = client.get("/api/calendar-sync/providers").json()
    assert [(p["id"], p["configured"], p["connected"]) for p in body["providers"]] == [
        ("google", False, False), ("outlook", False, False)]
    assert body["email_invites_configured"] is False
    configure(monkeypatch, outlook=False)
    connect("google")
    body = client.get("/api/calendar-sync/providers").json()
    assert body["providers"][0]["connected"] and body["providers"][0]["account_email"] == "elena@x.de"


def test_production_requires_a_user(monkeypatch):
    monkeypatch.setattr(settings, "app_env", "production")
    assert client.get("/api/calendar-sync/providers").status_code == 401
    assert client.get("/api/calendar-sync/providers", headers={"X-LabOS-User": "elena"}).status_code == 200


def test_detect_endpoint():
    response = client.post("/api/calendar-sync/detect", json={"email": "someone@gmail.com"})
    assert response.json() == {"provider": "google", "basis": "domain", "supported": True, "message": ""}


def test_oauth_start_needs_configuration_then_returns_a_provider_url(monkeypatch):
    assert client.get("/api/calendar-sync/oauth/google/start").status_code == 400
    configure(monkeypatch)
    google = urlparse(client.get("/api/calendar-sync/oauth/google/start?email=a@gmail.com").json()["authorization_url"])
    query = parse_qs(google.query)
    assert google.netloc == "accounts.google.com" and query["login_hint"] == ["a@gmail.com"]
    assert query["redirect_uri"] == ["http://api.test/api/calendar-sync/oauth/google/callback"]
    assert query["access_type"] == ["offline"] and "calendar.events" in query["scope"][0]
    outlook = urlparse(client.get("/api/calendar-sync/oauth/outlook/start").json()["authorization_url"])
    assert outlook.netloc == "login.microsoftonline.com" and "Calendars.ReadWrite" in parse_qs(outlook.query)["scope"][0]
    assert client.get("/api/calendar-sync/oauth/icloud/start").status_code == 400


def test_oauth_callback_stores_tokens_and_redirects_to_the_calendar(monkeypatch):
    configure(monkeypatch)

    def routes(request):
        if request.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": "A", "refresh_token": "R", "expires_in": 3600})
        return httpx.Response(200, json={"email": "elena@gmail.com"})

    provider_api(routes)
    state = create_state("elena", "google")
    response = client.get(f"/api/calendar-sync/oauth/google/callback?code=abc&state={state}", follow_redirects=False)
    assert response.status_code == 307
    assert response.headers["location"] == "http://app.test/calendar?sync=connected&provider=google"
    saved = get_token_store().get("elena", "google")
    assert (saved.access_token, saved.refresh_token, saved.account_email) == ("A", "R", "elena@gmail.com")


def test_oauth_callback_rejects_bad_state_and_provider_errors(monkeypatch):
    configure(monkeypatch)
    bad = client.get("/api/calendar-sync/oauth/google/callback?code=abc&state=forged", follow_redirects=False)
    assert bad.headers["location"].endswith("sync=error&provider=google")
    wrong_provider = create_state("elena", "outlook")
    response = client.get(f"/api/calendar-sync/oauth/google/callback?code=abc&state={wrong_provider}",
                          follow_redirects=False)
    assert "sync=error" in response.headers["location"]
    denied = client.get(f"/api/calendar-sync/oauth/google/callback?error=access_denied&state={create_state('elena', 'google')}",
                        follow_redirects=False)
    assert "sync=error" in denied.headers["location"]
    assert get_token_store().get("elena", "google") is None
    provider_api(lambda request: httpx.Response(400, json={"error": "invalid_grant"}))
    failed = client.get(f"/api/calendar-sync/oauth/google/callback?code=abc&state={create_state('elena', 'google')}",
                        follow_redirects=False)
    assert "sync=error" in failed.headers["location"] and get_token_store().get("elena", "google") is None


def test_pull_google_returns_labos_shaped_events_across_pages(monkeypatch):
    configure(monkeypatch)
    connect("google")
    pages = iter([
        {"items": [{"id": "g1", "summary": "Seminar", "start": {"dateTime": "2026-11-19T13:00:00Z"},
                    "end": {"dateTime": "2026-11-19T14:00:00Z"}},
                   {"id": "g2", "status": "cancelled", "start": {"date": "2026-11-20"}}],
         "nextPageToken": "p2"},
        {"items": [{"id": "g3", "summary": "Holiday", "start": {"date": "2026-11-21"}, "end": {"date": "2026-11-22"}}]},
    ])
    calls = provider_api(lambda request: httpx.Response(200, json=next(pages)))
    response = client.post("/api/calendar-sync/pull", json={"provider": "google", "start": "2026-11-01", "end": "2026-11-30"})
    assert response.status_code == 200
    body = response.json()
    assert [e["externalId"] for e in body["events"]] == ["g1", "g3"] and body["skipped"] == 1
    first = body["events"][0]
    assert (first["date"], first["time"], first["endTime"], first["source"]) == ("2026-11-19", "14:00", "15:00", "google")
    assert first["attendeeIds"] == [] and first["kind"] == "meeting"
    assert calls[0].headers["authorization"] == "Bearer access-1"
    assert dict(calls[0].url.params)["singleEvents"] == "true"
    assert dict(calls[1].url.params)["pageToken"] == "p2"


def test_pull_outlook_asks_graph_for_berlin_times_and_follows_next_link(monkeypatch):
    configure(monkeypatch)
    connect("outlook")
    page2 = "https://graph.microsoft.com/v1.0/me/calendarView?$skiptoken=x"

    def routes(request):
        if "skiptoken" in str(request.url):
            return httpx.Response(200, json={"value": [{"id": "o2", "subject": "B", "isAllDay": True,
                                                         "start": {"dateTime": "2026-11-20T00:00:00.0000000"}}]})
        return httpx.Response(200, json={"@odata.nextLink": page2, "value": [
            {"id": "o1", "subject": "A", "isAllDay": False, "start": {"dateTime": "2026-11-19T10:00:00.0000000"},
             "end": {"dateTime": "2026-11-19T11:00:00.0000000"}}]})

    calls = provider_api(routes)
    body = client.post("/api/calendar-sync/pull", json={"provider": "outlook", "start": "2026-11-01", "end": "2026-11-30"}).json()
    assert [(e["externalId"], e["time"]) for e in body["events"]] == [("o1", "10:00"), ("o2", None)]
    assert calls[0].headers["prefer"] == 'outlook.timezone="W. Europe Standard Time"'


def test_pull_errors_are_mapped(monkeypatch):
    body = {"provider": "google", "start": "2026-11-01", "end": "2026-11-30"}
    assert client.post("/api/calendar-sync/pull", json=body).status_code == 400  # server not configured
    configure(monkeypatch)
    assert client.post("/api/calendar-sync/pull", json=body).status_code == 409  # user not connected
    connect("google")
    provider_api(lambda request: httpx.Response(500))
    assert client.post("/api/calendar-sync/pull", json=body).status_code == 502
    assert client.post("/api/calendar-sync/pull", json={**body, "end": "2026-10-01"}).status_code == 422
    assert client.post("/api/calendar-sync/pull", json={**body, "start": "x"}).status_code == 422
    assert client.post("/api/calendar-sync/pull", json={**body, "provider": "icloud"}).status_code == 422


def test_expired_token_is_refreshed_once_and_stored(monkeypatch):
    configure(monkeypatch)
    connect("google", expires_in=-10)

    def routes(request):
        if request.url.host == "oauth2.googleapis.com":
            assert parse_qs(request.content.decode())["refresh_token"] == ["refresh-1"]
            return httpx.Response(200, json={"access_token": "access-2", "expires_in": 3600})
        return httpx.Response(200, json={"items": []})

    calls = provider_api(routes)
    assert client.post("/api/calendar-sync/pull", json={"provider": "google", "start": "2026-11-01", "end": "2026-11-02"}).status_code == 200
    assert calls[-1].headers["authorization"] == "Bearer access-2"
    saved = get_token_store().get("elena", "google")
    assert (saved.access_token, saved.refresh_token) == ("access-2", "refresh-1")  # refresh token kept


def test_expired_token_without_refresh_token_asks_to_reconnect(monkeypatch):
    configure(monkeypatch)
    connect("outlook", expires_in=-10, refresh="")
    response = client.post("/api/calendar-sync/pull", json={"provider": "outlook", "start": "2026-11-01", "end": "2026-11-02"})
    assert response.status_code == 409


def test_disconnect_removes_the_connection(monkeypatch):
    connect("google")
    assert client.delete("/api/calendar-sync/connections/google").status_code == 204
    assert get_token_store().get("elena", "google") is None


INVITE = {"title": "Lab meeting", "date": "2026-11-20", "start_time": "10:00", "end_time": "11:00",
          "location": "Hall B", "description": "Agenda", "attendee_emails": ["a@gmail.com", "b@outlook.com"],
          "organizer_email": "elena@x.de", "uid": "event-1"}


def test_invite_through_google_creates_the_event_and_lets_google_send_it(monkeypatch):
    configure(monkeypatch)
    connect("google")
    calls = provider_api(lambda request: httpx.Response(200, json={"id": "new-g"}))
    response = client.post("/api/calendar-sync/invites", json={**INVITE, "provider": "google"})
    assert response.json() == {"method": "google", "sentTo": ["a@gmail.com", "b@outlook.com"],
                               "externalId": "new-g", "warnings": []}
    assert dict(calls[0].url.params)["sendUpdates"] == "all"
    sent = json.loads(calls[0].content)
    assert sent["summary"] == "Lab meeting" and sent["start"] == {"dateTime": "2026-11-20T10:00:00", "timeZone": "Europe/Berlin"}
    assert [a["email"] for a in sent["attendees"]] == ["a@gmail.com", "b@outlook.com"]


def test_invite_through_outlook_posts_a_graph_event_with_attendees(monkeypatch):
    configure(monkeypatch)
    connect("outlook")
    calls = provider_api(lambda request: httpx.Response(201, json={"id": "new-o"}))
    response = client.post("/api/calendar-sync/invites", json={**INVITE, "provider": "outlook", "end_time": None})
    assert response.json()["externalId"] == "new-o"
    sent = json.loads(calls[0].content)
    assert sent["start"]["timeZone"] == "W. Europe Standard Time" and sent["end"]["dateTime"] == "2026-11-20T11:00:00"
    assert sent["attendees"][1]["emailAddress"]["address"] == "b@outlook.com"


class FakeSmtp:
    sent: list = []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def send_message(self, message):
        FakeSmtp.sent.append(message)


def configure_mail(monkeypatch):
    monkeypatch.setattr(settings, "smtp_host", "smtp.test")
    monkeypatch.setattr(settings, "smtp_from", "labos@x.de")
    FakeSmtp.sent = []
    mailer.set_smtp_factory(FakeSmtp)


def test_invite_without_provider_mails_an_ics_that_every_calendar_understands(monkeypatch):
    configure_mail(monkeypatch)
    response = client.post("/api/calendar-sync/invites", json=INVITE)
    assert response.json()["method"] == "email"
    message = FakeSmtp.sent[0]
    assert message["To"] == "a@gmail.com, b@outlook.com" and message["Subject"] == "Invitation: Lab meeting"
    parts = {part.get_content_type(): part for part in message.walk()}
    assert "text/calendar" in parts and "METHOD:REQUEST" in parts["text/calendar"].get_content()
    assert "DTSTART:20261120T090000Z" in parts["text/calendar"].get_content()
    assert any(part.get_filename() == "invite.ics" for part in message.walk())


def test_provider_failure_falls_back_to_email_with_a_warning(monkeypatch):
    configure(monkeypatch)
    configure_mail(monkeypatch)
    # Provider configured on the server, but the person never connected it.
    response = client.post("/api/calendar-sync/invites", json={**INVITE, "provider": "google"})
    body = response.json()
    assert body["method"] == "email" and "not connected" in body["warnings"][0]
    connect("google")
    provider_api(lambda request: httpx.Response(403))
    body = client.post("/api/calendar-sync/invites", json={**INVITE, "provider": "google"}).json()
    assert body["method"] == "email" and "could not create" in body["warnings"][0]


def test_invite_needs_mail_or_a_connected_provider():
    assert client.post("/api/calendar-sync/invites", json=INVITE).status_code == 400
    assert client.post("/api/calendar-sync/invites", json={**INVITE, "attendee_emails": []}).status_code == 422
    assert client.post("/api/calendar-sync/invites", json={**INVITE, "title": ""}).status_code == 422


def test_openapi_lists_the_calendar_sync_routes():
    paths = client.get("/openapi.json").json()["paths"]
    for route in ("providers", "detect", "pull", "invites"):
        assert f"/api/calendar-sync/{route}" in paths

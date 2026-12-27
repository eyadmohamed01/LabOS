from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.services import google_calendar as google
from app.services import microsoft_calendar as outlook
from app.services.token_store import MemoryTokenStore, SqlTokenStore, Tokens


def test_google_timed_event_is_converted_to_berlin_and_self_is_not_an_attendee():
    event = google.normalize_event(
        {
            "id": "g1", "summary": "Seminar", "location": "Hall B", "description": " Notes ",
            "start": {"dateTime": "2026-11-19T13:00:00Z"}, "end": {"dateTime": "2026-11-19T14:00:00Z"},
            "attendees": [{"email": "me@x.de", "self": True}, {"email": "Leo@x.de"}],
        },
        account_email="me@x.de",
    )
    assert (event.date, event.time, event.end_time) == ("2026-11-19", "14:00", "15:00")  # CET = UTC+1
    assert event.attendee_emails == ["Leo@x.de"] and event.description == "Notes"
    assert (event.source, event.external_id) == ("google", "g1")


def test_google_all_day_cancelled_and_multiday():
    all_day = google.normalize_event({"id": "g2", "summary": "Holiday", "start": {"date": "2026-12-24"},
                                      "end": {"date": "2026-12-25"}})
    assert (all_day.date, all_day.time, all_day.end_time) == ("2026-12-24", None, None)
    assert google.normalize_event({"id": "g3", "status": "cancelled", "start": {"date": "2026-12-24"}}) is None
    overnight = google.normalize_event({"id": "g4", "summary": "Conference",
                                        "start": {"dateTime": "2026-11-19T20:00:00+01:00"},
                                        "end": {"dateTime": "2026-11-20T09:00:00+01:00"}})
    assert (overnight.time, overnight.end_time) == ("20:00", None)  # no same-day end -> calendar assumes 1 hour


def test_outlook_event_uses_the_berlin_wall_clock_graph_returns():
    event = outlook.normalize_event(
        {
            "id": "o1", "subject": "Partner call", "isAllDay": False, "isCancelled": False,
            "start": {"dateTime": "2026-11-19T14:30:00.0000000", "timeZone": "W. Europe Standard Time"},
            "end": {"dateTime": "2026-11-19T15:15:00.0000000", "timeZone": "W. Europe Standard Time"},
            "location": {"displayName": "Online"}, "bodyPreview": "Agenda",
            "attendees": [{"emailAddress": {"address": "me@x.de"}}, {"emailAddress": {"address": "leo@x.de"}}],
        },
        account_email="me@x.de",
    )
    assert (event.date, event.time, event.end_time, event.location) == ("2026-11-19", "14:30", "15:15", "Online")
    assert event.attendee_emails == ["leo@x.de"] and event.source == "outlook"
    assert outlook.normalize_event({"id": "o2", "isCancelled": True, "start": {"dateTime": "2026-11-19T10:00:00"}}) is None
    all_day = outlook.normalize_event({"id": "o3", "subject": "Away", "isAllDay": True,
                                       "start": {"dateTime": "2026-11-19T00:00:00.0000000"},
                                       "end": {"dateTime": "2026-11-20T00:00:00.0000000"}})
    assert (all_day.time, all_day.end_time) == (None, None)


def _tokens(refresh="r1"):
    return Tokens("a1", refresh, datetime.now(UTC) + timedelta(hours=1), "scope", "me@x.de")


def test_memory_store_keeps_the_refresh_token_when_a_refresh_omits_it():
    store = MemoryTokenStore()
    store.save("elena", "google", _tokens("r1"))
    store.save("elena", "google", _tokens(""))
    assert store.get("elena", "google").refresh_token == "r1"
    assert set(store.providers("elena")) == {"google"} and store.providers("someone-else") == {}
    store.delete("elena", "google")
    assert store.get("elena", "google") is None


def test_sql_store_round_trip_with_encryption(monkeypatch):
    from cryptography.fernet import Fernet

    monkeypatch.setattr(settings, "token_encryption_key", Fernet.generate_key().decode())
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    store = SqlTokenStore(sessionmaker(bind=engine, autoflush=False, autocommit=False))
    store.save("elena", "outlook", _tokens("secret-refresh"))
    with engine.connect() as connection:
        raw = connection.exec_driver_sql("select access_token, refresh_token from calendar_connections").one()
    assert "a1" != raw[0] and "secret-refresh" not in raw[1]  # stored encrypted
    got = store.get("elena", "outlook")
    assert (got.access_token, got.refresh_token, got.account_email) == ("a1", "secret-refresh", "me@x.de")
    store.save("elena", "outlook", _tokens(""))  # a refresh without a new refresh token
    assert store.get("elena", "outlook").refresh_token == "secret-refresh"
    assert len(store.providers("elena")) == 1
    store.delete("elena", "outlook")
    assert store.get("elena", "outlook") is None

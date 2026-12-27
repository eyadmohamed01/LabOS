from datetime import UTC, datetime

import pytest

from app.services import provider_detection as detection
from app.services.ics import build_invite_ics, escape_text, fold
from app.services.oauth_state import create_state, read_state


def test_consumer_domains_are_recognised_without_dns(monkeypatch):
    monkeypatch.setattr(detection, "_resolve_mx", lambda domain: pytest.fail("no DNS expected"))
    assert detection.detect_provider("a@gmail.com").provider == "google"
    assert detection.detect_provider("a@Hotmail.com").provider == "outlook"
    result = detection.detect_provider("a@icloud.com")
    assert (result.provider, result.supported) == ("icloud", False)
    assert "e-mail" in result.message


def test_company_domains_are_resolved_through_mx(monkeypatch):
    monkeypatch.setattr(detection, "_resolve_mx", lambda d: ["aspmx.l.google.com", "alt1.aspmx.l.google.com"])
    assert detection.detect_provider("a@uni-example.de").provider == "google"
    monkeypatch.setattr(detection, "_resolve_mx", lambda d: ["uni-example-de.mail.protection.outlook.com"])
    result = detection.detect_provider("a@uni-example.de")
    assert (result.provider, result.basis, result.supported) == ("outlook", "mx", True)


def test_unknown_mail_host_and_bad_input_are_reported_not_guessed(monkeypatch):
    monkeypatch.setattr(detection, "_resolve_mx", lambda d: ["mail.selfhosted.example"])
    assert detection.detect_provider("a@selfhosted.example").provider == "unknown"
    monkeypatch.setattr(detection, "_resolve_mx", lambda d: [])
    assert detection.detect_provider("a@nowhere.example").basis == "none"
    assert detection.detect_provider("not-an-email").provider == "unknown"


def _ics(**over):
    args = dict(
        uid="event-1", title="Lab meeting, room 2", day="2026-11-20", start_time="10:00", end_time="11:30",
        location="Hall B", description="Line one\nLine two", organizer_email="elena@x.de",
        attendees=["a@gmail.com", "b@outlook.com"], now=datetime(2026, 11, 18, 12, 0, tzinfo=UTC),
    )
    args.update(over)
    return build_invite_ics(**args)


def test_invite_is_a_valid_itip_request_in_utc():
    text = _ics()
    assert text.startswith("BEGIN:VCALENDAR\r\n") and text.endswith("END:VCALENDAR\r\n")
    assert "METHOD:REQUEST" in text
    assert "UID:event-1@labos" in text
    assert "DTSTART:20261120T090000Z" in text  # 10:00 Berlin in November (CET) = 09:00 UTC
    assert "DTEND:20261120T103000Z" in text
    assert "SUMMARY:Lab meeting\\, room 2" in text
    assert "DESCRIPTION:Line one\\nLine two" in text
    assert "ORGANIZER:mailto:elena@x.de" in text
    assert text.count("ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:") == 2


def test_summer_time_and_missing_end_time():
    text = _ics(day="2026-07-01", end_time=None)
    assert "DTSTART:20260701T080000Z" in text  # CEST = UTC+2
    assert "DTEND:20260701T090000Z" in text  # no end time -> one hour, like the calendar grid
    assert "DTEND:20260701T090000Z" in _ics(day="2026-07-01", end_time="09:00")  # end before start -> one hour


def test_all_day_invite_uses_dates():
    text = _ics(start_time=None, end_time=None, day="2026-12-31")
    assert "DTSTART;VALUE=DATE:20261231" in text and "DTEND;VALUE=DATE:20270101" in text


def test_long_lines_are_folded_at_75_octets_and_text_is_escaped():
    text = _ics(description="ä" * 120)
    for line in text.split("\r\n"):
        assert len(line.encode()) <= 75
    assert len(fold("x" * 200)) == 3
    assert escape_text("a;b,c\\d") == "a\\;b\\,c\\\\d"


def test_oauth_state_round_trip_tamper_and_expiry():
    state = create_state("elena", "google", now=1000)
    assert read_state(state, now=1100)["u"] == "elena"
    assert read_state(state, now=1000 + 601) is None
    payload, _, signature = state.partition(".")
    assert read_state(payload + "." + "0" * len(signature), now=1100) is None
    assert read_state("garbage", now=1100) is None


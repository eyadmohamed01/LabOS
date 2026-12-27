"""iCalendar (RFC 5545) invitations with iTIP METHOD:REQUEST (RFC 5546).

This is the one standard every calendar understands: Google Calendar, Outlook, Apple Calendar / iCloud and
most others show an "Accept / Decline" prompt for such an e-mail. So invites never depend on guessing the
recipient's calendar system.
"""

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

BERLIN = ZoneInfo("Europe/Berlin")


def escape_text(value: str) -> str:
    return (
        value.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\r\n", "\\n").replace("\n", "\\n")
    )


def fold(line: str) -> list[str]:
    """Lines may not exceed 75 octets; continuation lines start with one space."""
    encoded = line.encode()
    if len(encoded) <= 75:
        return [line]
    out: list[str] = []
    current = ""
    limit = 75
    for char in line:
        if len((current + char).encode()) > limit:
            out.append(current)
            current, limit = " " + char, 75
        else:
            current += char
    out.append(current)
    return out


def _utc(day: str, time: str) -> str:
    local = datetime.fromisoformat(f"{day}T{time}").replace(tzinfo=BERLIN)
    return local.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")


def build_invite_ics(
    *,
    uid: str,
    title: str,
    day: str,
    start_time: str | None,
    end_time: str | None,
    location: str | None,
    description: str | None,
    organizer_email: str,
    attendees: list[str],
    sequence: int = 0,
    now: datetime | None = None,
) -> str:
    stamp = (now or datetime.now(UTC)).strftime("%Y%m%dT%H%M%SZ")
    lines = [
        "BEGIN:VCALENDAR",
        "PRODID:-//LabOS//Calendar//EN",
        "VERSION:2.0",
        "CALSCALE:GREGORIAN",
        "METHOD:REQUEST",
        "BEGIN:VEVENT",
        f"UID:{uid}@labos",
        f"DTSTAMP:{stamp}",
        f"SEQUENCE:{sequence}",
    ]
    if start_time:
        end = end_time if end_time and end_time > start_time else None
        lines.append(f"DTSTART:{_utc(day, start_time)}")
        # Without a valid end time the event gets one hour, the same default the LabOS calendar draws.
        lines.append(f"DTEND:{_utc(day, end)}" if end else _one_hour_after(day, start_time))
    else:
        next_day = date.fromisoformat(day) + timedelta(days=1)
        lines += [f"DTSTART;VALUE=DATE:{day.replace('-', '')}", f"DTEND;VALUE=DATE:{next_day:%Y%m%d}"]
    lines.append(f"SUMMARY:{escape_text(title)}")
    if location:
        lines.append(f"LOCATION:{escape_text(location)}")
    if description:
        lines.append(f"DESCRIPTION:{escape_text(description)}")
    lines.append(f"ORGANIZER:mailto:{organizer_email}")
    for email in attendees:
        lines.append(f"ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:{email}")
    lines += ["STATUS:CONFIRMED", "TRANSP:OPAQUE", "END:VEVENT", "END:VCALENDAR"]
    return "\r\n".join(part for line in lines for part in fold(line)) + "\r\n"


def _one_hour_after(day: str, start_time: str) -> str:
    local = datetime.fromisoformat(f"{day}T{start_time}").replace(tzinfo=BERLIN) + timedelta(hours=1)
    return "DTEND:" + local.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")

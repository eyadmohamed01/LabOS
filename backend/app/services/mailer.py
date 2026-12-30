"""Sends .ics invitations by SMTP. Configure SMTP_* in .env."""

import smtplib
from collections.abc import Callable
from email.message import EmailMessage

from app.core.config import settings


class MailNotConfigured(RuntimeError):
    pass


def email_configured() -> bool:
    return bool(settings.smtp_host and settings.smtp_from)


def _connect() -> smtplib.SMTP:
    server = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20)
    server.starttls()
    if settings.smtp_username:
        server.login(settings.smtp_username, settings.smtp_password)
    return server


_factory: Callable[[], smtplib.SMTP] = _connect


def set_smtp_factory(factory: Callable[[], smtplib.SMTP] | None) -> None:
    """Tests only."""
    global _factory
    _factory = factory or _connect


def send_invite(*, to: list[str], subject: str, body: str, ics: str) -> list[str]:
    """Returns the addresses the mail server refused."""
    if not email_configured():
        raise MailNotConfigured("Outgoing e-mail is not configured (SMTP_HOST / SMTP_FROM).")
    message = EmailMessage()
    message["From"] = settings.smtp_from
    message["To"] = ", ".join(to)
    message["Subject"] = subject
    message.set_content(body)
    # The text/calendar alternative is what makes Gmail and Outlook show Accept / Decline buttons;
    # the attachment is for clients (Apple Mail, others) that expect a file.
    message.add_alternative(ics, subtype="calendar", params={"method": "REQUEST", "charset": "UTF-8"})
    message.add_attachment(ics.encode(), maintype="text", subtype="calendar", filename="invite.ics",
                           params={"method": "REQUEST"})
    with _factory() as server:
        refused = server.send_message(message) or {}
    return [address for address in to if address in refused]

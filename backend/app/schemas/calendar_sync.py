from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

Provider = Literal["google", "outlook"]
ProviderGuess = Literal["google", "outlook", "icloud", "unknown"]


class DetectRequest(BaseModel):
    email: str


class DetectResponse(BaseModel):
    provider: ProviderGuess
    # "domain" = known consumer domain, "mx" = found through the mail server, "none" = could not tell.
    basis: Literal["domain", "mx", "none"]
    supported: bool
    message: str = ""


class ProviderStatus(BaseModel):
    id: Provider
    label: str
    configured: bool  # Server has OAuth credentials for it.
    connected: bool  # This user has linked an account.
    account_email: str = ""


class ProvidersResponse(BaseModel):
    providers: list[ProviderStatus]
    email_invites_configured: bool  # SMTP is set up, so .ics invites can be mailed.


class AuthorizationResponse(BaseModel):
    authorization_url: str


class ExternalEvent(BaseModel):
    """An external event in the shape of the frontend's TimelineItem (camelCase on the wire)."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    id: str = ""
    title: str
    kind: Literal["meeting", "deadline", "milestone"] = "meeting"
    date: str  # YYYY-MM-DD, Europe/Berlin
    time: str | None = None  # HH:mm; None = all day
    end_time: str | None = None
    location: str | None = None
    description: str = ""
    attendee_ids: list[str] = Field(default_factory=list)
    attendee_emails: list[str] = Field(default_factory=list)
    source: Provider
    external_id: str


class PullRequest(BaseModel):
    provider: Provider
    start: str  # YYYY-MM-DD, inclusive
    end: str  # YYYY-MM-DD, inclusive


class PullResponse(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    provider: Provider
    events: list[ExternalEvent]
    skipped: int = 0  # Cancelled events and events the model cannot represent.
    truncated: bool = False  # The provider had more pages than one pull reads.


class InviteRequest(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    date: str
    start_time: str | None = None
    end_time: str | None = None
    location: str | None = None
    description: str | None = None
    attendee_emails: list[str] = Field(min_length=1, max_length=100)
    organizer_email: str | None = None
    # Also create the event in the organizer's connected calendar. Omit to only e-mail the invite.
    provider: Provider | None = None
    uid: str | None = None
    # Set for a meeting that already exists in `provider`: it is updated, never created again.
    external_id: str | None = Field(default=None, max_length=1024)


class InviteResponse(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    # "google" / "outlook": the provider created the event and sent the invitations itself.
    # "email": an iCalendar (.ics) invitation was mailed to each attendee.
    method: Literal["google", "outlook", "email"]
    sent_to: list[str]
    external_id: str | None = None
    warnings: list[str] = Field(default_factory=list)
    rejected: list[str] = Field(default_factory=list)

"""Which calendar system does an e-mail address use?

Email addresses are NOT a reliable standard for this:
- consumer domains are easy (gmail.com -> Google, outlook.com / hotmail.com -> Microsoft, icloud.com -> Apple);
- company and university addresses (name@uni.de) can be hosted by Google Workspace or Microsoft 365, which the
  domain name does not reveal. We look at the domain's MX (mail server) records, which usually do;
- if that fails too, the answer is "unknown" and the person picks the provider by hand.
The result only preselects a provider. The OAuth sign-in with the provider is what actually decides.
"""

import dns.exception
import dns.resolver

from app.schemas.calendar_sync import DetectResponse

GOOGLE_DOMAINS = {"gmail.com", "googlemail.com"}
OUTLOOK_DOMAINS = {
    "outlook.com", "outlook.de", "hotmail.com", "hotmail.de", "live.com", "live.de", "msn.com",
}
ICLOUD_DOMAINS = {"icloud.com", "me.com", "mac.com"}
SUPPORTED = {"google", "outlook"}


def _resolve_mx(domain: str) -> list[str]:
    try:
        answers = dns.resolver.resolve(domain, "MX", lifetime=3.0)
    except (dns.exception.DException, OSError):
        return []
    return [str(record.exchange).rstrip(".").lower() for record in answers]


def _from_mx(hosts: list[str]) -> str | None:
    for host in hosts:
        if host.endswith(("google.com", "googlemail.com")):
            return "google"
        if host.endswith(("outlook.com", "protection.outlook.com", "office365.us")):
            return "outlook"
        if host.endswith(("icloud.com", "me.com", "mail.icloud.com")):
            return "icloud"
    return None


def detect_provider(email: str) -> DetectResponse:
    domain = email.strip().lower().rpartition("@")[2]
    if not domain or "." not in domain:
        return DetectResponse(provider="unknown", basis="none", supported=False, message="Enter a valid e-mail address.")
    if domain in GOOGLE_DOMAINS:
        provider, basis = "google", "domain"
    elif domain in OUTLOOK_DOMAINS:
        provider, basis = "outlook", "domain"
    elif domain in ICLOUD_DOMAINS:
        provider, basis = "icloud", "domain"
    else:
        provider, basis = _from_mx(_resolve_mx(domain)), "mx"
        if provider is None:
            return DetectResponse(
                provider="unknown", basis="none", supported=False,
                message="Could not tell which calendar this address uses. Pick Google or Outlook yourself.",
            )
    supported = provider in SUPPORTED
    message = "" if supported else (
        "iCloud calendars cannot be connected yet. Invites by e-mail (.ics) still reach iCloud addresses."
    )
    return DetectResponse(provider=provider, basis=basis, supported=supported, message=message)  # type: ignore[arg-type]

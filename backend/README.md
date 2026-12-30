# Backend

Python API for LabOS, built with FastAPI.

The API exposes `GET /api/health` and Supabase Auth endpoints. Interactive docs are at `/docs`. These routes do not replace the REST API with the Supabase Data API.

| Method | Path | Who can call it |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Public. Returns a session, or `confirmation_required` when email confirmation is on. |
| `POST` | `/api/auth/login` | Public. Returns the access token, refresh token, and expiry. |
| `POST` | `/api/auth/refresh` | Public. Exchanges a refresh token for a new session. Store the new refresh token; the previous one is spent. |
| `POST` | `/api/auth/logout` | Bearer access token. Revokes that session. |
| `GET` | `/api/auth/session` | Bearer access token. Returns the user id from the verified token. |

Run it through the repository root:

```bash
make dev
make test
```

| Path | Purpose |
| --- | --- |
| `app/api/` | HTTP routers |
| `app/core/` | Settings and shared infrastructure |
| `app/models/` | SQLAlchemy models |
| `app/schemas/` | Request and response models |
| `app/services/` | Logic that should not live in route functions |
| `tests/` | Automated tests |

## Calendar sync

Connect Google Calendar or Outlook / Microsoft 365, pull their events into the LabOS calendar, and send invitations. Routes live under `/api/calendar-sync` (see `/docs`).

| Route | Purpose |
| --- | --- |
| `GET /providers` | Which providers the server is set up for, which one this person connected, and whether e-mail invites work |
| `POST /detect` | Guess the calendar system from an e-mail address (domain, then MX lookup) |
| `GET /oauth/{provider}/start` | Returns the provider sign-in URL |
| `GET /oauth/{provider}/callback` | Where the provider sends the browser back; stores the tokens |
| `POST /pull` | Events in a date range, already in the shape of the frontend's `TimelineItem` |
| `POST /invites` | Create the event in the organizer's connected calendar, or e-mail an `.ics` invitation |
| `DELETE /connections/{provider}` | Disconnect |

**How it fits together.** `services/provider_detection.py` guesses the provider, `google_calendar.py` / `microsoft_calendar.py` do OAuth and the REST calls, `calendar_sync.py` ties them to the stored tokens (`token_store.py`), `ics.py` + `mailer.py` build and send standards-based invitations. All times are Europe/Berlin, like the rest of LabOS.

**Provider detection is a hint, not a standard.** `gmail.com`, `outlook.com`, `icloud.com` etc. are unambiguous. Company and university addresses can be hosted by Google Workspace or Microsoft 365, so the server looks at the domain's MX records. If that is inconclusive the person picks the provider. The provider's own sign-in decides which account is actually linked.

**Invitations do not depend on the recipient's calendar.** An iCalendar (`.ics`, METHOD:REQUEST) e-mail is understood by Google, Outlook and Apple calendars alike. With a connected Google/Outlook calendar the event is created there instead and the provider sends the invitations (the event then also exists for the organizer); if that fails the `.ics` e-mail is sent.

**Setup.**
1. Google: create an OAuth client (Web application) in Google Cloud Console, enable the Google Calendar API, add the redirect URI `{PUBLIC_API_URL}/api/calendar-sync/oauth/google/callback`.
2. Microsoft: register an app in Microsoft Entra (Azure), add the web redirect URI `{PUBLIC_API_URL}/api/calendar-sync/oauth/outlook/callback`, delegated permissions `Calendars.ReadWrite`, `offline_access`, `User.Read`, and create a client secret.
3. Put the values in `.env` (see `.env.example`). Without them the feature stays off and the UI says "Not set up on the server".
4. For invitation e-mails set `SMTP_*`.

**Known limits.**
- Every route needs a Supabase bearer token. Only in development with no `SUPABASE_URL` does a request without a token act as `DEMO_USER_ID`. The frontend has no sign-in screen yet, so with Supabase configured calendar sync answers 401 until the frontend registers a token with `setAccessTokenSource` (`frontend/lib/session.ts`).
- There is no workspace membership model yet: a connection is private to the user who created it.
- The OAuth callback is bound to the browser by a cookie, so the frontend and `PUBLIC_API_URL` must be same-site (same host name; ports may differ).
- Tokens are kept in memory unless `DATABASE_URL` is set. With a database, `TOKEN_ENCRYPTION_KEY` (a Fernet key) is required: without it nothing is stored and calendars cannot be connected. Migrations in `app/migrations` run on first use. The second one deletes connections saved by the earlier version, so people connect again.
- Edits to an imported meeting reach Google/Outlook only when saved with "Send invitations when saving". Otherwise a later pull replaces them. Events deleted there are not removed here.
- Events are single-day; multi-day events keep their start day. Recurring events arrive as single occurrences.
- iCloud cannot be connected (it needs CalDAV with an app-specific password). Invitations by e-mail still reach iCloud addresses.
- Not tested against live Google/Microsoft accounts (no credentials available during development). Request and response handling is covered by mocked tests.


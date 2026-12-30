"use client";

import { useState } from "react";
import { useCalendarSync } from "../../hooks/useCalendarSync";
import { addDays } from "../../lib/calendar";
import { guessProvider, isEmail, type MergeResult, type SyncProvider } from "../../lib/calendarSync";
import { calendarSyncApi, SyncError, type DetectResponse } from "../../lib/calendarSyncApi";
import { workspaceDate } from "../../lib/dashboardData";
import { useLocale } from "../providers/LocaleProvider";
import { useWorkspace } from "../providers/WorkspaceProvider";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";

/** Connect Google / Outlook and merge (pull) their events into the LabOS calendar. */
export function CalendarSyncDialog({ onClose }: { onClose: () => void }) {
  const { t } = useLocale();
  const { mergeEvents } = useWorkspace();
  const { status, loading, failed, refresh } = useCalendarSync();
  const [email, setEmail] = useState("");
  const [detected, setDetected] = useState<DetectResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [start, setStart] = useState(workspaceDate);
  const [end, setEnd] = useState(addDays(workspaceDate, 90));
  const [summary, setSummary] = useState<{ provider: string; result: MergeResult; skipped: number; truncated: boolean } | null>(null);

  const providers = status?.providers ?? [];
  const connected = providers.filter((provider) => provider.connected);

  async function connect(provider: SyncProvider) {
    setBusy(true);
    setError("");
    try {
      // The provider's own sign-in page decides which account is linked; the address only pre-fills it.
      window.location.href = await calendarSyncApi.authorizationUrl(provider, email.trim());
    } catch (problem) {
      setError(problem instanceof SyncError ? problem.message : t("Calendar sync failed."));
      setBusy(false);
    }
  }

  async function detect() {
    setError("");
    setDetected(null);
    if (!isEmail(email)) {
      setError(t("Enter a valid e-mail address."));
      return;
    }
    setBusy(true);
    try {
      const result = await calendarSyncApi.detect(email.trim());
      setDetected(result);
      if (result.supported && result.provider !== "unknown" && result.provider !== "icloud") {
        const known = providers.find((provider) => provider.id === result.provider);
        if (known?.configured) await connect(result.provider);
      }
    } catch {
      // Server unreachable: fall back to the domain-only guess so the person is not stuck.
      const guess = guessProvider(email);
      setDetected({
        provider: guess,
        basis: guess === "unknown" ? "none" : "domain",
        supported: guess === "google" || guess === "outlook",
        message: "",
      });
    } finally {
      setBusy(false);
    }
  }

  async function pull(provider: SyncProvider) {
    setBusy(true);
    setError("");
    setSummary(null);
    try {
      const response = await calendarSyncApi.pull(provider, start, end);
      const result = mergeEvents(response.events);
      setSummary({ provider, result, skipped: response.skipped, truncated: !!response.truncated });
    } catch (problem) {
      setError(problem instanceof SyncError ? problem.message : t("Calendar sync failed."));
    } finally {
      setBusy(false);
    }
  }

  async function disconnect(provider: SyncProvider) {
    setBusy(true);
    try {
      await calendarSyncApi.disconnect(provider);
      setSummary(null);
      await refresh();
    } catch (problem) {
      setError(problem instanceof SyncError ? problem.message : t("Calendar sync failed."));
    } finally {
      setBusy(false);
    }
  }

  const rangeBad = !start || !end || end < start;
  const label = (id: SyncProvider) => providers.find((provider) => provider.id === id)?.label ?? id;

  return (
    <Dialog
      className="task-dialog"
      title={t("Merge calendars")}
      eyebrow={t("Calendar")}
      onClose={onClose}
    >
      <div className="sync-body">
        {failed && (
          <p className="field-error" role="alert">
            {t("The LabOS server could not be reached.")}
          </p>
        )}
        {loading && !status && <p className="field-hint">{t("Loading…")}</p>}

        {connected.length > 0 && (
          <section className="sync-section" aria-label={t("Pull events")}>
            <h3>{t("Pull events")}</h3>
            <p className="field-hint">
              {t("Imports events from your connected calendar. Events already imported are updated, never duplicated.")}
            </p>
            <div className="sync-range">
              <label className="field">
                <span>{t("From")}</span>
                <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
              </label>
              <label className="field">
                <span>{t("To")}</span>
                <input type="date" value={end} aria-invalid={rangeBad} onChange={(e) => setEnd(e.target.value)} />
              </label>
            </div>
            {rangeBad && (
              <p className="field-error" role="alert">
                {t("The end date must not be before the start date.")}
              </p>
            )}
            <ul className="sync-list">
              {connected.map((provider) => (
                <li key={provider.id}>
                  <span>
                    <strong>{provider.label}</strong>
                    <small>{provider.account_email}</small>
                  </span>
                  <span className="sync-actions">
                    <button
                      type="button"
                      className="button button-primary"
                      disabled={busy || rangeBad}
                      onClick={() => void pull(provider.id)}
                    >
                      <Icon name="calendar" size={15} />
                      {t("Pull events")}
                    </button>
                    <button
                      type="button"
                      className="button"
                      disabled={busy}
                      onClick={() => void disconnect(provider.id)}
                    >
                      {t("Disconnect")}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            {summary?.truncated && (
              <p className="field-error" role="alert">
                {t("Not all events were imported. Choose a shorter date range and pull again.")}
              </p>
            )}
            {summary && (
              <p className="field-hint" role="status">
                {t("{provider}: {added} added, {updated} updated, {unchanged} unchanged, {skipped} skipped.", {
                  provider: label(summary.provider as SyncProvider),
                  added: summary.result.added,
                  updated: summary.result.updated,
                  unchanged: summary.result.unchanged,
                  skipped: summary.skipped,
                })}
              </p>
            )}
          </section>
        )}

        <section className="sync-section" aria-label={t("Connect a calendar")}>
          <h3>{t("Connect a calendar")}</h3>
          <label className="field">
            <span>{t("Your calendar e-mail")}</span>
            <input
              type="email"
              value={email}
              placeholder="name@example.com"
              onChange={(e) => {
                setEmail(e.target.value);
                setDetected(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void detect();
                }
              }}
              autoComplete="email"
            />
          </label>
          <button type="button" className="button button-primary" disabled={busy || !email} onClick={() => void detect()}>
            {t("Find my calendar")}
          </button>
          {detected && detected.provider === "icloud" && (
            <p className="field-hint">{t("iCloud calendars cannot be connected yet. Invitations by e-mail still reach iCloud addresses.")}</p>
          )}
          {detected &&
            (detected.provider === "unknown" || (detected.supported && !providers.find((p) => p.id === detected.provider)?.configured)) && (
              <p className="field-hint">
                {detected.provider === "unknown"
                  ? t("We could not tell which calendar this address uses. Choose one:")
                  : t("This calendar is not set up on the server yet. Choose another:")}
              </p>
            )}
          <ul className="sync-list">
            {providers.map((provider) => (
              <li key={provider.id}>
                <span>
                  <strong>{provider.label}</strong>
                  <small>
                    {provider.connected
                      ? t("Connected as {email}", { email: provider.account_email })
                      : provider.configured
                        ? t("Not connected")
                        : t("Not set up on the server")}
                  </small>
                </span>
                {!provider.connected && (
                  <button
                    type="button"
                    className={`button${detected?.provider === provider.id ? " button-primary" : ""}`}
                    disabled={busy || !provider.configured}
                    onClick={() => void connect(provider.id)}
                  >
                    {t("Connect")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <span />
          <button type="button" className="button" onClick={onClose}>
            {t("Close")}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { calendarSyncApi, type ProvidersResponse } from "../lib/calendarSyncApi";

/** Which calendars the server supports and which ones this person has connected. */
export function useCalendarSync(userId: string) {
  const [status, setStatus] = useState<ProvidersResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setStatus(await calendarSyncApi.providers(userId));
      setFailed(false);
    } catch {
      setStatus(null);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const connected = status?.providers.filter((provider) => provider.connected) ?? [];
  return { status, loading, failed, refresh, connected };
}

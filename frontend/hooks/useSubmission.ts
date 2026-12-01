import { useCallback, useRef, useState } from "react";

export type SubmissionResult<T> = { ok: true; value: T } | { ok: false };

// Tracks one asynchronous form submission and ignores repeated submits while it is running.
// `onSuccess` runs in the same update as clearing `submitting`, so a form is never briefly
// seen as finished but still holding its submitted draft.
export function useSubmission() {
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(false);

  const submit = useCallback(
    async <T>(
      action: () => Promise<T>,
      onSuccess?: (value: T) => void,
    ): Promise<SubmissionResult<T>> => {
      if (inFlight.current) return { ok: false };
      inFlight.current = true;
      setSubmitting(true);
      setFailed(false);
      try {
        const value = await action();
        onSuccess?.(value);
        return { ok: true, value };
      } catch {
        setFailed(true);
        return { ok: false };
      } finally {
        inFlight.current = false;
        setSubmitting(false);
      }
    },
    [],
  );

  const clearFailure = useCallback(() => setFailed(false), []);

  return { submitting, failed, submit, clearFailure };
}

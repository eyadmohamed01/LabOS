"use client";

import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

const compactWorkspace = "(width < 1000px)";

function subscribeToCompactWorkspace(onChange: () => void) {
  const media = window.matchMedia(compactWorkspace);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function isCompactWorkspace() {
  return window.matchMedia(compactWorkspace).matches;
}

function isCompactOnServer() {
  return false;
}

export function useQuickCapturePanel() {
  const compact = useSyncExternalStore(
    subscribeToCompactWorkspace,
    isCompactWorkspace,
    isCompactOnServer,
  );
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const restoreFocus = useRef(false);

  const focusCapture = useCallback(() => {
    if (open) {
      inputRef.current?.focus();
      return;
    }
    const active = document.activeElement;
    openerRef.current = active instanceof HTMLElement && active !== document.body
      ? active
      : null;
    setOpen(true);
  }, [open]);

  const closeCapture = useCallback((returnFocus = true) => {
    restoreFocus.current = returnFocus;
    setOpen(false);
  }, []);

  useLayoutEffect(() => {
    if (open) {
      inputRef.current?.focus();
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      const opener = openerRef.current;
      if (opener?.isConnected && !opener.closest("[inert]") && opener.getClientRects().length > 0) {
        opener.focus({ preventScroll: true });
      } else {
        triggerRef.current?.focus({ preventScroll: true });
      }
    }
  }, [open, compact]);

  return { open, compact, inputRef, triggerRef, focusCapture, closeCapture };
}

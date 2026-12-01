"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { decideNavigation, nextNavigationStep } from "../../lib/navigationGuard";
import { Dialog } from "../ui/Dialog";
import { useLocale } from "./LocaleProvider";

interface FormState {
  dirty: boolean;
  saving: boolean;
}

interface NavigationGuardValue {
  setFormState: (id: string, state: FormState | null) => void;
  // Call from a Link's `onNavigate` with the complete destination URL. Returns false when
  // the navigation was intercepted because changes are unsaved or still being saved.
  confirmNavigation: (event: { preventDefault: () => void }, href: string) => boolean;
}

const NavigationGuardContext = createContext<NavigationGuardValue | null>(null);

// Warns before unsaved form changes are discarded by in-app links, a refresh or closing the tab,
// and waits for submissions in progress. Browser Back/Forward between client routes cannot be
// intercepted without history manipulation.
export function NavigationGuardProvider({ children }: { children: ReactNode }) {
  const { t } = useLocale();
  const router = useRouter();
  const [forms, setForms] = useState<ReadonlyMap<string, FormState>>(() => new Map());
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const stayRef = useRef<HTMLButtonElement>(null);

  const states = Array.from(forms.values());
  const dirty = states.some((state) => state.dirty);
  const saving = states.some((state) => state.saving);
  const step = nextNavigationStep({ dirty, saving });

  const setFormState = useCallback((id: string, state: FormState | null) => {
    setForms((current) => {
      const previous = current.get(id);
      if (!state) {
        if (!previous) return current;
        const next = new Map(current);
        next.delete(id);
        return next;
      }
      if (previous?.dirty === state.dirty && previous.saving === state.saving) return current;
      return new Map(current).set(id, state);
    });
  }, []);

  const confirmNavigation = useCallback(
    (event: { preventDefault: () => void }, href: string) => {
      const decision = decideNavigation(href, window.location.href, { dirty, saving });
      if (decision.action === "allow") return true;
      event.preventDefault();
      setPendingHref(decision.destination);
      return false;
    },
    [dirty, saving],
  );

  // Continue an intercepted navigation once the saves it waited for have finished
  // and nothing unsaved is left. A failed save keeps its form dirty and asks instead.
  useEffect(() => {
    if (!pendingHref || step !== "navigate") return;
    setPendingHref(null);
    router.push(pendingHref);
  }, [pendingHref, step, router]);

  const protect = dirty || saving;
  useEffect(() => {
    if (!protect) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Legacy browsers require a return value; modern ones show their own generic text.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [protect]);

  const value = useMemo(
    () => ({ setFormState, confirmNavigation }),
    [setFormState, confirmNavigation],
  );

  return (
    <NavigationGuardContext.Provider value={value}>
      {children}
      {pendingHref && step !== "navigate" && (
        <Dialog
          title={t(step === "wait" ? "Saving your changes" : "Discard unsaved changes?")}
          onClose={() => setPendingHref(null)}
          initialFocus={stayRef}
          className="confirm-dialog"
        >
          <p className="detail-description" aria-live="polite">
            {step === "wait"
              ? t("Your changes are still being saved. You will continue as soon as saving is finished.")
              : t("You have changes on this page that have not been saved. If you leave now, they will be lost.")}
          </p>
          <div className="dialog-actions confirm-actions">
            <button
              ref={stayRef}
              type="button"
              className="button"
              onClick={() => setPendingHref(null)}
            >
              {t(step === "wait" ? "Stay on this page" : "Keep editing")}
            </button>
            {step === "confirm" && (
              <button
                type="button"
                className="button button-primary"
                onClick={() => {
                  const href = pendingHref;
                  setPendingHref(null);
                  router.push(href);
                }}
              >
                {t("Discard changes")}
              </button>
            )}
          </div>
        </Dialog>
      )}
    </NavigationGuardContext.Provider>
  );
}

export function useNavigationGuard() {
  const context = useContext(NavigationGuardContext);
  if (!context) throw new Error("useNavigationGuard requires a NavigationGuardProvider.");
  return context;
}

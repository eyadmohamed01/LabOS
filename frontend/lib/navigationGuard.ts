export interface GuardState {
  // Edited values that have not been submitted.
  dirty: boolean;
  // Submissions that are still in progress.
  saving: boolean;
}

export type NavigationDecision =
  | { action: "allow" }
  // Intercept and keep the complete destination, including the query (e.g. `?dashboard=empty`).
  | { action: "intercept"; destination: string };

export function decideNavigation(
  href: string,
  currentUrl: string,
  state: GuardState,
): NavigationDecision {
  const target = new URL(href, currentUrl);
  // Staying on the same page never discards anything.
  if (target.pathname === new URL(currentUrl).pathname) return { action: "allow" };
  if (!state.dirty && !state.saving) return { action: "allow" };
  return { action: "intercept", destination: target.pathname + target.search + target.hash };
}

export type PendingNavigationStep = "wait" | "confirm" | "navigate";

// What an intercepted navigation does next: wait for saves to finish, ask before
// discarding unsaved edits, or continue once nothing would be lost.
export function nextNavigationStep(state: GuardState): PendingNavigationStep {
  if (state.saving) return "wait";
  if (state.dirty) return "confirm";
  return "navigate";
}

import test from "node:test";
import assert from "node:assert/strict";
import { decideNavigation, nextNavigationStep } from "../lib/navigationGuard.ts";
import { overviewPath, profileSettingsPath, tasksPath, workspaceHref } from "../lib/workspaceRoutes.ts";

const origin = "http://localhost:3000";
const clean = { dirty: false, saving: false };
const unsaved = { dirty: true, saving: false };
const saving = { dirty: false, saving: true };

test("navigation without unsaved or pending changes is never intercepted", () => {
  assert.deepEqual(
    decideNavigation(tasksPath, `${origin}${profileSettingsPath}`, clean),
    { action: "allow" },
  );
});

test("an intercepted navigation keeps the empty dashboard preview", () => {
  const href = workspaceHref(overviewPath, "empty");
  assert.deepEqual(
    decideNavigation(href, `${origin}${profileSettingsPath}?dashboard=empty`, unsaved),
    { action: "intercept", destination: "/overview?dashboard=empty" },
  );
  assert.deepEqual(
    decideNavigation(workspaceHref(tasksPath, "populated"), `${origin}${profileSettingsPath}`, unsaved),
    { action: "intercept", destination: "/tasks" },
  );
});

test("links to the current page compare pathnames, ignoring the preview query", () => {
  const href = workspaceHref(profileSettingsPath, "empty");
  assert.deepEqual(
    decideNavigation(href, `${origin}${profileSettingsPath}?dashboard=empty`, unsaved),
    { action: "allow" },
  );
  assert.deepEqual(decideNavigation(`${profileSettingsPath}/`, `${origin}${profileSettingsPath}`, saving), {
    action: "intercept",
    destination: "/settings/profile/",
  });
});

test("submissions in progress are intercepted even when nothing is left unsaved", () => {
  assert.equal(decideNavigation(tasksPath, `${origin}${profileSettingsPath}`, saving).action, "intercept");
});

test("pending navigation waits for saves before offering to discard anything", () => {
  assert.equal(nextNavigationStep({ dirty: false, saving: true }), "wait");
  assert.equal(nextNavigationStep({ dirty: true, saving: true }), "wait");
  // A failed save leaves its form dirty, so the user is asked instead of losing it.
  assert.equal(nextNavigationStep({ dirty: true, saving: false }), "confirm");
  // A successful save leaves nothing to lose, so the navigation continues.
  assert.equal(nextNavigationStep({ dirty: false, saving: false }), "navigate");
});

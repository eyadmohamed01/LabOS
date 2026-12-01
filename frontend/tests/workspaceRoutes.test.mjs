import test from "node:test";
import assert from "node:assert/strict";
import {
  findWorkspaceRoute,
  overviewPath,
  profileSettingsPath,
  tasksPath,
  workspaceHref,
  workspaceNavigation,
} from "../lib/workspaceRoutes.ts";

test("the main navigation keeps its sections and excludes profile settings", () => {
  assert.deepEqual(
    workspaceNavigation.map(({ id }) => id),
    ["overview", "projects", "tasks", "calendar", "people", "decisions", "documents"],
  );
  assert.ok(!workspaceNavigation.some(({ href }) => href === profileSettingsPath));
});

test("overview and tasks keep Quick Capture", () => {
  for (const path of [overviewPath, tasksPath]) {
    const route = findWorkspaceRoute(path);
    assert.equal(route?.quickCapture, true);
    assert.equal(route?.sidebar, true);
  }
});

test("profile settings is a workspace route without Quick Capture", () => {
  const route = findWorkspaceRoute(profileSettingsPath);
  assert.equal(route?.id, "profile");
  assert.equal(route?.label, "Profile settings");
  assert.equal(route?.parentLabel, "Settings");
  assert.equal(route?.quickCapture, false);
  assert.equal(route?.sidebar, false);
  assert.equal(findWorkspaceRoute(`${profileSettingsPath}/`)?.id, "profile");
});

test("unknown paths are not workspace routes", () => {
  assert.equal(findWorkspaceRoute("/settings"), undefined);
  assert.equal(findWorkspaceRoute("/"), undefined);
});

test("profile links keep the empty dashboard preview", () => {
  assert.equal(workspaceHref(profileSettingsPath, "populated"), "/settings/profile");
  assert.equal(workspaceHref(profileSettingsPath, "empty"), "/settings/profile?dashboard=empty");
});

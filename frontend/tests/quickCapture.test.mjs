import assert from "node:assert/strict";
import test from "node:test";

import { captureTitleLimit, quickCaptureTitle } from "../lib/quickCapture.ts";
import { attentionToTask } from "../lib/tasks.ts";

test("quick capture trims the title and keeps person and deadline text literal", () => {
  const title = "Email @Elena about #Atlas by 10 Dec";
  assert.equal(quickCaptureTitle("  " + title + "  "), title);
});

test("quick capture rejects blank input and respects the existing title limit", () => {
  assert.equal(quickCaptureTitle(" \t "), null);
  const title = "a".repeat(captureTitleLimit);
  assert.equal(quickCaptureTitle(title), title);
  assert.equal(quickCaptureTitle(title + "b"), null);
});

test("a captured task keeps the project and the personal owner/requester relationship", () => {
  const task = attentionToTask({
    id: "capture-example",
    kind: "capture",
    title: "Check controls",
    label: "Just captured",
    description: "Captured for review.",
    projectId: "atlas",
    assigneeId: "current-user",
    priority: "normal",
  }, false, "current-user", "2026-12-09");

  assert.equal(task.projectId, "atlas");
  assert.equal(task.ownerId, "current-user");
  assert.equal(task.requesterId, undefined);
  assert.equal(task.source, "capture");
});

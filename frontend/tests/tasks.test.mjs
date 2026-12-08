import assert from "node:assert/strict";
import test from "node:test";
import { conflictPairs, conflictingEvents, settleAcknowledgments } from "../lib/dashboardInsights.ts";
import { eventInterval, layoutDay } from "../lib/calendar.ts";
import {
  attentionToTask,
  berlinClock,
  byNewest,
  calendarDeadlines,
  offsetIsCleared,
  sortAttention,
  conflictItems,
  projectCounts,
  taskMetrics,
  deadlineFromOffset,
  deriveAttention,
  relinkDeadlines,
  shiftWorkingDays,
  taskAlerts,
  composeTasks,
  isOverdue,
  matchesView,
  needsFollowUp,
  openBlockers,
  relationOf,
  workingDaysBetween,
} from "../lib/tasks.ts";

const ME = "elena";
const TODAY = "2026-11-18"; // Wednesday
const task = (overrides = {}) => ({
  id: "t",
  title: "Task",
  description: "",
  ownerId: ME,
  status: "open",
  createdDate: "2026-11-02",
  source: "manual",
  ...overrides,
});

test("owner/requester decide the relationship; there is no waiting status", () => {
  assert.equal(relationOf(task(), ME), "personal");
  assert.equal(relationOf(task({ requesterId: ME }), ME), "personal");
  assert.equal(relationOf(task({ ownerId: "alex", requesterId: ME }), ME), "waiting-for-others");
  assert.equal(relationOf(task({ requesterId: "alex" }), ME), "others-waiting");
  assert.equal(relationOf(task({ ownerId: "alex", requesterId: "taylor" }), ME), "third-party");
});

test("date-only deadline is overdue from 00:00 the following day", () => {
  assert.equal(isOverdue(task({ dueDate: "2026-11-18" }), TODAY), false);
  assert.equal(isOverdue(task({ dueDate: "2026-11-17" }), TODAY), true);
  assert.equal(isOverdue(task({ dueDate: "2026-11-17", status: "completed" }), TODAY), false);
  // timed deadline today: overdue only once the time has passed
  const timed = task({ dueDate: TODAY, dueTime: "17:00" });
  assert.equal(isOverdue(timed, TODAY, "16:59"), false);
  assert.equal(isOverdue(timed, TODAY, "17:01"), true);
});

test("working days exclude Saturday and Sunday", () => {
  assert.equal(workingDaysBetween("2026-11-13", "2026-11-16"), 1); // Fri → Mon
  assert.equal(workingDaysBetween("2026-11-13", "2026-11-20"), 5); // Fri → next Fri
  assert.equal(workingDaysBetween("2026-11-18", "2026-11-18"), 0);
});

test("follow-up needs: others own it, I requested it, deadline passed or none, quiet > threshold", () => {
  const base = task({ ownerId: "alex", requesterId: ME, createdDate: "2026-11-02" });
  assert.equal(needsFollowUp(base, ME, TODAY), true); // no deadline, 12 working days quiet
  assert.equal(needsFollowUp({ ...base, dueDate: "2026-11-30" }, ME, TODAY), false); // not past due
  assert.equal(needsFollowUp({ ...base, dueDate: "2026-11-10" }, ME, TODAY), true);
  assert.equal(needsFollowUp({ ...base, lastContactDate: "2026-11-17" }, ME, TODAY), false); // recent contact
  assert.equal(needsFollowUp({ ...base, status: "cancelled" }, ME, TODAY), false);
  assert.equal(needsFollowUp({ ...base, ownerId: ME }, ME, TODAY), false);
  // threshold is "exceeds": 5 working days quiet is not enough, 6 is
  const five = { ...base, lastContactDate: "2026-11-11" }; // Wed → Wed = 5 working days
  assert.equal(needsFollowUp(five, ME, TODAY), false);
  assert.equal(needsFollowUp({ ...five, followUpAfterDays: 4 }, ME, TODAY), true);
  assert.equal(needsFollowUp({ ...five, lastContactDate: "2026-11-10" }, ME, TODAY), true);
});

test("blockers are derived from relationships and disappear when completed", () => {
  const milestone = task({ id: "m", milestone: true });
  const blocker = task({ id: "b", blocksId: "m" });
  const ctx = (tasks) => ({ me: ME, today: TODAY, tasks });
  assert.equal(openBlockers(milestone, [milestone, blocker]).length, 1);
  assert.equal(matchesView("blocked", milestone, ctx([milestone, blocker])), true);
  const done = { ...blocker, status: "completed" };
  assert.equal(matchesView("blocked", milestone, ctx([milestone, done])), false);
});

test("saved views", () => {
  const ctx = (tasks) => ({ me: ME, today: TODAY, tasks });
  const mineOverdue = task({ dueDate: "2026-11-10" });
  const theirsOverdue = task({ ownerId: "alex", requesterId: ME, dueDate: "2026-11-10" });
  assert.equal(matchesView("overdue", mineOverdue, ctx([])), true);
  assert.equal(matchesView("overdue", theirsOverdue, ctx([])), false); // belongs to follow-up logic
  assert.equal(matchesView("waiting", theirsOverdue, ctx([])), true);
  assert.equal(matchesView("waiting-me", task({ requesterId: "alex" }), ctx([])), true);
  assert.equal(matchesView("week", task({ dueDate: "2026-11-24" }), ctx([])), true);
  assert.equal(matchesView("week", task({ dueDate: "2026-11-25" }), ctx([])), false);
  assert.equal(matchesView("done", task({ status: "cancelled" }), ctx([])), true);
});

test("overview follow-ups owned by someone else become 'waiting for' tasks", () => {
  const item = {
    id: "budget", title: "x", kind: "follow-up", label: "", description: "",
    assigneeId: "james", priority: "normal", dueDate: "2026-11-18",
  };
  const converted = attentionToTask(item, false, ME, TODAY);
  assert.equal(relationOf(converted, ME), "waiting-for-others");
  assert.equal(attentionToTask({ ...item, assigneeId: ME }, true, ME, TODAY).status, "completed");
});

test("newest first sorts by creation date, ties keep their original order", () => {
  const older = task({ id: "older", createdDate: "2026-11-02" });
  const newer = task({ id: "newer", createdDate: "2026-11-12" });
  const tieA = task({ id: "tie-a", createdDate: "2026-11-12" });
  const sorted = [older, newer, tieA].sort(byNewest).map((t) => t.id);
  assert.deepEqual(sorted, ["newer", "tie-a", "older"]);
});

test("composeTasks merges overview items, workspace tasks and edits", () => {
  const items = [
    { id: "a", title: "A", kind: "overdue", label: "", description: "", assigneeId: ME, priority: "normal", dueDate: "2026-11-10" },
    { id: "cal", title: "C", kind: "calendar", label: "", description: "", assigneeId: ME, priority: "high" },
  ];
  const seeds = [task({ id: "s", title: "Seed" })];
  const make = (completed, edits) => composeTasks({ items, completed: new Set(completed), seeds, edits, me: ME, today: TODAY });
  assert.deepEqual(make([], {}).map((t) => t.id), ["a", "s"]); // calendar warning skipped
  assert.equal(make([], { a: { status: "in-progress" } })[0].status, "in-progress");
  assert.equal(make(["a"], { a: { status: "in-progress" } })[0].status, "completed"); // Overview done-ness wins
  assert.equal(make(["a"], { a: { status: "cancelled" } })[0].status, "cancelled");
  assert.equal(make([], { s: { title: "Edited" } })[1].title, "Edited");
  // clearing the requester in an edit really clears it
  const waiting = composeTasks({
    items: [{ ...items[0], kind: "follow-up", assigneeId: "alex" }],
    completed: new Set(), seeds: [], edits: { a: { requesterId: undefined } }, me: ME, today: TODAY,
  });
  assert.equal(relationOf(waiting[0], ME), "personal");
});

test("working-day shifts skip weekends (§19)", () => {
  assert.equal(shiftWorkingDays("2026-11-23", -1), "2026-11-20"); // Mon − 1 working day = Fri
  assert.equal(shiftWorkingDays("2026-11-25", -1), "2026-11-24"); // Wed − 1 = Tue
  assert.equal(shiftWorkingDays("2026-11-20", 1), "2026-11-23"); // Fri + 1 = Mon
  assert.equal(shiftWorkingDays("2026-11-21", -1), "2026-11-20"); // Sat − 1 = Fri
});

test("moving an event recalculates linked deadlines; offset 0 follows date and time", () => {
  const slides = task({ id: "slides", eventId: "seminar", offset: { amount: -1, unit: "working-days" }, dueDate: "2026-11-18" });
  const abstract = task({ id: "abs", eventId: "abstract", offset: { amount: 0, unit: "calendar-days" }, dueDate: "2026-11-18", dueTime: "17:00" });
  const free = task({ id: "free", eventId: "seminar", dueDate: "2026-11-18" }); // linked without offset: untouched
  const all = [slides, abstract, free];
  assert.deepEqual(relinkDeadlines(all, { id: "seminar", date: "2026-11-19", time: "14:00" }), []); // unchanged
  assert.deepEqual(relinkDeadlines(all, { id: "seminar", date: "2026-11-25", time: "14:00" }), [{ id: "slides", dueDate: "2026-11-24" }]);
  assert.deepEqual(relinkDeadlines(all, { id: "abstract", date: "2026-11-20", time: "09:00" }), [{ id: "abs", dueDate: "2026-11-20", dueTime: "09:00" }]);
  assert.deepEqual(deadlineFromOffset({ date: "2026-11-23" }, { amount: 2, unit: "calendar-days" }), { dueDate: "2026-11-25" });
});

test("attention labels follow the current task state", () => {
  const labels = { overdue: (n) => `${n} days overdue`, due: (d) => `Due ${d}` };
  const item = { id: "e", title: "E", kind: "overdue", label: "2 days overdue", description: "", assigneeId: ME, priority: "high", dueDate: "2026-11-16" };
  const derive = (t) => deriveAttention([item], [task({ id: "e", ...t })], ME, TODAY, labels)[0];
  assert.equal(derive({ dueDate: "2026-11-16" }).label, "2 days overdue");
  assert.equal(derive({ dueDate: "2026-11-10" }).label, "8 days overdue"); // refreshed, not frozen
  const moved = derive({ dueDate: "2026-12-10" });
  assert.deepEqual([moved.kind, moved.label], ["capture", "Due 2026-12-10"]); // no longer overdue, never dropped
  assert.equal(derive({ dueDate: "2026-11-16", ownerId: "alex", requesterId: ME }).kind, "follow-up"); // reassigned
  assert.equal(derive({ dueDate: "2026-11-16", status: "completed" }).label, "2 days overdue"); // done items untouched
  const later = deriveAttention([{ ...item, kind: "capture", label: "x" }], [task({ id: "e", dueDate: "2026-11-01" })], ME, TODAY, labels)[0];
  assert.equal(later.kind, "overdue"); // an item that BECOMES overdue is promoted
});

test("bell alerts: one per task, strongest reason, mine vs waiting", () => {
  const tasks = [
    task({ id: "over", dueDate: "2026-11-10" }),
    task({ id: "fu", ownerId: "alex", requesterId: ME, createdDate: "2026-11-02" }),
    task({ id: "imp", dueDate: "2026-11-24", priority: "high" }),
    task({ id: "soon", dueDate: "2026-11-20" }),
    task({ id: "later", dueDate: "2026-12-30" }),
    task({ id: "far-high", dueDate: "2026-12-30", priority: "high" }),
    task({ id: "done", dueDate: "2026-11-10", status: "completed" }),
    task({ id: "theirs", ownerId: "alex", dueDate: "2026-11-10" }),
  ];
  const alerts = taskAlerts(tasks, ME, TODAY).map((a) => `${a.task.id}:${a.reason}`);
  assert.deepEqual(alerts, ["over:overdue", "fu:follow-up", "imp:important", "soon:upcoming"]);
});

test("berlinClock gives Berlin wall time across winter and summer time", () => {
  assert.deepEqual(berlinClock(new Date("2026-11-18T11:00:00Z")), { date: "2026-11-18", time: "12:00" }); // CET (UTC+1)
  assert.deepEqual(berlinClock(new Date("2026-07-01T10:00:00Z")), { date: "2026-07-01", time: "12:00" }); // CEST (UTC+2)
  assert.deepEqual(berlinClock(new Date("2026-11-18T23:30:00Z")), { date: "2026-11-19", time: "00:30" }); // next day in Berlin
});

test("timed deadlines are overdue the same day once the Berlin time has passed", () => {
  const abstract = task({ id: "abs", dueDate: TODAY, dueTime: "09:00" });
  const ctx = (nowTime) => ({ me: ME, today: TODAY, nowTime, tasks: [] });
  assert.equal(matchesView("overdue", abstract, ctx("12:00")), true);
  assert.equal(matchesView("overdue", abstract, ctx("08:59")), false);
  assert.equal(matchesView("overdue", abstract, ctx(undefined)), false); // no clock → date-only rule
  const alerts = taskAlerts([{ ...abstract, priority: "high" }], ME, TODAY, "12:00");
  assert.equal(alerts[0].reason, "overdue"); // not "important"
  assert.equal(alerts[0].days, 0);
});

test("a timed overdue task is re-derived as overdue today", () => {
  const labels = { overdue: (n) => `${n}d`, due: (d) => d };
  const item = { id: "e", title: "E", kind: "capture", label: "x", description: "", assigneeId: ME, priority: "normal" };
  const t0 = task({ id: "e", dueDate: TODAY, dueTime: "09:00" });
  assert.equal(deriveAttention([item], [t0], ME, TODAY, labels, "12:00")[0].label, "0d");
  assert.equal(deriveAttention([item], [t0], ME, TODAY, labels)[0].kind, "capture");
});

test("metrics and project counts use the full task list; Captured is provenance", () => {
  const tasks = [
    task({ id: "a", projectId: "atlas" }),
    task({ id: "b", projectId: "atlas", status: "in-progress", dueDate: "2026-11-10" }),
    task({ id: "c", projectId: "atlas", status: "completed" }),
    task({ id: "d", status: "cancelled" }),
    task({ id: "e", source: "capture" }),
  ];
  const schedule = [
    { id: "x", kind: "deadline", date: "2026-11-20", title: "", description: "", attendeeIds: [] },
    { id: "y", kind: "deadline", date: "2026-11-30", title: "", description: "", attendeeIds: [] },
    { id: "z", kind: "meeting", date: "2026-11-19", title: "", description: "", attendeeIds: [] },
  ];
  assert.deepEqual(taskMetrics(tasks, schedule, TODAY), { open: 3, resolved: 2, captured: 1, deadlines: 1 });
  assert.deepEqual(projectCounts("atlas", tasks, TODAY), { open: 2, overdue: 1 });
  // completing a task changes open/resolved, never captured
  const after = taskMetrics(tasks.map((t) => (t.id === "e" ? { ...t, status: "completed" } : t)), schedule, TODAY);
  assert.deepEqual([after.open, after.resolved, after.captured], [2, 3, 1]);
});

test("conflict warnings share the Calendar's overlap rule and have stable ids", () => {
  const meeting = (id, time, endTime, extra = {}) => ({ id, title: id, kind: "meeting", date: "2026-11-19", time, endTime, description: "", attendeeIds: [ME], ...extra });
  const events = [meeting("seminar", "14:00", "15:00"), meeting("partner", "14:30", "15:15"), meeting("other", "16:00", "17:00")];
  const pairs = conflictPairs(events, ME);
  assert.deepEqual(pairs.map((p) => p.id), ["conflict:seminar:partner"]);
  assert.deepEqual([...conflictingEvents(events, ME)].sort(), ["partner", "seminar"]); // same set the Calendar highlights
  const items = conflictItems(pairs, ME, { title: (a, b) => `${a} x ${b}`, description: () => "d" });
  assert.deepEqual([items[0].id, items[0].kind, items[0].title, items[0].assigneeId], ["conflict:seminar:partner", "calendar", "seminar x partner", ME]);
  // moving the seminar away resolves the conflict: the warning (and its id) disappears
  assert.deepEqual(conflictPairs([{ ...events[0], date: "2026-11-25" }, events[1], events[2]], ME), []);
  // not attending → no warning
  assert.deepEqual(conflictPairs(events, "someone-else"), []);
});

test("a meeting without an end time overlaps exactly where the calendar draws it (PR #11 item 04)", () => {
  const meeting = (id, time, endTime) => ({ id, title: id, kind: "meeting", date: "2026-11-18", time, endTime, description: "", attendeeIds: [ME] });
  const lab = meeting("lab", "10:00", "11:00");
  const open = meeting("open", "10:15", undefined);
  // one interval for layout and conflicts: 10:15 + 60 min, flagged as assumed
  assert.deepEqual(eventInterval(open), { start: 615, end: 675, endKnown: false });
  assert.deepEqual(eventInterval(lab), { start: 600, end: 660, endKnown: true });
  const [pair] = conflictPairs([lab, open], ME);
  assert.equal(pair.id, "conflict:lab:open");
  assert.equal(pair.assumedEnd, true);
  assert.equal(conflictPairs([lab, meeting("b", "10:30", "11:30")], ME)[0].assumedEnd, false);
  const placed = layoutDay([lab, open]);
  assert.deepEqual(placed.map((p) => [p.item.id, p.lanes, p.endKnown]), [["lab", 2, true], ["open", 2, false]]); // drawn side by side
  // the assumed hour ends at 11:15, so a 11:30 meeting neither overlaps in the grid nor in the alerts
  const later = meeting("later", "11:30", "12:00");
  assert.deepEqual(conflictPairs([open, later], ME), []);
  assert.deepEqual(layoutDay([open, later]).map((p) => p.lanes), [1, 1]);
  assert.equal(eventInterval({}), null); // all-day items have no interval
});

test("an acknowledgment is scoped to one continuous overlap (PR #11 blocker 02)", () => {
  const meeting = (id, date, time, endTime) => ({ id, title: id, kind: "meeting", date, time, endTime, description: "", attendeeIds: [ME] });
  const partner = meeting("partner", "2026-11-19", "14:30", "15:15");
  const seminar = (date) => meeting("seminar", date, "14:00", "15:00");
  let acknowledged = new Set(["conflict:seminar:partner", "ethics"]);
  // still overlapping after an unrelated edit: stays acknowledged
  acknowledged = settleAcknowledgments(acknowledged, conflictPairs([seminar("2026-11-19"), partner], ME));
  assert.ok(acknowledged.has("conflict:seminar:partner"));
  // the seminar moves to 25 Nov: the pair stops overlapping, so its acknowledgment is dropped (other ids untouched)
  acknowledged = settleAcknowledgments(acknowledged, conflictPairs([seminar("2026-11-25"), partner], ME));
  assert.deepEqual([...acknowledged], ["ethics"]);
  // moved back to 19 Nov: the warning exists again and is NOT hidden by the earlier acknowledgment
  const pairs = conflictPairs([seminar("2026-11-19"), partner], ME);
  const items = conflictItems(pairs, ME, { title: () => "t", description: () => "d" });
  assert.deepEqual(items.map((i) => i.id).filter((id) => !acknowledged.has(id)), ["conflict:seminar:partner"]);
  // nothing to drop: the same set is returned
  assert.equal(settleAcknowledgments(acknowledged, pairs), acknowledged);
});

test("Attention is derived from all current tasks with the Tasks/bell rules (PR #11 blocker 01)", () => {
  const labels = { overdue: (n) => `${n} days overdue`, due: (d) => `Due ${d}`, waiting: (d) => `Waiting since ${d}`, open: "Open" };
  const items = [
    { id: "budget", title: "Follow up on equipment budget", kind: "follow-up", label: "Waiting since 13 Nov", description: "", assigneeId: "james", priority: "normal", dueDate: "2026-11-16", waitingSince: "2026-11-13", followUpAfterDays: 2 },
    { id: "cap", title: "Captured", kind: "capture", label: "Just captured", description: "", assigneeId: ME, priority: "normal", dueDate: "2026-11-10" },
  ];
  const seeds = [
    task({ id: "t-chapter", title: "Comment on thesis chapter draft", dueDate: "2026-11-14", requesterId: "amira" }), // mine, overdue, never an Overview item
    task({ id: "t-flyer", ownerId: "sofia", requesterId: ME, dueDate: "2026-11-12", createdDate: "2026-11-02", lastContactDate: "2026-11-05" }),
    task({ id: "t-fine", dueDate: "2026-12-30" }), // neither overdue nor quiet: not in Attention
    task({ id: "t-done", dueDate: "2026-11-01", status: "completed" }),
  ];
  const run = (edits = {}) => {
    const tasks = composeTasks({ items, completed: new Set(), seeds, edits, me: ME, today: TODAY });
    return { tasks, attention: deriveAttention(items, tasks, ME, TODAY, labels) };
  };
  const { tasks, attention } = run();
  const kinds = Object.fromEntries(attention.map((a) => [a.id, a.kind]));
  assert.deepEqual(kinds, { budget: "follow-up", cap: "overdue", "t-chapter": "overdue", "t-flyer": "follow-up" });
  assert.equal(attention.find((a) => a.id === "t-chapter").label, "4 days overdue");
  assert.equal(attention.find((a) => a.id === "t-flyer").label, "Waiting since 2026-11-05");
  assert.equal(attention.find((a) => a.id === "budget").label, "Waiting since 2026-11-13");
  // same eligibility as the bell: every Attention overdue/follow-up task is a bell alert and vice versa
  const bell = taskAlerts(tasks, ME, TODAY).filter((a) => a.reason === "overdue" || a.reason === "follow-up").map((a) => a.task.id).sort();
  assert.deepEqual(bell, attention.map((a) => a.id).sort());
  // a captured task appears once, even though it is also overdue
  assert.equal(attention.filter((a) => a.id === "cap").length, 1);
  // reassigning the follow-up to myself (assigned to AND by me, due later) removes the waiting label and the follow-up
  const edited = run({ budget: { ownerId: ME, requesterId: undefined, createdById: ME, dueDate: "2026-12-10" } });
  const budget = edited.attention.find((a) => a.id === "budget");
  assert.deepEqual([budget.kind, budget.label], ["capture", "Due 2026-12-10"]);
  assert.ok(!taskAlerts(edited.tasks, ME, TODAY).some((a) => a.task.id === "budget" && a.reason === "follow-up"));
  // completing a seed task takes it out of Attention
  assert.ok(!run({ "t-chapter": { status: "completed" } }).attention.some((a) => a.id === "t-chapter"));
});

test("what matters first: overdue, calendar conflicts, follow-ups, then the rest", () => {
  const entry = (id, kind, priority = "normal", dueDate) => ({ id, kind, priority, dueDate, title: id, label: "", description: "", assigneeId: ME });
  const sorted = sortAttention([
    entry("cap", "capture", "high"),
    entry("fu", "follow-up", "high", "2026-11-10"),
    entry("cal", "calendar", "high", "2026-11-19"),
    entry("late-normal", "overdue", "normal", "2026-11-10"),
    entry("late-high", "overdue", "high", "2026-11-16"),
    entry("late-high-older", "overdue", "high", "2026-11-12"),
  ]).map((e) => e.id);
  assert.deepEqual(sorted, ["late-high-older", "late-high", "late-normal", "cal", "fu", "cap"]);
});

test("relinking or editing the deadline of an offset task clears the offset with one shared condition (PR #11 item 05)", () => {
  const linked = task({ id: "slides", eventId: "seminar", dueDate: "2026-11-18", offset: { amount: -1, unit: "working-days" } });
  const same = { dueDate: "2026-11-18", dueTime: "", eventId: "seminar" };
  assert.equal(offsetIsCleared(linked, same), false);
  assert.equal(offsetIsCleared(linked, { ...same, eventId: "standup" }), true); // another event
  assert.equal(offsetIsCleared(linked, { ...same, eventId: "" }), true); // unlinked
  assert.equal(offsetIsCleared(linked, { ...same, dueDate: "2026-11-19" }), true); // derived deadline edited
  assert.equal(offsetIsCleared(linked, { ...same, dueTime: "09:00" }), true);
  assert.equal(offsetIsCleared(task({ eventId: "seminar" }), { ...same, eventId: "standup" }), false); // nothing to clear
  assert.equal(offsetIsCleared(undefined, same), false); // a new task
});

test("calendar deadlines: mine only, mirrored event moments are not drawn twice unless overdue", () => {
  const events = [{ id: "abstract", date: "2026-11-18", time: "17:00" }];
  const mirrored = task({ id: "abs", eventId: "abstract", dueDate: "2026-11-18", dueTime: "17:00" });
  const tasks = [mirrored, task({ id: "own", dueDate: "2026-11-20" }), task({ id: "theirs", ownerId: "alex", dueDate: "2026-11-20" }), task({ id: "done", dueDate: "2026-11-20", status: "completed" })];
  assert.deepEqual(calendarDeadlines(tasks, events, ME, TODAY, "12:00").map((t) => t.id), ["own"]);
  // once the event has passed the task is overdue and shows again
  assert.deepEqual(calendarDeadlines(tasks, events, ME, TODAY, "18:00").map((t) => t.id), ["abs", "own"]);
});

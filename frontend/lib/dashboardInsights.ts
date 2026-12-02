import type { AttentionItem, TimelineItem } from "../types/dashboard";
import { eventInterval } from "./calendar.ts";

export function openTasks(
  items: readonly AttentionItem[],
  completed: ReadonlySet<string>,
) {
  return items.filter(
    (item) => item.kind !== "calendar" && !completed.has(item.id),
  );
}

export function overviewMetrics(
  items: readonly AttentionItem[],
  completed: ReadonlySet<string>,
  schedule: readonly TimelineItem[],
  referenceDate: string,
) {
  const reference = Date.parse(`${referenceDate}T12:00:00Z`);
  return {
    open: openTasks(items, completed).length,
    resolved: items.filter(
      (item) => item.kind !== "calendar" && completed.has(item.id),
    ).length,
    captured: items.filter((item) => item.kind === "capture").length,
    deadlines: schedule.filter(
      (item) =>
        item.kind === "deadline" &&
        Date.parse(`${item.date}T12:00:00Z`) >= reference &&
        Date.parse(`${item.date}T12:00:00Z`) < reference + 7 * 86400000,
    ).length,
  };
}

export function projectTaskCounts(
  projectId: string,
  items: readonly AttentionItem[],
  completed: ReadonlySet<string>,
) {
  const tasks = openTasks(items, completed).filter(
    (item) => item.projectId === projectId,
  );
  return {
    open: tasks.length,
    overdue: tasks.filter((item) => item.kind === "overdue").length,
  };
}

export interface ConflictPair {
  id: string;
  first: TimelineItem;
  second: TimelineItem;
  /** True when one of the meetings has no end time, so the overlap relies on the assumed default length. */
  assumedEnd: boolean;
}

/**
 * Overlapping meetings the person attends (same date, intervals overlap). The ONE overlap rule:
 * the Calendar indicators, the Timeline, the Attention list and the bell all derive from this.
 * Intervals come from eventInterval(), the same function the Calendar grid draws with, so a meeting
 * without an end time overlaps exactly where the grid shows it (and is marked `assumedEnd`).
 * Each pair has a stable id so a warning disappears exactly when the conflict does.
 */
export function conflictPairs(
  items: readonly TimelineItem[],
  personId: string,
): ConflictPair[] {
  const pairs: ConflictPair[] = [];
  const meetings = items.flatMap((item) => {
    const span = eventInterval(item);
    return item.kind === "meeting" && span && item.attendeeIds.includes(personId)
      ? [{ item, span }]
      : [];
  });
  for (let a = 0; a < meetings.length; a++)
    for (let b = a + 1; b < meetings.length; b++) {
      const left = meetings[a],
        right = meetings[b];
      if (
        left.item.date === right.item.date &&
        left.span.start < right.span.end &&
        right.span.start < left.span.end
      ) {
        const [first, second] =
          `${left.item.time}${left.item.id}` <= `${right.item.time}${right.item.id}`
            ? [left.item, right.item]
            : [right.item, left.item];
        pairs.push({
          id: `conflict:${first.id}:${second.id}`,
          first,
          second,
          assumedEnd: !left.span.endKnown || !right.span.endKnown,
        });
      }
    }
  return pairs;
}

/**
 * An acknowledgment ("resolved") belongs to ONE continuous overlap. Once a pair stops overlapping its
 * id is forgotten, so the same two meetings clash again later as a NEW warning instead of staying hidden.
 */
export function settleAcknowledgments(
  acknowledged: ReadonlySet<string>,
  pairs: readonly { id: string }[],
): ReadonlySet<string> {
  const live = new Set(pairs.map((pair) => pair.id));
  const kept = [...acknowledged].filter(
    (id) => !id.startsWith("conflict:") || live.has(id),
  );
  return kept.length === acknowledged.size ? acknowledged : new Set(kept);
}

export function conflictingEvents(
  items: readonly TimelineItem[],
  personId: string,
): ReadonlySet<string> {
  const conflicts = new Set<string>();
  for (const { first, second } of conflictPairs(items, personId)) {
    conflicts.add(first.id);
    conflicts.add(second.id);
  }
  return conflicts;
}

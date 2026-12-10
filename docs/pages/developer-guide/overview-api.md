---
title: Overview API contract
---

# Overview API contract

Issue #20 defines the response for the proposed `GET /api/workspaces/{workspaceId}/overview`. The route will be registered after the shared authentication and workspace membership checks are available. The read is scoped to the requested workspace and authenticated viewer. The future handler will return 401 for a missing or invalid session, 404 for an unknown or inaccessible workspace, and 503 for a required dependency failure. A source may be explicitly unavailable during local integration. Access failures must never be treated as partial data.

## Response

The response schema is `OverviewResponse` in `backend/app/schemas/overview.py`. Serialize using camelCase aliases, including dictionary property names defined by the schema. Pydantic can export the serialization schema with `OverviewResponse.model_json_schema(mode="serialization", by_alias=True)`.

| Field | Type | Meaning |
| --- | --- | --- |
| `workspaceId` | ID | Workspace selected through the caller's authorized workspace context. |
| `asOf` | UTC timestamp | One reference instant shared by every projection. |
| `timezone` | IANA zone | Workspace time zone, for example `Europe/Berlin`. |
| `sources` | Object | The readiness of `tasks`, `calendar`, `projects` and `people`. Each is `ready` or `unavailable`. |
| `people` | Person summary array | Visible display information for referenced people. Each entry has `id`, `name`, `initials` and nullable `avatarUrl`. |
| `attention` | Object | `items` and `countsByKind`. |
| `timeline` | Object | `items`, nullable `nextDeadline` and nullable `todayCount`. |
| `metrics` | Object | Nullable `openTasks`, `deadlinesNext7Days`, `openByPriority` and `openByAssignee`. |
| `activeProjects` | Object | `items` and nullable `total`. |

IDs are nonempty, whitespace-free, case-sensitive strings. Readers preserve the canonical IDs of shared entities and reuse them across panels. Persisted entities can use UUIDs encoded as strings, and adapters can also pass existing text IDs such as those in the Tasks and Calendar PR. A row's `source` has `kind` and `id`. The pair is the row's stable identity, so a task and calendar occurrence may use the same textual ID without colliding. Project and person references use canonical IDs in this workspace. The people directory is a display lookup and may omit an unresolved or undisclosable person. A missing display record must never grant access to that person or resource.

Calendar dates use `YYYY-MM-DD` and represent dates in the workspace zone. Local wall times use `HH:MM`, with `null` for an all-day or date-only entry. `asOf` accepts an offset-bearing RFC 3339 timestamp and serializes in UTC with `Z`. Instants and wall times are distinct. Calendar and Tasks provide resolved dates and the shared services will agree how ambiguous or nonexistent local times are resolved across daylight-saving transitions. A dated entry with an end time uses the same local date, following the current Calendar scope.

### Attention

Each `items` entry has `source`, `kind`, `title`, `description`, and nullable `projectId`, `ownerId`, `requesterId`, `priority`, `dueDate`, `dueTime`, `waitingSince` and `conflict`. The `kind` codes are `overdue`, `follow-up`, `calendar` and `capture`. The `priority` codes are `high`, `normal` and `low`. The frontend translates reason labels from the code and facts. Supplied titles and descriptions are content.

Task rows use a `task` source and require an owner. The owner performs the work and the requester waits for its result. A missing requester or a requester equal to the owner means the task is personal. A follow-up row needs a distinct requester and `waitingSince`, the last contact date or the creation date. Task creation identity is independent. A calendar warning uses a `calendar-conflict` source and `conflict` with two distinct `events` (each with `id` and `title`) and a boolean `assumedEnd`. The conflict ID comes from Calendar. Keep one attention row per task and a stable order. Christopher's service owns eligibility, follow-up thresholds and the conflict rules.

`countsByKind` has `overdue`, `followUp`, `calendar` and `capture`. The three task counts require Tasks. The calendar count requires Calendar. Counts cover the full authorized result before limiting rows.

### Timeline

Each row has `source`, `kind`, `title`, `description`, `date`, nullable `time`, `endTime`, `location` and `projectId`, and an `attendeeIds` array. Its kind is `meeting`, `deadline` or `milestone`. Sources are `calendar-event` for a canonical occurrence, or `task` for a task deadline or milestone. Task entries use an empty attendee array and a null end time.

`nextDeadline` has the same shape as a Timeline row and may be outside the visible list. `todayCount` covers all visible items for the workspace's local date before list limits. Both fields require Tasks and Calendar. If both are ready and there is no upcoming deadline, `nextDeadline` is null. A task whose effective deadline merely mirrors its linked occurrence contributes one logical deadline. Calendar and Tasks decide when entries are distinct. Readers supply effective task dates so Overview can consume them without recalculating offsets.

### Work Metrics

`openTasks` includes `open` and `in-progress` tasks across the full authorized set. `openByPriority` has nonnegative integer `high`, `normal` and `low` counts. Map an unset task priority to `normal` for the breakdown. `openByAssignee` contains unique `{ ownerId, count }` entries. Both breakdowns sum to `openTasks` and depend on Tasks. The Person reader is used for display labels.

`deadlinesNext7Days` uses the same visibility and de-duplication as Timeline. It covers the seven local calendar dates starting on the current local date, using both the Tasks and Calendar sources. The agreed projection should also fix the treatment of milestones and already elapsed timed deadlines. Keep `Resolved`, `Captured` and `Show resolved` in the existing session state until the team agrees to durable definitions.

### Active Projects

Each `items` entry has `id`, `code`, `name`, `description`, `discipline`, `status`, `phase`, nullable `dueDate`, `memberIds`, nullable `openTasks` and `overdueTasks`, and nullable `nextMilestone`. The health codes for `status` are `on-track` and `needs-attention`. The reader selects active projects separately from this health indicator. `nextMilestone` contains `taskId`, `title` and nullable `dueDate`. Project task counts and the next milestone use Tasks. `total` counts authorized active projects before any list limit.

### Ready, empty and unavailable

Use `ready` and numeric zero for a completed query with no matching records. Use `unavailable` and `null` for a count that cannot be computed. Lists remain arrays and contain rows only from ready sources. When Tasks is unavailable, project cards remain available from Projects, with task counts and `nextMilestone` set to null. The `sources` object distinguishes this state from a project with no upcoming milestone. For Person lookup failures, keep the canonical person references so the frontend can display its fallback.

Synthetic responses for a populated workspace, an empty workspace, and a workspace without Task data are stored in `backend/tests/fixtures/overview/`. In `partial.json`, `attention.countsByKind.calendar` is 1, `attention.countsByKind.overdue` is null, `metrics.openTasks` is null, and `activeProjects.total` is 1.

## Reader interfaces

The protocols in `backend/app/services/overview_readers.py` are read-only interfaces for the future Overview service. All readers receive `OverviewReadScope` with a workspace ID, verified viewer person ID, reference instant and time zone. Services construct this scope after authorization. Reader results carry their `workspace_id`. Call `scope.check_records(...)` on each returned collection, including Calendar occurrences and conflicts, before projecting or aggregating. Readers remain responsible for enforcing visibility within that workspace.

| Interface | Responsibility |
| --- | --- |
| `TaskReader.read_tasks(scope)` | Return authorized tasks. Include owner/requester, four states, source, effective due date and time, project and occurrence references, follow-up inputs and the milestone flag. Reuse the canonical Task reader when it lands. |
| `CalendarReader.read_calendar(scope)` | Return visible occurrences and conflicts, including missing-end metadata and authorized attendees or event details. Reuse the Calendar service's conflict IDs and rules. |
| `ProjectReader.read_active_projects(scope)` | Return visible active projects and their member IDs. This read supplies card data and excludes Task-derived metrics. |
| `PersonReader.read_people(scope, person_ids)` | Resolve the referenced people that the viewer can see. Return display fields without account, email or authorization details. |

A successful read may return no records. `None` marks an unavailable source. The future route decides which sources can be optional in local integration and reports required failures with 503. These protocols define the fields Overview consumes. The domain teams retain ownership of persistence and business rules.

## Team decisions before integration

- **Christopher** owns canonical Task and Calendar reads. Agree on ID mapping for text and UUID IDs, deadline de-duplication, the time window for upcoming deadlines, milestone eligibility and ordering, and local-time edge cases.
- **Andrii and Torsten** supply the authenticated account and client. The team must assign ownership of workspace membership and viewer-to-person resolution before enabling the endpoint.
- **Projects and People owners** must agree on active-project selection, health mapping, and person visibility. Eyad's Profile work can supply display enrichment. Professional profile fields remain descriptive.
- **Dashboard** adapts the response to the existing Overview after these decisions. Keep the existing UI and locale handling, and reuse the team's shared SQLAlchemy session and domain readers.

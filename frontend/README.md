# Frontend

Next.js application for LabOS, written in React and TypeScript.

The operational dashboard opens at `/overview`, the task dashboard at `/tasks` and the calendar at `/calendar`. All three routes share the workspace layout. Opening `/` redirects to Overview. Other sidebar sections are disabled until their features are available.

Run it from the repository root:

```bash
make dev
```

| Path          | Purpose                    |
| ------------- | -------------------------- |
| `app/`        | Routes and the root layout |
| `components/` | Reusable UI                |
| `hooks/`      | Shared React hooks         |
| `lib/`        | Helpers that are not UI    |
| `types/`      | Shared TypeScript types    |
| `public/`     | Static files               |

## Dashboard frontend

Use **Aa** in the top bar to switch among standard, large, and extra-large text. LabOS remembers the selection in this browser.

- `app/(workspace)/layout.tsx` mounts the shared workspace layout. Its pages mount the Overview and Tasks components.
- `components/layout/` contains the workspace shell, sidebar, top bar, theme toggle and shared overlays. The top bar and **N** open the shared Quick Capture panel on every workspace route. The panel docks beside the workspace on desktop and fills the content area on narrow screens. Closing or navigating preserves the draft. Successful capture and **Discard draft** clear it.
- `components/providers/` owns locale and workspace session state. `WorkspaceProvider` supplies captures, task status, the current schedule and derived tasks to the layout and pages.
- `components/overview/`, `components/tasks/`, `components/quick-capture/` and `components/search/` contain feature UI. `components/ui/` contains shared dialogs, icons and primitives.
- `lib/dashboardData.ts` holds typed sample data, separate from rendering. Its reference date is **18 November 2026**, with schedule times in Berlin (CET).
- `types/dashboard.ts` defines the data contracts; `lib/dashboard.ts` contains date formatting and detail projections.
- Projects show phase, the next milestone, and live open/overdue task counts. Research progress is not represented as a percentage.
- `lib/dashboardInsights.ts` derives open, resolved, captured, and upcoming-deadline counts, plus priority and assignee distributions. Calendar warnings are separate from tasks. Resolved/captured counts describe this session; assignee charts count tasks and do not estimate capacity.
- `lib/search.ts` provides ranked multi-term search across titles, projects, people, labels, and descriptions. Every term must match. One-character queries match title word prefixes only. Longer words support one-edit typo tolerance, including adjacent transpositions. Search includes type/project/status filters, original-text highlighting, contextual matches, and arrow/Enter keyboard selection. The index includes session captures and resolved items.
- `app/globals.css` defines the warm light palette, graphite navigation, violet accent, and responsive breakpoints. No UI library, external fonts, or additional runtime dependencies are needed.
- The header theme toggle offers light/dark palettes and remembers `labos.theme` in browser storage. A small pre-hydration initializer applies the saved palette before paint; the toggle still works if storage is blocked. Theme changes synchronize across tabs on the same origin. The default is light, independent of the operating system setting.
- The layout is desktop first: a persistent sidebar and parallel Attention/Timeline columns. Narrow layouts stack these panels and use an accessible navigation drawer.
- `lib/i18n.ts` contains a typed English/German message catalog. The EN/DE control updates interface labels, document language, and `Intl.DateTimeFormat` output. It is a session-only frontend preference, ready for a future account setting. Research titles, descriptions, and user-authored text retain their original language.
- Core interaction motion uses CSS and the Web Animations API: spring-shaped feedback, coordinated panel entry, dialog entry/exit, capture confirmation, and FLIP list reflow in `hooks/useAnimatedList.ts`. These brief animations remain enabled independently of the system motion preference, as specified for this frontend.

Capture, task resolution/reopening, and Undo update React state only. Refreshing resets the workspace. Capture IDs are session-local identifiers that also work over HTTP/LAN without secure-context browser APIs. Search covers the dashboard’s sample tasks, projects, and schedule entries. Item and project dialogs show their context without leaving the current workspace route. There are no new API endpoints, calendar connections, document downloads, authentication flows, or persistent writes.

Keyboard support includes `N` to add a task, `/` to open search, `Escape` to close dialogs/navigation, and a skip link. Shortcuts do not intercept text entry. Native dialogs contain focus; the mobile navigation contains focus and makes background content inert.

## Tasks page

Sidebar → **Tasks** opens `/tasks`, built from the Implementation Brief (§8–§10, §15, §24, §34).

- **One way to add a task:** the *Add task* button (or the `N` key) opens `components/tasks/TaskDialog.tsx`: title, description, assigned to, assigned by (defaults to you; the person who assigns a task is its creator and the one waiting for the result, and assigning to yourself makes it personal), due date and time, project, priority, plus *More details* (linked event, follow-up threshold, last contact, milestone, blocks milestone). Every task has an **Edit** button on its row and in its detail dialog; editing also offers the status (open / in progress / completed / cancelled).
- `types/tasks.ts` is the Task model. There is deliberately **no "waiting" status**; waiting is derived from owner/requester.
- `lib/tasks.ts` holds the rules as pure functions: owner/requester relationship, overdue, Mon–Fri working days, the follow-up trigger (5 working days by default), derived blockers, the saved views, and `composeTasks`, which merges Overview items, workspace tasks and edits into the single list used by the Tasks page, search and calendar.
- Saved views (tabs with live counts): Active, My overdue, Waiting for others, Others waiting for me, Due this week, Blocked milestones, Completed. Filter dropdowns only offer projects and people that exist in the *current* view and are hidden when there is nothing to choose.
- **One session user:** ownership, task views, the calendar and alerts all use the same user id. In the empty workspace that is the professor (`emptyWorkspaceUser`), so a task is never saved without an owner.
- **One clock:** every overdue check (My overdue, Attention, bell, event-move warnings) uses the same Berlin date *and time* (`workspaceDate` / `workspaceTime`, sample values; `berlinClock()` in `lib/tasks.ts` returns the real ones). A timed deadline is overdue on the same day once its time has passed; a date-only deadline becomes overdue the next day.
- Overview items and tasks stay in sync: new tasks also appear in Attention, metrics and search. Attention, metrics, project counts and the bell are **derived from the current task state** (`deriveAttention`, `taskAlerts` in `lib/tasks.ts`): after a due date or assignee changes, labels such as "2 days overdue" are recalculated, and a task that is no longer overdue is relabelled with its due date instead of disappearing. `deriveAttention` checks **every current task** (Overview items and workspace tasks) with `attentionReason`, the same eligibility as the Tasks page and the bell; a captured task has one entry, and `sortAttention` orders them overdue → calendar conflicts → follow-ups → rest.
- **Metrics, project counts and charts** count the full task list (`taskMetrics`, `projectCounts`). *Captured* means tasks created with Add task this session (`source: "capture"`), independent of their current state.
- **Calendar conflicts** are derived from the current events with one overlap rule (`conflictPairs`, shared with the Calendar), each with a stable id, so Overview and the bell show a warning exactly while the overlap exists. Marking a conflict resolved applies to **one continuous overlap**: `settleAcknowledgments` forgets the acknowledgment when the meetings stop overlapping, so the warning returns if they clash again. A meeting **without an end time** counts as one hour everywhere (`eventInterval` in `lib/calendar.ts`, used by both the grid and the overlap rule) and is labelled "no end time".
- **Bell alerts** come from all tasks (not only Overview items), one alert per task, strongest reason wins: *overdue* (my task, deadline passed) > *follow-up* (§24 trigger) > *important* (my high-priority task due within 7 days) > *upcoming* (my task due within 2 days), plus calendar-conflict warnings.
- `lib/taskData.ts` is fictional sample data. Tests: `node --test tests/*.test.mjs`.

## Calendar

Sidebar → **Calendar** opens `/calendar` (`components/calendar/CalendarView.tsx`, maths in `lib/calendar.ts`): Month, Week and Day (time grid, overlapping events side by side, all-day row), and a 30-day Agenda. Weeks start on Monday. Task deadlines owned by the current user can be overlaid (*Add task* creates one for the chosen day). Overlapping meetings, overdue and high-priority tasks are emphasised, with a "Needs your attention" box, a today summary and a legend. The Timeline lists the same upcoming task deadlines next to events. The Week and Day grids cover the full day (00:00–24:00), so early and late events are placed correctly. *Add event* / *Edit* / *Delete* use `EventDialog.tsx`; new events also show in the Overview timeline. **Moving an event recalculates the deadlines of tasks linked to it with an offset** (calendar or working days, §19; offset 0 follows the event's date and time) and warns only when a task *becomes* overdue because of the move (not when it already was). **Offsets cannot be created in the task form yet:** linking a new task to an event only copies the event's date and time as an absolute deadline; offsets come from data (sample data, or the API once it exists). Editing a derived deadline by hand (or changing its linked event) removes the offset after a warning (`offsetIsCleared`, one condition for warning and save). **Deleting an event** keeps its linked tasks with their current deadline and removes the link. Events use the existing three kinds (meeting, deadline, milestone) and are single-day. Recurrence, multi-day events and ICS import are not implemented (the brief requires a maintained ICS library for that).

## Supabase (prepared, not connected)

Nothing calls Supabase yet; the app uses in-memory sample data.

- `lib/taskRepository.ts` is the only persistence layer: `list`, `get`, `create`, `update`, `upsertMany`, `remove`, with a Supabase (REST, no extra dependency) and an in-memory implementation. `getTaskRepository()` returns Supabase only when real keys are present.
- `supabase/schema.sql` (repository root) is the table definition to run in the Supabase SQL editor. Row Level Security is **enabled with no policies**, so the browser cannot read or write anything until proper workspace-scoped policies exist; a commented template for workspace membership is included. Never add a blanket `using (true)` policy.
- The repository-root `.env.example` lists the Supabase variables as empty, commented placeholders. Copy it to `.env.local`. The **service-role key is for scripts only**; never prefix it with `NEXT_PUBLIC_` or import it from a component.
- `frontend/scripts/seed-supabase.mjs` populates the table from `lib/taskData.ts`: dry run by default, `--apply` to send (run from `frontend/`: `node --env-file=.env.local scripts/seed-supabase.mjs --apply`; it reads `NEXT_PUBLIC_SUPABASE_URL` and the service-role key, which belongs only in this script's environment).
- To connect later: load with `getTaskRepository().list()` in `components/providers/WorkspaceProvider.tsx` and call `create` / `update` from `saveTask`.

## Empty dashboard preview

In development (`npm run dev -- --webpack`), use **Development preview → Empty Dashboard** below the page heading, or open `http://localhost:3000/overview?dashboard=empty`. Choose **Populated Dashboard** to return. The control and query override are disabled in production.

The empty workspace supplies no projects or events to the sidebar, capture field, metrics, or search. It uses a generic professor identity. **Add a task** opens the shared session-only capture panel; captured tasks appear in Attention, metrics, and search. Project creation and calendar connection are visibly marked **Coming soon** and disabled. There are no integration calls or backend changes.

Each preview keeps its own captures and completions. The preview query follows workspace navigation. Switching preview closes overlays and keeps a separate capture draft for each preview. Refreshing clears both sessions. Themes and EN/DE translations apply to both views. Zero-data charts are omitted from the first-use view.

## Authentication

The guest pages live under `app/(auth)/` (a route group, so the URLs stay `/login` and `/register`), outside the workspace shell. They call the FastAPI `/api/auth` endpoints via `resolveApiBaseUrl()`. `AuthProvider` (mounted once in the root layout) holds the session and persists tokens; `RequireAuth` guards the workspace routes and `RedirectIfAuthenticated` keeps a signed-in user out of the guest pages. `useApiClient` attaches the bearer token to protected `/api` calls. Password recovery (`/forgot-password`) is not implemented yet.

## Local checks

From `frontend/`, with Node.js and the locked dependencies installed:

```bash
npm ci
npm run build
npx tsc --noEmit --incremental false
node --test tests/*.test.mjs
```

The repository currently has no lint script or ESLint configuration. For hot reload without Docker, use `npm run dev -- --webpack` and open the printed local URL. The existing Next.js configuration produces a standalone production build.

The dependency-free Node test runner uses native TypeScript stripping (Node 22.18+ or Node 24). Tests cover short-query precision, ranking, multi-term matching, typos, German normalization, combined filters, session records, metric boundaries, meeting overlaps, and capture IDs without browser crypto or a monotonic clock.

For a UI smoke test, open `/overview` and `/tasks` directly, use the sidebar, and use browser Back and Forward. Capture a task and verify it remains visible in Tasks, Attention, global search and notifications after navigation. Also check capture (including blank input), attention categories, resolution and Undo, search and its no-results state, and event/project detail dialogs. Check EN/DE labels, dates, and longer German strings on desktop. Verify keyboard focus and responsive overflow. Sample edits should reset on refresh.

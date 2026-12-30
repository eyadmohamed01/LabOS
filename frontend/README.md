# Frontend

Next.js application for LabOS, written in React and TypeScript.

The operational dashboard opens at `/overview` and the task dashboard at `/tasks`. Both routes share the workspace layout. Opening `/` redirects to Overview. Other sidebar sections are disabled until their features are available.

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

Keyboard support includes `N` to focus capture, `/` to open search, `Escape` to close dialogs/navigation, and a skip link. Shortcuts do not intercept text entry. Native dialogs contain focus; the mobile navigation contains focus and makes background content inert.

## Tasks page

Sidebar → **Tasks** opens `/tasks`, built from the Implementation Brief (§8–§10, §15, §24, §34).

- `types/tasks.ts` is the Task model: owner, requester, deadline (date + optional time), status (`open`, `in-progress`, `completed`, `cancelled`), last external contact, follow-up threshold, milestone flag and `blocksId`. There is deliberately **no "waiting" status**; waiting is derived from owner/requester.
- `lib/tasks.ts` holds all rules as pure functions (no clock, no React): owner/requester relationship, overdue (date-only deadlines become overdue the next day), working-day arithmetic (Mon–Fri, no holidays), the five-condition follow-up trigger with the 5-working-day default, derived blockers, and the saved views.
- Saved views (tabs with live counts): Active, My overdue, Waiting for others, Others waiting for me, Due this week, Blocked milestones, Completed. "Open Decisions" belongs to the future Decisions section.
- `lib/taskData.ts` is fictional sample data covering every rule. `components/tasks/TasksView.tsx` receives the shared `Task[]` projection, so an API adapter can replace the sample data at the provider boundary. `attentionToTask` converts Overview items and treats follow-ups owned by someone else as "waiting for".
- Not yet implemented: creating tasks with owner/requester/deadline (Quick Capture still creates simple tasks), the "Reply received" action, event-relative deadlines (data model only), and status changes other than resolve/reopen.
- Tests: `node --test tests/tasks.test.mjs`.

## Calendar

Sidebar → **Calendar** opens `/calendar` (`components/calendar/`, maths in `lib/calendar.ts`): Month, Week, Day and a 30-day Agenda, weeks start on Monday, the grid covers 00:00–24:00 and overlapping events sit side by side. Your task deadlines can be overlaid. **Overdue tasks and overlapping meetings are called out**: a "Needs your attention" box above the grid, emphasised chips (overdue and important first, so they never hide under "+N more") and an overdue block at the top of the Agenda. *Add event*, and **Edit event** from any event's detail dialog, use `EventDialog.tsx` (edit, delete with confirmation). Moving an event recalculates the deadlines of tasks linked to it with an offset and warns when a task becomes overdue because of it. Calendar warnings in Attention and the notifications are **derived from the current events**, so they follow every add, move and delete.

**Merge calendars** (`CalendarSyncDialog.tsx`) connects Google or Outlook and pulls events into the calendar (`lib/calendarSync.ts` merges by provider + external id, never by title, so pulling twice never duplicates). **Invite by e-mail** in the event form sends invitations when the event is saved. Both need the backend (see `backend/README.md` → Calendar sync). Imported events are copies: edit them in Google/Outlook; the next pull replaces local edits.

Tests: `node --test tests/calendar.test.mjs tests/calendarSync.test.mjs`.

## Empty dashboard preview

In development (`npm run dev -- --webpack`), use **Development preview → Empty Dashboard** below the page heading, or open `http://localhost:3000/overview?dashboard=empty`. Choose **Populated Dashboard** to return. The control and query override are disabled in production.

The empty workspace supplies no projects or events to the sidebar, capture field, metrics, or search. It uses a generic professor identity. **Add a task** opens the shared session-only capture panel; captured tasks appear in Attention, metrics, and search. Project creation and calendar connection are visibly marked **Coming soon** and disabled. There are no integration calls or backend changes.

Each preview keeps its own captures and completions. The preview query follows workspace navigation. Switching preview closes overlays and keeps a separate capture draft for each preview. Refreshing clears both sessions. Themes and EN/DE translations apply to both views. Zero-data charts are omitted from the first-use view.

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

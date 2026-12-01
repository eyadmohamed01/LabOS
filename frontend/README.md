# Frontend

Next.js application for LabOS, written in React and TypeScript.

The operational dashboard opens at `/overview`, the task dashboard at `/tasks`, and Profile Settings at `/settings/profile`. All three routes share the workspace layout. Opening `/` redirects to Overview. Other sidebar sections are disabled until their features are available.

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

- `app/(workspace)/layout.tsx` mounts the shared workspace layout. Its pages mount the Overview and Tasks components.
- `components/layout/` contains the workspace shell, sidebar, top bar, theme toggle and shared overlays. Quick Capture is composed in the shell so drafts survive navigation between Overview and Tasks.
- `components/providers/` owns locale and workspace session state. `WorkspaceProvider` supplies captures, task status, the current schedule and derived tasks to the layout and pages.
- `components/overview/`, `components/tasks/` and `components/search/` contain feature UI. `components/ui/` contains shared dialogs, icons and primitives.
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

## Profile settings

Select the user profile area at the bottom-left of the sidebar to open `/settings/profile`. The page has no separate navigation item. It shows **Workspace › Settings › Profile settings** in the breadcrumb and has no Quick Capture.

**Frontend only.** Every profile operation is simulated. Nothing is sent to the backend or Supabase, no emails are sent, and no account data or password changes. Saved changes last until the page is refreshed.

- **Route metadata.** `lib/workspaceRoutes.ts` lists every workspace route with its label, an optional breadcrumb parent, and two flags: `sidebar` (whether the route is a main navigation item) and `quickCapture`. `workspaceNavigation` is derived from that list.
- **State.** `components/providers/ProfileProvider.tsx` holds the signed-in user's profile and is mounted in `app/(workspace)/layout.tsx`, above the dashboard preview. Both previews therefore show the same identity, and saved changes survive navigation between workspace routes. When an operation finishes, the provider merges only the fields it owns, so a save in one section never overwrites another section's changes. The sidebar shows the saved name, academic title, picture and professional role. Sample `Person` records, assignees and search are not linked to the profile yet.
- **Data access.** `lib/profileService.ts` defines a `ProfileService` interface and the asynchronous mock. `lib/profileData.ts` is the fictional seed and `types/profile.ts` holds the contracts. `lib/profile.ts` contains pure validation and formatting helpers, including the configurable `minimumPasswordLength` (6, matching the current Supabase Authentication rule).
- **Forms.** `components/profile/` contains four independent forms: personal information with the profile picture, professional information, email address, and password. Each has its own draft, validation, loading state and result. Reusable `TextField` and `PasswordField` live in `components/ui/FormField.tsx`; their styles are in the *Profile settings and reusable form fields* section of `app/globals.css`.
- **Pictures.** JPEG, PNG and WebP up to 2 MB are previewed with local object URLs. They are never uploaded. A file must also decode as an image, so corrupted or mislabelled files are rejected. If an avatar image still fails to load, the initials are shown instead. Unsaved previews are released when a picture is replaced, removed or cancelled, or when the form closes. The saved picture is released when it is replaced or removed, or when the workspace layout unmounts.
- **Email.** Requesting a change records a *pending* address. The current address and its verification status stay unchanged until a confirmation flow exists.
- **Passwords.** Passwords exist only in the password form's state. They are cleared after a simulated update, on Cancel, and when leaving the page. They are never stored, logged or checked against real credentials.
- **Professional information.** Role and research group are free text used only to identify the person. They do not affect permissions or group membership.
- **Unsaved changes.** `components/providers/NavigationGuardProvider.tsx` guards sidebar links and the logo, and keeps the full destination, including `?dashboard=empty`. With unsaved edits, the shared dialog asks before discarding them. While a save is in progress, the dialog waits instead of offering to discard. Navigation continues automatically once the save succeeds; if it fails, the dialog asks about the unsaved edits. Refreshing or closing the tab triggers the browser's own warning. The decision rules are pure functions in `lib/navigationGuard.ts`. **Limitation:** browser Back/Forward between client routes cannot be intercepted without history manipulation, so unsaved drafts are discarded there.
- **Simulated failures.** In development, append `?profileMock=fail` (for example `/settings/profile?profileMock=fail`) to make every simulated profile request fail, including the initial load. Forms keep their entries and can be resubmitted. Remove the parameter to succeed again.
- **Backend integration.** Implement `ProfileService` with `fetch` calls based on `resolveApiBaseUrl()`, and create it in `ProfileProvider` instead of the mock. The forms only use the provider. Replace `AvatarChange.replace` with a multipart upload, and map `pendingEmail` and `emailVerified` to the Supabase confirmation flow.
- **Tests.** `node --test tests/profile.test.mjs tests/workspaceRoutes.test.mjs tests/navigationGuard.test.mjs`.

## Empty dashboard preview

In development (`npm run dev -- --webpack`), use **Development preview → Empty Dashboard** above Quick Capture, or open `http://localhost:3000/overview?dashboard=empty`. Choose **Populated Dashboard** to return. The control and query override are disabled in production.

The empty workspace supplies no projects or events to the sidebar, capture field, metrics, or search. It uses a generic professor identity. **Add a task** focuses the existing session-only capture field; captured tasks appear in Attention, metrics, and search. Project creation and calendar connection are visibly marked **Coming soon** and disabled. There are no integration calls or backend changes.

Each preview keeps its own captures and completions. The preview query follows workspace navigation. Switching preview closes overlays and clears the capture draft. Refreshing clears both sessions. Themes and EN/DE translations apply to both views. Zero-data charts are omitted from the first-use view.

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

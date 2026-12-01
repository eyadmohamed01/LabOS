---
title: Frontend workflow
---

# Frontend workflow

The frontend is a Next.js App Router project in `frontend/`. The language is TypeScript. React components live in `app/` and `components/`.

## Day-to-day loop

```bash
make dev
```

Edit files under `frontend/`. The dev server runs `next dev` with Webpack file polling so saves are picked up from the Docker bind mount. The browser refreshes changed pages.

The container command is:

```bash
npm run dev -- --hostname 0.0.0.0 --port 3000 --webpack
```

`--hostname 0.0.0.0` makes the server reachable through the published port. `--webpack` keeps the polling configuration in `next.config.ts` active. Hot reload stays on in development and is absent from the production image.

## Useful files

- `frontend/app/layout.tsx` wraps every page.
- `frontend/app/page.tsx` redirects `/` to `/overview`.
- `frontend/app/globals.css` is the global stylesheet.
- `frontend/lib/api.ts` resolves the API base URL.
- `frontend/next.config.ts` sets `output: "standalone"` for the production image and turns on dev-server polling.

## Workspace architecture

The `app/(workspace)/` group serves `/overview`, `/tasks` and `/settings/profile`. The shared layout stays mounted during sidebar navigation. Add implemented workspace pages inside this group. Register them in `workspaceRoutes` in `frontend/lib/workspaceRoutes.ts`. Its `sidebar` flag controls whether a route is a main navigation item, and `quickCapture` controls Quick Capture above the page. Keep route files focused on composing feature components.

| Path | Responsibility |
| --- | --- |
| `components/layout/` | Workspace structure, sidebar links, top bar, theme, and shared overlays |
| `components/providers/` | Locale, the shared workspace session, the account profile, and the unsaved-changes guard |
| `components/overview/` | Attention, Timeline, projects, metrics, and Quick Capture |
| `components/tasks/` and `components/search/` | Task views and workspace search |
| `components/ui/` | Dialogs, icons, and shared UI primitives |

The workspace session provides the task list, capture and completion actions, and the current schedule. Use `useWorkspace()` for feature components that share those records. Keep view filters and other page-specific controls local. Quick Capture is mounted once in the shell to preserve the same draft on Overview and Tasks.

The development preview is selected with `?dashboard=empty`. The sidebar carries that selection between workspace pages, while the provider keeps populated and empty records in separate sessions. Reloading resets mock records. The production workspace always opens with populated sample data.

## Feature integration

- Calendar owns `app/(workspace)/calendar/page.tsx` and `components/calendar/`. When integrating it, use the displayed workspace schedule and task projection from the shared provider. Put event updates and related task deadline updates at that same boundary.
- Profile owns `app/(workspace)/settings/profile/page.tsx` and `components/profile/`. The sidebar profile area opens the page. It is frontend only: `ProfileProvider` uses the mock `ProfileService` in `lib/profileService.ts`, and every change is simulated for the session. During backend integration, replace the mock with a REST implementation of the same interface. The details and limitations are in `frontend/README.md`.
- Authentication pages belong under `app/(auth)/`, outside the workspace shell. Connect access checks at the workspace layout boundary once shared session handling is available.

## Dependencies

Add a package from the repository root with a one-off container so the lockfile on the host is updated:

```bash
docker compose -f docker-compose.dev.yml run --rm --no-deps frontend npm install <package>
```

Commit both `frontend/package.json` and `frontend/package-lock.json`. The next `make dev` rebuilds the image if the lockfile changed. If the `frontend_node_modules` volume still has the old install, remove it once:

```bash
docker volume rm labos-dev_frontend_node_modules
```

Then start `make dev` again.

## Production build

Do not run the dev server as the deployed app. `make build` produces a standalone Node server from `frontend/Dockerfile` and starts it behind Nginx. That image has `NODE_ENV=production` and does not run Webpack or React Refresh.

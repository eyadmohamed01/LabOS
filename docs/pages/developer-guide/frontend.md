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

The `app/(workspace)/` group serves `/overview` and `/tasks`. The shared layout stays mounted during sidebar navigation. Add implemented workspace pages inside this group. Register their links in `frontend/lib/workspaceRoutes.ts` and keep route files focused on composing feature components.

| Path | Responsibility |
| --- | --- |
| `components/layout/` | Workspace structure, sidebar links, top bar, theme, and shared overlays |
| `components/providers/` | Locale and the shared workspace session |
| `components/overview/` | Attention, Timeline, projects, and metrics |
| `components/quick-capture/` | Shared task capture panel and its interaction state |
| `components/tasks/` and `components/search/` | Task views and workspace search |
| `components/ui/` | Dialogs, icons, and shared UI primitives |

The workspace session provides the task list, capture and completion actions, and the current schedule. Use `useWorkspace()` for feature components that share those records. Keep view filters and other page-specific controls local. Quick Capture is mounted once in the shell. Open it from the top bar, with **N**, or with a workspace add-task action. On desktop it shares the available width with the workspace. On narrow screens the top bar stays available while capture uses the full content area. Closing the panel or navigating preserves the draft. The panel calls the existing workspace capture action for title and optional project. The action can also return a promise when persistent task creation becomes available.

The development preview is selected with `?dashboard=empty`. The sidebar carries that selection between workspace pages, while the provider keeps populated and empty records in separate sessions. Reloading resets mock records. The production workspace always opens with populated sample data.

The **Aa** control in the workspace top bar changes text size for the entire workspace. The standard size follows the browser's default, and the larger sizes scale from it. The preference is stored in this browser. Use rem units for UI text so pages and feature panels inherit the setting.

## Feature integration

- Calendar owns `app/(workspace)/calendar/page.tsx` and `components/calendar/`. When integrating it, use the displayed workspace schedule and task projection from the shared provider. Put event updates and related task deadline updates at that same boundary.
- Profile owns `app/(workspace)/settings/profile/page.tsx` and `components/profile/`. Connect the sidebar profile entry once the route is available.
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

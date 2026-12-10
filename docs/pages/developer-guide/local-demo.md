---
title: Isolated LabOS demo
---

# Isolated LabOS demo

Use Ubuntu under WSL2 or another local Linux Docker Engine. The launcher creates the separate Supabase project `labos-sprint20-demo` and keeps its configuration and synthetic account credentials in `~/labos-sprint20-demo`. The existing `supabase-local` project and its volumes stay intact. The launcher enforces loopback ports before running Alembic or creating accounts.

In the sprint checkout, run:

```bash
bash scripts/demo-local.sh start
bash scripts/demo-local.sh verify
```

The demo is at `http://127.0.0.1:18517/overview`. Look up the synthetic login locally in `~/labos-sprint20-demo/demo/accounts.json`. Use the first account for the Imaging Lab walkthrough. Keep the credentials file private. The second account has a separate workspace for isolation checks. Reserve ports 18517, 18518 and 55721-55724 for this demo.

The launcher copies the local Supabase CLI configuration to a separate project directory and disables email confirmation for the disposable accounts there. Set `LABOS_SUPABASE_SOURCE` to the path of a local JSONC config if it is outside the default recovery directory. Keep an Ubuntu terminal open while presenting on Windows so WSL can continue forwarding loopback traffic. Run `bash scripts/demo-local.sh stop` to stop the two demo application containers. Supabase volumes and saved demo records are retained.

## Architecture

FastAPI resolves a verified Supabase account to an active workspace membership. Owners and editors can write shared workspace records. Viewers can read them. Foreign workspaces and foreign record IDs are denied before data is returned. The private `labos` schema is managed by Alembic, with a connection supplied to SQLAlchemy through `DATABASE_URL`. The Tasks and Calendar interfaces use the authenticated FastAPI client. Overview projects the same authorized records. There is one creation endpoint for the Task dialog and Quick Capture. Quick Capture supplies a request ID for safe retries.

The registration form creates an Auth account. Assign workspace memberships through the trusted provisioning process. The demo seeder provisions only synthetic accounts in the isolated local project.

## Meeting walkthrough

1. Sign in as the Imaging Lab demo user. On Overview, note the overdue task, the Timeline and the open count.
2. Open Quick Capture with the top-bar button or **N**. Create a task and confirm it appears once in Tasks and Overview.
3. Reload Tasks. Open the saved task and edit its due date. Complete it and check the new Overview count.
4. Open Calendar, create an event with a date two days ahead and check that it appears in the Overview Timeline.
5. Reload, then sign out. Visiting Overview directly should return to Login.

The production application uses persistent workspace data. The explicitly selected empty-workspace development preview is session-only. Profile settings and project creation are outside the demo's persistent workflows.

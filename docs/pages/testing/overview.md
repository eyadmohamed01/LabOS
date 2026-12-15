---
title: How we test
---

# How we test

## Automated tests

| Part | Tests | Runner |
| --- | --- | --- |
| Frontend | `frontend/tests/*.test.mjs` cover logic in `frontend/lib/` | Node test runner |
| Backend | `backend/tests/` cover the API | pytest |

Run both from the repository root:

```bash
make test
```

Both suites run in the development containers, so no local Node or Python version matters. The backend is at an early stage; add a test next to `tests/test_health.py` for every endpoint you add.

`make test-frontend` and `make test-backend` run one suite without writing a protocol. Use them while iterating.

## What to check in the app

[What to check in the app](./checklist.md) lists the checks for the running app in a browser: navigation, dialogs, languages, keyboard use and layout.

## Test protocols

Every `make test` run writes a protocol to `docs/pages/testing/protocols/`. It records who ran the tests, the branch and commit, the result of every automated test, and the list of things to check in the app.

Commit the protocol together with your change. Delete protocols from local runs you do not want to keep. Commit at least one protocol before each supervisor meeting.

## Who and when

Every feature goes through a pull request. Before merging, a team member who did not build the feature reviews it, runs `make test`, checks the app, and commits the protocol.

All protocols are listed under Testing → Protocols in this documentation, newest first.

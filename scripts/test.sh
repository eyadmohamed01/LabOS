#!/usr/bin/env bash
# Run frontend and backend tests in containers and write a test protocol page.
# The protocol is written even when tests fail; the exit code reports the failure.
set -uo pipefail

cd "$(dirname "$0")/.."

COMPOSE=(docker compose -f docker-compose.dev.yml)
# Run as the current user, so result files on the mounted folders stay editable.
USER_ID="$(id -u):$(id -g)"
RESULTS=.test-results

if ! docker compose version >/dev/null 2>&1; then
  echo "Docker Compose is required to run the tests." >&2
  exit 1
fi

rm -f "frontend/$RESULTS"/*.xml "backend/$RESULTS"/*.xml
mkdir -p "frontend/$RESULTS" "backend/$RESULTS"

echo "==> Frontend tests"
# One report per file: Node's JUnit report does not name the file a test came from.
"${COMPOSE[@]}" run --rm --build --no-deps --user "$USER_ID" --entrypoint sh frontend -c '
  status=0
  for file in tests/*.test.mjs; do
    name=$(basename "$file" .test.mjs)
    node --test \
      --test-reporter=spec --test-reporter-destination=stdout \
      --test-reporter=junit --test-reporter-destination="'"$RESULTS"'/frontend-$name.xml" \
      "$file" || status=1
  done
  exit $status'
frontend_status=$?

echo "==> Backend tests"
"${COMPOSE[@]}" run --rm --build --no-deps --user "$USER_ID" backend \
  pytest -p no:cacheprovider --junitxml="$RESULTS/backend.xml"
backend_status=$?

timestamp="$(date '+%Y-%m-%d %H:%M')"
protocol="docs/pages/testing/protocols/protocol-$(date '+%Y-%m-%d-%H%M%S').md"
dirty=()
if [ -n "$(git status --porcelain --untracked-files=no 2>/dev/null)" ]; then
  dirty=(--dirty)
fi

# The backend image already has Python, so the protocol needs nothing installed on the host.
"${COMPOSE[@]}" run --rm --no-deps --user "$USER_ID" -v "$PWD:/repo" -w /repo \
  --entrypoint python backend scripts/test_protocol.py \
  --frontend "frontend/$RESULTS"/frontend-*.xml \
  --backend "backend/$RESULTS/backend.xml" \
  --checklist docs/pages/testing/checklist.md \
  --out "$protocol" \
  --date "$timestamp" \
  --epoch "$(date +%s)" \
  --tester "$(git config user.name 2>/dev/null || echo unknown)" \
  --branch "$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)" \
  --commit "$(git rev-parse --short HEAD 2>/dev/null || echo unknown)" \
  ${dirty[@]+"${dirty[@]}"}

echo ""
echo "Test protocol written to $protocol"
echo "Commit it together with your change."

if [ "$frontend_status" -ne 0 ] || [ "$backend_status" -ne 0 ]; then
  echo "Some tests failed (frontend: $frontend_status, backend: $backend_status)." >&2
  exit 1
fi

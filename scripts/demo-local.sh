#!/usr/bin/env bash
# Run only the isolated LabOS meeting demo. The development stack is independent.
set -euo pipefail
umask 077

root="$(cd "$(dirname "$0")/.." && pwd)"
state="$HOME/labos-sprint20-demo"
project=labos-sprint20-demo
service=labos-sprint20-api
web=labos-sprint20-web
api_port=18518
web_port=18517
export LABOS_SUPABASE_SOURCE="${LABOS_SUPABASE_SOURCE:-$HOME/labos-recovery/supabase-local/supabase/config.jsonc}"
supabase="$(command -v supabase || true)"
supabase="${supabase:-$HOME/labos-recovery/bin/supabase}"

wait_for_api() {
  for _ in $(seq 1 40); do
    if curl --silent --fail --max-time 2 "http://127.0.0.1:$api_port/api/health" >/dev/null; then return; fi
    sleep 1
  done
  echo "The isolated API did not become ready." >&2
  return 1
}

stop_app() {
  for name in "$web" "$service"; do
    if docker ps -q --filter "name=^$name$" | grep -q .; then docker stop --time 5 "$name" >/dev/null; fi
  done
}

prepare_supabase() {
  mkdir -p "$state/disposable/supabase" "$state/demo"
  chmod 700 "$state/demo"
  cd "$state/disposable"
  if [[ ! -f supabase/config.jsonc ]]; then
    python3 - <<'PY'
import os
import re
from pathlib import Path
src = Path(os.environ["LABOS_SUPABASE_SOURCE"]).read_text()
src = re.sub(r"\b5432([0-9])\b", r"5572\1", src)
src, count = re.subn(r'("project_id"\s*:\s*")[^"]+', r'\g<1>labos-sprint20-demo', src, count=1)
assert count == 1
src = re.sub(r'("enable_confirmations"\s*:\s*)true', r'\g<1>false', src, count=1)
src = re.sub(r'("site_url"\s*:\s*")[^"]+', r'\g<1>http://127.0.0.1:18517/login', src, count=1)
Path("supabase/config.jsonc").write_text(src)
PY
  fi
  grep -Eq '"project_id"\s*:\s*"labos-sprint20-demo"' supabase/config.jsonc
  if ! docker network inspect "$project-loopback" >/dev/null 2>&1; then
    docker network create --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 "$project-loopback" >/dev/null
  fi
  if ! "$supabase" status -o json >"$state/supabase-status.json" 2>"$state/supabase-status.log"; then
    "$supabase" start --network-id "$project-loopback" \
      --exclude studio,pg-meta,postgrest,realtime,storage-api,imgproxy,edge-runtime,logflare,vector,supavisor \
      >"$state/supabase-start.log" 2>&1
    "$supabase" status -o json >"$state/supabase-status.json" 2>"$state/supabase-status.log"
  fi
  cd "$state"
  python3 - <<'PY'
import json
from pathlib import Path
from urllib.parse import urlsplit
info = json.loads(Path("supabase-status.json").read_text())
api, db = info["API_URL"], info["DB_URL"]
key = info.get("PUBLISHABLE_KEY") or info.get("ANON_KEY")
assert urlsplit(api).hostname in ("127.0.0.1", "localhost") and urlsplit(api).port == 55721
assert urlsplit(db).hostname in ("127.0.0.1", "localhost") and urlsplit(db).port == 55722
assert key
db = db.replace("postgresql://", "postgresql+psycopg://", 1)
Path("app.env").write_text(f"SUPABASE_URL={api}\nSUPABASE_PUBLISHABLE_KEY={key}\nDATABASE_URL={db}\n"
                          "BACKEND_CORS_ORIGINS=http://127.0.0.1:18517,http://localhost:18517\n")
PY
}

run_demo_script() {
  docker run --rm --network host --user "$(id -u):$(id -g)" --env-file "$state/app.env" \
    -e PYTHONPATH=/app -e LABOS_DEMO_CREDENTIAL_FILE=/demo/accounts.json \
    -v "$state/demo:/demo" labos-sprint20-backend:demo python "scripts/$1"
}

case "${1:-start}" in
  start)
    prepare_supabase
    docker build -t labos-sprint20-backend:demo "$root/backend"
    docker build --build-arg "NEXT_PUBLIC_API_URL=http://127.0.0.1:$api_port" \
      -t labos-sprint20-frontend:demo "$root/frontend"
    docker run --rm --network host --env-file "$state/app.env" \
      labos-sprint20-backend:demo python -m alembic upgrade head
    stop_app
    docker run --rm -d --name "$service" --network host --env-file "$state/app.env" \
      labos-sprint20-backend:demo uvicorn app.main:app --host 127.0.0.1 --port "$api_port" >/dev/null
    wait_for_api
    run_demo_script seed_demo.py
    docker run --rm -d --name "$web" -p "127.0.0.1:$web_port:3000" labos-sprint20-frontend:demo >/dev/null
    printf 'Demo: http://127.0.0.1:%s/overview\nPrivate demo accounts: %s/demo/accounts.json\n' "$web_port" "$state"
    ;;
  verify)
    wait_for_api
    run_demo_script verify_demo.py
    ;;
  stop)
    stop_app
    ;;
  *)
    echo "Usage: bash scripts/demo-local.sh [start|verify|stop]" >&2
    exit 2
    ;;
esac

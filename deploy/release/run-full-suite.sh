#!/usr/bin/env bash
# One command for the complete Identity & Access acceptance of an exact commit, with an explicit final exit status.
#   bash deploy/release/run-full-suite.sh            (from a clean checkout of the candidate; Node 22+, Docker running, Chrome installed)
# Written for macOS's stock Bash 3.2: no associative arrays, no GNU `timeout`, no empty-array expansion under `set -u`.
#
# Stages (every one is recorded as PASS, FAIL or NOT_RUN; nothing is silently skipped):
#   1 server    type-check + the whole test suite, which includes the RBAC acceptance matrix (every role, every synthetic account over HTTP, scope, switching,
#               grant/revoke/expiry, audit evidence), lifecycle, evidence chain, release-private TLS tests
#   2 release   stubbed-host release script scenarios (success, rollback, every private-ClickHouse refusal)
#   3 browser   imagery/drawer UI, idle-expiry UI, and the role selector over the whole synthetic roster (desktop + mobile). Each browser check starts its OWN
#               demo on a freshly probed free port and fails if that demo does not come up; nothing already listening on 8090/8091/8092 is used or touched.
#   4 clickhouse real ClickHouse image: HTTPS only, no published port, private CA validation, service-user key permissions, least-privilege login
#   5 packaged  the production Docker image against real MongoDB and ClickHouse (lifecycle, outage/replay, reconciliation, synthetic cutover guard).
#               The existing CI harness binds host ports 8080 and 9443; if either is busy this stage is NOT_RUN with the port named.
# Exit status: 0 = every stage passed on a clean tree; 1 = at least one stage failed; 2 = nothing failed but at least one stage could not run (NOT a pass).
# Environment: OUT (log directory), CHROME_BIN, DOCKER_PROBE_SECONDS (default 20), SKIP_BROWSER=1 / SKIP_DOCKER=1 (these make the status 2, never 0).
# Full authentication/MFA is never enabled here.
set -uo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd); cd "$repo"
sha=$(git rev-parse HEAD 2>/dev/null || echo unknown)
OUT=${OUT:-${TMPDIR:-/tmp}/myprayer-suite-$(echo "$sha" | cut -c1-7)}; OUT=${OUT%/}; mkdir -p "$OUT"; : > "$OUT/summary.txt"
order="server release browser clickhouse packaged"
note() { echo "$*" | tee -a "$OUT/summary.txt"; }
# Stage results live in plain variables (status_<stage>, detail_<stage>), so no associative arrays are needed.
setv() { printf -v "$1" '%s' "$2"; }
getv() { local n=$1; printf '%s' "${!n:-}"; }

# A crash of the runner itself must never look like a result: without a recorded final status this guard records failure.
trap 'rc=$?; [ -f "$OUT/final-status.txt" ] || { echo "1 $sha runner-crashed" > "$OUT/final-status.txt"; echo "FINAL EXIT STATUS: 1 (runner crashed before finishing; exit $rc)" | tee -a "$OUT/summary.txt"; exit 1; }' EXIT

# Portable "run with a time limit" (macOS has no GNU timeout). Returns the command's status, or 124 when it had to be killed.
bounded() { # seconds command...
  local secs=$1 pid watcher rc flag; shift
  flag=$(mktemp "${TMPDIR:-/tmp}/bounded.XXXXXX")
  "$@" & pid=$!
  ( sleep "$secs"; echo timeout > "$flag"; kill -TERM "$pid" 2>/dev/null; sleep 2; kill -KILL "$pid" 2>/dev/null ) >/dev/null 2>&1 & watcher=$!
  wait "$pid" 2>/dev/null; rc=$?
  kill "$watcher" 2>/dev/null; wait "$watcher" 2>/dev/null
  if [ -s "$flag" ]; then rc=124; fi
  rm -f "$flag"; return "$rc"
}
free_port() { node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'; }
port_busy() { if node -e 'const s=require("net").createServer();s.on("error",()=>process.exit(1));s.listen(Number(process.argv[1]),"127.0.0.1",()=>s.close(()=>process.exit(0)))' "$1"; then return 1; else return 0; fi; }

run_stage() { # name description command...
  local name=$1 desc=$2; shift 2
  note ""; note "=== [$name] $desc"
  if "$@" >"$OUT/$name.log" 2>&1; then setv "status_$name" PASS
  else setv "status_$name" FAIL; setv "detail_$name" "see $OUT/$name.log (last lines: $(tail -n 3 "$OUT/$name.log" | tr '\n' ' ' | cut -c1-300))"; fi
  note "[$name] $(getv "status_$name") $(getv "detail_$name")"
}
not_run() { setv "status_$1" NOT_RUN; setv "detail_$1" "$2"; note ""; note "=== [$1] NOT_RUN: $2"; }

# ---- candidate identity: the exact commit, on a clean tree --------------------------------------------------------------------------------------------
note "candidate: $sha  ($(git log -1 --format=%s | cut -c1-80))"
note "bash $BASH_VERSION on $(uname -sm)"
if [ -n "$(git status --porcelain)" ]; then note "WARNING: working tree is not clean; this run does not describe commit $sha"; dirty=1; else dirty=0; fi

# Docker must answer within a bound; a hung daemon or credential helper is reported, never waited on forever.
docker_ok=0; docker_why=""
if [ "${SKIP_DOCKER:-}" = 1 ]; then docker_why="SKIP_DOCKER=1"
elif ! command -v docker >/dev/null 2>&1; then docker_why="docker command not found"
else
  bounded "${DOCKER_PROBE_SECONDS:-20}" docker info >"$OUT/docker-info.log" 2>&1; probe=$?
  if [ "$probe" = 0 ]; then docker_ok=1
  elif [ "$probe" = 124 ]; then docker_why="docker info did not answer within ${DOCKER_PROBE_SECONDS:-20}s (Docker Desktop not responding)"
  else docker_why="docker info failed (exit $probe); see $OUT/docker-info.log"; fi
fi

# ---- 1 server -----------------------------------------------------------------------------------------------------------------------------------------
stage_server() {
  cd "$repo/server" || return 1
  node -e 'process.exit(Number(process.versions.node.split(".")[0])>=22?0:1)' || { echo "Node 22 or newer is required"; return 1; }
  [ -d node_modules ] || npm ci --no-audit --no-fund || return 1
  npm run check || return 1
  npm test > "$OUT/server-tests.tap" 2>&1; local rc=$?
  grep -E '^# (tests|pass|fail|cancelled|skipped|todo)' "$OUT/server-tests.tap"
  grep -E '^# fail 0$' "$OUT/server-tests.tap" >/dev/null && grep -E '^# cancelled 0$' "$OUT/server-tests.tap" >/dev/null || return 1
  grep -E '^# skipped 0$' "$OUT/server-tests.tap" >/dev/null || { echo "skipped assertions are not allowed"; return 1; }
  return $rc
}
run_stage server "type-check and full server suite (RBAC matrix included)" stage_server
[ -f "$OUT/server-tests.tap" ] && note "    $(grep -E '^# (tests|pass|fail|skipped|todo)' "$OUT/server-tests.tap" | tr '\n' ' ')"

# ---- 2 release ------------------------------------------------------------------------------------------------------------------------------------------
run_stage release "release script scenarios (stubbed host)" bash "$repo/deploy/release/test-release.sh"

# ---- 3 browser -----------------------------------------------------------------------------------------------------------------------------------------
# Starts the development demo on the given port and proves it is OURS: the process is alive, answers /healthz, and is still alive a moment later.
start_demo() { # port logfile   -> sets DEMO_PID
  local port=$1 log=$2 i
  ( cd "$repo/server" && exec env MYPRAYER_DEMO_MODE=local MYPRAYER_ENVIRONMENT=development NODE_ENV=development PORT="$port" node dev/demo.ts >"$log" 2>&1 ) & DEMO_PID=$!
  for i in $(seq 1 40); do
    kill -0 "$DEMO_PID" 2>/dev/null || { echo "demo on port $port exited during start-up:"; tail -n 5 "$log"; return 1; }
    curl -fsS -m 2 "http://127.0.0.1:$port/healthz" >/dev/null 2>&1 && break
    sleep 1
  done
  curl -fsS -m 2 "http://127.0.0.1:$port/healthz" >/dev/null 2>&1 || { echo "demo on port $port never became healthy:"; tail -n 5 "$log"; kill "$DEMO_PID" 2>/dev/null; return 1; }
  sleep 1
  kill -0 "$DEMO_PID" 2>/dev/null || { echo "demo on port $port died right after answering (the answer was not ours):"; tail -n 5 "$log"; return 1; }
}
stage_browser() (   # subshell: its cleanup trap cannot leak into the rest of the runner
  tmp=$(mktemp -d); DEMO_PID=; trap 'if [ -n "$DEMO_PID" ]; then kill "$DEMO_PID" 2>/dev/null; fi; rm -rf "$tmp"' EXIT
  npm install --prefix "$tmp" --no-audit --no-fund puppeteer-core@24 >/dev/null || return 1
  cp "$repo"/deploy/wave2/test-ui.mjs "$repo"/server/dev/browser/lifecycle-ui.mjs "$repo"/server/dev/browser/roster-ui.mjs "$tmp/"
  p1=$(free_port); echo "imagery/drawer UI against its own demo on port $p1"
  start_demo "$p1" "$tmp/demo.log" || return 1
  DEMO_URL="http://localhost:$p1" node "$tmp/test-ui.mjs" || return 1
  kill "$DEMO_PID" 2>/dev/null; DEMO_PID=
  p2=$(free_port); echo "idle-expiry UI starts its own demo on port $p2"
  ( cd "$repo/server" && UI_PORT=$p2 node "$tmp/lifecycle-ui.mjs" ) || return 1
  p3=$(free_port); echo "role-selector UI starts its own demo on port $p3"
  ( cd "$repo/server" && UI_PORT=$p3 node "$tmp/roster-ui.mjs" ) || return 1
)
if [ "${SKIP_BROWSER:-}" = 1 ]; then not_run browser "SKIP_BROWSER=1"; else
  for c in "${CHROME_BIN:-}" "$(command -v google-chrome 2>/dev/null)" "$(command -v chromium 2>/dev/null)" "$(command -v chromium-browser 2>/dev/null)" "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; do
    if [ -n "$c" ] && [ -x "$c" ]; then CHROME_BIN=$c; break; fi
  done
  if [ -n "${CHROME_BIN:-}" ] && [ -x "$CHROME_BIN" ]; then export CHROME_BIN; run_stage browser "browser UI checks (Chrome: $CHROME_BIN)" stage_browser
  else not_run browser "no Chrome/Chromium found (set CHROME_BIN)"; fi
fi

# ---- 4 clickhouse and 5 packaged (Docker) ---------------------------------------------------------------------------------------------------------------
stage_packaged() { docker build -t myprayer-check "$repo/server" && docker run --rm myprayer-check /opt/vision/bin/python photo-model/smoke.py && cd "$repo" && bash deploy/wave2/test-stack.sh; }
if [ "$docker_ok" = 1 ]; then
  run_stage clickhouse "real ClickHouse container: private TLS, permissions, authorization" bash "$repo/deploy/release/test-private-clickhouse.sh"
  busy=""; for pp in 8080 9443; do if port_busy "$pp"; then busy="$busy $pp"; fi; done
  if [ -n "$busy" ]; then not_run packaged "host port(s)$busy already in use by another listener; the packaged harness needs them (find it with: lsof -nP -iTCP:<port> -sTCP:LISTEN)"
  else run_stage packaged "production image against real MongoDB and ClickHouse (disposable containers, synthetic data)" stage_packaged; fi
else
  not_run clickhouse "$docker_why"; not_run packaged "$docker_why"
fi

# ---- result ---------------------------------------------------------------------------------------------------------------------------------------------
note ""; note "================ SUMMARY for $sha ================"
fail=0; norun=0
for s in $order; do
  st=$(getv "status_$s"); st=${st:-NOT_RUN}
  note "$(printf '%-11s %-8s %s' "$s" "$st" "$(getv "detail_$s")")"
  if [ "$st" = FAIL ]; then fail=1; fi
  if [ "$st" = NOT_RUN ]; then norun=1; fi
done
if [ "$dirty" = 1 ]; then fail=1; note "tree was dirty: result invalid"; fi
if [ "$fail" = 1 ]; then rc=1; elif [ "$norun" = 1 ]; then rc=2; else rc=0; fi
note "FINAL EXIT STATUS: $rc  (0 = all stages passed, 1 = failure, 2 = incomplete: some stage could not run)"
echo "$rc $sha" > "$OUT/final-status.txt"
exit "$rc"

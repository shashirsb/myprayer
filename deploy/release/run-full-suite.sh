#!/usr/bin/env bash
# One command for the complete Identity & Access acceptance of an exact commit, with an explicit final exit status.
#   bash deploy/release/run-full-suite.sh            (from a clean checkout of the candidate; Node 22, Docker running, Chrome installed)
#
# Stages (every one is recorded as PASS, FAIL or NOT_RUN; nothing is silently skipped):
#   1 server    type-check + the whole test suite, which includes the RBAC acceptance matrix (every role, every synthetic account over HTTP, scope, switching,
#               grant/revoke/expiry, audit evidence), lifecycle, evidence chain, release-private TLS tests
#   2 release   stubbed-host release script scenarios (success, rollback, every private-ClickHouse refusal)
#   3 browser   imagery/drawer UI, idle-expiry UI, and the role selector over the whole synthetic roster (desktop + mobile)
#   4 clickhouse real ClickHouse image: HTTPS only, no published port, private CA validation, service-user key permissions, least-privilege login
#   5 packaged  the production Docker image against real MongoDB and ClickHouse (lifecycle, outage/replay, reconciliation, synthetic cutover guard)
# Exit status: 0 = every stage passed on a clean tree; 1 = at least one stage failed; 2 = nothing failed but at least one stage could not run (NOT a pass).
# Environment: OUT (log directory), CHROME_BIN, SKIP_BROWSER=1 / SKIP_DOCKER=1 (these make the status 2, never 0). Full authentication/MFA is never enabled here.
set -uo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd); cd "$repo"
sha=$(git rev-parse HEAD 2>/dev/null || echo unknown)
OUT=${OUT:-${TMPDIR:-/tmp}/myprayer-suite-${sha:0:7}}; mkdir -p "$OUT"; : > "$OUT/summary.txt"
declare -A status detail; order=(server release browser clickhouse packaged)
note() { echo "$*" | tee -a "$OUT/summary.txt"; }
run_stage() { # name description command...
  local name=$1 desc=$2; shift 2
  note ""; note "=== [$name] $desc"
  if "$@" >"$OUT/$name.log" 2>&1; then status[$name]=PASS; else status[$name]=FAIL; detail[$name]="see $OUT/$name.log (last lines: $(tail -n 3 "$OUT/$name.log" | tr '\n' ' ' | cut -c1-300))"; fi
  note "[$name] ${status[$name]} ${detail[$name]:-}"
}
not_run() { status[$1]=NOT_RUN; detail[$1]=$2; note ""; note "=== [$1] NOT_RUN: $2"; }

# A crash of the runner itself must never look like a result: without a recorded final status this guard records failure.
trap 'rc=$?; [ -f "$OUT/final-status.txt" ] || { echo "1 $sha runner-crashed-at-line-${LINENO}" > "$OUT/final-status.txt"; echo "FINAL EXIT STATUS: 1 (runner crashed before finishing)" | tee -a "$OUT/summary.txt"; exit 1; }' EXIT
# ---- candidate identity: the exact commit, on a clean tree --------------------------------------------------------------------------------------------
note "candidate: $sha  ($(git log -1 --format=%s | cut -c1-80))"
if [ -n "$(git status --porcelain)" ]; then note "WARNING: working tree is not clean; this run does not describe commit $sha"; dirty=1; else dirty=0; fi
docker_ok=0; if [ "${SKIP_DOCKER:-}" != 1 ] && docker info >/dev/null 2>&1; then docker_ok=1; fi

# ---- 1 server -----------------------------------------------------------------------------------------------------------------------------------------
stage_server() {
  cd "$repo/server"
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
stage_browser() (   # subshell: its cleanup trap cannot leak into the rest of the runner
  tmp=$(mktemp -d); demo=; trap 'kill "$demo" 2>/dev/null; rm -rf "$tmp"' EXIT
  npm install --prefix "$tmp" --no-audit --no-fund puppeteer-core@24 >/dev/null || return 1
  cp "$repo"/deploy/wave2/test-ui.mjs "$repo"/server/dev/browser/{lifecycle-ui,roster-ui}.mjs "$tmp/"
  ( cd "$repo/server" && MYPRAYER_DEMO_MODE=local MYPRAYER_ENVIRONMENT=development NODE_ENV=development PORT=8090 exec node dev/demo.ts >"$tmp/demo.log" 2>&1 ) & demo=$!
  for _ in $(seq 1 30); do curl -fsS http://localhost:8090/v1/staff-config >/dev/null 2>&1 && break; sleep 1; done
  node "$tmp/test-ui.mjs" || return 1
  ( cd "$repo/server" && node "$tmp/lifecycle-ui.mjs" ) || return 1
  ( cd "$repo/server" && node "$tmp/roster-ui.mjs" ) || return 1
)
if [ "${SKIP_BROWSER:-}" = 1 ]; then not_run browser "SKIP_BROWSER=1"; else
  for c in "${CHROME_BIN:-}" "$(command -v google-chrome 2>/dev/null)" "$(command -v chromium 2>/dev/null)" "$(command -v chromium-browser 2>/dev/null)" "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; do
    [ -n "$c" ] && [ -x "$c" ] && { CHROME_BIN=$c; break; }; done
  if [ -n "${CHROME_BIN:-}" ] && [ -x "$CHROME_BIN" ]; then export CHROME_BIN; run_stage browser "browser UI checks (Chrome: $CHROME_BIN)" stage_browser
  else not_run browser "no Chrome/Chromium found (set CHROME_BIN)"; fi
fi

# ---- 4 clickhouse and 5 packaged (Docker) ---------------------------------------------------------------------------------------------------------------
if [ "$docker_ok" = 1 ]; then
  run_stage clickhouse "real ClickHouse container: private TLS, permissions, authorization" bash "$repo/deploy/release/test-private-clickhouse.sh"
  stage_packaged() { docker build -t myprayer-check "$repo/server" && docker run --rm myprayer-check /opt/vision/bin/python photo-model/smoke.py && cd "$repo" && bash deploy/wave2/test-stack.sh; }
  run_stage packaged "production image against real MongoDB and ClickHouse (disposable containers, synthetic data)" stage_packaged
else
  why="Docker daemon not available${SKIP_DOCKER:+ (SKIP_DOCKER=1)}"; not_run clickhouse "$why"; not_run packaged "$why"
fi

# ---- result ---------------------------------------------------------------------------------------------------------------------------------------------
note ""; note "================ SUMMARY for $sha ================"
fail=0; norun=0
for s in "${order[@]}"; do note "$(printf '%-11s %-8s %s' "$s" "${status[$s]:-NOT_RUN}" "${detail[$s]:-}")"; [ "${status[$s]:-NOT_RUN}" = FAIL ] && fail=1; [ "${status[$s]:-NOT_RUN}" = NOT_RUN ] && norun=1; done
[ "$dirty" = 1 ] && fail=1 && note "tree was dirty: result invalid"
if [ "$fail" = 1 ]; then rc=1; elif [ "$norun" = 1 ]; then rc=2; else rc=0; fi
note "FINAL EXIT STATUS: $rc  (0 = all stages passed, 1 = failure, 2 = incomplete: some stage could not run)"
echo "$rc $sha" > "$OUT/final-status.txt"
exit "$rc"

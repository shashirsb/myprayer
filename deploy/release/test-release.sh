#!/usr/bin/env bash
# Local stub-based test of remote-deploy.sh. No docker, nginx, network or cloud is touched.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin" "$work/state"
cat > "$work/bin/docker" <<'S'
#!/usr/bin/env bash
echo "docker $*" >> "$LOG"
case "$1" in
  network) # inspect [-f fmt] name
    [ "${NET_MISSING:-}" = 1 ] && exit 1
    case "$*" in *"-f"*) echo "${NET_MEMBERS:-myprayer-clickhouse myprayer-staff-8080}";; esac ;;
  inspect)
    case "$*" in
      *State.Running*) echo "${CH_RUNNING:-true}";;
      *NetworkMode*) echo "${CH_NETMODE:-myprayer-private}";;
      *NetworkSettings.Ports*) echo "${CH_PORTS:-}";;
      *PortBindings*) echo "${CH_BINDINGS:-}";;
    esac ;;
  exec) # the mart check script arrives on stdin and runs inside the candidate
    cat > "$WORK/mart-check.js"
    if [ -n "${MART_FAIL:-}" ]; then echo "$MART_FAIL" >&2; exit "${MART_EXIT:-5}"; fi
    echo "${MART_ROWS:-0}" ;;
esac
exit 0
S
cat > "$work/bin/nginx" <<'S'
#!/usr/bin/env bash
echo "nginx $*" >> "$LOG"
S
cat > "$work/bin/sleep" <<'S'
#!/usr/bin/env bash
exit 0
S
cat > "$work/bin/curl" <<'S'
#!/usr/bin/env bash
url=${@: -1}; want_code=0; for a in "$@"; do [ "$a" = "%{http_code}" ] && want_code=1; done
for bad in ${FAIL_URLS:-}; do case "$url" in *"$bad"*) [ $want_code = 1 ] && printf 500 || exit 22; [ $want_code = 1 ] && exit 0;; esac; done
case "$url" in
  */healthz|*/staff/sign-in) status=200; body=ok;;
  */v1/staff-config) status=200; body='{"module":"Identity & Access","fullAuth":true}';;
  */temple|*/ministry|*/v1/session) status=${PROTECTED:-503}; body=x;;
  *) status=404; body=;;
esac
if [ $want_code = 1 ]; then printf '%s' "$status"; else echo "$body"; fi
S
chmod +x "$work/bin/"*
export WORK="$work" PATH="$work/bin:$PATH" LOG="$work/log" STATE_DIR="$work/state" UPSTREAM_FILE="$work/upstream.conf" ENV_FILE="$work/runtime.env" ENROLLMENTS="$work/enr" PORTAL_ORIGIN=https://portal.test WAIT=2 SETTLE=0
: > "$LOG"; touch "$work/image.tar"
fail() { echo "FAIL: $*"; cat "$LOG"; exit 1; }
run() { bash "$here/remote-deploy.sh" "$@" >"$work/out" 2>&1; }

# Before cutover: full auth is NOT enabled, so protected routes must fail closed with 503.
echo 'MYPRAYER_ENVIRONMENT=production' > "$ENV_FILE"; export PROTECTED=503
rm -rf "$STATE_DIR"   # the first deploy must create its own state directory now that creation happens after the source-only guard
run deploy "$work/image.tar" aaa111 || fail "first deploy"
[ -d "$STATE_DIR" ] && [ "$(cat "$STATE_DIR/sha")" = aaa111 ] || fail "an executed deploy must create and use its own state directory"
[ "$(cat "$STATE_DIR/sha")" = aaa111 ] && [ "$(cat "$STATE_DIR/port")" = 8081 ] || fail "state after first deploy"
grep -q 8081 "$UPSTREAM_FILE" || fail "nginx not pointed at candidate"
run deploy "$work/image.tar" bbb222 || fail "second deploy"
[ "$(cat "$STATE_DIR/sha")" = bbb222 ] && [ "$(cat "$STATE_DIR/previous")" = aaa111 ] && grep -q 8080 "$UPSTREAM_FILE" || fail "blue/green alternation"

# Candidate unhealthy: never switched, state untouched.
before=$(cat "$UPSTREAM_FILE")
FAIL_URLS="127.0.0.1:8081/staff/sign-in" run deploy "$work/image.tar" ccc333 && fail "unhealthy candidate was accepted"
[ "$(cat "$UPSTREAM_FILE")" = "$before" ] && [ "$(cat "$STATE_DIR/sha")" = bbb222 ] || fail "unhealthy candidate changed live state"

# Protected route that does NOT fail closed is a failed check.
PROTECTED=200 run deploy "$work/image.tar" ddd444 && fail "open protected route was accepted"
[ "$(cat "$STATE_DIR/sha")" = bbb222 ] || fail "open protected route changed state"

# Healthy candidate but failing HTTPS origin after the switch: automatic revert.
FAIL_URLS="portal.test/healthz" run deploy "$work/image.tar" eee555 && fail "post-switch failure was accepted"
[ "$(cat "$UPSTREAM_FILE")" = "$before" ] && [ "$(cat "$STATE_DIR/sha")" = bbb222 ] || fail "post-switch failure did not revert"

# After cutover (full auth enabled) the expected unauthenticated status becomes 401.
echo 'MYPRAYER_FULL_AUTH=enabled' >> "$ENV_FILE"
PROTECTED=503 run deploy "$work/image.tar" fff666 && fail "503 accepted after cutover"
PROTECTED=401 run deploy "$work/image.tar" fff666 || fail "401 after cutover"

# Rollback returns to the previous release, health-checked first.
PROTECTED=401 run rollback || fail "rollback"
[ "$(cat "$STATE_DIR/sha")" = bbb222 ] || fail "rollback sha"
grep -q 'myprayer-staff:bbb222' "$LOG" || fail "rollback did not start the previous image"
rm -f "$STATE_DIR/previous"; PROTECTED=401 run rollback && fail "rollback without previous succeeded"
# ---------------- private ClickHouse (CLICKHOUSE_URL configured) ----------------
rm -rf "$STATE_DIR"/*; : > "$LOG"; export PROTECTED=503
printf '%s\n' 'MYPRAYER_ENVIRONMENT=production' 'CLICKHOUSE_URL=https://myprayer-clickhouse:8443' 'CLICKHOUSE_USER=myprayer_app' 'CLICKHOUSE_PASSWORD=secret-not-logged' 'NODE_EXTRA_CA_CERTS=/etc/myprayer/ca.crt' > "$ENV_FILE"
export CA_FILE="$work/ca.crt"; : > "$CA_FILE"
run deploy "$work/image.tar" mmm111 || fail "deploy with private mart"
grep -q -- '--network myprayer-private' "$LOG" || fail "staff container did not join the private network"
grep -q -- "-v $CA_FILE:/etc/myprayer/ca.crt:ro" "$LOG" || fail "CA certificate not mounted read-only"
grep -q 'docker exec -i myprayer-staff-8081 node' "$LOG" || fail "mart check did not run inside the candidate"
grep -q 'new URL(process.env.CLICKHOUSE_URL' "$WORK/mart-check.js" && grep -q "mart_url_not_https" "$WORK/mart-check.js" || fail "mart check script content"
grep -q 'mart reachable over validated TLS' "$work/out" || fail "mart check result not reported"
! grep -q 'secret-not-logged' "$work/out" "$LOG" || fail "credential leaked into output or docker arguments"
! grep -qE -- ' -p [^ ]*(8123|9000|8443|9440)|--publish' "$LOG" || fail "a ClickHouse port was published"
[ "$(cat "$STATE_DIR/sha")" = mmm111 ] || fail "state after private deploy"

# Without CLICKHOUSE_URL nothing about the network or CA changes (previous behaviour).
cp "$ENV_FILE" "$work/env.private"; echo 'MYPRAYER_ENVIRONMENT=production' > "$ENV_FILE"; : > "$LOG"
run deploy "$work/image.tar" nnn222 || fail "deploy without mart"
! grep -q -- '--network' "$LOG" && ! grep -q 'docker exec' "$LOG" || fail "mart wiring leaked into a deploy without CLICKHOUSE_URL"
cp "$work/env.private" "$ENV_FILE"

# Failure modes: each one refuses BEFORE the switch; the live release, nginx upstream and state stay exactly as they were.
live=$(cat "$UPSTREAM_FILE"); sha_before=$(cat "$STATE_DIR/sha")
refuse() { # label env...
  local label=$1; shift; : > "$LOG"
  env "$@" bash "$here/remote-deploy.sh" deploy "$work/image.tar" bad999 >"$work/out" 2>&1 && fail "$label was accepted"
  [ "$(cat "$UPSTREAM_FILE")" = "$live" ] && [ "$(cat "$STATE_DIR/sha")" = "$sha_before" ] || fail "$label changed live state"
}
refuse "missing private network" NET_MISSING=1;                                   grep -q 'private network myprayer-private is missing' "$work/out" || fail "missing network reason"
refuse "foreign container on the private network" NET_MEMBERS="myprayer-clickhouse some-other-app"; grep -q 'unexpected container' "$work/out" || fail "foreign member reason"
refuse "ClickHouse not running" CH_RUNNING=false;                                 grep -q 'is not running' "$work/out" || fail "not running reason"
refuse "ClickHouse not on the private network" CH_NETMODE=bridge;                  grep -q 'not on myprayer-private only' "$work/out" || fail "network mode reason"
refuse "ClickHouse publishing a host port" CH_PORTS='8123/tcp ';                    grep -q 'publishes a host port' "$work/out" || fail "published port reason"
refuse "ClickHouse with a port binding" CH_BINDINGS='8123/tcp ';                    grep -q 'port binding' "$work/out" || fail "port binding reason"
grep -q 'docker run' "$LOG" && fail "a candidate was started although the private mart was not ready"
refuse "mart unreachable or certificate rejected" MART_FAIL=mart_unreachable_UNABLE_TO_VERIFY_LEAF_SIGNATURE MART_EXIT=5; grep -q 'mart_unreachable_UNABLE_TO_VERIFY_LEAF_SIGNATURE' "$work/out" || fail "tls reason"
grep -q 'rm -f myprayer-staff-' "$LOG" || fail "rejected candidate was not removed"
refuse "mart login or table rejected" MART_FAIL=mart_query_failed_404 MART_EXIT=4

# Rollback does not need ClickHouse (the outbox keeps queueing), but does need the private network to start the previous release on it.
echo 'MYPRAYER_ENVIRONMENT=production' > "$ENV_FILE"; run deploy "$work/image.tar" ppp333 || fail "setup for rollback"; cp "$work/env.private" "$ENV_FILE"
: > "$LOG"; MART_FAIL=mart_unreachable_ECONNREFUSED CH_RUNNING=false run rollback || fail "rollback must not depend on ClickHouse being up"
grep -q -- '--network myprayer-private' "$LOG" || fail "rollback did not start the previous release on the private network"
! grep -q 'docker exec' "$LOG" || fail "rollback ran the mart check"
NET_MISSING=1 run rollback && fail "rollback without the private network was accepted"
grep -q 'cannot start the previous release' "$work/out" || fail "rollback network reason"

# CLICKHOUSE_URL that is not https can never pass the check script (exit 3 path is in the script itself; asserted in server/test/release-private.test.ts).
# ---------------- TAP verdict used by run-full-suite.sh (zero and nonzero results, Node 22 TAP and Node 24+ spec output) ----------------
tap() { printf '# tests %s\n# suites 0\n# pass %s\n# fail %s\n# cancelled %s\n# skipped %s\n# todo %s\n# duration_ms 5\n' "$1" "$2" "$3" "$4" "$5" "$6" > "$work/t.tap"; }
verdict() { bash "$here/tap-summary.sh" "$work/t.tap" "$1" > "$work/tap.out" 2>&1; echo $?; }
tap 106 92 0 0 0 14; [ "$(verdict 0)" = 0 ] || fail "clean TAP run rejected"; grep -q 'counters: tests 106 pass 92 fail 0 cancelled 0 skipped 0 todo 14' "$work/tap.out" || fail "counters not reported"
tap 106 90 2 0 0 14; [ "$(verdict 1)" = 1 ] || fail "failing tests accepted"; grep -q '2 failing' "$work/tap.out" || fail "failure reason"
tap 106 92 0 0 0 14; [ "$(verdict 1)" = 1 ] || fail "nonzero test process status was ignored although counters look clean"; grep -q 'exited with status 1' "$work/tap.out" || fail "exit status reason"
tap 106 91 0 1 0 14; [ "$(verdict 1)" = 1 ] || fail "cancelled test accepted"
tap 106 91 0 0 1 14; [ "$(verdict 0)" = 1 ] || fail "skipped assertion accepted"; grep -q 'skipped assertions are not allowed' "$work/tap.out" || fail "skipped reason"
tap 0 0 0 0 0 0;     [ "$(verdict 0)" = 1 ] || fail "zero tests accepted"
printf 'ℹ tests 106\nℹ suites 0\nℹ pass 92\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\nℹ todo 14\n' > "$work/t.tap"
[ "$(verdict 0)" = 3 ] || fail "spec-reporter output must be reported as missing TAP counters, not read as success"; grep -q 'TAP counters missing' "$work/tap.out" || fail "missing-counter message"
: > "$work/t.tap"; [ "$(verdict 0)" = 3 ] || fail "empty output with exit status 0 accepted"
printf '# tests 5\n# pass 5\n' > "$work/t.tap"; [ "$(verdict 0)" = 3 ] || fail "partial counters accepted"; grep -q 'fail cancelled skipped todo' "$work/tap.out" || fail "missing counters not named"
rm -f "$work/t.tap"; [ "$(verdict 0)" = 3 ] || fail "missing report accepted"
printf 'ok 1 - a\n# tests 3\n# pass 3\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n    # fail 9\n' > "$work/t.tap"; [ "$(verdict 0)" = 0 ] || fail "indented text inside a test must not be read as a counter"

# ---------------- Docker readiness probe used by run-full-suite.sh (docker version --format Server.Version, bounded) ----------------
. "$here/lib-docker.sh"
fakedocker="$work/fakedocker"; mkdir -p "$fakedocker"; flog="$work/fakedocker.log"
cat > "$fakedocker/docker" <<'F'
#!/bin/sh
echo "$*" >> "$FAKE_DOCKER_LOG"
case "$*" in
  "version --format {{.Server.Version}}")
    case "$FAKE_MODE" in ok) echo 29.9.3;; version_hang) exec sleep 30;; no_server) echo "Cannot connect to the Docker daemon" >&2; exit 1;; empty) ;; novalue) echo "<no value>";; esac ;;
  "info"|"info --format {{.ServerVersion}}") exec sleep 30 ;;   # every `info` form took 33-104s on the Mac (CLI plugin enumeration) while the engine answered at once
  *) exit 1 ;;
esac
F
chmod +x "$fakedocker/docker"
probe() { # mode -> prints "<rc>|<version>|<why>"; PATH holds only the fake docker and system tools
  : > "$flog"; ( export PATH="$fakedocker:/usr/bin:/bin" FAKE_MODE="$1" FAKE_DOCKER_LOG="$flog" DOCKER_PROBE_SECONDS=2; docker_ready; echo "$?|$DOCKER_VERSION|$DOCKER_WHY" ) 2>/dev/null; }
r=$(probe ok);           [ "$r" = "0|29.9.3|" ] || fail "formatted query answering must mean ready: $r"
[ "$(cat "$flog")" = "version --format {{.Server.Version}}" ] || fail "the probe must use only the server-version query, saw: $(cat "$flog")"
t0=$(date +%s); r=$(probe ok); [ $(( $(date +%s) - t0 )) -le 3 ] || fail "slow info forms must not delay a probe that never calls them"
r=$(probe version_hang); case "$r" in 124*) fail "wrong format";; 1\|\|*within\ 2s*) ;; *) fail "hanging version query must be not-ready with a timeout reason: $r";; esac
r=$(probe no_server);    case "$r" in 1\|\|*"not reachable (version query exit 1)"*) ;; *) fail "no server must be not-ready: $r";; esac
r=$(probe empty);        case "$r" in 1\|\|*"no usable version (got: empty)"*) ;; *) fail "exit 0 with an empty version must be not-ready: $r";; esac
r=$(probe novalue);      case "$r" in 1\|\|*"no usable version"*) ;; *) fail "a non-version answer must be not-ready: $r";; esac
r=$( export PATH="/usr/bin:/bin"; command -v docker >/dev/null 2>&1 && echo skip || { docker_ready; echo "$?|$DOCKER_WHY"; } ); case "$r" in skip) ;; "1|docker command not found") ;; *) fail "missing docker: $r";; esac
# A not-ready probe maps to NOT_RUN (exit 2) for BOTH integration stages in the runner; a ready probe runs them (exercised by the runner itself).
grep -q 'docker_ready; then docker_ok=1' "$here/run-full-suite.sh" && grep -q 'not_run clickhouse "$docker_why"; not_run packaged "$docker_why"' "$here/run-full-suite.sh" || fail "runner wiring of the probe"
! grep -q 'docker info >' "$here/run-full-suite.sh" || fail "the runner must not call docker info"
! grep -v '^[[:space:]]*#' "$here/lib-docker.sh" | grep -q 'docker info' || fail "the readiness probe must not use any docker info form"
grep -v '^[[:space:]]*#' "$here/lib-docker.sh" | grep -q "docker version --format '{{.Server.Version}}'" || fail "the readiness probe must be docker version --format Server.Version"

# ---------------- the Docker integration harness loads its production helpers before any Docker operation (no Docker needed here) ----------------
harness_run() { # release-dir -> output in $work/h.out, docker calls in $work/h.log, status echoed
  rm -f "$work/h.log"; : > "$work/h.log"; mkdir -p "$work/fakeh"
  printf '#!/bin/sh\necho "$*" >> "%s"\nexit 1\n' "$work/h.log" > "$work/fakeh/docker"; chmod +x "$work/fakeh/docker"
  ( cd "$work" && PATH="$work/fakeh:/usr/bin:/bin" bash "$1/test-private-clickhouse.sh" > "$work/h.out" 2>&1 ); echo $?
}
# 1. Real files: the production check (mart_check_js, from remote-deploy.sh) and the setup functions are present, and that is confirmed BEFORE the first Docker call.
st=$(harness_run "$here"); [ "$st" != 0 ] || fail "harness cannot succeed against a docker that always fails"
! grep -q 'command not found' "$work/h.out" || fail "harness hit an undefined command: $(grep 'command not found' "$work/h.out" | head -1)"
grep -q 'ok: production helpers loaded (mart_check_js from remote-deploy.sh' "$work/h.out" || fail "harness did not confirm its helpers before starting: $(head -3 "$work/h.out")"
[ -s "$work/h.log" ] || fail "with the helpers present the harness should have moved on to Docker"
# 2. The production check missing from a copy: the harness stops with a clear message and makes NO Docker call at all (not even clean-up).
rm -rf "$work/relcopy"; cp -R "$here" "$work/relcopy"
sed -i.bak 's/^mart_check_js()/mart_check_js_renamed()/' "$work/relcopy/remote-deploy.sh"; grep -q '^mart_check_js_renamed()' "$work/relcopy/remote-deploy.sh" || fail "fixture: could not remove mart_check_js"
st=$(harness_run "$work/relcopy"); [ "$st" = 1 ] || fail "harness without mart_check_js must fail cleanly (status $st)"
grep -q "required helper 'mart_check_js' is not defined" "$work/h.out" || fail "missing helper not reported clearly: $(head -3 "$work/h.out")"
[ ! -s "$work/h.log" ] || fail "a Docker operation ran before the helper check: $(cat "$work/h.log")"
# 3. A setup function missing from host-setup.sh is caught the same way.
rm -rf "$work/relcopy"; cp -R "$here" "$work/relcopy"; sed -i.bak 's/^setup_network()/setup_network_renamed()/' "$work/relcopy/host-setup.sh"
st=$(harness_run "$work/relcopy"); [ "$st" = 1 ] && grep -q "required helper 'setup_network' is not defined" "$work/h.out" && [ ! -s "$work/h.log" ] || fail "missing setup function not caught before Docker"

# ClickHouse answer parsing used by the Docker harness (no Docker needed): privileges as a set, authentication refusals, and a wrong user/table/extra grant.
eval "$(sed -n '/^grants_ok()/,/^}/p;/^auth_rejected()/,/^}/p;/^access_denied()/,/^}/p' "$here/test-private-clickhouse.sh")"
t=default.myprayer_audit_events; u=myprayer_app
grants_ok "200 GRANT SELECT, INSERT ON $t TO $u" $u $t || fail "ClickHouse's own privilege order (SELECT, INSERT) must be accepted"
# the real shapes of the server's answer: the observed trailing space, a trailing newline, mixed surrounding whitespace, and the status line followed by a newline
grants_ok "200 GRANT SELECT, INSERT ON $t TO $u " $u $t || fail "the observed answer with a trailing space must be accepted"
grants_ok "$(printf '200 GRANT SELECT, INSERT ON %s TO %s\n' $t $u)" $u $t || fail "a trailing newline must be accepted"
grants_ok "200 $(printf '\n\t GRANT SELECT, INSERT ON %s TO %s \t\n\n' $t $u)" $u $t || fail "surrounding whitespace of any kind must be accepted"
grants_ok "$(printf '200\nGRANT SELECT, INSERT ON %s TO %s\n' $t $u)" $u $t || fail "status line followed by a newline must be accepted"
grants_ok "200 $(printf 'GRANT SELECT, INSERT ON %s TO %s\nGRANT DROP TABLE ON %s TO %s\n' $t $u $t $u)" $u $t && fail "a second grant row (newline separated) was accepted"
grants_ok "200 $(printf 'GRANT SELECT, INSERT ON %s TO %s\nGRANT SELECT ON *.* TO %s\n' $t $u $u)" $u $t && fail "a wildcard grant row was accepted"
grants_ok "200 $(printf 'GRANT SELECT, INSERT ON %s TO %s\n\nsomething else' $t $u)" $u $t && fail "trailing text after the grant row was accepted"
grants_ok "200 GRANT SELECT, INSERT ON $t TO $u WITH GRANT OPTION" $u $t && fail "WITH GRANT OPTION was accepted"
grants_ok "200 GRANT SELECT, INSERT ON $t TO $u WITH GRANT OPTION " $u $t && fail "WITH GRANT OPTION plus whitespace was accepted"
grants_ok "200 GRANT SELECT, INSERT ON $t TO ${u}2" $u $t && fail "a different user was accepted"
grants_ok "200" $u $t && fail "an empty body was accepted"
grants_ok "200 GRANT INSERT, SELECT ON $t TO $u" $u $t || fail "INSERT, SELECT must be accepted"
grants_ok "200 GRANT SELECT, INSERT, DROP TABLE ON $t TO $u" $u $t && fail "an extra privilege was accepted"
grants_ok "200 GRANT SELECT ON $t TO $u" $u $t && fail "a missing privilege was accepted"
grants_ok "200 GRANT SELECT, INSERT ON default.other TO $u" $u $t && fail "a grant on another table was accepted"
grants_ok "200 GRANT SELECT, INSERT ON $t TO $u GRANT DROP TABLE ON $t TO $u" $u $t && fail "an additional grant line was accepted"
grants_ok "403 Code: 497 not allowed" $u $t && fail "an error response was accepted as grants"
auth_rejected "403 Code: 516. DB::Exception: myprayer_app: Authentication failed: password is incorrect, or there is no user with such name." || fail "ClickHouse's 403/516 refusal must count as rejected"
auth_rejected "401 unauthorized: password" || fail "401 must count as rejected"
auth_rejected "200 42" && fail "a success status was accepted as a rejection"
auth_rejected "200 Authentication failed: password is incorrect" && fail "a success status with refusal-like text was accepted as a rejection"
auth_rejected "403 Code: 497 ACCESS_DENIED Not enough privileges" && fail "an authorization denial is not an authentication refusal"
grep -q 'SHOW GRANTS FOR $APP_USER" full)' "$here/test-private-clickhouse.sh" || fail "the exact-grants check must request the full, untruncated response"
! grep -E 'SHOW GRANTS' "$here/test-private-clickhouse.sh" | grep -vq ' full)' || fail "every SHOW GRANTS request must ask for the full response"

# access_denied: the observed ClickHouse 24.8.14.39 answer and the 403 form are accepted; everything else is not
acc="Code: 497. DB::Exception: myprayer_app: Not enough privileges. To execute this query, it's necessary to have the grant DROP TABLE ON default.myprayer_audit_events. (ACCESS_DENIED)"
access_denied "500 $acc" || fail "the observed 500 + code 497 answer must be accepted"
access_denied "403 $acc" || fail "403 + code 497 must be accepted"
access_denied "500 $(printf '%s\n' "$acc")" || fail "a trailing newline must be accepted"
access_denied "500 Code: 497. DB::Exception: x (ACCESS_DENIED) (version 24.8.14.39 (official build))" || fail "a version suffix must be accepted"
access_denied "500 Internal Server Error" && fail "a generic 500 was accepted"
access_denied "500" && fail "a bare 500 was accepted"
access_denied "500 Code: 60. DB::Exception: Table default.x does not exist. (UNKNOWN_TABLE)" && fail "another ClickHouse code was accepted"
access_denied "500 Code: 497. DB::Exception: something else (UNKNOWN_TABLE)" && fail "code 497 without ACCESS_DENIED was accepted"
access_denied "500 Code: 516. DB::Exception: Authentication failed (AUTHENTICATION_FAILED)" && fail "an authentication failure was accepted as an authorization denial"
access_denied "500 Not enough privileges (ACCESS_DENIED)" && fail "ACCESS_DENIED text without the 497 code was accepted"
access_denied "500 Error text mentioning Code: 497. and (ACCESS_DENIED) in the middle" && fail "a 497 mention that is not the exception was accepted"
for st in 200 201 204 301 302 400 401 404 502 503; do access_denied "$st $acc" && fail "status $st with a 497 body was accepted"; done
access_denied "200 " && fail "an empty success was accepted"
grep -q 'access_denied "$r"' "$here/test-private-clickhouse.sh" && grep -q '"$stmt" full)' "$here/test-private-clickhouse.sh" || fail "the denial loop must use access_denied on the full response"
grep -q 'denial mismatches' "$here/test-private-clickhouse.sh" || fail "the denial loop must report every mismatch"
grep -q '403\\ \*ACCESS_DENIED' "$here/test-private-clickhouse.sh" && fail "the old 403-only denial pattern is still present"

# the real denial loop, run with a stubbed sql(): two statements are denied, three are not -> ONE failure message that lists every mismatch
loopsrc=$(sed -n '/^bad=""/,/^\[ -z "\$bad" \]/p' "$here/test-private-clickhouse.sh")
[ -n "$loopsrc" ] || fail "could not extract the denial loop"
run_loop() { ( fail() { echo "FAILED:$1"; exit 1; }; APP_USER=app pw=x; sql() { eval "$STUB"; }; eval "$loopsrc"; echo LOOP_OK ); }
okbody="Code: 497. DB::Exception: app: Not enough privileges. (ACCESS_DENIED)"
STUB='echo "500 $okbody"'; out=$(okbody=$okbody STUB="$STUB" run_loop) || fail "all-denied loop failed: $out"; case "$out" in *LOOP_OK*) ;; *) fail "all-denied loop did not complete";; esac
STUB='case "$3" in "CREATE USER z") echo "200 ";; "TRUNCATE TABLE"*) echo "500 Internal Server Error";; "SELECT count() FROM default.mp_other") echo "500 Code: 60. DB::Exception: x (UNKNOWN_TABLE)";; *) echo "403 $okbody";; esac'
out=$(okbody=$okbody STUB="$STUB" run_loop) && fail "a loop with undenied statements passed"
for m in "CREATE USER z" "TRUNCATE TABLE myprayer_audit_events" "default.mp_other"; do case "$out" in *"$m"*) ;; *) fail "the mismatch report omits: $m";; esac; done
case "$out" in *"DROP TABLE"*) fail "a denied statement was reported as a mismatch";; esac

echo "release script tests passed"

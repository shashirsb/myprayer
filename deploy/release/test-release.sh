#!/usr/bin/env bash
# Local stub-based test of remote-deploy.sh. No docker, nginx, network or cloud is touched.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin" "$work/state"
cat > "$work/bin/docker" <<'S'
#!/usr/bin/env bash
echo "docker $*" >> "$LOG"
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
export PATH="$work/bin:$PATH" LOG="$work/log" STATE_DIR="$work/state" UPSTREAM_FILE="$work/upstream.conf" ENV_FILE="$work/runtime.env" ENROLLMENTS="$work/enr" PORTAL_ORIGIN=https://portal.test WAIT=2 SETTLE=0
: > "$LOG"; touch "$work/image.tar"
fail() { echo "FAIL: $*"; cat "$LOG"; exit 1; }
run() { bash "$here/remote-deploy.sh" "$@" >"$work/out" 2>&1; }

# Before cutover: full auth is NOT enabled, so protected routes must fail closed with 503.
echo 'MYPRAYER_ENVIRONMENT=production' > "$ENV_FILE"; export PROTECTED=503
run deploy "$work/image.tar" aaa111 || fail "first deploy"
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
echo "release script tests passed"

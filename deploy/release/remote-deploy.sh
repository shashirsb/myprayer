#!/usr/bin/env bash
# Runs ON the host. Blue/green switch with staff health checks and automatic rollback.
#   remote-deploy.sh deploy <image-tar> <sha>   |   remote-deploy.sh rollback
# Never creates cloud resources. Prerequisites are listed in deploy/release/README.md.
#
# Private audit mart: when CLICKHOUSE_URL is set in the runtime env file, the staff containers join the dedicated Docker network $NETWORK (shared only with
# the co-located ClickHouse container), trust the private CA through NODE_EXTRA_CA_CERTS, and a deploy is refused unless (1) ClickHouse is running with no
# published host port and nothing else is on that network, and (2) the candidate itself can reach ClickHouse over HTTPS with certificate validation, log in
# as the application user and read the mart table. Rollback does not require ClickHouse: events keep queueing in the MongoDB outbox.
#
# Sourcing for tests: REMOTE_DEPLOY_SOURCE_ONLY=1 defines the functions and variables and nothing else. No directory is created, no required variable is demanded,
# no command is run and the caller's shell options are untouched; everything with a side effect sits after the guard below.
STATE_DIR=${STATE_DIR:-/var/lib/myprayer}
UPSTREAM_FILE=${UPSTREAM_FILE:-/etc/nginx/myprayer-upstream.conf}
ENV_FILE=${ENV_FILE:-/etc/myprayer/runtime.env}
ENROLLMENTS=${ENROLLMENTS:-/var/lib/myprayer/enrollments}
NETWORK=${NETWORK:-myprayer-private}
CH_NAME=${CH_NAME:-myprayer-clickhouse}
CA_FILE=${CA_FILE:-/etc/myprayer/pilot-tls/ca.crt}
PORTAL_ORIGIN=${PORTAL_ORIGIN:-}
log() { echo "[release] $*"; }
state() { cat "$STATE_DIR/$1" 2>/dev/null || true; }
port_of() { [ "$1" = 8080 ] && echo 8081 || echo 8080; }
point_nginx() { printf 'set $myprayer_upstream http://127.0.0.1:%s;\n' "$1" > "$UPSTREAM_FILE"; nginx -t >/dev/null 2>&1 && nginx -s reload; }
protected_expect() { if grep -q '^MYPRAYER_FULL_AUTH=enabled$' "$ENV_FILE"; then echo 401; else echo 503; fi; }
code() { curl -sS -o /dev/null -w '%{http_code}' --max-time 8 "$@" || echo 000; }

health() { # $1 base url, $2 extra curl args
  local base=$1; shift
  [ "$(code "$@" "$base/healthz")" = 200 ] || { log "healthz failed"; return 1; }
  [ "$(code "$@" "$base/staff/sign-in")" = 200 ] || { log "sign-in page failed"; return 1; }
  curl -fsS --max-time 8 "$@" "$base/v1/staff-config" | grep -q '"module":"Identity & Access"' || { log "staff-config failed"; return 1; }
  local want; want=$(protected_expect)
  for path in /temple /ministry /v1/session; do
    [ "$(code "$@" "$base$path")" = "$want" ] || { log "$path did not fail closed with $want"; return 1; }
  done
}
mart_configured() { grep -q '^CLICKHOUSE_URL=' "$ENV_FILE"; }
# The check runs INSIDE the candidate container so it uses the same network, CA bundle, URL and credentials the application will use. It prints a row count
# only, never a credential. Exit codes: 3 not https, 4 rejected or table missing, 5 unreachable or certificate not accepted.
mart_check_js() { cat <<'JS'
const url = new URL(process.env.CLICKHOUSE_URL ?? 'x:');
if (url.protocol !== 'https:') { console.error('mart_url_not_https'); process.exit(3); }
url.searchParams.set('query', 'SELECT count() FROM myprayer_audit_events FORMAT TabSeparated');
const auth = 'Basic ' + Buffer.from((process.env.CLICKHOUSE_USER ?? '') + ':' + (process.env.CLICKHOUSE_PASSWORD ?? '')).toString('base64');
try {
  const response = await fetch(url, { headers: { authorization: auth }, signal: AbortSignal.timeout(8000) });
  const text = (await response.text()).trim();
  if (!response.ok || !/^[0-9]+$/.test(text)) { console.error('mart_query_failed_' + response.status); process.exit(4); }
  console.log(text);
} catch (error) { console.error('mart_unreachable_' + (error?.cause?.code ?? error?.name ?? 'error')); process.exit(5); }
JS
}
mart_check() { # container name
  local rows
  rows=$(mart_check_js | docker exec -i "$1" node --input-type=module - 2>&1) || { log "mart check failed: $rows"; return 1; }
  log "mart reachable over validated TLS; $rows event row(s)"
}
# Refuses to deploy when the private network is missing, has an unexpected member, or ClickHouse is not running or publishes any host port.
private_check() {
  docker network inspect "$NETWORK" >/dev/null 2>&1 || { log "private network $NETWORK is missing; run host-setup first"; return 1; }
  local member
  for member in $(docker network inspect -f '{{range .Containers}}{{.Name}} {{end}}' "$NETWORK"); do
    case "$member" in "$CH_NAME"|myprayer-staff-8080|myprayer-staff-8081) ;; *) log "unexpected container on $NETWORK: $member"; return 1;; esac
  done
  [ "$(docker inspect -f '{{.State.Running}}' "$CH_NAME" 2>/dev/null)" = true ] || { log "$CH_NAME is not running"; return 1; }
  [ "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$CH_NAME" 2>/dev/null)" = "$NETWORK" ] || { log "$CH_NAME is not on $NETWORK only"; return 1; }
  [ -z "$(docker inspect -f '{{range $p, $b := .NetworkSettings.Ports}}{{if $b}}{{$p}} {{end}}{{end}}' "$CH_NAME" 2>/dev/null)" ] || { log "$CH_NAME publishes a host port"; return 1; }
  [ -z "$(docker inspect -f '{{range $p, $b := .HostConfig.PortBindings}}{{$p}} {{end}}' "$CH_NAME" 2>/dev/null)" ] || { log "$CH_NAME has a port binding"; return 1; }
}
start_container() { # name port tag
  docker rm -f "$1" >/dev/null 2>&1 || true
  local extra=()
  if mart_configured; then extra=(--network "$NETWORK" -v "$CA_FILE:/etc/myprayer/ca.crt:ro"); fi
  docker run -d --name "$1" --restart unless-stopped --env-file "$ENV_FILE" -p "127.0.0.1:$2:8080" \
    ${extra[@]+"${extra[@]}"} -v "$ENROLLMENTS:/enrollments:ro" "myprayer-staff:$3" >/dev/null
}
switch_and_verify() { # port sha prev_port
  point_nginx "$1"
  sleep "${SETTLE:-2}"
  if health "$PORTAL_ORIGIN"; then return 0; fi
  log "post-switch checks failed; reverting"
  [ -n "${3:-}" ] && point_nginx "$3"
  return 1
}
if [ "${REMOTE_DEPLOY_SOURCE_ONLY:-}" = 1 ]; then return 0 2>/dev/null || exit 0; fi
# ---- everything below this line has side effects and runs only when the script is executed ----
set -euo pipefail
: "${PORTAL_ORIGIN:?PORTAL_ORIGIN required}"
mkdir -p "$STATE_DIR"
case "${1:-}" in
  deploy)
    tar=${2:?image tar}; sha=${3:?sha}
    if mart_configured; then private_check || { log "private mart not ready; nothing changed"; exit 1; }; fi
    cur_port=$(state port); cur_port=${cur_port:-8080}; new_port=$(port_of "$cur_port")
    docker load -i "$tar" >/dev/null
    start_container "myprayer-staff-$new_port" "$new_port" "$sha"
    for _ in $(seq 1 "${WAIT:-30}"); do [ "$(code "http://127.0.0.1:$new_port/healthz")" = 200 ] && break; sleep 1; done
    if ! health "http://127.0.0.1:$new_port"; then log "candidate unhealthy; not switched"; docker rm -f "myprayer-staff-$new_port" >/dev/null 2>&1 || true; exit 1; fi
    if mart_configured && ! { private_check && mart_check "myprayer-staff-$new_port"; }; then log "candidate cannot use the private mart; not switched"; docker rm -f "myprayer-staff-$new_port" >/dev/null 2>&1 || true; exit 1; fi
    prev_sha=$(state sha)
    if ! switch_and_verify "$new_port" "$sha" "$([ -n "$prev_sha" ] && echo "$cur_port")"; then docker rm -f "myprayer-staff-$new_port" >/dev/null 2>&1 || true; exit 1; fi
    [ -n "$prev_sha" ] && echo "$prev_sha" > "$STATE_DIR/previous"
    echo "$sha" > "$STATE_DIR/sha"; echo "$new_port" > "$STATE_DIR/port"
    log "live: $sha on $new_port (previous: ${prev_sha:-none}, left running for rollback)"
    ;;
  rollback)
    prev=$(state previous); [ -n "$prev" ] || { log "no previous release recorded"; exit 1; }
    cur_port=$(state port); cur_port=${cur_port:-8080}; new_port=$(port_of "$cur_port")
    if mart_configured; then docker network inspect "$NETWORK" >/dev/null 2>&1 || { log "private network $NETWORK is missing; cannot start the previous release"; exit 1; }; fi
    start_container "myprayer-staff-$new_port" "$new_port" "$prev"
    for _ in $(seq 1 "${WAIT:-30}"); do [ "$(code "http://127.0.0.1:$new_port/healthz")" = 200 ] && break; sleep 1; done
    health "http://127.0.0.1:$new_port" || { log "previous release unhealthy; leaving current live"; docker rm -f "myprayer-staff-$new_port" >/dev/null 2>&1 || true; exit 1; }
    switch_and_verify "$new_port" "$prev" "$cur_port" || exit 1
    echo "$(state sha)" > "$STATE_DIR/previous"; echo "$prev" > "$STATE_DIR/sha"; echo "$new_port" > "$STATE_DIR/port"
    log "rolled back to $prev"
    ;;
  *) echo "usage: $0 deploy <tar> <sha> | rollback" >&2; exit 2 ;;
esac

#!/usr/bin/env bash
# Runs ON the host. Blue/green switch with staff health checks and automatic rollback.
#   remote-deploy.sh deploy <image-tar> <sha>   |   remote-deploy.sh rollback
# Never creates cloud resources. Prerequisites are listed in deploy/release/README.md.
set -euo pipefail
STATE_DIR=${STATE_DIR:-/var/lib/myprayer}
UPSTREAM_FILE=${UPSTREAM_FILE:-/etc/nginx/myprayer-upstream.conf}
ENV_FILE=${ENV_FILE:-/etc/myprayer/runtime.env}
ENROLLMENTS=${ENROLLMENTS:-/var/lib/myprayer/enrollments}
PORTAL_ORIGIN=${PORTAL_ORIGIN:?PORTAL_ORIGIN required}
mkdir -p "$STATE_DIR"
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
start_container() { # name port tag
  docker rm -f "$1" >/dev/null 2>&1 || true
  docker run -d --name "$1" --restart unless-stopped --env-file "$ENV_FILE" -p "127.0.0.1:$2:8080" \
    -v "$ENROLLMENTS:/enrollments:ro" "myprayer-staff:$3" >/dev/null
}
switch_and_verify() { # port sha prev_port
  point_nginx "$1"
  sleep "${SETTLE:-2}"
  if health "$PORTAL_ORIGIN"; then return 0; fi
  log "post-switch checks failed; reverting"
  [ -n "${3:-}" ] && point_nginx "$3"
  return 1
}
case "${1:-}" in
  deploy)
    tar=${2:?image tar}; sha=${3:?sha}
    cur_port=$(state port); cur_port=${cur_port:-8080}; new_port=$(port_of "$cur_port")
    docker load -i "$tar" >/dev/null
    start_container "myprayer-staff-$new_port" "$new_port" "$sha"
    for _ in $(seq 1 "${WAIT:-30}"); do [ "$(code "http://127.0.0.1:$new_port/healthz")" = 200 ] && break; sleep 1; done
    if ! health "http://127.0.0.1:$new_port"; then log "candidate unhealthy; not switched"; docker rm -f "myprayer-staff-$new_port" >/dev/null 2>&1 || true; exit 1; fi
    prev_sha=$(state sha)
    if ! switch_and_verify "$new_port" "$sha" "$([ -n "$prev_sha" ] && echo "$cur_port")"; then docker rm -f "myprayer-staff-$new_port" >/dev/null 2>&1 || true; exit 1; fi
    [ -n "$prev_sha" ] && echo "$prev_sha" > "$STATE_DIR/previous"
    echo "$sha" > "$STATE_DIR/sha"; echo "$new_port" > "$STATE_DIR/port"
    log "live: $sha on $new_port (previous: ${prev_sha:-none}, left running for rollback)"
    ;;
  rollback)
    prev=$(state previous); [ -n "$prev" ] || { log "no previous release recorded"; exit 1; }
    cur_port=$(state port); cur_port=${cur_port:-8080}; new_port=$(port_of "$cur_port")
    start_container "myprayer-staff-$new_port" "$new_port" "$prev"
    for _ in $(seq 1 "${WAIT:-30}"); do [ "$(code "http://127.0.0.1:$new_port/healthz")" = 200 ] && break; sleep 1; done
    health "http://127.0.0.1:$new_port" || { log "previous release unhealthy; leaving current live"; docker rm -f "myprayer-staff-$new_port" >/dev/null 2>&1 || true; exit 1; }
    switch_and_verify "$new_port" "$prev" "$cur_port" || exit 1
    echo "$(state sha)" > "$STATE_DIR/previous"; echo "$prev" > "$STATE_DIR/sha"; echo "$new_port" > "$STATE_DIR/port"
    log "rolled back to $prev"
    ;;
  *) echo "usage: $0 deploy <tar> <sha> | rollback" >&2; exit 2 ;;
esac

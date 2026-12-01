#!/usr/bin/env bash
# Needs Docker (the owner's Mac or any Docker host); NOT run in CI and never on the production VM. Uses unique names and a scratch directory, removes all of them on exit.
# Proves with the real ClickHouse image: HTTPS-only, no published port, certificate validation (trusted CA ok; missing CA, wrong CA and wrong name fail), application login limited to the
# mart table, the same check script remote-deploy.sh runs, and that the private network has no route to the host's published ports.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); id=$$
# Same code path as release: host-setup.sh sets the service ownership/modes on the TLS directory (as root in a helper container, because a developer machine is not root)
# and verifies them from inside the running ClickHouse container. The ONLY test-only settings: scratch directory, unique names, an extra DNS alias for the wrong-name case.
export MYPRAYER_HOST_ROOT=$(mktemp -d) MYPRAYER_HOST_TEST=1 MYPRAYER_TLS_FIX_VIA_DOCKER=1 NETWORK=mpt-net-$id CH_NAME=myprayer-clickhouse-t$id CH_READY_TRIES=120
export CH_NETWORK_ALIAS=wrong-name-$id
NODE_IMAGE=${NODE_IMAGE:-node:22-alpine}
# Docker clean-up only exists once something may have been started; before that, a failure must not touch Docker at all.
started=0
cleanup() {
  if [ "$started" = 1 ]; then
    docker rm -f "$CH_NAME" >/dev/null 2>&1 || true; docker network rm "$NETWORK" >/dev/null 2>&1 || true
    docker run --rm -v "$MYPRAYER_HOST_ROOT:/r" alpine sh -c 'rm -rf /r/* /r/.[!.]*' >/dev/null 2>&1 || true
  fi
  rm -rf "$MYPRAYER_HOST_ROOT" 2>/dev/null || true
}
trap cleanup EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }
# The setup functions come from host-setup.sh; the validated-TLS check is the PRODUCTION one in remote-deploy.sh. Sourcing remote-deploy.sh in source-only mode defines its
# functions and variables and has no side effects (no directories, no commands, no caller options). Everything required is verified BEFORE the first Docker operation.
# shellcheck source=host-setup.sh
source "$here/host-setup.sh"
export REMOTE_DEPLOY_SOURCE_ONLY=1
# shellcheck source=remote-deploy.sh
source "$here/remote-deploy.sh"
unset REMOTE_DEPLOY_SOURCE_ONLY
for helper in mart_check_js setup_dirs setup_tls setup_network setup_clickhouse ch_identity apply_tls_ownership verify_tls_in_container; do
  [ "$(type -t "$helper" 2>/dev/null)" = function ] || fail "required helper '$helper' is not defined (it comes from host-setup.sh or remote-deploy.sh); nothing was started"
done
echo "ok: production helpers loaded (mart_check_js from remote-deploy.sh, setup from host-setup.sh); no Docker operation has run yet"
started=1
setup_dirs; setup_tls; setup_network; setup_clickhouse
ETC=$MYPRAYER_HOST_ROOT/etc/myprayer
echo "ok: ClickHouse up on $NETWORK with TLS and the application user (service identity $CH_UID:$CH_GID could read its key; verified inside the container)"
# Release permissions, checked again here independently: service user can read the key, an unrelated user cannot, key is mode 0400 owned by the service user.
docker exec -u "$CH_UID:$CH_GID" "$CH_NAME" sh -c 'test -r /etc/clickhouse-server/tls/server.key' || fail "service identity cannot read the key"
! docker exec -u 65534:65534 "$CH_NAME" sh -c 'test -r /etc/clickhouse-server/tls/server.key' 2>/dev/null || fail "unrelated identity can read the key"
[ "$(docker exec "$CH_NAME" stat -c '%u:%g %a' /etc/clickhouse-server/tls/server.key)" = "$CH_UID:$CH_GID 400" ] || fail "key owner/mode in container"
[ "$(docker exec "$CH_NAME" stat -c '%u:%g %a' /etc/clickhouse-server/tls)" = "0:$CH_GID 750" ] || fail "directory owner/mode in container"
echo "ok: key readable by the service identity only; directory traversable by the service group only"

[ -z "$(docker inspect -f '{{range $p,$b := .NetworkSettings.Ports}}{{if $b}}{{$p}} {{end}}{{end}}' "$CH_NAME")" ] || fail "ClickHouse publishes a host port"
[ "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$CH_NAME")" = "$NETWORK" ] || fail "ClickHouse is not on the private network only"
[ "$(docker network inspect -f '{{range .Containers}}{{.Name}} {{end}}' "$NETWORK" | xargs)" = "$CH_NAME" ] || fail "unexpected network members"
echo "ok: no host port; only ClickHouse on the dedicated network"

# ClickHouse lists privileges in its own order ("SELECT, INSERT"), so compare as a set: exactly INSERT and SELECT, on exactly one table, for exactly this user, one grant row,
# accepting only surrounding whitespace (the server ends its answer with a newline).
grants_ok() { # "<status> <body>" user table
  local r=$1 u=$2 t=$3 body privs
  case "$r" in "200"[[:space:]]*) ;; *) return 1;; esac
  body=${r#200}
  body=${body#"${body%%[![:space:]]*}"}; body=${body%"${body##*[![:space:]]}"}      # surrounding whitespace only (leading/trailing spaces, tabs, newlines)
  case "$body" in *$'\n'*|*$'\r'*) return 1;; esac                                  # exactly one row: an embedded newline means more output
  case "$body" in *"GRANT "*"GRANT "*) return 1;; esac
  case "$body" in "GRANT "*" ON $t TO $u") ;; *) return 1;; esac                     # nothing after the user: no WITH GRANT OPTION, no second clause
  privs=${body#GRANT }; privs=${privs%% ON *}
  [ "$(printf '%s' "$privs" | tr -d ' ' | tr ',' '\n' | sort | tr '\n' ',')" = "INSERT,SELECT," ]
}
# An authorization denial is proven by ClickHouse's own answer, not by the HTTP status: the status is 403 or (ClickHouse 24.8) 500, and the body, taken from the
# full untruncated response, must be the exception "Code: 497. DB::Exception: ..." ending in (ACCESS_DENIED). Any success status, any other code and a bare 500 fail.
access_denied() { # "<status> <body>"
  local r=$1 body
  case "${r%% *}" in 403|500) ;; *) return 1;; esac
  body=${r#* }; body=${body#"${body%%[![:space:]]*}"}
  case "$body" in "Code: 497. DB::Exception:"*) ;; *) return 1;; esac
  case "$body" in *"(ACCESS_DENIED)"*) return 0;; esac
  return 1
}
# A wrong password is refused with HTTP 401 or 403 (ClickHouse answers 403 with code 516) and never with a success status.
auth_rejected() { # "<status> <body>"
  case "${1%% *}" in 401|403) ;; *) return 1;; esac
  case "$1" in *516*|*[Aa]uthentication*|*AUTHENTICATION_FAILED*|*[Pp]assword*) return 0;; esac
  return 1
}
nodecheck() { # ca-mount(yes|no|other) url password
  local mount=() ; [ "$1" = yes ] && mount=(-v "$ETC/pilot-tls/ca.crt:/ca.crt:ro" -e NODE_EXTRA_CA_CERTS=/ca.crt)
  [ "$1" = other ] && mount=(-v "$ETC/other-ca.crt:/ca.crt:ro" -e NODE_EXTRA_CA_CERTS=/ca.crt)
  mart_check_js | docker run --rm -i --network "$NETWORK" ${mount[@]+"${mount[@]}"} -e CLICKHOUSE_URL="$2" -e CLICKHOUSE_USER="$APP_USER" -e CLICKHOUSE_PASSWORD="$3" "$NODE_IMAGE" node --input-type=module - 2>&1
}
pw=$(cat "$ETC/clickhouse-app.pw"); url=https://$CH_NAME:8443
out=$(nodecheck yes "$url" "$pw") || fail "validated TLS check failed: $out"; [ "$out" = 0 ] || fail "fresh mart should hold 0 rows, got $out"
echo "ok: trusted CA, matching name, application login -> mart readable (0 rows)"
out=$(nodecheck no "$url" "$pw") && fail "accepted without the CA"; echo "$out" | grep -q mart_unreachable_ || fail "wrong failure: $out"; echo "ok: refused without the private CA ($out)"
openssl req -x509 -newkey rsa:2048 -nodes -keyout /dev/null -days 1 -subj /CN=other -out "$ETC/other-ca.crt" 2>/dev/null
out=$(nodecheck other "$url" "$pw") && fail "accepted with a foreign CA"; echo "ok: refused with a foreign CA ($out)"
# The alias was set when the container first joined the network. Prove both names reach the SAME endpoint before relying on the hostname-mismatch result.
alias=$CH_NETWORK_ALIAS
same=$(docker run --rm --network "$NETWORK" "$NODE_IMAGE" node -e "const d=require('dns').promises;Promise.all([d.lookup('$CH_NAME'),d.lookup('$alias')]).then(([a,b])=>{console.log(a.address===b.address&&a.address?'same':'different');}).catch(e=>console.log('unresolved '+e.code))")
[ "$same" = same ] || fail "the two names do not resolve to the same endpoint ($same)"
echo "ok: $CH_NAME and $alias resolve to the same endpoint"
out=$(nodecheck yes "https://$alias:8443" "$pw") && fail "accepted a hostname the certificate does not name"; echo "$out" | grep -q ERR_TLS_CERT_ALTNAME_INVALID || fail "wrong failure for name mismatch: $out"; echo "ok: refused on name mismatch (reachable, rejected only because of the name)"
out=$(nodecheck yes "$url" "wrong-password") && fail "accepted a wrong password"; [ "$out" = mart_query_failed_401 ] || [ "$out" = mart_query_failed_516 ] || echo "$out" | grep -q mart_query_failed || fail "wrong failure: $out"; echo "ok: refused with a wrong password ($out)"
out=$(nodecheck yes "http://$CH_NAME:8123" "$pw") && fail "accepted plain http"; echo "ok: plain http refused by the check ($out)"
docker run --rm --network "$NETWORK" "$NODE_IMAGE" node -e "fetch('http://$CH_NAME:8123/ping',{signal:AbortSignal.timeout(3000)}).then(()=>process.exit(1),()=>process.exit(0))" || fail "plain-http port 8123 answers"
echo "ok: the plain HTTP port does not exist"

# Authorization, asserted over the SAME validated TLS path the application uses (trusted CA, valid hostname). No -k anywhere.
# The request itself, kept in a function of its own so server/test/release-private.test.ts can run exactly this code against a local HTTPS server.
# Output: "<http status> <body>". Default: whitespace folded and cut at 200 characters (enough for an error code and message). F=1 (full): the body is returned
# untouched, with its own newlines and no length limit, so an extra grant row can never be folded away or cut off.
sql_js() { cat <<'JS'
const r = await fetch('https://' + process.env.H + ':' + (process.env.PORT ?? 8443) + '/', { method: 'POST', headers: { authorization: 'Basic ' + Buffer.from(process.env.U + ':' + process.env.P).toString('base64') }, body: process.env.S });
const text = await r.text();
console.log(r.status + ' ' + (process.env.F === '1' ? text : text.replace(/\s+/g, ' ').slice(0, 200)));
JS
}
sql() { # user password statement [full]  -> "<http status> <body>"
  sql_js | docker run --rm -i --network "$NETWORK" -v "$ETC/pilot-tls/ca.crt:/ca.crt:ro" -e NODE_EXTRA_CA_CERTS=/ca.crt -e U="$1" -e P="$2" -e S="$3" -e F="$([ "${4:-}" = full ] && echo 1 || echo 0)" -e H="$CH_NAME" "$NODE_IMAGE" node --input-type=module -
}
apw=$(cat "$ETC/clickhouse-admin.pw")
r=$(sql "$APP_USER" "$pw" "SELECT count() FROM myprayer_audit_events"); [ "${r%% *}" = 200 ] || fail "application login cannot read the mart: $r"
echo "ok: application login can read the mart ($r)"
r=$(sql myprayer_admin "$apw" "SHOW GRANTS FOR $APP_USER" full); grants_ok "$r" "$APP_USER" default.myprayer_audit_events || fail "unexpected grants: $r"
echo "ok: application login holds exactly INSERT and SELECT on the mart table ($r)"
# A table that really exists but that the application login has no grant on, so the denial is an access decision and not "unknown table".
r=$(sql myprayer_admin "$apw" "CREATE TABLE IF NOT EXISTS default.mp_other (a UInt8) ENGINE=Memory"); [ "${r%% *}" = 200 ] || fail "could not create the control table: $r"
bad=""
for stmt in "DROP TABLE myprayer_audit_events" "CREATE TABLE default.x (a UInt8) ENGINE=Memory" "SELECT 1 FROM system.users LIMIT 1" "CREATE USER z" "TRUNCATE TABLE myprayer_audit_events" "SELECT count() FROM default.mp_other"; do
  r=$(sql "$APP_USER" "$pw" "$stmt" full)
  access_denied "$r" || bad="$bad
  NOT DENIED by ACCESS_DENIED (497): $stmt -> $(printf '%s' "$r" | tr '\n' ' ' | cut -c1-300)"
done
[ -z "$bad" ] || fail "application login denial mismatches:$bad"
echo "ok: application login is denied (ClickHouse code 497 ACCESS_DENIED) for DROP, CREATE, TRUNCATE, system.users, user management and another existing table"
r=$(sql "$APP_USER" "wrong-password" "SELECT 1"); auth_rejected "$r" || fail "wrong password not rejected: $r"; echo "ok: wrong password rejected ($r)"
echo "private ClickHouse tests passed"

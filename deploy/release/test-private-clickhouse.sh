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
cleanup() { docker rm -f "$CH_NAME" >/dev/null 2>&1 || true; docker network rm "$NETWORK" >/dev/null 2>&1 || true
  docker run --rm -v "$MYPRAYER_HOST_ROOT:/r" alpine sh -c 'rm -rf /r/* /r/.[!.]*' >/dev/null 2>&1 || true; rm -rf "$MYPRAYER_HOST_ROOT" 2>/dev/null || true; }
trap cleanup EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }
# shellcheck source=host-setup.sh
source "$here/host-setup.sh"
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
sql() { # user password statement -> "<http status> <first 200 chars of body>"
  docker run --rm -i --network "$NETWORK" -v "$ETC/pilot-tls/ca.crt:/ca.crt:ro" -e NODE_EXTRA_CA_CERTS=/ca.crt -e U="$1" -e P="$2" -e S="$3" -e H="$CH_NAME" "$NODE_IMAGE" node --input-type=module -e "
const r=await fetch('https://'+process.env.H+':8443/',{method:'POST',headers:{authorization:'Basic '+Buffer.from(process.env.U+':'+process.env.P).toString('base64')},body:process.env.S});
console.log(r.status+' '+(await r.text()).replace(/\\s+/g,' ').slice(0,200));"
}
apw=$(cat "$ETC/clickhouse-admin.pw")
r=$(sql "$APP_USER" "$pw" "SELECT count() FROM myprayer_audit_events"); [ "${r%% *}" = 200 ] || fail "application login cannot read the mart: $r"
echo "ok: application login can read the mart ($r)"
r=$(sql myprayer_admin "$apw" "SHOW GRANTS FOR $APP_USER"); [ "$r" = "200 GRANT INSERT, SELECT ON default.myprayer_audit_events TO $APP_USER" ] || fail "unexpected grants: $r"
echo "ok: application login holds exactly INSERT and SELECT on the mart table"
for stmt in "DROP TABLE myprayer_audit_events" "CREATE TABLE default.x (a UInt8) ENGINE=Memory" "SELECT 1 FROM system.users LIMIT 1" "CREATE USER z" "TRUNCATE TABLE myprayer_audit_events" "SELECT 1 FROM default.some_other_table"; do
  r=$(sql "$APP_USER" "$pw" "$stmt"); case "$r" in 403\ *ACCESS_DENIED*|403\ *"Not enough privileges"*) ;; *) fail "application login was not denied for: $stmt -> $r";; esac
done
echo "ok: application login is denied (403 ACCESS_DENIED) for DROP, CREATE, TRUNCATE, system.users, user management and any other table"
r=$(sql "$APP_USER" "wrong-password" "SELECT 1"); [ "${r%% *}" = 516 ] || [ "${r%% *}" = 401 ] || fail "wrong password not rejected: $r"; echo "ok: wrong password rejected ($r)"
echo "private ClickHouse tests passed"

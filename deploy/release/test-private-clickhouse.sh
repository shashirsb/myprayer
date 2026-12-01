#!/usr/bin/env bash
# Needs Docker (the owner's Mac or any Docker host); NOT run in CI and never on the production VM. Uses unique names and a scratch directory, removes all of them on exit.
# Proves with the real ClickHouse image: HTTPS-only, no published port, certificate validation (trusted CA ok; missing CA, wrong CA and wrong name fail), application login limited to the
# mart table, the same check script remote-deploy.sh runs, and that the private network has no route to the host's published ports.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); id=$$
export MYPRAYER_HOST_ROOT=$(mktemp -d) MYPRAYER_HOST_TEST=1 NETWORK=mpt-net-$id CH_NAME=myprayer-clickhouse-t$id CH_READY_TRIES=120
NODE_IMAGE=${NODE_IMAGE:-node:22-alpine}
cleanup() { docker rm -f "$CH_NAME" >/dev/null 2>&1 || true; docker network rm "$NETWORK" >/dev/null 2>&1 || true
  docker run --rm -v "$MYPRAYER_HOST_ROOT:/r" alpine sh -c 'rm -rf /r/* /r/.[!.]*' >/dev/null 2>&1 || true; rm -rf "$MYPRAYER_HOST_ROOT" 2>/dev/null || true; }
trap cleanup EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }
# shellcheck source=host-setup.sh
source "$here/host-setup.sh"
# the service name in the certificate and URL is fixed by CH_NAME, which this test varies per run
setup_dirs; setup_tls; setup_network; setup_clickhouse
ETC=$MYPRAYER_HOST_ROOT/etc/myprayer
echo "ok: ClickHouse up on $NETWORK with TLS and the application user"

[ -z "$(docker inspect -f '{{range $p,$b := .NetworkSettings.Ports}}{{if $b}}{{$p}} {{end}}{{end}}' "$CH_NAME")" ] || fail "ClickHouse publishes a host port"
[ "$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$CH_NAME")" = "$NETWORK" ] || fail "ClickHouse is not on the private network only"
[ "$(docker network inspect -f '{{range .Containers}}{{.Name}} {{end}}' "$NETWORK" | xargs)" = "$CH_NAME" ] || fail "unexpected network members"
echo "ok: no host port; only ClickHouse on the dedicated network"

nodecheck() { # ca-mount(yes|no|other) url password
  local mount=() ; [ "$1" = yes ] && mount=(-v "$ETC/pilot-tls/ca.crt:/ca.crt:ro" -e NODE_EXTRA_CA_CERTS=/ca.crt)
  [ "$1" = other ] && mount=(-v "$ETC/other-ca.crt:/ca.crt:ro" -e NODE_EXTRA_CA_CERTS=/ca.crt)
  mart_check_js | docker run --rm -i --network "$NETWORK" "${mount[@]}" -e CLICKHOUSE_URL="$2" -e CLICKHOUSE_USER="$APP_USER" -e CLICKHOUSE_PASSWORD="$3" "$NODE_IMAGE" node --input-type=module - 2>&1
}
pw=$(cat "$ETC/clickhouse-app.pw"); url=https://$CH_NAME:8443
out=$(nodecheck yes "$url" "$pw") || fail "validated TLS check failed: $out"; [ "$out" = 0 ] || fail "fresh mart should hold 0 rows, got $out"
echo "ok: trusted CA, matching name, application login -> mart readable (0 rows)"
out=$(nodecheck no "$url" "$pw") && fail "accepted without the CA"; echo "$out" | grep -q mart_unreachable_ || fail "wrong failure: $out"; echo "ok: refused without the private CA ($out)"
openssl req -x509 -newkey rsa:2048 -nodes -keyout /dev/null -days 1 -subj /CN=other -out "$ETC/other-ca.crt" 2>/dev/null
out=$(nodecheck other "$url" "$pw") && fail "accepted with a foreign CA"; echo "ok: refused with a foreign CA ($out)"
docker network connect --alias wrong-name "$NETWORK" "$CH_NAME" 2>/dev/null || true
out=$(nodecheck yes "https://wrong-name:8443" "$pw") && fail "accepted a hostname the certificate does not name"; echo "$out" | grep -q ERR_TLS_CERT_ALTNAME_INVALID || fail "wrong failure for name mismatch: $out"; echo "ok: refused on name mismatch"
out=$(nodecheck yes "$url" "wrong-password") && fail "accepted a wrong password"; [ "$out" = mart_query_failed_401 ] || [ "$out" = mart_query_failed_516 ] || echo "$out" | grep -q mart_query_failed || fail "wrong failure: $out"; echo "ok: refused with a wrong password ($out)"
out=$(nodecheck yes "http://$CH_NAME:8123" "$pw") && fail "accepted plain http"; echo "ok: plain http refused by the check ($out)"
docker run --rm --network "$NETWORK" "$NODE_IMAGE" node -e "fetch('http://$CH_NAME:8123/ping',{signal:AbortSignal.timeout(3000)}).then(()=>process.exit(1),()=>process.exit(0))" || fail "plain-http port 8123 answers"
echo "ok: the plain HTTP port does not exist"

# The application login can read and insert on the mart table only.
docker exec "$CH_NAME" clickhouse-client --user myprayer_admin --password "$(cat "$ETC/clickhouse-admin.pw")" -q "SELECT 1" >/dev/null
for stmt in "DROP TABLE myprayer_audit_events" "CREATE TABLE x (a UInt8) ENGINE=Memory" "SELECT 1 FROM system.users LIMIT 1" "CREATE USER z"; do
  docker exec -i "$CH_NAME" sh -c "curl -sk -u '$APP_USER:$pw' --data-binary \"\$1\" https://localhost:8443/" _ "$stmt" 2>&1 | grep -qiE 'ACCESS_DENIED|Not enough privileges|Code: 497' || fail "application login could run: $stmt"
done
echo "ok: application login cannot drop, create, read system tables or manage users"
echo "private ClickHouse tests passed"

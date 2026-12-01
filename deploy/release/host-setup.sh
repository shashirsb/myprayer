#!/usr/bin/env bash
# Runs ON the existing VM as root (owner, inside an IAP SSH session): sudo bash host-setup.sh
# Idempotent. Creates no cloud resources and does not touch the existing port-80 site. Secrets are generated on the host or typed at hidden prompts,
# land only in root-only files, and are never printed.
#
# Result:
#   * a pilot CA and two server certificates (staff HTTPS origin https://localhost:8443; ClickHouse name myprayer-clickhouse)
#   * nginx server on 8443 (reached only through an IAP tunnel; the firewall rule is created separately by the owner)
#   * Docker network $NETWORK shared ONLY by the staff containers and ClickHouse; ClickHouse publishes no host port and serves HTTPS only
#   * /etc/myprayer/runtime.env with Atlas, HMAC key, photo settings and the ClickHouse application login (never MYPRAYER_DEV_SHARED_LOGIN,
#     MYPRAYER_DEMO_MODE or MYPRAYER_FULL_AUTH)
# Sourced by deploy/release/test-private-clickhouse.sh with MYPRAYER_HOST_ROOT set to a scratch directory; MYPRAYER_HOST_TEST=1 skips nginx and the OS CA store.
set -euo pipefail
R=${MYPRAYER_HOST_ROOT:-}
ETC=$R/etc/myprayer; LIB=$R/var/lib/myprayer
TLS=$ETC/pilot-tls; CHTLS=$ETC/clickhouse-tls; CHCONF=$ETC/clickhouse-conf; CHDATA=$LIB/clickhouse
NETWORK=${NETWORK:-myprayer-private}
CH_NAME=${CH_NAME:-myprayer-clickhouse}
CH_IMAGE=${CH_IMAGE:-clickhouse/clickhouse-server:24.8-alpine}
CH_MEMORY=${CH_MEMORY:-2560m}                 # container cap on the 8 GB e2-standard-2; the server's own cap below is lower
CH_SERVER_MEMORY=${CH_SERVER_MEMORY:-1610612736}
APP_USER=myprayer_app
say() { echo "[host-setup] $*"; }
hexkey() { openssl rand -hex 32; }

# The mart DDL, kept identical to martDdl in server/src/clickhouse.ts (server/test/release-private.test.ts compares them).
mart_ddl() { cat <<'SQL'
# MART_DDL_BEGIN
CREATE TABLE IF NOT EXISTS myprayer_audit_events (
  event_id String, seq UInt64, occurred_at DateTime64(3, 'UTC'), actor String, actor_type LowCardinality(String),
  role Nullable(String), assignment_id Nullable(String), institution Nullable(String), jurisdiction Nullable(String), station Nullable(String),
  action String, outcome LowCardinality(String), reason Nullable(String), record Nullable(String), record_version Nullable(UInt32),
  policy_version String, prev_hash FixedString(64), hash FixedString(64), corrects Nullable(String), approvals String, correlation_id Nullable(String)
) ENGINE = ReplacingMergeTree ORDER BY (event_id)
# MART_DDL_END
SQL
}

setup_dirs() {
  install -d -m 0750 "$ETC" "$TLS" "$CHTLS" "$CHCONF/config.d"
  install -d -m 0700 "$LIB/enrollments" "$CHDATA"
}

# One private CA signs both certificates. The CA key stays on the host; only the CA certificate is mounted into containers.
setup_tls() {
  if [ ! -f "$TLS/ca.crt" ]; then
    ( cd "$TLS" && umask 077
      openssl genrsa -out ca.key 3072 2>/dev/null
      openssl req -x509 -new -key ca.key -sha256 -days 365 -subj "/CN=MyPrayer private CA" -out ca.crt )
  fi
  chmod 0644 "$TLS/ca.crt"
  issue() { # name dir san
    [ -f "$2/server.crt" ] && return 0
    ( cd "$2" && umask 077
      openssl genrsa -out server.key 3072 2>/dev/null
      openssl req -new -key server.key -subj "/CN=$1" -out server.csr
      printf 'subjectAltName=%s\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' "$3" > san.ext
      openssl x509 -req -in server.csr -CA "$TLS/ca.crt" -CAkey "$TLS/ca.key" -CAcreateserial -days 365 -sha256 -extfile san.ext -out server.crt 2>/dev/null
      rm -f server.csr san.ext )
  }
  issue localhost "$TLS" 'DNS:localhost,IP:127.0.0.1'
  issue "$CH_NAME" "$CHTLS" "DNS:$CH_NAME"
  chmod 0644 "$CHTLS/server.crt"
  # Ownership and modes of the ClickHouse TLS directory are applied (and verified) in setup_clickhouse, once the image has told us its service identity.
  install -m 0644 "$TLS/ca.crt" "$LIB/pilot-ca.crt"          # public certificate only, for the owner's Mac
  if [ "${MYPRAYER_HOST_TEST:-}" != 1 ]; then
    install -m 0644 "$TLS/ca.crt" /usr/local/share/ca-certificates/myprayer-pilot-ca.crt && update-ca-certificates >/dev/null   # the release health check runs curl here
  fi
}

setup_nginx() {
  [ -f /etc/nginx/myprayer-upstream.conf ] || printf 'set $myprayer_upstream http://127.0.0.1:8080;\n' > /etc/nginx/myprayer-upstream.conf
  cat > /etc/nginx/conf.d/myprayer-pilot.conf <<'N'
server {
    listen 8443 ssl;
    server_name localhost;
    ssl_certificate /etc/myprayer/pilot-tls/server.crt;
    ssl_certificate_key /etc/myprayer/pilot-tls/server.key;
    ssl_protocols TLSv1.2 TLSv1.3;
    include /etc/nginx/myprayer-upstream.conf;
    client_max_body_size 450k;
    location ~ ^/(staff/|v1/|temple$|ministry(/|$)|audit(/|$)|healthz$|readyz$) {
        proxy_pass $myprayer_upstream;
        proxy_read_timeout 25s;
        proxy_set_header Host $http_host;
    }
    location ~ /\. { deny all; }
    location / { return 404; }   # the static site stays on the existing port-80 server
}
N
  if ! nginx -t 2>/dev/null; then rm -f /etc/nginx/conf.d/myprayer-pilot.conf; nginx -t; say "nginx config rejected; pilot server removed, nothing changed"; return 1; fi
  nginx -s reload
}

# ClickHouse: HTTPS only (plain HTTP port removed), no host port, memory capped for the shared VM, application login limited to INSERT/SELECT on the mart table.
ch_write_config() {
  cat > "$CHCONF/config.d/10-myprayer.xml" <<X
<clickhouse>
  <listen_host>0.0.0.0</listen_host>
  <http_port remove="1"/>
  <https_port>8443</https_port>
  <openSSL>
    <server>
      <certificateFile>/etc/clickhouse-server/tls/server.crt</certificateFile>
      <privateKeyFile>/etc/clickhouse-server/tls/server.key</privateKeyFile>
      <verificationMode>none</verificationMode>
      <loadDefaultCAFile>true</loadDefaultCAFile>
      <cacheSessions>true</cacheSessions>
      <disableProtocols>sslv2,sslv3,tlsv1,tlsv1_1</disableProtocols>
      <preferServerCiphers>true</preferServerCiphers>
    </server>
  </openSSL>
  <max_server_memory_usage>$CH_SERVER_MEMORY</max_server_memory_usage>
  <mark_cache_size>134217728</mark_cache_size>
  <uncompressed_cache_size>0</uncompressed_cache_size>
  <max_concurrent_queries>20</max_concurrent_queries>
</clickhouse>
X
}
# ---- ClickHouse TLS directory: service identity, ownership, verification ------------------------------------------------------------------------------
# The mounted directory must be traversable by the ClickHouse service group and its key readable by the service user only. Nothing here ignores an error.
# MYPRAYER_TLS_FIX_VIA_DOCKER=1 (tests on a developer machine without root) runs the same script as root in a throwaway container with the directory mounted.
tls_run() { # script uid gid  -> runs with $1=dir
  local script=$1
  if [ "${MYPRAYER_TLS_FIX_VIA_DOCKER:-}" = 1 ]; then
    docker run --rm -u 0 -v "$CHTLS:/t" "${HELPER_IMAGE:-alpine:3.20}" sh -ec "$script" _ /t "$2" "$3"
  else
    sh -ec "$script" _ "$CHTLS" "$2" "$3"
  fi
}
ch_identity() { # sets CH_UID CH_GID from the image itself (never assumed)
  CH_UID=$(docker run --rm --entrypoint id "$CH_IMAGE" -u clickhouse 2>/dev/null) && CH_GID=$(docker run --rm --entrypoint id "$CH_IMAGE" -g clickhouse 2>/dev/null) \
    || { say "cannot read the clickhouse service identity from $CH_IMAGE"; return 1; }
  case "$CH_UID$CH_GID" in ''|*[!0-9]*) say "unexpected service identity uid=$CH_UID gid=$CH_GID"; return 1;; esac
  [ "$CH_UID" != 0 ] && [ "$CH_GID" != 0 ] || { say "refusing to run ClickHouse as root (uid=$CH_UID gid=$CH_GID)"; return 1; }
}
apply_tls_ownership() {
  local fix='cd "$1" && chown 0:"$3" . && chmod 0750 . && chown 0:"$3" server.crt && chmod 0644 server.crt && chown "$2":"$3" server.key && chmod 0400 server.key'
  tls_run "$fix" "$CH_UID" "$CH_GID" || { say "FAILED to set ownership/modes on $CHTLS (needs root, or MYPRAYER_TLS_FIX_VIA_DOCKER=1 in tests)"; return 1; }
  local want="0:$CH_GID 750
0:$CH_GID 644
$CH_UID:$CH_GID 400" got
  got=$(tls_run 'cd "$1" && stat -c "%u:%g %a" . server.crt server.key' "$CH_UID" "$CH_GID") || { say "cannot read back modes on $CHTLS"; return 1; }
  [ "$got" = "$want" ] || { say "TLS directory ownership/modes are wrong. expected:"; echo "$want"; say "got:"; echo "$got"; return 1; }
  chmod 0644 "$CHCONF/config.d/10-myprayer.xml" || { say "cannot make the ClickHouse config readable"; return 1; }
}
# From inside the RUNNING service container, as the service identity and as an unrelated identity. Same mount, same ids as release.
verify_tls_in_container() {
  local d=/etc/clickhouse-server/tls
  docker exec -u "$CH_UID:$CH_GID" "$CH_NAME" sh -c "test -x $d && test -r $d/server.crt && test -r $d/server.key" \
    || { say "service identity $CH_UID:$CH_GID cannot traverse $d or read its key inside the container"; return 1; }
  if docker exec -u 65534:65534 "$CH_NAME" sh -c "test -r $d/server.key || test -x $d" 2>/dev/null; then
    say "an unrelated identity (65534) can reach the TLS key or directory inside the container"; return 1
  fi
  [ "$(docker exec "$CH_NAME" stat -c '%u:%g %a' "$d/server.key")" = "$CH_UID:$CH_GID 400" ] || { say "key ownership/mode inside the container is not $CH_UID:$CH_GID 400"; return 1; }
}
setup_network() {
  docker network inspect "$NETWORK" >/dev/null 2>&1 || docker network create "$NETWORK" >/dev/null
}
ch_admin() { docker exec -i -e CLICKHOUSE_PASSWORD="$(cat "$ETC/clickhouse-admin.pw")" "$CH_NAME" clickhouse-client --user myprayer_admin "$@"; }
setup_clickhouse() {
  [ -s "$ETC/clickhouse-admin.pw" ] || ( umask 077; hexkey > "$ETC/clickhouse-admin.pw" )
  [ -s "$ETC/clickhouse-app.pw" ] || ( umask 077; hexkey > "$ETC/clickhouse-app.pw" )
  ch_write_config
  docker image inspect "$CH_IMAGE" >/dev/null 2>&1 || docker pull "$CH_IMAGE" >/dev/null
  ch_identity; apply_tls_ownership
  if ! docker inspect "$CH_NAME" >/dev/null 2>&1; then
    local extra_run=()
    # Test hook only: a second DNS name for the same container, set when it first joins the network. Release never sets it.
    [ -z "${CH_NETWORK_ALIAS:-}" ] || extra_run+=(--network-alias "$CH_NETWORK_ALIAS")
    # No -p / --publish: the only way in is the private network. The admin login exists only inside the container's data directory.
    docker run -d --name "$CH_NAME" --network "$NETWORK" ${extra_run[@]+"${extra_run[@]}"} --restart unless-stopped --memory "$CH_MEMORY" --ulimit nofile=262144:262144 \
      -e CLICKHOUSE_USER=myprayer_admin -e CLICKHOUSE_PASSWORD="$(cat "$ETC/clickhouse-admin.pw")" -e CLICKHOUSE_DEFAULT_ACCESS_MANAGEMENT=1 \
      -v "$CHDATA:/var/lib/clickhouse" -v "$CHCONF/config.d/10-myprayer.xml:/etc/clickhouse-server/config.d/10-myprayer.xml:ro" \
      -v "$CHTLS:/etc/clickhouse-server/tls:ro" "$CH_IMAGE" >/dev/null
  fi
  local ready= i
  for i in $(seq 1 "${CH_READY_TRIES:-90}"); do ch_admin -q 'SELECT 1' >/dev/null 2>&1 && { ready=1; break; }; sleep 1; done
  [ -n "$ready" ] || { say "ClickHouse did not become ready"; docker logs --tail 15 "$CH_NAME" 2>&1 | sed -E 's/(password|PASSWORD)[^ ]*/\1=***/' ; return 1; }
  verify_tls_in_container
  # Mart table plus the application login (INSERT and SELECT on that one table; no DDL, no other table, no user management).
  { mart_ddl | grep -v '^# MART_DDL_'; echo ';'
    echo "CREATE USER IF NOT EXISTS $APP_USER IDENTIFIED WITH sha256_password BY '$(cat "$ETC/clickhouse-app.pw")';"
    echo "ALTER USER $APP_USER IDENTIFIED WITH sha256_password BY '$(cat "$ETC/clickhouse-app.pw")';"
    echo "GRANT INSERT, SELECT ON default.myprayer_audit_events TO $APP_USER;"; } | ch_admin --multiquery
  [ "$(ch_admin -q 'EXISTS TABLE myprayer_audit_events')" = 1 ] || { say "mart table missing after DDL"; return 1; }
}

# Never prompts when the file already has the keys. Appends the ClickHouse settings to an existing file without rewriting the rest.
setup_runtime_env() {
  local f=$ETC/runtime.env
  if [ ! -f "$f" ]; then
    local uri db
    if [ -n "${ATLAS_URI:-}" ]; then uri=$ATLAS_URI; else read -rsp 'Atlas connection string (input hidden): ' uri; echo; fi
    echo 'Use an EMPTY database: the service refuses to start outside development if synthetic data is present.'
    db=${ATLAS_DB:-}; [ -n "$db" ] || { read -rp 'Atlas database name [myprayer_pilot]: ' db; db=${db:-myprayer_pilot}; }
    ( umask 077
      printf '%s\n' 'MYPRAYER_ENVIRONMENT=production' 'NODE_ENV=production' 'PORT=8080' 'PORTAL_ORIGIN=https://localhost:8443' \
        "MONGODB_URI=$uri" "MONGODB_DB=$db" "STAFF_CREDENTIAL_HMAC_KEY=$(hexkey)" 'PHOTO_MODE=opencv' 'PHOTO_REFERENCE_DIR=/enrollments' > "$f" )
  fi
  if ! grep -q '^CLICKHOUSE_URL=' "$f"; then
    ( umask 077
      printf '%s\n' "CLICKHOUSE_URL=https://$CH_NAME:8443" "CLICKHOUSE_USER=$APP_USER" "CLICKHOUSE_PASSWORD=$(cat "$ETC/clickhouse-app.pw")" \
        'NODE_EXTRA_CA_CERTS=/etc/myprayer/ca.crt' >> "$f" )
  fi
  chmod 0600 "$f"
}

# Key names only. Fails when anything that must be absent is present, or the ClickHouse client could be told to skip certificate checks.
readiness() {
  local f=$ETC/runtime.env bad=0 name
  say "runtime.env keys: $(sed -E 's/=.*//' "$f" | sort | tr '\n' ' ')"
  for name in MYPRAYER_DEV_SHARED_LOGIN MYPRAYER_DEMO_MODE MYPRAYER_FULL_AUTH CLICKHOUSE_ALLOW_INSECURE_HTTP NODE_TLS_REJECT_UNAUTHORIZED; do
    if grep -q "^$name=" "$f"; then say "NOT ALLOWED: $name is set"; bad=1; else say "ok: $name absent"; fi
  done
  grep -q '^CLICKHOUSE_URL=https://' "$f" || { say "NOT ALLOWED: CLICKHOUSE_URL is not https"; bad=1; }
  [ "$(docker inspect -f '{{range $p, $b := .NetworkSettings.Ports}}{{if $b}}{{$p}} {{end}}{{end}}' "$CH_NAME")" = "" ] && say "ok: ClickHouse publishes no host port" || { say "NOT ALLOWED: ClickHouse publishes a port"; bad=1; }
  return "$bad"
}

main() {
  [ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
  command -v docker >/dev/null && command -v nginx >/dev/null && command -v openssl >/dev/null || { echo "docker, nginx and openssl are required"; exit 1; }
  setup_dirs; setup_tls; setup_nginx; setup_network; setup_clickhouse; setup_runtime_env; readiness
  ss -ltn | grep -E ':(8443|80)\b' || true
  df -h / | tail -1
  curl -sS -o /dev/null -w 'https://localhost:8443/healthz (no release running yet, 502/503 is expected) -> %{http_code}\n' https://localhost:8443/healthz || true
  say "done. Public CA certificate for your Mac: /var/lib/myprayer/pilot-ca.crt. Next: the release deploys the image and checks the private mart before switching."
}
[ "${BASH_SOURCE[0]}" = "$0" ] && main "$@"
return 0 2>/dev/null || true

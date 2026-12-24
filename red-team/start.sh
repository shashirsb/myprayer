#!/usr/bin/env bash
# Starts (or restarts) the isolated Red Team stack: its own MongoDB (27117), ClickHouse (8223), staff server (8231) and a local TLS front
# (https://localhost:8232). A restart keeps every user, temple, credential and audit record; only reset.sh removes data.
# Needs mongod, clickhouse and weed (SeaweedFS, local S3 on 127.0.0.1:8333) binaries: set MONGOD, CLICKHOUSE and WEED to their paths. Data and pid files live in red-team/.local/.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
MONGOD="${MONGOD:-mongod}"; CLICKHOUSE="${CLICKHOUSE:-clickhouse}"; WEED="${WEED:-weed}"
refuse() { echo "Refusing to start: $1" >&2; exit 1; }
if owned server "$server_pat"; then refuse "the Red Team server is already running (pid $(pid_of server)). Stop it with red-team/stop.sh first."; fi
[ -s "$local_dir/login-password" ] || { umask 077; head -c 24 /dev/urandom | base64 | tr -d '/+=' > "$local_dir/login-password"; }
# MongoDB
if ! owned mongo "$mongo_pat"; then
  port_open 27117 && refuse "port 27117 is in use by a process that is not this tool's MongoDB. Free it or stop that process yourself."
  "$MONGOD" --dbpath "$local_dir/mongo" --port 27117 --bind_ip 127.0.0.1 --replSet rs0 --fork --logpath "$local_dir/mongod.log" --logappend --pidfilepath "$pids/mongo.pid" >/dev/null
fi
# The product writes in transactions, which need a replica set: a one-member set, initiated once (idempotent).
(cd "$here/../server" && node dev/red-team/rs-init.mjs >/dev/null) || refuse "could not initiate the MongoDB replica set rs0."
# ClickHouse
if ! owned clickhouse "$ch_pat"; then
  port_open 8223 && refuse "port 8223 is in use by a process that is not this tool's ClickHouse."
  (cd "$local_dir/ch" && nohup "$CLICKHOUSE" server -- --path="$local_dir/ch/data/" --http_port=8223 --tcp_port=9023 --listen_host=127.0.0.1 --mysql_port=0 --postgresql_port=0 >> "$local_dir/clickhouse.log" 2>&1 &)
fi
for _ in $(seq 1 60); do curl -s -m 2 'http://127.0.0.1:8223/?query=SELECT%201' 2>/dev/null | grep -q 1 && break; sleep 1; done
# ClickHouse detaches (watchdog + server); record both by their own data-directory argument.
owned clickhouse "$ch_pat" || pgrep -f -- "--path=$ch_pat/" > "$pids/clickhouse.pid" || true
# Local private S3-compatible object storage (SeaweedFS, loopback only) for receipts, documents, photos and the temple logo. Objects persist across restarts.
s3_key=red-team-local-access-key; s3_secret=red-team-local-secret-synthetic-only; s3_bucket=redteam-local
if ! owned s3 "$s3_pat"; then
  port_open 8333 && refuse "port 8333 is in use by a process that is not this tool's object store."
  cat > "$local_dir/s3/s3.json" <<JSON
{"identities":[{"name":"redteam","credentials":[{"accessKey":"$s3_key","secretKey":"$s3_secret"}],"actions":["Admin","Read","Write","List","Tagging"]}]}
JSON
  (cd "$local_dir/s3" || exit 1; nohup "$WEED" server -dir="$local_dir/s3/data" -ip=127.0.0.1 -ip.bind=127.0.0.1 -master.port=9333 -volume.port=8380 -filer.port=8888 -s3 -s3.port=8333 -s3.config="$local_dir/s3/s3.json" -volume.max=20 >> "$local_dir/s3.log" 2>&1 & echo $! > "$pids/s3.pid")
fi
for _ in $(seq 1 60); do c=$(curl -s -o /dev/null -w '%{http_code}' --aws-sigv4 "aws:amz:us-east-1:s3" --user "$s3_key:$s3_secret" -X PUT "http://127.0.0.1:8333/$s3_bucket" 2>/dev/null || true); [[ $c =~ ^(200|409)$ ]] && break; sleep 1; done
[[ ${c:-} =~ ^(200|409)$ ]] || refuse "the local object store did not become ready (see red-team/.local/s3.log)."
# TLS front
[ -s "$local_dir/tls.key" ] || openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj /CN=localhost -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" -keyout "$local_dir/tls.key" -out "$local_dir/tls.crt" >/dev/null 2>&1
if ! owned tls "$tls_pat"; then
  port_open 8232 && refuse "port 8232 is in use by a process that is not this tool's TLS front."
  (nohup node "$here/tls-proxy.mjs" "$local_dir/tls.key" "$local_dir/tls.crt" >> "$local_dir/tls-proxy.log" 2>&1 & echo $! > "$pids/tls.pid")
fi
port_open 8231 && refuse "port 8231 is in use by a process that is not this tool's server."
cd "$here/../server"
echo $$ > "$pids/server.pid"
MYPRAYER_REDTEAM=1 MYPRAYER_DEMO_MODE=local-stack MYPRAYER_ENVIRONMENT=development NODE_ENV=development \
MONGODB_URI='mongodb://127.0.0.1:27117/?replicaSet=rs0&directConnection=true' MONGODB_DB=myprayer_local_redteam \
CLICKHOUSE_URL=http://127.0.0.1:8223 CLICKHOUSE_USER=default PORT=8231 PORTAL_ORIGIN=https://localhost:8232 \
MYPRAYER_OBJECT_STORE_ENDPOINT=http://127.0.0.1:8333 MYPRAYER_OBJECT_STORE_BUCKET="$s3_bucket" MYPRAYER_OBJECT_STORE_ACCESS_KEY_ID="$s3_key" \
MYPRAYER_OBJECT_STORE_SECRET_ACCESS_KEY="$s3_secret" MYPRAYER_OBJECT_STORE_ALLOW_INSECURE_HTTP=development-only \
MYPRAYER_FUNDS_CLOCK_FILE="$local_dir/fund-clock-days" \
DEMO_PASSWORD="$(cat "$local_dir/login-password")" \
exec node dev/red-team/stack.ts

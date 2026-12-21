#!/usr/bin/env bash
# Starts the isolated Red Team stack: its own MongoDB (27117), ClickHouse (8223), staff server (8231) and a local TLS proxy (https://localhost:8232). Never touches the laptop stack.
# Needs mongod and clickhouse binaries; set MONGOD and CLICKHOUSE to their paths. Data lives in red-team/.local/.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; local_dir="$here/.local"; mkdir -p "$local_dir/mongo" "$local_dir/ch/data"
MONGOD="${MONGOD:-mongod}"; CLICKHOUSE="${CLICKHOUSE:-clickhouse}"
[ -s "$local_dir/login-password" ] || { umask 077; head -c 24 /dev/urandom | base64 | tr -d '/+=' > "$local_dir/login-password"; }
curl -s -m 2 http://127.0.0.1:8223/ >/dev/null 2>&1 || (cd "$local_dir/ch" && nohup "$CLICKHOUSE" server -- --path="$local_dir/ch/data/" --http_port=8223 --tcp_port=9023 --listen_host=127.0.0.1 --mysql_port=0 --postgresql_port=0 > "$local_dir/clickhouse.log" 2>&1 &)
pgrep -f "mongod.*27117" >/dev/null || "$MONGOD" --dbpath "$local_dir/mongo" --port 27117 --bind_ip 127.0.0.1 --fork --logpath "$local_dir/mongod.log" >/dev/null
for _ in $(seq 1 60); do curl -s -m 2 'http://127.0.0.1:8223/?query=SELECT%201' 2>/dev/null | grep -q 1 && break; sleep 1; done
[ -s "$local_dir/tls.key" ] || openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj /CN=localhost -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" -keyout "$local_dir/tls.key" -out "$local_dir/tls.crt" >/dev/null 2>&1
pkill -f "red-team/tls-proxy.mjs" 2>/dev/null || true
(nohup node "$here/tls-proxy.mjs" "$local_dir/tls.key" "$local_dir/tls.crt" > "$local_dir/tls-proxy.log" 2>&1 &)
cd "$here/../server"
MYPRAYER_REDTEAM=1 MYPRAYER_DEMO_MODE=local-stack MYPRAYER_ENVIRONMENT=development NODE_ENV=development \
MONGODB_URI='mongodb://127.0.0.1:27117/?directConnection=true' MONGODB_DB=myprayer_local_redteam \
CLICKHOUSE_URL=http://127.0.0.1:8223 CLICKHOUSE_USER=default PORT=8231 PORTAL_ORIGIN=https://localhost:8232 \
DEMO_PASSWORD="$(cat "$local_dir/login-password")" \
exec node dev/red-team/stack.ts

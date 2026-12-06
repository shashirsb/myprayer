#!/usr/bin/env bash
# Local real-ClickHouse acceptance for the reporting mart (synthetic data; never CI, never a deployed host).
# Starts the repo's pinned image (the same one extended-checks.sh uses) on 127.0.0.1 only with throwaway credentials, runs
# server/dev/clickhouse-lineage-check.ts against it and a local MongoDB replica set, and removes the container on exit.
#   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' deploy/wave2/clickhouse-lineage-local.sh
# Needs: Docker with the image clickhouse/clickhouse-server:24.8-alpine available (pulled once), Node 22, and a MongoDB replica set.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
image=clickhouse/clickhouse-server:24.8-alpine
name=myp-ch-lineage-$$
pw=$(node -e 'console.log(require("crypto").randomBytes(18).toString("hex"))')
: "${MONGODB_URI:?MONGODB_URI (a local replica set) is required}"
docker image inspect "$image" >/dev/null 2>&1 || { echo "BLOCKED: image $image is not available locally (docker pull $image)"; exit 2; }
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
docker run -d --name "$name" -p 127.0.0.1:18123:8123 -e CLICKHOUSE_USER=ci -e CLICKHOUSE_PASSWORD="$pw" -e CLICKHOUSE_DEFAULT_ACCESS_MANAGEMENT=1 "$image" >/dev/null
for _ in $(seq 1 60); do curl -fsS -u "ci:$pw" 'http://127.0.0.1:18123/?query=SELECT%201' >/dev/null 2>&1 && break; sleep 1; done
cd "$here/../../server"
CLICKHOUSE_URL=http://127.0.0.1:18123 CLICKHOUSE_USER=ci CLICKHOUSE_PASSWORD="$pw" node dev/clickhouse-lineage-check.ts

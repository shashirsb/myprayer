#!/usr/bin/env bash
# Local private S3-compatible object storage for development checks (pre-GCP batch 3): SeaweedFS on loopback :8333 in Docker, one synthetic
# identity and one bucket. Development only; never a production store. Prints the MYPRAYER_OBJECT_STORE_* settings to export.
#   bash dev/local-s3.sh            # start (idempotent)        bash dev/local-s3.sh stop
set -euo pipefail
NAME=mp-s3; PORT=${MYPRAYER_LOCAL_S3_PORT:-8333}; BUCKET=myprayer-local
KEY=local-dev-access-key; SECRET=local-dev-secret-key-synthetic-only
DOCKER=${DOCKER:-docker}
if [ "${1:-}" = stop ]; then $DOCKER rm -f $NAME >/dev/null 2>&1 || true; exit 0; fi
dir=$(mktemp -d); cat > "$dir/s3.json" <<JSON
{"identities":[{"name":"local","credentials":[{"accessKey":"$KEY","secretKey":"$SECRET"}],"actions":["Admin","Read","Write","List","Tagging"]}]}
JSON
chmod 644 "$dir/s3.json"; chmod 755 "$dir"
if ! $DOCKER ps --format '{{.Names}}' | grep -qx $NAME; then
  $DOCKER rm -f $NAME >/dev/null 2>&1 || true
  $DOCKER run -d --name $NAME -p 127.0.0.1:$PORT:8333 -v "$dir/s3.json:/etc/s3.json:ro" mirror.gcr.io/chrislusf/seaweedfs \
    server -s3 -s3.config=/etc/s3.json -ip.bind=0.0.0.0 >/dev/null
fi
for i in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 1; done
curl -s -o /dev/null -w '%{http_code}' --aws-sigv4 "aws:amz:us-east-1:s3" --user "$KEY:$SECRET" -X PUT "http://127.0.0.1:$PORT/$BUCKET" | grep -Eq '^(200|409)$' \
  || { for i in $(seq 1 20); do sleep 1; c=$(curl -s -o /dev/null -w '%{http_code}' --aws-sigv4 "aws:amz:us-east-1:s3" --user "$KEY:$SECRET" -X PUT "http://127.0.0.1:$PORT/$BUCKET"); [[ $c =~ ^(200|409)$ ]] && break; done; }
cat <<ENV
export MYPRAYER_OBJECT_STORE_ENDPOINT=http://127.0.0.1:$PORT
export MYPRAYER_OBJECT_STORE_BUCKET=$BUCKET
export MYPRAYER_OBJECT_STORE_ACCESS_KEY_ID=$KEY
export MYPRAYER_OBJECT_STORE_SECRET_ACCESS_KEY=$SECRET
export MYPRAYER_OBJECT_STORE_ALLOW_INSECURE_HTTP=development-only
ENV

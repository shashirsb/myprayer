#!/usr/bin/env bash
# CI-only isolated stack. The caller has already built myprayer-check.
set -euo pipefail
project=mypci
tmp=$(mktemp -d)
export MYPRAYER_ENV_FILE="$tmp/runtime.env" MYPRAYER_ENROLLMENTS="$tmp/refs"
compose=(docker compose -p "$project" -f deploy/wave2/compose.yaml)
cleanup() {
  status=$?
  if [ "$status" != 0 ]; then echo '--- staff container logs ---'; "${compose[@]}" logs --no-color --tail 40 staff 2>&1 || true; fi
  docker rm -f myp-ci-mongo myp-ci-ch >/dev/null 2>&1 || true
  "${compose[@]}" down >/dev/null 2>&1 || true
  docker network rm mypci_default >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap 'echo "failed at line $LINENO: $BASH_COMMAND" >&2' ERR
trap cleanup EXIT
mkdir "$MYPRAYER_ENROLLMENTS"
docker run --rm myprayer-check /opt/vision/bin/python -c 'import cv2,numpy as np,sys; sys.stdout.buffer.write(cv2.imencode(".jpg",np.zeros((320,320,3),np.uint8))[1].tobytes())' > "$MYPRAYER_ENROLLMENTS/fixture.jpg"
chpw=$(openssl rand -hex 16)
cat > "$MYPRAYER_ENV_FILE" <<ENV
MYPRAYER_ENVIRONMENT=development
NODE_ENV=development
MONGODB_URI=mongodb://myp-ci-mongo:27017/?replicaSet=rs0
MONGODB_DB=ci_staff
PORTAL_ORIGIN=https://localhost:9443
STAFF_CREDENTIAL_HMAC_KEY=$(openssl rand -hex 32)
MYPRAYER_DEV_SHARED_LOGIN=enabled
# The stack checks exercise multi-officer Ministry flows (auditor, registry operator and approver): cascading approval on (ML-1 default is DC-only).
MYPRAYER_MINISTRY_APPROVALS=cascade
CLICKHOUSE_URL=http://myp-ci-ch:8123
CLICKHOUSE_USER=ci
CLICKHOUSE_PASSWORD=$chpw
CLICKHOUSE_ALLOW_INSECURE_HTTP=development-only
ENV
docker tag myprayer-check mypci-staff
"${compose[@]}" create --no-build staff
docker run -d --name myp-ci-mongo --network mypci_default mongo:7 mongod --replSet rs0 --bind_ip_all
for i in {1..60}; do
  if docker exec myp-ci-mongo mongosh --quiet --eval 'db.runCommand({ping:1}).ok' >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec myp-ci-mongo mongosh --quiet --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"myp-ci-mongo:27017"}]})'
for i in {1..60}; do
  if docker exec myp-ci-mongo mongosh --quiet --eval 'quit(db.hello().isWritablePrimary ? 0 : 1)' >/dev/null 2>&1; then break; fi
  sleep 1
done
"${compose[@]}" up -d --no-build
# Development tooling is deliberately not in the production image; copy it into the disposable test container only.
"${compose[@]}" cp server/dev staff:/app/dev
"${compose[@]}" exec -T -e NODE_ENV=test -e MYPRAYER_ENVIRONMENT=development -e MYPRAYER_MINISTRY_APPROVALS=cascade staff node dev/mongo-ticketing-check.ts
for i in {1..30}; do
  if curl -fsS http://127.0.0.1:8080/healthz >/dev/null; then break; fi
  sleep 1
done
export CI_STAFF_PASSWORD=$(openssl rand -hex 24)
printf '%s' "$CI_STAFF_PASSWORD" | "${compose[@]}" exec -T staff node dev/provision-tester.ts tester fixture synthetic synthetic
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
const origin = 'https://localhost:9443';
const base = 'http://127.0.0.1:8080';
const get = path => fetch(base + path);
const post = (path, body, cookie = '') => fetch(base + path, {method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(body)});
assert.match(await (await get('/')).text(), /meta name="myprayer-staff-service"/);
assert.match(await (await get('/staff/sign-in')).text(), /Live camera preview/);
assert.equal((await get('/temple')).status, 401);
assert.equal((await get('/ministry')).status, 401);
const start = await post('/v1/password', {login:'tester',password:process.env.CI_STAFF_PASSWORD});
assert.equal(start.status, 200);
assert.match((await start.json()).captureUrl, /#camera-(left|right)$/);
const cookie = start.headers.getSetCookie().find(h=>h.startsWith('__Host-myp_attempt=')).split(';')[0];
assert.equal((await post('/v1/photo/complete', {}, cookie)).status, 403);
assert.equal((await post('/v1/photo/complete', {}, cookie)).status, 401);
const otp = await (await post('/v1/otp/request',{phone:'demo-000001'})).json();
assert.match(otp.demoCode,/^\d{6}$/);
assert.equal((await post('/v1/otp/verify',{id:otp.id,code:otp.demoCode})).status,200);
assert.equal((await post('/v1/otp/verify',{id:otp.id,code:otp.demoCode})).status,401);
JS

# Identity & Access: durable evidence. Sign in through the dev shortcut, then confirm the chain survives a restart.
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
const origin = 'https://localhost:9443', base = 'http://127.0.0.1:8080';
const post = (path, body, cookie = '') => fetch(base + path, {method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(body)});
const cfg = await (await fetch(base + '/v1/staff-config')).json();
assert.equal(cfg.devShortcut, true);
const r = await post('/v1/dev/sign-in', {login:'tester',password:process.env.CI_STAFF_PASSWORD});
assert.equal(r.status, 200);
const session = r.headers.getSetCookie().find(h=>h.startsWith('__Host-myp_session=')).split(';')[0];
const profile = await (await fetch(base + '/v1/session', {headers:{cookie:session}})).json();
assert.equal(profile.active, null);                      // explicit role selection is still required
assert.equal((await post('/v1/access/check', {permission:'ticket.issue',institution:'x'}, session)).status, 403);
JS
before=$("${compose[@]}" exec -T staff node src/verify-evidence.ts)
echo "evidence before restart: $before"
"${compose[@]}" restart staff
for _ in {1..30}; do curl -fsS http://127.0.0.1:8080/healthz >/dev/null && break; sleep 1; done
after=$("${compose[@]}" exec -T staff node src/verify-evidence.ts)
echo "evidence after restart: $after"
BEFORE="$before" AFTER="$after" node -e '
const b=JSON.parse(process.env.BEFORE), a=JSON.parse(process.env.AFTER);
if(!b.chainOk||!a.chainOk||b.events<3||a.events!==b.events||a.head!==b.head) { console.error("evidence not durable across restart"); process.exit(1); }'

source deploy/wave2/extended-checks.sh

openssl req -x509 -newkey rsa:2048 -nodes -keyout "$tmp/key.pem" -out "$tmp/cert.pem" -days 1 -subj /CN=localhost >/dev/null 2>&1
npm install --prefix "$tmp" --no-audit --no-fund puppeteer-core@24
cp deploy/wave2/test-browser.mjs "$tmp/"
# Honour a Chrome the caller already chose (the full-suite runner exports CHROME_BIN); fall back to what is on PATH, and fail clearly when there is none.
CHROME_BIN="${CHROME_BIN:-$(command -v google-chrome || command -v chromium || command -v chromium-browser || true)}"
[ -n "$CHROME_BIN" ] && [ -x "$CHROME_BIN" ] || { echo "no Chrome/Chromium found; set CHROME_BIN" >&2; exit 1; }
export CHROME_BIN
node "$tmp/test-browser.mjs"

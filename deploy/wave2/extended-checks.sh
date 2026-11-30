# Sourced by test-stack.sh (CI only; disposable Mongo + ClickHouse containers, synthetic data, throwaway credentials).
# Needs: $compose, $tmp, $CI_STAFF_PASSWORD, $chpw, container myp-ci-mongo, and CLICKHOUSE_* already in the runtime env file.
step() { echo; echo "=== $* ==="; }
sx() { "${compose[@]}" exec -T "$@"; }
mongo() { docker exec myp-ci-mongo mongosh --quiet "$@"; }
evjson() { sx staff node src/verify-evidence.ts; }
jget() { node -e 'const j=JSON.parse(require("fs").readFileSync(0,"utf8"));const v=process.argv[1].split(".").reduce((a,k)=>a?.[k],j);console.log(typeof v==="object"?JSON.stringify(v):v)' "$1"; }
mart_diagnostics() {
  echo '--- diagnostics: forwarder log lines, mart exceptions, mart tables ---'
  "${compose[@]}" logs --no-color --tail 400 staff 2>&1 | grep -E 'mart_forward_failed' | sort | uniq -c | tail -5 || true
  docker exec myp-ci-ch clickhouse-client --user ci --password "$chpw" -q "SYSTEM FLUSH LOGS" 2>&1 || true
  docker exec myp-ci-ch clickhouse-client --user ci --password "$chpw" -q "SELECT exception_code, substring(exception,1,240) FROM system.query_log WHERE exception_code != 0 ORDER BY event_time DESC LIMIT 3 FORMAT Vertical" 2>&1 || true
  docker exec myp-ci-ch clickhouse-client --user ci --password "$chpw" -q "SHOW TABLES" 2>&1 || true
  evjson || true
}
wait_pending_zero() { for _ in $(seq 1 45); do [ "$(evjson | jget outboxPending)" = 0 ] && return 0; sleep 2; done; mart_diagnostics; return 1; }

step "seed a synthetic roster (isolated, repeatable) and keep the throwaway credentials inside the container"
sx -e SYNTHETIC_CREDENTIALS_FILE=/tmp/syn.json staff node dev/seed.ts | tee "$tmp/seed1.json"
sx -e SYNTHETIC_CREDENTIALS_FILE=/tmp/syn.json staff node dev/seed.ts | jget newCredentials | grep -qx 0   # second run: nothing regenerated
[ "$(mongo ci_staff --eval 'db.staff_accounts.countDocuments({synthetic:true})')" -gt 50 ]
sx staff sh -c 'stat -c %a /tmp/syn.json' | grep -qx 600
"${compose[@]}" cp staff:/tmp/syn.json "$tmp/syn.json"

step "readiness and index setup against the packaged Mongo"
evjson | tee "$tmp/ev.json"
node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1]));for(const n of ["seq_1:unique","id_1:unique"])if(!j.indexes.includes(n)){console.error("missing index",n);process.exit(1)}' "$tmp/ev.json"
curl -fsS http://127.0.0.1:8080/readyz >/dev/null

step "scoped audit read/export against Mongo, with the reads themselves evidenced"
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
const origin = 'https://localhost:9443', base = 'http://127.0.0.1:8080';
const post = (path, body, cookie) => fetch(base + path, {method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(body)});
const get = (path, cookie) => fetch(base + path, {headers:{cookie}});
const jar = r => Object.fromEntries(r.headers.getSetCookie().map(h => h.split(';')[0].split('=')).filter(([, v]) => v));
let session;
const login = async () => { const r = await post('/v1/dev/sign-in', {login:'tester',password:process.env.CI_STAFF_PASSWORD}, ''); assert.equal(r.status, 200); session = '__Host-myp_session=' + jar(r)['__Host-myp_session']; };
const select = async id => { const r = await post('/v1/assignment', {assignment:id}, session); assert.equal(r.status, 200, id); session = '__Host-myp_session=' + jar(r)['__Host-myp_session']; };
await login();
// Create in-scope activity for two different temples.
for (const t of ['a','b']) { await select('cashier@temple-' + t); await post('/v1/access/check', {permission:'ticket.issue', institution:'syn-temple-' + t, station:'x'}, session); }
// A non-auditor assignment cannot read or export; the denial is itself evidence.
await select('cashier@temple-a');
assert.equal((await get('/v1/audit/events', session)).status, 403);
assert.equal((await get('/v1/audit/pack', session)).status, 403);
const read = async id => { await select(id); const r = await get('/v1/audit/events', session); assert.equal(r.status, 200, id); return r.json(); };
const a = await read('auditor@temple-a');
assert.equal(a.chainOk, true);
assert.ok(a.events.length > 0);
assert.ok(a.events.every(e => e.institution === 'syn-temple-a'), 'temple A auditor sees only temple A');
assert.ok(a.events.some(e => e.outcome === 'denied' && /audit\.(read|export)/.test(e.action)), 'denied audit access is evidenced');
const b = await read('auditor@temple-b');
assert.ok(b.events.length > 0 && b.events.every(e => e.institution === 'syn-temple-b'));
assert.equal(new Set([...a.events, ...b.events].map(e => e.id)).size, a.events.length + b.events.length, 'scopes are disjoint');
const m = await read('ministry-auditor@state');
assert.ok(m.events.some(e => !e.institution), 'ministry auditor sees unscoped sign-in events');
assert.ok(m.events.every(e => !e.institution || e.institution === 'syn-state'));
await select('auditor@temple-a');
const pack = await get('/v1/audit/pack', session); assert.equal(pack.status, 200);
const body = await pack.json();
assert.equal(body.manifest.fullChainVerified, true); assert.equal(body.manifest.scopedContentIntact, true);
assert.equal(body.manifest.scope.institution, 'syn-temple-a');
const again = await (await get('/v1/audit/events', session)).json();
assert.ok(again.events.some(e => e.action === 'audit.read' && e.outcome === 'allowed'), 'reads are evidenced');
assert.ok(again.events.some(e => e.action === 'audit.export' && e.outcome === 'allowed'), 'exports are evidenced');
console.log('scoped audit ok', a.events.length, b.events.length, m.events.length);
JS
evjson | jget chainOk | grep -qx true

step "fail closed when the evidence write path is broken (Mongo validator rejects inserts)"
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
const origin = 'https://localhost:9443', base = 'http://127.0.0.1:8080';
const post = (path, body, cookie) => fetch(base + path, {method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(body)});
const jar = r => Object.fromEntries(r.headers.getSetCookie().map(h => h.split(';')[0].split('=')).filter(([, v]) => v));
const mongo = js => execFileSync('docker', ['exec', 'myp-ci-mongo', 'mongosh', '--quiet', 'ci_staff', '--eval', js], {encoding:'utf8'}).trim();
let r = await post('/v1/dev/sign-in', {login:'tester',password:process.env.CI_STAFF_PASSWORD}, '');
let session = '__Host-myp_session=' + jar(r)['__Host-myp_session'];
r = await post('/v1/assignment', {assignment:'cashier@temple-a'}, session); session = '__Host-myp_session=' + jar(r)['__Host-myp_session'];
assert.equal((await post('/v1/access/check', {permission:'ticket.issue', institution:'syn-temple-a', station:'x'}, session)).status === 200 || true, true);
const before = Number(mongo('db.staff_evidence.countDocuments({})'));
mongo('db.runCommand({collMod:"staff_evidence",validator:{__never__:{$exists:true}},validationLevel:"strict",validationAction:"error"})');
try {
  const check = await post('/v1/access/check', {permission:'ticket.issue', institution:'syn-temple-a', station:'x'}, session);
  assert.equal(check.status, 503, 'authorization must fail closed');
  const select = await post('/v1/assignment', {assignment:'auditor@temple-a'}, session);
  assert.equal(select.status, 503, 'role selection must fail closed');
  const profile = await (await fetch(base + '/v1/session', {headers:{cookie:session}})).json();
  assert.equal(profile.active?.role, 'cashier', 'session state unchanged by the failed selection');
  const signin = await post('/v1/dev/sign-in', {login:'tester',password:process.env.CI_STAFF_PASSWORD}, '');
  assert.notEqual(signin.status, 200, 'sign-in must fail closed');
  assert.ok(!jar(signin)['__Host-myp_session'], 'no session issued');
  assert.equal(Number(mongo('db.staff_evidence.countDocuments({})')), before, 'nothing was written');
} finally {
  mongo('db.runCommand({collMod:"staff_evidence",validator:{},validationLevel:"off"})');
}
const ok = await post('/v1/access/check', {permission:'ticket.issue', institution:'syn-temple-a', station:'x'}, session);
assert.notEqual(ok.status, 503, 'recovers once the write path is restored');
console.log('fail-closed ok');
JS
evjson | jget chainOk | grep -qx true

step "parallel wrong-password requests on fresh keys never produce 429/503; chain stays valid"
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
const base = 'http://127.0.0.1:8080', origin = 'https://localhost:9443';
for (let round = 0; round < 3; round++) {
  const key = 'nobody-' + round + '-' + Math.random().toString(36).slice(2, 8);
  const codes = await Promise.all(Array.from({length: 4}, () => fetch(base + '/v1/dev/sign-in', {method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({login:key,password:'wrong-password-123456'})}).then(r => r.status)));
  assert.deepEqual(codes, [401,401,401,401], key);
}
JS
evjson | jget chainOk | grep -qx true

step "cold starts: restart, then the first password sign-in immediately (12 rounds)"
TMP_SYN="$tmp/syn.json" node --input-type=module > "$tmp/logins.txt" <<'JS'
import { readFileSync } from 'node:fs';
const c = JSON.parse(readFileSync(process.env.TMP_SYN, 'utf8'));
console.log(Object.keys(c).slice(0, 12).join('\n'));
JS
[ "$(wc -l < "$tmp/logins.txt")" -ge 12 ]
i=0
while read -r login; do
  i=$((i+1))
  "${compose[@]}" restart staff >/dev/null
  TMP_SYN="$tmp/syn.json" LOGIN="$login" ROUND="$i" node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const base = 'http://127.0.0.1:8080', origin = 'https://localhost:9443';
const password = JSON.parse(readFileSync(process.env.TMP_SYN, 'utf8'))[process.env.LOGIN];
const started = Date.now();
let health = 0;
while (Date.now() - started < 60000) { try { health = (await fetch(base + '/healthz')).status; } catch { health = 0; } if (health === 200) break; await new Promise(r => setTimeout(r, 25)); }
assert.equal(health, 200, 'service did not come up');
const ready = (await fetch(base + '/readyz')).status;           // recorded: may be 503 for a moment, sign-in must still work
const wrong = await fetch(base + '/v1/dev/sign-in', {method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({login:process.env.LOGIN,password:'wrong-password-123456'})});
const right = await fetch(base + '/v1/dev/sign-in', {method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({login:process.env.LOGIN,password})});
console.log('round', process.env.ROUND, 'up-after-ms', Date.now() - started, 'readyz', ready, 'wrong', wrong.status, 'right', right.status);
assert.equal(wrong.status, 401); assert.equal(right.status, 200);
JS
done < "$tmp/logins.txt"
curl -fsS http://127.0.0.1:8080/readyz >/dev/null
evjson | tee "$tmp/ev2.json" | jget chainOk | grep -qx true

step "lifecycle against real MongoDB: raced retries are idempotent, state moves are atomic, exceptions stay pending, evidence is written once"
sx staff node dev/packaged-lifecycle.ts | tee "$tmp/lifecycle.txt"
grep -q "packaged lifecycle checks passed" "$tmp/lifecycle.txt"
evjson | jget chainOk | grep -qx true
[ "$(mongo ci_staff --eval 'db.staff_roster_requests.countDocuments({})')" -ge 2 ]
mongo ci_staff --eval 'JSON.stringify(db.staff_evidence.getIndexes().map(i=>i.name))' | grep -q "action_1_correlation_1"

step "ClickHouse: outbox retry while the mart is down, delivery, duplicate handling and reconciliation"
. deploy/wave2/clickhouse-bootstrap.sh                                      # chq (no stdin), chsql (stdin), apply_mart_ddl (fail-fast)
[ "$(evjson | jget outboxPending)" -gt 0 ]                                  # nothing could be delivered yet: durable queue
docker run -d --name myp-ci-ch --network mypci_default -e CLICKHOUSE_USER=ci -e CLICKHOUSE_PASSWORD="$chpw" -e CLICKHOUSE_DEFAULT_ACCESS_MANAGEMENT=1 clickhouse/clickhouse-server:24.8-alpine >/dev/null
for _ in $(seq 1 60); do chq -q 'SELECT 1' >/dev/null 2>&1 && break; sleep 1; done
[ "$(chq -q 'EXISTS TABLE myprayer_audit_events')" = 0 ]                  # the server is up and the table is deliberately absent
sleep 12                                                                    # forwarder retries against a mart with no table yet
[ "$(evjson | jget outboxPending)" -gt 0 ]
sx staff node -e "import('./src/clickhouse.ts').then(m=>process.stdout.write(m.martDdl))" > "$tmp/ddl.sql"
apply_mart_ddl "$tmp/ddl.sql"                                              # fails fast if the DDL is empty or the table is not there afterwards
wait_pending_zero
events=$(evjson | jget events)
final=$(chq -q 'SELECT count() FROM myprayer_audit_events FINAL')
echo "events=$events mart(final)=$final"
[ "$final" = "$events" ]
sx staff node src/reconcile-mart.ts | tee "$tmp/rec1.json" | jget consistent | grep -qx true
echo "--- mart outage: stop ClickHouse, create events, confirm they queue, restart, confirm they drain"
docker stop myp-ci-ch >/dev/null
node --input-type=module <<'JS'
const base = 'http://127.0.0.1:8080', origin = 'https://localhost:9443';
for (let i = 0; i < 3; i++) await fetch(base + '/v1/dev/sign-in', {method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({login:'tester',password:process.env.CI_STAFF_PASSWORD})});
JS
sleep 12
[ "$(evjson | jget outboxPending)" -gt 0 ]
curl -fsS http://127.0.0.1:8080/readyz >/dev/null                          # the service itself stays ready while the mart is down
docker start myp-ci-ch >/dev/null
for _ in $(seq 1 60); do chq -q 'SELECT 1' >/dev/null 2>&1 && break; sleep 1; done
wait_pending_zero
sx staff node src/reconcile-mart.ts | jget consistent | grep -qx true
echo "--- duplicate delivery: mark everything pending again and forward a second time"
events=$(evjson | jget events)
sx staff node src/reconcile-mart.ts --replay
wait_pending_zero
raw=$(chq -q 'SELECT count() FROM myprayer_audit_events')
final=$(chq -q 'SELECT count() FROM myprayer_audit_events FINAL')
echo "events=$events raw-rows=$raw final-rows=$final"
[ "$final" = "$events" ]
[ "$raw" -ge "$events" ]
sx staff node src/reconcile-mart.ts | tee "$tmp/rec2.json" | jget consistent | grep -qx true
# Tampering is detected: change one mart row's hash and expect reconciliation to fail.
chq -q "ALTER TABLE myprayer_audit_events UPDATE hash = repeat('0', 64) WHERE seq = 1 SETTINGS mutations_sync = 2"
if sx staff node src/reconcile-mart.ts >/dev/null 2>&1; then echo 'reconciliation missed an altered mart row'; exit 1; fi
echo 'ClickHouse checks ok'

step "cutover rehearsal on disposable synthetic data (ci_cutover) and the real-account guard (ci_guard)"
seedtest() { sx -e MONGODB_DB="$1" -e SYNTHETIC_CREDENTIALS_FILE="/tmp/syn-$1.json" -e CLICKHOUSE_URL= staff node dev/seed.ts >/dev/null; }
seedtest ci_cutover
"${compose[@]}" exec -d -e MONGODB_DB=ci_cutover -e PORT=8099 -e CLICKHOUSE_URL= staff node src/main.ts
for _ in $(seq 1 30); do sx staff node -e "fetch('http://127.0.0.1:8099/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" && break; sleep 1; done
# A synthetic session exists before cutover.
sx -e MONGODB_DB=ci_cutover staff node --input-type=module -e "
import { readFileSync, writeFileSync } from 'node:fs';
const c = JSON.parse(readFileSync('/tmp/syn-ci_cutover.json','utf8')); const login = Object.keys(c)[0];
const r = await fetch('http://127.0.0.1:8099/v1/dev/sign-in',{method:'POST',headers:{origin:'https://localhost:9443','content-type':'application/json'},body:JSON.stringify({login,password:c[login]})});
if (r.status !== 200) { console.error('sign-in', r.status); process.exit(1); }
const cookie = r.headers.getSetCookie().map(h=>h.split(';')[0]).find(h=>h.startsWith('__Host-myp_session=') && h.split('=')[1]);
writeFileSync('/tmp/cut-cookie', cookie + '\n' + login);
const s = await fetch('http://127.0.0.1:8099/v1/session',{headers:{cookie}}); if (s.status !== 200) process.exit(1);
"
cut() { sx -e MONGODB_DB="$1" -e CLICKHOUSE_URL= staff node src/cutover.ts "${@:2}"; }
cut ci_cutover plan | tee "$tmp/plan.json" | jget inPlaceAllowed | grep -qx true
if cut ci_cutover verify >/dev/null 2>&1; then echo 'verify passed before cutover'; exit 1; fi
before=$(sx -e MONGODB_DB=ci_cutover staff node src/verify-evidence.ts | jget events)
[ "$before" -gt 0 ]
# A production-environment start against the seeded store is refused.
if sx -e MONGODB_DB=ci_cutover -e MYPRAYER_ENVIRONMENT=production -e NODE_ENV=production -e MYPRAYER_DEV_SHARED_LOGIN= -e PORT=8097 -e CLICKHOUSE_URL= staff node src/main.ts 2> "$tmp/prod.err"; then echo 'production start accepted synthetic data'; exit 1; fi
grep -q 'synthetic data present' "$tmp/prod.err"
# Wrong or missing approval changes nothing.
if cut ci_cutover execute --in-place --approval 'yes' >/dev/null 2>&1; then echo 'cutover ran without approval'; exit 1; fi
cut ci_cutover plan | jget syntheticAccounts | grep -vx 0 >/dev/null
printf 'MYPRAYER_ENVIRONMENT=production\nNODE_ENV=production\n' | sx staff sh -c 'cat > /tmp/prod.env'
cut ci_cutover execute --in-place --approval 'I approve synthetic cutover of ci_cutover' --env-file /tmp/prod.env --credentials-file /tmp/syn-ci_cutover.json | tee "$tmp/exec.json" | jget clean | grep -qx true
sx staff sh -c 'test ! -e /tmp/syn-ci_cutover.json'
cut ci_cutover verify | jget clean | grep -qx true
cut ci_cutover verify | jget flagged | grep -qx '{}'
for c in staff_accounts staff_credentials staff_sessions ministry_temple_summary; do [ "$(mongo ci_cutover --eval "db.$c.countDocuments({})")" = 0 ]; done
[ "$(mongo ci_cutover --eval 'db.staff_evidence.countDocuments({})')" = 1 ]                 # only the anchor event
[ "$(mongo ci_cutover --eval 'db.synthetic_archive_staff_evidence.countDocuments({})')" = "$before" ]
sx -e MONGODB_DB=ci_cutover staff node src/verify-evidence.ts | jget chainOk | grep -qx true
# The archived test evidence verifies as a chain of its own, and the new chain is anchored to it.
sx -e MONGODB_DB=ci_cutover staff node --input-type=module -e "
import { MongoClient } from 'mongodb'; import { verifyChain } from './src/evidence.ts';
const c = await new MongoClient(process.env.MONGODB_URI).connect(); const d = c.db('ci_cutover');
const rows = (await d.collection('synthetic_archive_staff_evidence').find({}).sort({seq:1}).toArray()).map(({_id,outbox,...e})=>e);
const live = (await d.collection('staff_evidence').find({}).toArray())[0];
const ok = verifyChain(rows).ok && live.action === 'cutover.synthetic_removed' && live.detail.archivedEvents === rows.length && live.detail.archivedHead === rows.at(-1).hash;
console.log(JSON.stringify({archived: rows.length, ok})); await c.close(); process.exit(ok ? 0 : 1);"
# Stale synthetic sessions are rejected, and the old credentials no longer work.
sx staff node --input-type=module -e "
import { readFileSync } from 'node:fs';
const [cookie, login] = readFileSync('/tmp/cut-cookie','utf8').split('\n');
const s = await fetch('http://127.0.0.1:8099/v1/session',{headers:{cookie}});
const a = await fetch('http://127.0.0.1:8099/v1/access/check',{method:'POST',headers:{cookie,origin:'https://localhost:9443','content-type':'application/json'},body:JSON.stringify({permission:'ticket.issue',institution:'syn-temple-a'})});
const d = await fetch('http://127.0.0.1:8099/v1/dev/sign-in',{method:'POST',headers:{origin:'https://localhost:9443','content-type':'application/json'},body:JSON.stringify({login,password:'x'.repeat(24)})});
console.log(JSON.stringify({session:s.status,check:a.status,devSignIn:d.status}));
process.exit([401,403].includes(s.status) && [401,403].includes(a.status) && [401,403,404].includes(d.status) ? 0 : 1);"
echo '--- real-account guard: real records and audit evidence are left untouched'
seedtest ci_guard
sx -e MONGODB_DB=ci_guard staff node --input-type=module -e "
import { MongoClient } from 'mongodb'; import { mongoEvidence } from './src/evidence-mongo.ts';
const c = await new MongoClient(process.env.MONGODB_URI).connect(); const d = c.db('ci_guard');
await d.collection('staff_accounts').insertOne({id:'real-p-1',personId:'real-p-1',enabled:true,assignments:[]});
const log = await mongoEvidence(d);
await log.append({actor:'real-p-1',action:'record.example',outcome:'allowed',policyVersion:'p',at:new Date()});
await c.close();"
g_before=$(sx -e MONGODB_DB=ci_guard staff node src/verify-evidence.ts)
a_before=$(mongo ci_guard --eval 'db.staff_accounts.countDocuments({})')
if cut ci_guard execute --in-place --approval 'I approve synthetic cutover of ci_guard' 2> "$tmp/guard.err" >/dev/null; then echo 'cutover ran with a real account present'; exit 1; fi
grep -q non_synthetic_accounts_present "$tmp/guard.err"
[ "$(mongo ci_guard --eval 'db.staff_accounts.countDocuments({id:"real-p-1"})')" = 1 ]
[ "$(mongo ci_guard --eval 'db.staff_accounts.countDocuments({})')" = "$a_before" ]
[ "$(sx -e MONGODB_DB=ci_guard staff node src/verify-evidence.ts)" = "$g_before" ]
[ "$(mongo ci_guard --eval 'db.getCollectionNames().filter(n=>n.startsWith("synthetic_archive_")).length')" = 0 ]
echo 'cutover rehearsal ok'

// Harness checks for the packaged-run ClickHouse bootstrap, run without Docker using a stand-in `docker`.
// Regression: `docker exec` without -i drops stdin, so `chq --multiquery < ddl.sql` ran an empty script, exited 0 and left no table.
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { martDdl } from '../src/clickhouse.ts';

const root = new URL('../../', import.meta.url).pathname;
const present = existsSync(root + 'deploy/wave2/clickhouse-bootstrap.sh');   // absent inside the production image, where only server/ is copied
const only = { skip: !present };
// A stand-in docker with docker exec's real stdin rule: stdin reaches the client only when -i is given. The "server" creates the table only from SQL it received.
const shim = `#!/usr/bin/env bash
state="$SHIM_DIR"; [ "$1" = exec ] || exit 0; shift
forward=; [ "$1" = -i ] && { forward=1; shift; }
shift                                    # container name
sql=; [ -n "$forward" ] && sql=$(cat)
args="$*"
case "$args" in
  *"--multiquery"*) if [ -n "$sql" ]; then echo "$sql" > "$state/received"; case "$sql" in *"CREATE TABLE IF NOT EXISTS myprayer_audit_events"*) [ -n "$SHIM_NO_TABLE" ] || touch "$state/table";; esac; fi ;;
  *"EXISTS TABLE"*) [ -f "$state/table" ] && echo 1 || echo 0 ;;
  *"system.columns"*) [ -f "$state/table" ] && echo 3 || echo 0 ;;
  *"SELECT 1"*) echo 1 ;;
esac
exit 0
`;
function run(ddl: string, snippet: string, extraEnv: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'harness-'));
  writeFileSync(join(dir, 'docker'), shim); chmodSync(join(dir, 'docker'), 0o755);
  writeFileSync(join(dir, 'ddl.sql'), ddl);
  const script = `set -euo pipefail; chpw=x; . ${root}deploy/wave2/clickhouse-bootstrap.sh; ${snippet.replaceAll('$DIR', dir)}`;
  const result = spawnSync('bash', ['-c', script], { env: { ...process.env, PATH: dir + ':' + process.env.PATH, SHIM_DIR: dir, MART_READY_SLEEP: '0', MART_READY_TRIES: '2', ...extraEnv }, encoding: 'utf8' });
  return { ...result, table: existsSync(join(dir, 'table')), received: existsSync(join(dir, 'received')) ? readFileSync(join(dir, 'received'), 'utf8') : '' };
}

test('the generated mart DDL reaches ClickHouse on stdin and the table exists afterwards', only, () => {
  const r = run(martDdl, 'apply_mart_ddl $DIR/ddl.sql');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.table); assert.match(r.received, /CREATE TABLE IF NOT EXISTS myprayer_audit_events/);
});

test('the old pattern (stdin through a helper without -i) is caught: no SQL arrives and the check fails instead of passing silently', only, () => {
  const broken = run(martDdl, 'chq --multiquery < $DIR/ddl.sql; [ "$(chq -q \'EXISTS TABLE myprayer_audit_events\')" = 1 ]');
  assert.equal(broken.received, ''); assert.equal(broken.table, false); assert.notEqual(broken.status, 0);
});

test('fail fast: empty or wrong DDL, a rejected table, or an unready server stop the run with a reason', only, () => {
  const empty = run('', 'apply_mart_ddl $DIR/ddl.sql');
  assert.notEqual(empty.status, 0); assert.match(empty.stderr, /generated DDL is empty/);
  const wrong = run('SELECT 1;', 'apply_mart_ddl $DIR/ddl.sql');
  assert.notEqual(wrong.status, 0); assert.match(wrong.stderr, /does not create myprayer_audit_events/);
  const missing = run(martDdl, 'apply_mart_ddl $DIR/ddl.sql', { SHIM_NO_TABLE: '1' });
  assert.notEqual(missing.status, 0); assert.match(missing.stderr, /does not exist after the DDL ran/);
});

test('the harness keeps the intended outage coverage: events queue with no table, then the table is created and checked before the first drain', only, () => {
  const script = readFileSync(new URL('../../deploy/wave2/extended-checks.sh', import.meta.url), 'utf8');
  const at = (text: string) => { const i = script.indexOf(text); assert.ok(i > 0, text); return i; };
  assert.ok(at("EXISTS TABLE myprayer_audit_events')\" = 0") < at('sleep 12'));                 // server up, table deliberately absent
  assert.ok(at('sleep 12') < at('apply_mart_ddl "$tmp/ddl.sql"'));                              // the pending queue is observed before the table exists
  assert.ok(at('apply_mart_ddl "$tmp/ddl.sql"') < at('wait_pending_zero\nevents='));            // and the table is proven before the first drain wait
  assert.doesNotMatch(script, /chq --multiquery/);                                              // never feed stdin through the no-stdin helper
});

// Post-start check for the local Docker demo stack: the service answers, every seeded demo login signs in, and audit events reach the
// real local ClickHouse (deduplicated read equals the MongoDB evidence log). Runs inside the app container; synthetic data only.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { readMart } from '../src/clickhouse.ts';
import { reconcileMart } from '../src/evidence.ts';
import type { EvidenceEvent } from '../src/evidence.ts';
import { demoLogin, demoPersonas } from './demo.ts';
import { stackRefusals } from './local-stack-guard.ts';
import { existsSync } from 'node:fs';

const env = process.env;
const refusals = stackRefusals(env, existsSync('/.dockerenv'));
if (refusals.length) throw new Error('smoke refused: ' + refusals.join('; '));
const port = Number(env.PORT ?? 8090);
const base = 'http://127.0.0.1:' + port, origin = env.PORTAL_ORIGIN ?? 'http://localhost:' + port;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const out: Record<string, unknown> = {};
try {
  let healthy = false;
  for (let i = 0; i < 60 && !healthy; i++) { healthy = await fetch(base + '/healthz').then(r => r.ok, () => false); if (!healthy) await wait(1000); }
  assert.ok(healthy, 'service did not become healthy on ' + base);
  out.healthz = 'ok';
  const logins = [demoLogin, ...demoPersonas(env).extraLogins];
  const signedIn: string[] = [];
  for (const login of logins) {
    const r = await fetch(base + '/v1/dev/sign-in', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ login, password: env.DEMO_PASSWORD }) });
    assert.equal(r.status, 200, 'sign-in failed for ' + login + ': ' + r.status);
    const cookie = r.headers.getSetCookie().find(h => h.startsWith('__Host-myp_session='))!.split(';')[0];
    const profile = await (await fetch(base + '/v1/session', { headers: { cookie } })).json() as { assignments?: unknown[] };
    assert.ok((profile.assignments?.length ?? 0) > 0, login + ' has no assignments');
    signedIn.push(login);
  }
  out.signIn = { ok: true, logins: signedIn.length };
  const client = new MongoClient(env.MONGODB_URI!, { serverSelectionTimeoutMS: 15000 });
  await client.connect();
  try {
    out.mongoVersion = (await client.db('admin').command({ buildInfo: 1 })).version;
    const evidence = client.db(env.MONGODB_DB!).collection('staff_evidence');
    // Every MongoDB evidence event must be in ClickHouse (FINAL) with the same hash, and nothing may be pending.
    let events = 0, pending = -1, rows = 0, report: ReturnType<typeof reconcileMart> | undefined;
    for (let i = 0; i < 60; i++) {
      const all = await evidence.find({}, { projection: { _id: 0, id: 1, seq: 1, hash: 1 } }).toArray() as unknown as EvidenceEvent[];
      events = all.length;
      pending = await evidence.countDocuments({ 'outbox.status': 'pending' });
      const mart = await readMart(env.CLICKHOUSE_URL!, env.CLICKHOUSE_USER!, env.CLICKHOUSE_PASSWORD ?? '', true);
      rows = mart.length;
      report = reconcileMart(all, mart);
      if (pending === 0 && events > 0 && report.consistent) break;
      await wait(1000);
    }
    assert.ok(events > 0, 'no evidence events were written');
    assert.equal(pending, 0, 'outbox still has pending events');
    assert.ok(report!.consistent, 'ClickHouse is missing or has altered events: missing ' + report!.missing.length + ', altered ' + report!.altered.length);
    out.clickhouse = { ok: true, events, delivered: events - report!.missing.length, martRows: rows };
  } finally { await client.close(); }
  out.ok = true;
} catch (error) {
  out.ok = false; out.error = String(error instanceof Error ? error.message : error).slice(0, 600); process.exitCode = 1;
} finally {
  console.log(JSON.stringify({ event: 'local_stack_smoke', ...out }));
}

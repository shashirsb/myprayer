// Multi-process check of the scheduled outbox forwarder on a real MongoDB replica set (synthetic data, local services only).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/forwarder-check.ts
// Three forwarder processes run on one outbox at the same time while events keep arriving; the reporting mart has an outage window;
// one forwarder is killed (SIGKILL) mid-run. The mart is a MongoDB-backed test sink with the ClickHouse contract (one row per event_id;
// every arrival also logged with the writing process and the time window of the write).
// Verified: every event delivered exactly once in the mart view; no two processes ever wrote at overlapping times (lease exclusivity);
// the outage was recorded and backed off; the killed process's lease was taken over; pending count and oldest age are visible and
// return to zero; outbox and chain intact. Exits 1 on any failure.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import type { Db } from 'mongodb';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { reconcileMart, verifyChain } from '../src/evidence.ts';
import type { MartRow } from '../src/evidence.ts';
import { makeForwarder } from '../src/outbox-forwarder.ts';
import { mongoForwarderState } from '../src/outbox-forwarder-mongo.ts';

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI required (a local replica set)');
const settings = { batch: 20, leaseMs: 1500, baseBackoffMs: 200, maxBackoffMs: 1000 };
const testMart = (db: Db, owner: string) => ({
  async write(rows: MartRow[]) {
    if ((await db.collection('test_mart_control').findOne({ _id: 'mart' as never }))?.down) throw new Error('mart unreachable (synthetic outage)');
    const start = Date.now();
    await new Promise(res => setTimeout(res, 15));   // a write takes time, so overlapping writers would show
    await db.collection('test_mart_rows').bulkWrite(rows.map(r => ({ updateOne: { filter: { _id: String(r.event_id) as never }, update: { $set: { row: r } }, upsert: true } })));
    await db.collection('test_mart_arrivals').insertMany(rows.map(r => ({ eventId: String(r.event_id), owner, start, end: Date.now() })));
  },
});

if (process.env.FWD_CHILD) {
  // A forwarder process: runs on a schedule until told to stop (or killed).
  const client = new MongoClient(uri); await client.connect();
  const db = client.db(process.env.FWD_DB!);
  const owner = process.env.FWD_CHILD;
  const f = makeForwarder({ source: await mongoEvidence(db), sink: testMart(db, owner), store: await mongoForwarderState(db), owner, settings,
    log: l => { if (l.event !== 'outbox_forward' || l.outcome !== 'skipped') console.log(JSON.stringify(l)); } });
  f.start(25);
  for (;;) {
    await new Promise(res => setTimeout(res, 100));
    if ((await db.collection('test_mart_control').findOne({ _id: 'stop' as never }))) break;
  }
  await f.stop(); await client.close();
  process.exit(0);
}

const client = new MongoClient(uri); await client.connect();
const dbName = 'myprayer_forwarder_check_' + Date.now();
const db = client.db(dbName);
const results: { check: string; ok: boolean; detail?: unknown }[] = [];
try {
  const evidence = await mongoEvidence(db);
  const store = await mongoForwarderState(db);
  const monitor = makeForwarder({ source: evidence, sink: testMart(db, 'monitor'), store, owner: 'monitor', settings });
  const self = fileURLToPath(import.meta.url);
  const children = new Map<string, ReturnType<typeof spawn>>();
  const startChild = (name: string) => {
    const c = spawn(process.execPath, [self], { env: { ...process.env, FWD_CHILD: name, FWD_DB: dbName }, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = ''; c.stdout!.on('data', d => { out += d; });
    children.set(name, Object.assign(c, { output: () => out }));
  };
  for (const n of ['fwd-p1', 'fwd-p2', 'fwd-p3']) startChild(n);
  const append = (n: number, tag: string) => Promise.all(Array.from({ length: n }, (_, i) => evidence.append({ institution: i % 2 ? 'syn-temple-b' : 'syn-temple-a', actor: 'syn',
    action: 'synthetic.forwarder', outcome: i % 5 ? 'allowed' : 'denied', reason: i % 5 ? undefined : 'synthetic_refusal', record: tag + '-' + i, policyVersion: 'syn', at: new Date() })));
  const samples: { t: number; pending: number; oldestPendingSeconds: number; health: string; failures: number }[] = [];
  const sample = async () => { const st = await monitor.status(); samples.push({ t: Date.now(), pending: st.pending, oldestPendingSeconds: st.oldestPendingSeconds, health: st.health, failures: st.consecutiveFailures }); };
  // Phase 1: events arrive while three forwarders compete.
  for (let i = 0; i < 6; i++) { await append(25, 'p1-' + i); await sample(); await new Promise(res => setTimeout(res, 150)); }
  // Phase 2: the mart goes down for 2.5 s while events keep arriving; failures must be recorded and pending must grow.
  await db.collection('test_mart_control').insertOne({ _id: 'mart' as never, down: true });
  for (let i = 0; i < 5; i++) { await append(20, 'p2-' + i); await new Promise(res => setTimeout(res, 500)); await sample(); }
  const duringOutage = await monitor.status();
  await db.collection('test_mart_control').updateOne({ _id: 'mart' as never }, { $set: { down: false } });
  // Phase 3: one forwarder is killed without warning (possibly holding the lease); the others must take over.
  // Kill whichever process holds the lease, while it holds it (mid-run, with work queued).
  let killed: { owner: string; until: number; at: number } | null = null;
  for (let tries = 0; tries < 20 && !killed; tries++) {
    await append(60, 'pk-' + tries);
    for (let i = 0; i < 200; i++) {
      const st = await store.read('audit-outbox');
      if (st?.owner && children.has(st.owner) && st.leaseUntil && Date.parse(st.leaseUntil) > Date.now()) {
        children.get(st.owner)!.kill('SIGKILL');
        killed = { owner: st.owner, until: Date.parse(st.leaseUntil), at: Date.now() };
        break;
      }
      await new Promise(res => setTimeout(res, 5));
    }
  }
  assert.ok(killed, 'caught a process holding the lease');
  const leaseAtKill = killed.owner;
  for (let i = 0; i < 4; i++) { await append(15, 'p3-' + i); await new Promise(res => setTimeout(res, 300)); await sample(); }
  // Drain: wait until nothing is pending (bounded).
  for (let i = 0; i < 80 && (await monitor.status()).pending > 0; i++) await new Promise(res => setTimeout(res, 100));
  await db.collection('test_mart_control').insertOne({ _id: 'stop' as never });
  await Promise.all([...children.entries()].filter(([n]) => n !== killed!.owner).map(([, c]) => c.exitCode !== null ? null : new Promise(res => c.on('exit', res))));
  const final = await monitor.status();

  const events = await evidence.all();
  const rows = (await db.collection('test_mart_rows').find({}).toArray()).map(d => d.row as MartRow);
  const arrivals = await db.collection('test_mart_arrivals').find({}).sort({ start: 1 }).toArray();
  const check = (name: string, fn: () => unknown) => { try { results.push({ check: name, ok: true, detail: fn() }); } catch (e) { results.push({ check: name, ok: false, detail: String((e as Error).message).slice(0, 400) }); } };
  check('every event delivered exactly once in the mart view; nothing pending; chain intact', () => {
    const r = reconcileMart(events, rows);
    assert.deepEqual([r.missing.length, r.altered.length, rows.length, final.pending], [0, 0, events.length, 0]);
    assert.ok(verifyChain(events).ok);
    return { events: events.length, martRows: rows.length, arrivals: arrivals.length, reSent: arrivals.length - rows.length };
  });
  check('lease exclusivity: no two forwarder processes ever wrote at overlapping times', () => {
    const writes = [...new Map(arrivals.map(a => [a.owner + ':' + a.start, a])).values()];
    const overlaps = writes.flatMap((a, i) => writes.slice(i + 1).filter(b => b.owner !== a.owner && b.start < a.end && a.start < b.end).map(b => [a.owner, b.owner]));
    assert.deepEqual(overlaps, []);
    return { writes: writes.length, byOwner: Object.fromEntries(['fwd-p1', 'fwd-p2', 'fwd-p3'].map(o => [o, writes.filter(w => w.owner === o).length])), reSentRows: arrivals.length - rows.length };
  });
  check('outage: failures recorded with backoff, pending grew, health recovered to ok', () => {
    assert.ok(duringOutage.consecutiveFailures >= 1 && duringOutage.lastError?.includes('unreachable'), JSON.stringify(duringOutage));
    assert.ok(duringOutage.pending > 0);
    assert.ok(samples.some(x => x.failures >= 1));
    assert.deepEqual([final.health, final.consecutiveFailures, final.lastError], ['ok', 0, null]);
    return { pendingDuringOutage: duringOutage.pending, failuresDuringOutage: duringOutage.consecutiveFailures, nextAttemptAt: duringOutage.nextAttemptAt };
  });
  check('restart: a process killed while holding the lease is taken over only after the lease expires; delivery continues', () => {
    const k = killed!;
    const afterKill = arrivals.filter(a => a.start >= k.at);
    const othersAfter = afterKill.filter(a => a.owner !== k.owner);
    assert.ok(othersAfter.length > 0, 'another process delivered after the kill');
    assert.ok(othersAfter.every(a => a.start >= k.until), 'no other process wrote before the dead holder\'s lease expired');
    assert.ok(afterKill.every(a => a.owner !== k.owner || a.start < k.at + 50), 'the killed process wrote nothing afterwards');
    return { killedHolder: leaseAtKill, leaseExpiredAfterMs: k.until - k.at, firstTakeoverWriteAfterExpiryMs: Math.min(...othersAfter.map(a => a.start)) - k.until, writesAfterKill: othersAfter.length };
  });
  check('monitoring: pending count and oldest pending age were visible throughout and returned to zero', () => {
    assert.ok(samples.some(x => x.pending > 0 && x.oldestPendingSeconds >= 1));
    assert.deepEqual([final.pending, final.oldestPendingSeconds], [0, 0]);
    return { samples: samples.map(x => [x.pending, x.oldestPendingSeconds, x.health]), finalLease: final.lease };
  });
} finally {
  await db.dropDatabase().catch(() => undefined);
  await client.close();
}
console.log(JSON.stringify({ mongo: uri.replace(/\/\/[^@]*@/, '//'), results }, null, 1));
process.exit(results.every(r => r.ok) ? 0 : 1);

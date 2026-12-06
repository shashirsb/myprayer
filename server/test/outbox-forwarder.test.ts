// Scheduled audit outbox forwarder and monitoring (docs/modules/outbox-forwarder.md): delivery, mart outages with backoff, restart and
// takeover, overlapping runs in one process and across forwarders, lease loss, pending count and oldest pending age, health and alerts.
// Synthetic evidence and the existing in-memory test mart (same idempotent-by-event_id contract as ClickHouse).
import assert from 'node:assert/strict';
import test from 'node:test';
import { memoryEvidence, memoryMart, reconcileMart } from '../src/evidence.ts';
import type { MartRow } from '../src/evidence.ts';
import { forwarderDefaults, makeForwarder, memoryForwarderState } from '../src/outbox-forwarder.ts';
import { harness } from './demo-harness.ts';

const T0 = Date.parse('2026-12-05T04:00:00Z');
function rig(events = 0) {
  let now = T0;
  const clock = () => new Date(now);
  const evidence = memoryEvidence();
  const mart = memoryMart();
  const store = memoryForwarderState();
  const lines: Record<string, unknown>[] = [];
  let down = false, writes = 0, gate: Promise<void> | null = null;
  // The existing test mart, behind a switch for outages and an optional gate that holds a write in flight.
  const sink = { async write(rows: MartRow[]) { writes++; if (gate) await gate; if (down) throw new Error('mart unreachable (synthetic outage)'); return mart.write(rows); } };
  const append = async (n: number, institution = 'syn-temple-a') => {
    for (let i = 0; i < n; i++) await evidence.append({ institution, actor: 'syn', action: 'synthetic.outbox', outcome: 'allowed', record: 'r' + i, policyVersion: 'syn', at: clock() });
  };
  const forwarder = (owner: string, settings: Partial<typeof forwarderDefaults> = {}) =>
    makeForwarder({ source: evidence, sink, store, owner, clock, log: l => lines.push(l), random: () => 0.5, settings: { batch: 10, ...settings } });
  const r = {
    evidence, mart, store, lines, sink, clock, append, forwarder,
    advance: (ms: number) => { now += ms; }, setDown: (v: boolean) => { down = v; }, writes: () => writes,
    hold: () => { let release!: () => void; gate = new Promise(res => { release = () => { gate = null; res(); }; }); return release; },
    exact: async () => { const all = await evidence.all(); const c = reconcileMart(all, [...mart.rows.values()]); return c.missing.length === 0 && c.altered.length === 0 && mart.rows.size === all.length; },
  };
  return events ? r.append(events).then(() => r) : Promise.resolve(r);
}

test('delivery: pending rows are forwarded in order in batches; an empty outbox is idle; status shows pending 0 and health ok', async () => {
  const r = await rig(25);
  const f = r.forwarder('fwd-a');
  assert.equal((await f.status()).pending, 25);
  const run = await f.runOnce();
  assert.deepEqual([run.outcome, run.sent], ['delivered', 25]);
  assert.ok(await r.exact());
  assert.deepEqual(r.mart.arrivals.map(x => Number(x.seq)), Array.from({ length: 25 }, (_, i) => i + 1), 'in sequence order');
  assert.deepEqual((await f.runOnce()).outcome, 'idle');
  const st = await f.status();
  assert.deepEqual([st.pending, st.oldestPendingSeconds, st.health, st.consecutiveFailures, st.totalSent, st.lease], [0, 0, 'ok', 0, 25, null]);
  assert.ok(r.lines.some(l => l.event === 'outbox_forward' && l.sent === 25 && l.pending === 0));
});

test('outage: a failed run leaves rows pending and backs off exponentially (capped); health turns failing with one alert; recovery delivers each event once', async () => {
  const r = await rig(12);
  const f = r.forwarder('fwd-a');
  r.setDown(true);
  const expected = [5, 10, 20, 40, 80, 160, 300, 300].map(s => s * 1000);   // base 5 s doubling, capped at 5 min (jitter factor 1.0 here)
  for (const [i, wait] of expected.entries()) {
    const run = await f.runOnce();
    assert.equal(run.outcome, 'failed', 'run ' + i);
    assert.match(run.error!, /mart unreachable/);
    assert.equal(Date.parse(run.nextAttemptAt!) - r.clock().getTime(), wait, 'backoff ' + i);
    // Before the next attempt time, runs are skipped without touching the mart.
    const writes = r.writes();
    assert.equal((await f.runOnce()).reason, 'backing_off');
    assert.equal(r.writes(), writes);
    r.advance(wait);
  }
  const st = await f.status();
  assert.deepEqual([st.health, st.consecutiveFailures, st.pending, r.mart.rows.size], ['failing', 8, 12, 0]);
  assert.equal(r.lines.filter(l => l.event === 'outbox_alert').length, 1, 'one alert, when health turned failing (alerts only on state changes)');
  // Recovery.
  r.setDown(false);
  const run = await f.runOnce();
  assert.deepEqual([run.outcome, run.sent], ['delivered', 12]);
  assert.ok(await r.exact());
  const after = await f.status();
  assert.deepEqual([after.health, after.consecutiveFailures, after.nextAttemptAt, after.lastError], ['ok', 0, null, null]);
  assert.equal(r.lines.filter(l => l.event === 'outbox_recovered').length, 1);
  // Jitter: with other random values the wait stays within ±25% of the nominal backoff.
  const j = await rig(1);
  j.setDown(true);
  const low = makeForwarder({ source: j.evidence, sink: j.sink, store: j.store, owner: 'x', clock: j.clock, random: () => 0 });
  assert.equal(Date.parse((await low.runOnce()).nextAttemptAt!) - j.clock().getTime(), 3750);
});

test('outage mid-run: rows delivered before the outage stay delivered; the rest stay pending and arrive later; nothing is lost or duplicated in the mart view', async () => {
  const r = await rig(30);
  const f = r.forwarder('fwd-a');
  let n = 0;
  const flaky = { async write(rows: MartRow[]) { if (++n >= 2) throw new Error('mart reset (synthetic)'); return r.mart.write(rows); } };
  const g = makeForwarder({ source: r.evidence, sink: flaky, store: r.store, owner: 'fwd-a', clock: r.clock, random: () => 0.5, settings: { batch: 10 } });
  const run = await g.runOnce();
  assert.deepEqual([run.outcome, run.sent], ['failed', 10]);
  assert.equal((await g.status()).pending, 20);
  r.advance(5000);
  assert.equal((await f.runOnce()).sent, 20);
  assert.ok(await r.exact());
});

test('restart: a forwarder that died holding the lease is taken over after expiry; rows it wrote but never marked sent are re-sent and collapsed by event_id; backoff survives a restart', async () => {
  const r = await rig(20);
  // Process A takes the lease, writes the first batch to the mart, and dies before marking it sent or releasing the lease.
  assert.ok(await r.store.acquire('audit-outbox', 'fwd-dead', r.clock().toISOString(), new Date(T0 + forwarderDefaults.leaseMs).toISOString()));
  await r.mart.write((await r.evidence.pending(10)).map(i => i.row));
  // Process B starts: the lease is still held, so it skips; after expiry it takes over and delivers everything.
  const b = r.forwarder('fwd-restarted');
  assert.equal((await b.runOnce()).reason, 'lease_held');
  assert.deepEqual((await b.status()).lease, { owner: 'fwd-dead', until: new Date(T0 + forwarderDefaults.leaseMs).toISOString() });
  r.advance(forwarderDefaults.leaseMs);
  const run = await b.runOnce();
  assert.deepEqual([run.outcome, run.sent], ['delivered', 20]);
  assert.ok(await r.exact(), 'one row per event in the mart view');
  assert.equal(r.mart.arrivals.length, 30, 'the dead process\'s 10 rows arrived twice and were collapsed');
  // Backoff is stored, not in memory: a failure recorded by one forwarder holds back a freshly started one.
  await r.append(3);
  r.setDown(true);
  const failed = await b.runOnce();
  const c = r.forwarder('fwd-after-crash');
  assert.deepEqual([(await c.runOnce()).reason, (await c.status()).nextAttemptAt], ['backing_off', failed.nextAttemptAt]);
  r.setDown(false);
  r.advance(5000);
  assert.equal((await c.runOnce()).sent, 3);
  assert.equal((await c.status()).consecutiveFailures, 0);
});

test('overlapping runs: concurrent calls in one process join the run in flight; a second forwarder is kept out by the lease; no duplicate writes', async () => {
  const r = await rig(15);
  const a = r.forwarder('fwd-a'), b = r.forwarder('fwd-b');
  const release = r.hold();
  const runs = [a.runOnce(), a.runOnce(), a.runOnce(), b.runOnce(), b.runOnce()];
  await new Promise(res => setTimeout(res, 20));
  release();
  const results = await Promise.all(runs);
  assert.deepEqual(results.slice(0, 3).map(x => [x.outcome, !!x.joined]), [['delivered', false], ['delivered', true], ['delivered', true]]);
  assert.deepEqual(results.slice(3).map(x => x.reason), ['lease_held', 'lease_held']);
  assert.equal(r.mart.arrivals.length, 15, 'every row written exactly once');
  assert.ok(await r.exact());
  // After the run the lease is free: the other forwarder can run (idle).
  assert.equal((await b.runOnce()).outcome, 'idle');
});

test('lease loss: a run paused past its lease is overtaken; it stops, its outcome is not recorded, and the mart view stays exact', async () => {
  const r = await rig(40);
  const slow = r.forwarder('fwd-slow', { batch: 10, leaseMs: 1000 });
  const fast = r.forwarder('fwd-fast', { batch: 10, leaseMs: 1000 });
  const release = r.hold();
  const paused = slow.runOnce();
  await new Promise(res => setTimeout(res, 10));
  r.advance(1001);                                    // the slow run's lease expires while its first write hangs
  const takeover = fast.runOnce();                    // takes the lease; its write waits on the same gate
  await new Promise(res => setTimeout(res, 10));
  release();
  const [s, f] = await Promise.all([paused, takeover]);
  assert.deepEqual([s.outcome, s.reason], ['skipped', 'lease_lost']);
  assert.equal(f.outcome, 'delivered');
  assert.equal((await fast.runOnce()).outcome, 'idle', 'everything was delivered by the run holding the lease');
  assert.ok(await r.exact());
  const st = r.store.states.get('audit-outbox')!;
  assert.equal(st.owner, undefined, 'lease released by the current owner');
});

test('monitoring: pending count and oldest pending age; lagging at 5 min, stalled at 15 min, failing after 3 failures; not_configured without a mart', async () => {
  const r = await rig();
  const f = r.forwarder('fwd-a');
  await r.append(4);
  r.advance(60_000);
  await r.append(2);
  let st = await f.status();
  assert.deepEqual([st.pending, st.oldestPendingSeq, st.oldestPendingSeconds, st.health], [6, 1, 60, 'ok']);
  r.advance(240_000);
  assert.deepEqual([(await f.status()).oldestPendingSeconds, (await f.status()).health], [300, 'lagging']);
  r.advance(600_000);
  assert.equal((await f.status()).health, 'stalled');
  // Delivering the oldest rows moves the age to the next pending event.
  const partial = r.forwarder('fwd-b', { batch: 4, maxBatchesPerRun: 1 });
  await partial.runOnce();
  st = await f.status();
  assert.deepEqual([st.pending, st.oldestPendingSeq, st.oldestPendingSeconds], [2, 5, 840]);
  const none = makeForwarder({ source: r.evidence, store: r.store, clock: r.clock });
  assert.equal((await none.status()).health, 'not_configured');
  assert.equal((await none.runOnce()).error, 'no_sink');
  // Status is aggregates only: no event content.
  assert.doesNotMatch(JSON.stringify(st), /syn-temple-a|synthetic\.outbox|"r\d"/);
});

test('schedule: start() runs repeatedly without overlap and keeps running through failures; stop() waits for the run in flight', async () => {
  let now = T0;
  const evidence = memoryEvidence();
  const mart = memoryMart();
  let down = true, active = 0, maxActive = 0, calls = 0;
  const sink = { async write(rows: MartRow[]) { calls++; active++; maxActive = Math.max(maxActive, active); await new Promise(res => setTimeout(res, 5)); active--; if (down) throw new Error('down'); return mart.write(rows); } };
  for (let i = 0; i < 5; i++) await evidence.append({ institution: 'syn-temple-a', actor: 'syn', action: 'synthetic.outbox', outcome: 'allowed', record: 'r', policyVersion: 'syn', at: new Date(now) });
  const f = makeForwarder({ source: evidence, sink, store: memoryForwarderState(), clock: () => new Date(now += 10_000), settings: { baseBackoffMs: 1 } });
  f.start(5);
  await new Promise(res => setTimeout(res, 80));
  down = false;
  await new Promise(res => setTimeout(res, 80));
  await f.stop();
  assert.ok(calls > 2, 'retried on schedule');
  assert.equal(maxActive, 1, 'no overlapping runs');
  assert.equal(mart.rows.size, 5);
});

test('status endpoint: aggregates for a direct loopback caller; refused behind a proxy header; refused to a non-loopback address', async () => {
  const h = await harness();
  // A real listener on loopback (the harness otherwise feeds requests without a socket).
  await new Promise<void>(res => h.server.listen(0, '127.0.0.1', () => res()));
  const base = 'http://127.0.0.1:' + (h.server.address() as { port: number }).port;
  try {
    const res = await fetch(base + '/internal/outbox-status');
    assert.equal(res.status, 200);
    const body = await res.json() as { name: string; pending: number; health: string; oldestPendingSeconds: number };
    assert.deepEqual([body.name, typeof body.pending, typeof body.oldestPendingSeconds], ['audit-outbox', 'number', 'number']);
    for (const header of [{ 'x-forwarded-for': '203.0.113.9' }, { forwarded: 'for=203.0.113.9' }, { 'x-real-ip': '203.0.113.9' }] as Record<string, string>[]) {
      assert.equal((await fetch(base + '/internal/outbox-status', { headers: header })).status, 404);
    }
    // Without a socket address (not a direct loopback connection) it is refused.
    assert.equal((await h.request('/internal/outbox-status')).status, 404);
  } finally { await new Promise(res => h.server.close(res)); }
});

// SH-04 (pre-GCP batch 3): bounded local load test on disposable synthetic data, at the service layer over a real MongoDB replica set (the
// same services and transactions the server runs; no HTTP, no network beyond loopback). Development only: it creates a `myprayer_load_*`
// database and drops it at the end. Hard bounds: LOAD_CONCURRENCY ≤ 64, LOAD_BOOKINGS ≤ 2000 per temple, LOAD_MAX_SECONDS ≤ 300.
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true' node dev/load-test.ts
// Workload, both temples at once: paid vehicle-service bookings from several counters asking for more than the day's capacity, with a share of
// client retries under the same request key; concurrent stores issues asking for more than a lot holds; concurrent reads of the day views.
// Checks: never over capacity or over the lot; every success has a unique number; every retry returns the original; the amenity journal
// balances and equals the fees of the bookings made; temple B's records are only temple B's; the evidence chain verifies. Prints latency
// percentiles and throughput per operation (evidence for sizing, not a production capacity claim) and exits non-zero if a check fails.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { trialBalance } from '../src/hospitality-accounts.ts';
import { mongoHospitality, mongoWorkforce } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
import { localRefundProvider } from '../src/refund-provider.ts';
import { localSmsProvider } from '../src/sanitation-simulators.ts';
import { fixtureTemples } from './registry.ts';
import { assignmentFor, temples } from './roster.ts';

if (process.env.MYPRAYER_ENVIRONMENT === 'production' || process.env.NODE_ENV === 'production') throw new Error('development only');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI required (a local replica set)');
const bounded = (name: string, fallback: number, max: number) => {
  const v = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(v) || v < 1 || v > max) throw new Error(`${name} must be an integer from 1 to ${max}`);
  return v;
};
const concurrency = bounded('LOAD_CONCURRENCY', 24, 64), perTemple = bounded('LOAD_BOOKINGS', 800, 2000), maxSeconds = bounded('LOAD_MAX_SECONDS', 180, 300);
// Three services per temple, each at the AM-10 pilot default ceiling of 200 a day (provisional), asked for more than their total.
const servicesPerTemple = 3, perService = 200, capacity = servicesPerTemple * perService, counters = 4, retryShare = 0.1, feeMinor = 10_100;
const issueAttempts = 300, issueQty = 10, lotQty = 2000;   // 300 x 10 asked of 2000: exactly 200 succeed

const client = new MongoClient(uri, { maxPoolSize: concurrency + 8 });
await client.connect();
const hello = await client.db('admin').command({ hello: 1 });
assert.ok(hello.setName, 'MONGODB_URI must point at a replica set');
const mongo = (await client.db('admin').command({ buildInfo: 1 })).version;
const db = client.db('myprayer_load_' + Date.now());
const deadline = Date.now() + maxSeconds * 1000;

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const at = (role: string, place: typeof A | typeof B, station: string): Assignment => { const a = assignmentFor(role, place); return { ...a, id: a.id + '@' + station, station }; };
const people: Record<string, { personId: string; assignment: Assignment }> = {
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator') },
  approver1: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
};
for (const [w, t] of [['A', A], ['B', B]] as const) {
  Object.assign(people, {
    ['officer' + w]: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', t) },
    ['approver' + w]: { personId: 'syn-appointed-administrator', assignment: assignmentFor('appointed-administrator', t) },
    ['supervisor' + w]: { personId: 'syn-amenity-supervisor', assignment: assignmentFor('module-supervisor', t) },
    ['kitchen' + w]: { personId: 'syn-kitchen-lead-' + w, assignment: assignmentFor('kitchen-lead', t) },
    ['keeper' + w]: { personId: 'syn-asset-custodian-' + w, assignment: assignmentFor('asset-custodian', t) },
  });
  for (let c = 1; c <= counters; c++) people[`counter${w}${c}`] = { personId: `syn-parking-attendant-${w}${c}`, assignment: at('cashier', t, 'syn-parking-01') };
}
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
const evidence = await mongoEvidence(db);
const registry = await mongoRegistry(db, evidence);
await db.collection('temple_registry').insertMany(fixtureTemples(new Date().toISOString()).map(t => ({ ...t })));
const store = await mongoHospitality(db, evidence);
const services = makeHospitalityServices(store, access as never, { refunds: localRefundProvider(), ritualDelivery: localSmsProvider(), registry, evidenceLog: evidence,
  workforce: mongoWorkforce(db), grievanceKey: Buffer.alloc(32, 7) });
const ops = services.amenityOps, core = services.accommodation.core;
const today = istDay(new Date());

// Bounded pool: runs tasks with at most `concurrency` in flight; stops starting new ones after the deadline.
const latencies = new Map<string, number[]>(), outcomes = new Map<string, Map<string, number>>();
async function timed<T>(name: string, run: () => Promise<T>): Promise<T | Error> {
  const started = performance.now();
  try { const r = await run(); return r; }
  catch (e) { return e as Error; }
  finally {
    (latencies.get(name) ?? latencies.set(name, []).get(name)!).push(performance.now() - started);
  }
}
const count = (name: string, outcome: string) => { const m = outcomes.get(name) ?? outcomes.set(name, new Map()).get(name)!; m.set(outcome, (m.get(outcome) ?? 0) + 1); };
async function pool<T>(tasks: (() => Promise<T>)[]) {
  const results: T[] = new Array(tasks.length);
  let next = 0, skipped = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < tasks.length) { const i = next++; if (Date.now() > deadline) { skipped++; continue; } results[i] = await tasks[i](); }
  }));
  return { results, skipped };
}
const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] * 10) / 10 : null; };
const checks: { check: string; ok: boolean; detail?: unknown; error?: string }[] = [];
const check = async (name: string, fn: () => Promise<unknown>) => { try { const detail = await fn(); checks.push({ check: name, ok: true, ...(detail !== undefined ? { detail } : {}) }); } catch (e) { checks.push({ check: name, ok: false, error: String((e as Error).message).slice(0, 900) }); } };

let wall = 0;
try {
  // ---- Setup (not timed): amenities and prasada active for both temples; a service with the day's capacity; a stores lot of 2000. ----
  const setup: Record<string, { services: string[]; lot: string }> = {};
  for (const [w, t] of [['A', A], ['B', B]] as const) {
    for (const module of ['amenities', 'prasada']) {
      const change = await core.proposeModule('operator', { temple: t.institution, module, state: 'active', reason: 'Synthetic module change' });
      await core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
    }
    const p = (await services.amenities.registerPoint('officer' + w, { requestKey: 'load-point-' + w + '-0001', name: 'Synthetic parking desk', location: 'East gate', station: 'syn-parking-01',
      opens: '00:00', closes: '23:59', reason: 'Synthetic registration', code: 'VS-' + w, kind: 'vehicle' })).point;
    await services.amenities.setStatus('supervisor' + w, { point: p.id, status: 'open', reason: 'Synthetic opening' });
    const svs: string[] = [];
    for (let s = 1; s <= servicesPerTemple; s++) {
      const sv = (await ops.services.proposeService('officer' + w, { point: p.id, requestKey: `load-svc-${w}-000${s}`, code: `VP-${w}${s}`, name: 'Vahana pooja ' + s, description: 'Blessing', vehicleClasses: 'car',
        durationMinutes: 20, dailyCapacity: perService, amount: String(feeMinor / 100), reason: 'Synthetic' })).service;
      await ops.services.decideService('approver' + w, { service: sv.id, decision: 'approve', note: 'Synthetic approval' });
      svs.push(sv.id);
    }
    const ingredient = (await services.kitchen.createIngredient('kitchen' + w, { code: 'GHEE', name: 'Ghee', unit: 'ml' })).id;
    const request = (await services.stores.createRequest('kitchen' + w, { requestKey: 'load-pr-' + w + '-000001', ingredient, quantity: lotQty, purpose: 'Load test request', requiredBy: today })).request;
    await services.stores.decideRequest('approver' + w, { request: request.id, decision: 'approve', reason: 'Synthetic approval' });
    const receipt = (await services.stores.receive('keeper' + w, { request: request.id, requestKey: 'load-grn-' + w + '-000001', supplier: 'Synthetic Dairy', supplierRef: 'INV-LOAD-' + w,
      supplierLot: 'GH-LOAD-' + w, receivedQty: lotQty, acceptedQty: lotQty, rejectedQty: 0 })).receipt;
    setup[w] = { services: svs, lot: receipt.storesLotId! };
  }

  // ---- Load: bookings (with retries), stores issues and day-view reads for both temples, interleaved. ----
  type Booked = { temple: string; key: string; id?: string; number?: string; error?: string; retry: boolean };
  const tasks: (() => Promise<Booked | null>)[] = [];
  for (const w of ['A', 'B']) {
    for (let i = 0; i < perTemple; i++) {
      const key = `load-book-${w}-${String(i).padStart(6, '0')}`;
      const body = { service: setup[w].services[i % servicesPerTemple], requestKey: key, day: today, vehicleClass: 'car', plate: `KA0${i % 10}L${w}${String(i).padStart(4, '0')}`, devoteeName: 'Load Devotee ' + i, payment: { mode: 'cash' } };
      const who = `counter${w}${(i % counters) + 1}`;
      const book = (retry: boolean) => async () => {
        const r = await timed('book', () => ops.services.book(who, body));
        if (r instanceof Error) { count('book', r.message); return { temple: w, key, error: r.message, retry }; }
        count('book', r.replayed ? 'replayed' : 'booked');
        return { temple: w, key, id: r.booking.id, number: r.booking.number, retry };
      };
      tasks.push(book(false));
      if (i % Math.round(1 / retryShare) === 0) tasks.push(book(true));
    }
    for (let i = 0; i < issueAttempts; i++) tasks.push(async () => {
      const r = await timed('issue', () => services.stores.issue('keeper' + w, { storesLot: setup[w].lot, quantity: issueQty, requestKey: `load-iss-${w}-${String(i).padStart(6, '0')}` }));
      count('issue', r instanceof Error ? r.message : 'issued');
      return null;
    });
    for (let i = 0; i < 60; i++) tasks.push(async () => {
      const r = await timed('read_stores_overview', () => services.stores.overview('keeper' + w));
      count('read_stores_overview', r instanceof Error ? r.message : 'ok');
      return null;
    });
  }
  // Deterministic interleave (no randomness: reproducible runs).
  const order = tasks.map((t, i) => ({ t, k: (i * 7919) % tasks.length })).sort((a, b) => a.k - b.k).map(x => x.t);
  const started = Date.now();
  const { results, skipped } = await pool(order);
  wall = (Date.now() - started) / 1000;
  const booked = results.filter((r): r is Booked => !!r);

  // ---- Checks. ----
  await check('all planned operations ran within the time bound', async () => { assert.equal(skipped, 0, `${skipped} operations skipped at the deadline`); return { operations: tasks.length, seconds: wall }; });
  for (const w of ['A', 'B']) {
    const t = w === 'A' ? A : B;
    await check(`temple ${w}: never over capacity; unique numbers; retries return the original`, async () => {
      const docs = await store.find('amenityServiceBookings', { institution: t.institution }, 100_000);
      assert.equal(docs.length, capacity, `bookings ${docs.length} vs capacity ${capacity}`);
      assert.equal(new Set(docs.map(d => d.number)).size, docs.length);
      const byKey = new Map<string, string>();
      for (const b of booked.filter(x => x.temple === w && x.id)) {
        const seen = byKey.get(b.key);
        if (seen) assert.equal(seen, b.id, 'a retry returned a different booking'); else byKey.set(b.key, b.id!);
      }
      assert.equal(byKey.size, capacity);
      const refusals = booked.filter(x => x.temple === w && x.error).map(x => x.error);
      assert.ok(refusals.every(e => e === 'service_full'), [...new Set(refusals)].join(','));
      return { booked: docs.length, refusedFull: refusals.length };
    });
    await check(`temple ${w}: stores issues never exceed the lot`, async () => {
      const lot = await store.get('storesLots', setup[w].lot);
      const issues = await store.find('storeIssues', { institution: t.institution }, 100_000);
      assert.equal(issues.length, lotQty / issueQty);
      assert.equal(lot!.onHand, 0);
      return { issues: issues.length };
    });
    await check(`temple ${w}: amenity journal balances and equals the fees taken`, async () => {
      const tb = trialBalance(await store.find('amenityJournal', { institution: t.institution }, 100_000));
      assert.equal(tb.balanced, true);
      assert.equal(tb.debitMinor, capacity * feeMinor);
      return { balanced: tb.balanced, debitMinor: tb.debitMinor };
    });
  }
  await check('temple isolation: every record carries its own temple; no cross-temple numbers', async () => {
    const a = await store.find('amenityServiceBookings', { institution: A.institution }, 100_000), b = await store.find('amenityServiceBookings', { institution: B.institution }, 100_000);
    assert.ok(a.every(x => setup.A.services.includes(x.serviceId)) && b.every(x => setup.B.services.includes(x.serviceId)));
    return { a: a.length, b: b.length };
  });
  await check('evidence chain verifies after the load', async () => {
    const events = await evidence.all();
    const chain = verifyChain(events);
    assert.equal(chain.ok, true);
    return { events: events.length };
  });
} finally {
  await db.dropDatabase().catch(() => {});
  await client.close();
}
const perOp = Object.fromEntries([...latencies].map(([name, xs]) => [name, { count: xs.length, p50ms: pct(xs, 0.5), p95ms: pct(xs, 0.95), p99ms: pct(xs, 0.99), maxms: pct(xs, 1),
  perSecond: wall ? Math.round(xs.length / wall) : null, outcomes: Object.fromEntries(outcomes.get(name) ?? []) }]));
console.log(JSON.stringify({ mongo, bounds: { concurrency, bookingsPerTemple: perTemple, servicesPerTemple, capacityPerTemple: capacity, issueAttempts, maxSeconds }, wallSeconds: wall, operations: perOp, checks }, null, 1));
if (checks.some(c => !c.ok) || !checks.length) process.exitCode = 1;

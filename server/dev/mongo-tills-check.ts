// M04-02 (pre-GCP batch 2): ticket-counter cash tills over MongoDB transactions and unique indexes (development only).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true' node dev/mongo-tills-check.ts
// Checks: racing float issues for one counter (one live till), racing issues to one cashier at two counters, racing float acceptances, a close
// over cash in the (stubbed) settlement ledger, racing receipts by two supervisors, an independent variance decision, the evidence chain, and
// temple isolation. A throwaway database is created and dropped.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { makeCounterTills } from '../src/counter-tills.ts';
import { verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { mongoHospitality } from '../src/hospitality-mongo.ts';
import { pilotDefaults } from '../src/policy.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import type { LedgerEntry } from '../src/settlement.ts';
import { istDay } from '../src/settlement.ts';
import { fixtureTemples } from './registry.ts';
import { assignmentFor, temples } from './roster.ts';

if (process.env.MYPRAYER_ENVIRONMENT === 'production' || process.env.NODE_ENV === 'production') throw new Error('development only');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI required (a local replica set)');
const results: { name: string; ok: boolean; ms: number; error?: string }[] = [];
const check = async (name: string, fn: () => Promise<void>) => {
  const started = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - started }); } catch (error) { results.push({ name, ok: false, ms: Date.now() - started, error: String((error as Error).stack ?? error).slice(0, 1200) }); }
};
const client = new MongoClient(uri, { maxPoolSize: 50 });
await client.connect();
const hello = await client.db('admin').command({ hello: 1 });
assert.ok(hello.setName, 'MONGODB_URI must point at a replica set');
const db = client.db('myprayer_tills_check_' + Date.now());
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, database: db.databaseName }));

const [A, B] = temples;
const at = (role: string, place: typeof A | typeof B, station?: string): Assignment => { const a = assignmentFor(role, place); return station ? { ...a, id: a.id + '@' + station, station } : a; };
const people: Record<string, { personId: string; assignment: Assignment }> = {
  sup1: { personId: 'syn-ticket-supervisor', assignment: assignmentFor('ticketing-supervisor', A) },
  sup2: { personId: 'syn-ticket-supervisor-2', assignment: assignmentFor('ticketing-supervisor', A) },
  supB: { personId: 'syn-ticket-supervisor', assignment: assignmentFor('ticketing-supervisor', B) },
  fin: { personId: 'syn-finance-approver', assignment: assignmentFor('finance-approver', A) },
};
for (let i = 1; i <= 8; i++) people['c' + i] = { personId: 'syn-cashier-' + i, assignment: at('cashier', A, 'syn-counter-0' + (i <= 4 ? 1 : 2)) };
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
const evidence = await mongoEvidence(db);
const registry = await mongoRegistry(db, evidence);
await db.collection('temple_registry').insertMany(fixtureTemples(new Date().toISOString()).map(t => ({ ...t })));
const store = await mongoHospitality(db, evidence);
const ledger: LedgerEntry[] = [];
const tills = makeCounterTills(store, access as never, { registry, policies: { resolve: async () => ({ parameters: pilotDefaults.counter_till.parameters, applied: { kind: 'counter_till', version: 0, label: 'pilot', source: 'pilot_default' } }) },
  ledger: async (institution, from, to) => ledger.filter(e => e.institution === institution && e.businessDay >= from && e.businessDay <= to) });
const reason = async (p: Promise<unknown>) => { try { await p; return 'ok'; } catch (e) { if (e instanceof AccessError) return e.message; throw e; } };
let k = 0;
const issue = (who: string, counter: string, cashier: string, float = '1000') => tills.issue(who, { requestKey: 'mongo-till-' + (++k), counter, cashier, float });

let tillId = '';
await check('eight racing float issues for one counter: exactly one live till', async () => {
  const out = await Promise.all([1, 2, 3, 4].map(i => reason(issue('sup1', 'syn-counter-01', 'syn-cashier-' + i))).concat([1, 2, 3, 4].map(i => reason(issue('sup2', 'syn-counter-01', 'syn-cashier-' + i)))));
  assert.equal(out.filter(x => x === 'ok').length, 1, out.join(','));
  assert.ok(out.every(x => x === 'ok' || x === 'till_already_live' || x === 'till_self_issue_refused'), out.join(','));
  const live = await db.collection('ticket_counter_tills').find({ counter: 'syn-counter-01', open: true }).toArray();
  assert.equal(live.length, 1);
  tillId = live[0].id;
});
await check('racing issues to one cashier at two counters: one live till per cashier', async () => {
  const out = await Promise.all([reason(issue('sup1', 'syn-counter-02', 'syn-cashier-5')), reason(issue('sup2', 'syn-counter-03', 'syn-cashier-5'))]);
  assert.deepEqual(out.sort(), ['ok', 'till_already_live']);
});
await check('racing float acceptances: the till opens once', async () => {
  const t = (await store.get('counterTills', tillId))!;
  const cashier = Object.entries(people).find(([, p]) => p.personId === t.cashier.personId)![0];
  const out = await Promise.all([1, 2, 3].map(() => reason(tills.accept(cashier, { till: tillId, count: '1000' }))));
  assert.equal(out.filter(x => x === 'ok').length, 1, out.join(','));
  assert.equal((await store.get('counterTills', tillId))!.status, 'open');
  // Cash for this till in the settlement ledger (as bookings would write it): two collections of Rs 60.
  for (let i = 0; i < 2; i++) ledger.push({ id: 'l' + i, institution: A.institution, kind: 'collection', amountMinor: 6000, currency: 'INR', orderId: 'o' + i, fulfilment: 'booked',
    counter: 'syn-counter-01', cashier: t.cashier.personId, shift: 'morning', service: 'darshan', businessDay: istDay(new Date()), at: new Date().toISOString(), source: 'check', tender: 'cash', till: tillId });
  const closed = await tills.close(cashier, { till: tillId, count: '1110' });
  assert.deepEqual([closed.till.close!.expectedMinor, closed.till.close!.varianceMinor], [112_000, -1_000]);
});
await check('racing receipts by two supervisors: received once; independent decision; temple B sees nothing', async () => {
  const out = await Promise.all([reason(tills.receive('sup1', { till: tillId, count: '1110' })), reason(tills.receive('sup2', { till: tillId, count: '1110' }))]);
  assert.equal(out.filter(x => x === 'ok').length, 1, out.join(','));
  const t = (await store.get('counterTills', tillId))!;
  assert.deepEqual([t.status, t.open, t.cashierLive], ['variance_review', undefined, undefined]);
  assert.equal((await tills.decide('fin', { till: tillId, reason: 'Short by ten rupees' })).till.status, 'variance_accepted');
  assert.equal(await reason(tills.accept('supB', { till: tillId, count: '1' })), 'till_not_found');
  assert.equal((await tills.day('supB', {})).tills.length, 0);
  // The counter is free for the next float.
  assert.equal(await reason(issue('sup1', 'syn-counter-01', 'syn-cashier-2')), 'ok');
});
await check('evidence chain verifies', async () => {
  const events = await evidence.all();
  assert.ok(events.some(e => e.action === 'ticketing.till.receive' && e.outcome === 'allowed'));
  assert.ok(events.some(e => e.action === 'ticketing.till.issue' && e.outcome === 'denied'));
  assert.equal(verifyChain(events).ok, true);
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

// Local MongoDB replica-set validation for temple property and lease revenue (module 9). Development only: synthetic data in a throwaway
// database that is dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-estate-check.ts
// With CLICKHOUSE_URL (localhost only), CLICKHOUSE_USER and CLICKHOUSE_PASSWORD set, the evidence outbox is also forwarded through the production
// sink into a scratch ClickHouse database and the estate events are reconciled with MongoDB (per temple, action and outcome).
// Covers what the in-memory store cannot show: real concurrent transactions (write conflicts retried by the driver) on receipts racing for
// one demand's outstanding amount, demands racing for one period (unique index), lease proposals racing for one property (partial unique
// index), a forced interleaving of a receipt paused before commit while another receipt is recorded, isolation, Ministry scope, the journal
// and the evidence chain.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { forwardOutbox, reconcileMart, verifyChain } from '../src/evidence.ts';
import { clickhouseSink, martDdl, readMart } from '../src/clickhouse.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { addMonths, monthOf } from '../src/estate.ts';
import { hospitalityCollections, mongoHospitality } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
import { fixtureTemples } from './registry.ts';
import { assignmentFor, temples } from './roster.ts';

if (process.env.MYPRAYER_ENVIRONMENT === 'production' || process.env.NODE_ENV === 'production') throw new Error('development only');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI required (a local replica set)');
const results: { name: string; ok: boolean; ms: number; error?: string }[] = [];
const check = async (name: string, fn: () => Promise<void>) => {
  const started = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - started }); } catch (error) { results.push({ name, ok: false, ms: Date.now() - started, error: String((error as Error).stack ?? error).slice(0, 900) }); }
};
const client = new MongoClient(uri, { maxPoolSize: 50 });
await client.connect();
const hello = await client.db('admin').command({ hello: 1 });
assert.ok(hello.setName, 'MONGODB_URI must point at a replica set');
const dbName = 'myprayer_estate_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  clerkA: { personId: 'syn-estate-clerk', assignment: assignmentFor('asset-custodian', A) },
  approverA: { personId: 'syn-administrator', assignment: assignmentFor('appointed-administrator', A) },
  // The same person as the clerk, holding an appointed-administrator assignment too: may never approve their own proposal.
  clerkAsApproverA: { personId: 'syn-estate-clerk', assignment: assignmentFor('appointed-administrator', A) },
  accountantA: { personId: 'syn-accountant', assignment: assignmentFor('accountant', A) },
  clerkB: { personId: 'syn-estate-clerk-b', assignment: assignmentFor('asset-custodian', B) },
  approverB: { personId: 'syn-administrator-b', assignment: assignmentFor('appointed-administrator', B) },
  accountantB: { personId: 'syn-accountant-b', assignment: assignmentFor('accountant', B) },
  dist1: { personId: 'syn-jurisdiction-reviewer', assignment: ministry('jurisdiction-reviewer', 'syn-dist-1') },
  dist2: { personId: 'syn-jurisdiction-reviewer-2', assignment: ministry('jurisdiction-reviewer', 'syn-dist-2') },
  // Pre-GCP batch 5: the estate module is activated per temple through the two-person Ministry path before any lease activity.
  operator: { personId: 'syn-registry-operator', assignment: assignmentFor('registry-operator', { institution: 'syn-state' }) },
  regApprover1: { personId: 'syn-registry-approver', assignment: { ...assignmentFor('registry-approver', { institution: 'syn-state', jurisdiction: 'syn-dist-1' }), id: 'registry-approver@syn-dist-1' } },
  regApprover2: { personId: 'syn-registry-approver', assignment: { ...assignmentFor('registry-approver', { institution: 'syn-state', jurisdiction: 'syn-dist-2' }), id: 'registry-approver@syn-dist-2' } },
};
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
let armed: { reached: () => void; release: Promise<void> } | null = null;
const pause = () => {
  let reached!: () => void, release!: () => void;
  const at = new Promise<void>(r => { reached = r; });
  armed = { reached: () => reached(), release: new Promise<void>(r => { release = r; }) };
  return { at, release: () => release() };
};
const evidence = await mongoEvidence(db);
const registryStore = await mongoRegistry(db, evidence);
await db.collection('temple_registry').insertMany(fixtureTemples(new Date().toISOString()).map(t => ({ ...t })));
const clock = () => new Date();
const store = await mongoHospitality(db, evidence, clock, { async beforeCommit() { const a = armed; if (a) { armed = null; a.reached(); await a.release; } } });
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, evidenceLog: evidence });
const m = services.estate;
for (const t of [A, B]) {
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module: 'estate', state: 'active', reason: 'Synthetic module activation for the check' });
  await services.accommodation.core.decideModule(t.jurisdiction === 'syn-dist-1' ? 'regApprover1' : 'regApprover2', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}
const C = hospitalityCollections;
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const month = monthOf(istDay(new Date()));
let ref = 0;
const activeLease = async (clerk = 'clerkA', approver = 'approverA', rent = '4500') => {
  const { property } = await m.registerProperty(clerk, { requestKey: key('prp'), reference: 'SYN-CHK-' + (++ref), name: 'Check shop ' + ref, kind: 'shop', location: 'Car street (synthetic)' });
  const { lease } = await m.proposeLease(clerk, { property: property.id, requestKey: key('lse'), lesseeName: 'Synthetic Lessee ' + ref, rent, startMonth: addMonths(month, -2), termMonths: 12, dueDay: 5, purpose: 'Synthetic shop' });
  await m.decideLease(approver, { lease: lease.id, decision: 'approve', reason: 'Synthetic approval' });
  return { property, lease };
};

let leaseId = '', demandId = '';
await check('journey on a replica set: register, propose, self-approval refused, independent activation, demand once, part payments, reconciled', async () => {
  const { property } = await m.registerProperty('clerkA', { requestKey: key('prp'), reference: 'SYN-CHK-JOURNEY', name: 'Journey shop', kind: 'shop', location: 'Car street (synthetic)' });
  const { lease } = await m.proposeLease('clerkA', { property: property.id, requestKey: key('lse'), lesseeName: 'Synthetic Journey Lessee', rent: '4500', startMonth: addMonths(month, -2), termMonths: 12, dueDay: 5, purpose: 'Synthetic shop' });
  await refused(m.decideLease('clerkAsApproverA', { lease: lease.id, decision: 'approve', reason: 'Self approval attempt' }), 'self_review_refused');
  await refused(m.raiseDemand('clerkA', { lease: lease.id, period: addMonths(month, -2), requestKey: key('dmd') }), 'lease_not_active');
  const decided = await m.decideLease('approverA', { lease: lease.id, decision: 'approve', reason: 'Synthetic approval' });
  assert.equal(decided.lease.status, 'active');
  assert.equal((await db.collection(C.properties).findOne({ id: property.id }))!.status, 'leased');
  const k = key('dmd');
  const { demand } = await m.raiseDemand('clerkA', { lease: lease.id, period: addMonths(month, -2), requestKey: k });
  assert.equal((await m.raiseDemand('clerkA', { lease: lease.id, period: addMonths(month, -2), requestKey: k })).replayed, true);
  await refused(m.raiseDemand('clerkA', { lease: lease.id, period: addMonths(month, -2), requestKey: key('dmd') }), 'demand_already_raised');
  const rk = key('rrc');
  await m.recordReceipt('accountantA', { demand: demand.id, requestKey: rk, amount: '2000', mode: 'cash' });
  assert.equal((await m.recordReceipt('accountantA', { demand: demand.id, requestKey: rk, amount: '2000', mode: 'cash' })).replayed, true);
  await refused(m.recordReceipt('accountantA', { demand: demand.id, requestKey: key('rrc'), amount: '2600', mode: 'cash' }), 'over_allocation');
  await m.recordReceipt('accountantA', { demand: demand.id, requestKey: key('rrc'), amount: '1000', mode: 'upi', reference: 'SYN-UPI-1' });
  const d = await db.collection(C.rentDemands).findOne({ id: demand.id });
  assert.deepEqual([d!.receivedMinor, d!.status], [300000, 'part_paid']);
  assert.equal(await db.collection(C.estateJournal).countDocuments({ institution: A.institution }), 3, 'one entry per demand and per receipt; the replays posted nothing');
  const rec = await m.reconciliation('accountantA');
  assert.equal(rec.reconciled, true, JSON.stringify(rec.exceptions));
  assert.deepEqual([rec.demandedMinor, rec.receivedMinor, rec.outstandingMinor], [450000, 300000, 150000]);
  leaseId = lease.id; demandId = demand.id;
});
await check('racing receipts on one demand (real transactions): never more than the outstanding amount', async () => {
  const { demand } = await m.raiseDemand('clerkA', { lease: leaseId, period: addMonths(month, -1), requestKey: key('dmd') });
  const all = settle(await Promise.allSettled(Array.from({ length: 8 }, () => m.recordReceipt('accountantA', { demand: demand.id, requestKey: key('rrc'), amount: '1000', mode: 'cash' }))));
  assert.equal(all.ok.length, 4, 'four ₹1,000 receipts fit in ₹4,500: ' + all.errors.join(','));
  assert.ok(all.errors.every(e => e === 'over_allocation' || e === 'concurrent_change_retry'), all.errors.join(','));
  const d = await db.collection(C.rentDemands).findOne({ id: demand.id });
  const sum = (await db.collection(C.rentReceipts).find({ demandId: demand.id }).toArray()).reduce((s, r) => s + (r.amountMinor as number), 0);
  assert.deepEqual([d!.receivedMinor, sum, d!.status], [400000, 400000, 'part_paid']);
  // Same key submitted concurrently: one receipt.
  const k = key('rrc');
  const same = settle(await Promise.allSettled([1, 2, 3].map(() => m.recordReceipt('accountantA', { demand: demand.id, requestKey: k, amount: '500', mode: 'cash' }))));
  assert.equal(new Set(same.ok.map(r => r.receipt.id)).size, 1, same.errors.join(','));
  assert.equal((await db.collection(C.rentDemands).findOne({ id: demand.id }))!.status, 'paid');
});
await check('forced interleaving: a receipt paused before commit while another receipt is recorded; the later one is re-checked', async () => {
  const { demand } = await m.raiseDemand('clerkA', { lease: leaseId, period: month, requestKey: key('dmd') });
  const gate = pause();
  const first = m.recordReceipt('accountantA', { demand: demand.id, requestKey: key('rrc'), amount: '3000', mode: 'cash' });
  await gate.at;
  const second = m.recordReceipt('accountantA', { demand: demand.id, requestKey: key('rrc'), amount: '3000', mode: 'cash' }).then(() => 'ok', (e: Error) => e.message);
  await new Promise(r => setTimeout(r, 300));
  gate.release();
  await first;
  assert.equal(await second, 'over_allocation');
  const d = await db.collection(C.rentDemands).findOne({ id: demand.id });
  assert.deepEqual([d!.receivedMinor, d!.status], [300000, 'part_paid']);
});
await check('racing demands for one period and racing proposals for one property: unique indexes hold', async () => {
  const { lease } = await activeLease();
  const demands = settle(await Promise.allSettled(Array.from({ length: 6 }, () => m.raiseDemand('clerkA', { lease: lease.id, period: addMonths(month, -1), requestKey: key('dmd') }))));
  assert.equal(demands.ok.length, 1, demands.errors.join(','));
  assert.ok(demands.errors.every(e => e === 'demand_already_raised' || e === 'concurrent_change_retry'), demands.errors.join(','));
  assert.equal(await db.collection(C.rentDemands).countDocuments({ leaseId: lease.id }), 1);
  assert.equal(await db.collection(C.estateJournal).countDocuments({ sourceKey: 'rent-demand|' + demands.ok[0].demand.id }), 1);
  const { property } = await m.registerProperty('clerkA', { requestKey: key('prp'), reference: 'SYN-CHK-RACE', name: 'Race shop', kind: 'shop', location: 'Car street' });
  const proposals = settle(await Promise.allSettled(Array.from({ length: 5 }, () => m.proposeLease('clerkA', { property: property.id, requestKey: key('lse'), lesseeName: 'Synthetic Racer',
    rent: '1000', startMonth: month, termMonths: 6, dueDay: 5, purpose: 'Synthetic shop' }))));
  assert.equal(proposals.ok.length, 1, proposals.errors.join(','));
  assert.equal(await db.collection(C.leases).countDocuments({ propertyId: property.id, open: true }), 1);
  const indexes = await db.collection(C.rentDemands).indexes();
  assert.ok(indexes.some(i => i.unique && JSON.stringify(i.key) === JSON.stringify({ leaseId: 1, period: 1 })), 'unique (leaseId, period) index');
});
await check('temple isolation and Ministry scope by jurisdiction; no lessee details for the Ministry', async () => {
  const b = await activeLease('clerkB', 'approverB', '3000');
  const { demand: dB } = await m.raiseDemand('clerkB', { lease: b.lease.id, period: addMonths(month, -2), requestKey: key('dmd') });
  await refused(m.lease('clerkB', leaseId), 'permission_denied');
  await refused(m.recordReceipt('accountantB', { demand: demandId, requestKey: key('rrc'), amount: '1', mode: 'cash' }), 'permission_denied');
  await refused(m.decideLease('approverB', { lease: leaseId, decision: 'approve', reason: 'Cross temple' }), 'permission_denied');
  await refused(m.demand('accountantA', dB.id), 'permission_denied');
  assert.ok(!(await m.overview('clerkB')).leases.some(l => l.id === leaseId));
  const m1 = await m.ministryView('dist1');
  const rowA = m1.rows.find(r => r.temple.id === A.institution)!, rowB = m1.rows.find(r => r.temple.id === B.institution)!;
  assert.ok(rowA.reconciled && rowB.reconciled && rowB.outstandingMinor === 300000 && rowB.overdueMinor === 300000);
  const drill = await m.ministryTemple('dist1', A.institution);
  assert.ok(!JSON.stringify(drill).includes('Synthetic Journey Lessee') && !/Synthetic (Journey )?Lessee/.test(JSON.stringify(m1)), 'no lessee names');
  assert.deepEqual((await m.ministryView('dist2')).rows.map(r => r.temple.id), ['syn-temple-c']);
  await refused(m.ministryTemple('dist2', A.institution), 'permission_denied');
  const foreign = await db.collection('staff_evidence').find({ institution: B.institution, action: { $regex: '^estate\\.' }, outcome: 'denied' }).toArray();
  assert.ok(foreign.length >= 3 && foreign.every(e => e.detail?.crossTenant && !e.record));
});
await check('evidence chain verifies; every estate write has its allowed event; journal matches demands and receipts', async () => {
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const count = (action: string) => events.filter(e => e.action === action && e.outcome === 'allowed' && !e.detail?.replayed).length;
  assert.equal(count('estate.property.register'), await db.collection(C.properties).countDocuments({}));
  assert.equal(count('estate.lease.propose'), await db.collection(C.leases).countDocuments({}));
  assert.equal(count('estate.demand.raise'), await db.collection(C.rentDemands).countDocuments({}));
  assert.equal(count('estate.receipt.record'), await db.collection(C.rentReceipts).countDocuments({}));
  assert.equal(await db.collection(C.estateJournal).countDocuments({ kind: 'rent_demand' }), await db.collection(C.rentDemands).countDocuments({}));
  assert.equal(await db.collection(C.estateJournal).countDocuments({ kind: 'rent_receipt' }), await db.collection(C.rentReceipts).countDocuments({}));
  assert.ok(events.filter(e => e.action.startsWith('estate.') && e.outcome === 'denied').length >= 10);
  for (const s of ['accountantA', 'accountantB']) { const rec = await m.reconciliation(s); assert.equal(rec.reconciled, true, s + JSON.stringify(rec.exceptions)); }
});

const chUrl = process.env.CLICKHOUSE_URL;
if (chUrl) await check('local ClickHouse mart: estate events reconcile with MongoDB per temple, action and outcome', async () => {
  if (!['127.0.0.1', 'localhost'].includes(new URL(chUrl).hostname)) throw new Error('local ClickHouse only');
  const user = process.env.CLICKHOUSE_USER ?? 'default', password = process.env.CLICKHOUSE_PASSWORD ?? '';
  const chDb = 'myprayer_estate_mart_' + Date.now();
  const auth = 'Basic ' + Buffer.from(user + ':' + password).toString('base64');
  const sql = async (query: string, database?: string) => {
    const url = new URL(chUrl); url.searchParams.set('query', query); if (database) url.searchParams.set('database', database);
    const r = await fetch(url, { method: 'POST', headers: { authorization: auth } }); const text = await r.text();
    if (!r.ok) throw new Error('clickhouse ' + r.status + ': ' + text.slice(0, 300)); return text;
  };
  const endpoint = (() => { const u = new URL(chUrl); u.searchParams.set('database', chDb); return u.toString(); })();
  await sql('CREATE DATABASE ' + chDb);
  try {
    await sql(martDdl, chDb);
    const sink = clickhouseSink(endpoint, user, password, fetch, true);
    for (;;) { const r = await forwardOutbox(evidence, sink, 100); if (r.failed) throw new Error(String(r.error)); if (!r.sent) break; }
    const events = await evidence.all();
    const final = await readMart(endpoint, user, password, true);
    const recon = reconcileMart(events, final);
    assert.deepEqual([recon.missing, recon.duplicates, recon.altered, final.length], [[], 0, [], events.length]);
    const rowsOf = (text: string) => text.split('\n').filter(Boolean).map(l => JSON.parse(l));
    const groups = rowsOf(await sql("SELECT institution, action, outcome, count() AS n FROM myprayer_audit_events FINAL WHERE action LIKE 'estate.%' GROUP BY institution, action, outcome FORMAT JSONEachRow", chDb));
    const mongoGroups = (await db.collection('staff_evidence').aggregate([{ $match: { action: { $regex: '^estate\\.' } } },
      { $group: { _id: { i: '$institution', a: '$action', o: '$outcome' }, n: { $sum: 1 } } }]).toArray()).map(r => `${r._id.i ?? 'none'}|${r._id.a}|${r._id.o}|${r.n}`).sort();
    assert.deepEqual(groups.map(r => `${r.institution ?? 'none'}|${r.action}|${r.outcome}|${r.n}`).sort(), mongoGroups);
    assert.ok(groups.some(r => r.outcome === 'denied') && groups.some(r => r.action === 'estate.receipt.record'));
    console.log(JSON.stringify({ clickhouse: (await sql('SELECT version()')).trim(), martEvents: final.length, estateGroups: groups.length,
      denied: groups.filter(r => r.outcome === 'denied').reduce((s, r) => s + Number(r.n), 0), allowed: groups.filter(r => r.outcome === 'allowed').reduce((s, r) => s + Number(r.n), 0) }));
  } finally { await sql('DROP DATABASE IF EXISTS ' + chDb).catch(() => undefined); }
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

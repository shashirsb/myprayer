// Local MongoDB replica-set validation for the temple asset register and maintenance (module 8). Development only: synthetic data in a
// throwaway database that is dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-assets-check.ts
// With CLICKHOUSE_URL (localhost only), CLICKHOUSE_USER and CLICKHOUSE_PASSWORD set, the evidence outbox is also forwarded through the production
// sink into a scratch ClickHouse database and the asset events are reconciled with MongoDB (per temple, action and outcome).
// Covers what the in-memory store cannot show: real concurrent transactions (write conflicts retried by the driver) on registration keys,
// fault reports racing for the one open order of an asset (partial unique index), concurrent sign-offs, a forced interleaving of a repair
// paused before commit while the order is reassigned, the workforce read from staff_accounts, isolation and the evidence chain.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { forwardOutbox, reconcileMart, verifyChain } from '../src/evidence.ts';
import { clickhouseSink, martDdl, readMart } from '../src/clickhouse.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { hospitalityCollections, mongoHospitality, mongoWorkforce } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { memoryObjectStore } from '../src/object-store.ts';
import { encodeJpeg } from '../src/receipt-image-process.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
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
const dbName = 'myprayer_assets_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const contracted = (work: string, vendor: string): Assignment => ({ ...assignmentFor('works-contractor', A), workOrderId: work,
  contract: { vendor, rosterRef: 'SYN-ROSTER-' + work, sponsorInstitution: A.institution, endsOn: new Date(Date.now() + 365 * 86_400_000), rosterActive: true, duties: ['repairs'] } });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  clerkA: { personId: 'syn-asset-custodian', assignment: assignmentFor('asset-custodian', A) },
  verifierA: { personId: 'syn-asset-custodian-2', assignment: assignmentFor('asset-custodian', A) },
  kitchenA: { personId: 'syn-kitchen-lead', assignment: assignmentFor('kitchen-lead', A) },
  custodianAsVerifierA: { personId: 'syn-kitchen-lead', assignment: assignmentFor('asset-custodian', A) },
  supervisorA: { personId: 'syn-maintenance-supervisor', assignment: assignmentFor('maintenance-supervisor', A) },
  contractorA: { personId: 'syn-contractor-cooling', assignment: contracted('syn-wo-cooling', 'Synthetic Cooling Services') },
  contractor2A: { personId: 'syn-contractor-civil', assignment: contracted('syn-wo-civil', 'Synthetic Civil Works') },
  certifierA: { personId: 'syn-works-certifier', assignment: assignmentFor('works-certifier', A) },
  certifier2A: { personId: 'syn-works-certifier-2', assignment: assignmentFor('works-certifier', A) },
  clerkB: { personId: 'syn-asset-custodian-b', assignment: assignmentFor('asset-custodian', B) },
  dist1: { personId: 'syn-jurisdiction-reviewer', assignment: ministry('jurisdiction-reviewer', 'syn-dist-1') },
  dist2: { personId: 'syn-jurisdiction-reviewer-2', assignment: ministry('jurisdiction-reviewer', 'syn-dist-2') },
};
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
// The workforce is read from staff_accounts as in production (mongoWorkforce): one account per person with their assignments.
const byPerson = new Map<string, Assignment[]>();
for (const p of Object.values(people)) byPerson.set(p.personId, [...(byPerson.get(p.personId) ?? []), p.assignment]);
await db.collection('staff_accounts').insertMany([...byPerson].map(([personId, assignments]) => ({ id: personId, personId, enabled: true, synthetic: true, assignments })));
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
const images = memoryObjectStore();
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, evidenceLog: evidence, images, workforce: mongoWorkforce(db) });
const m = services.assets;
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => p + '-mongo-key-' + String(++n).padStart(6, '0');
const jpeg = (seed: number) => encodeJpeg({ width: 200, height: 150, rgb: Uint8Array.from({ length: 200 * 150 * 3 }, (_, i) => ((i % 600) + seed * 41) & 255) }, 85);
const C = hospitalityCollections;
let assetId = '', orderId = '';

await check('concurrent registrations: same key retried 8 times gives one asset; 6 distinct registrations get gapless permanent numbers', async () => {
  const body = { requestKey: 'ast-mongo-same-key-01', name: 'Kitchen refrigerator', category: 'kitchen-equipment', location: 'Main kitchen', condition: 'good', serialNumber: 'SYN-MFR-1' };
  const same = settle(await Promise.allSettled(Array.from({ length: 8 }, () => m.register('clerkA', body))));
  assert.equal(same.ok.length, 8, JSON.stringify(same.errors));
  assert.equal(new Set(same.ok.map(r => r.asset.id)).size, 1);
  assert.equal(same.ok.filter(r => !r.replayed).length, 1);
  assetId = same.ok[0].asset.id;
  const many = settle(await Promise.allSettled(Array.from({ length: 6 }, (_, i) => m.register('clerkA', { requestKey: key('ast'), name: 'Ceiling fan ' + i, category: 'electrical',
    location: 'Annadana hall', condition: 'good', serialNumber: 'SYN-FAN-' + i }))));
  assert.equal(many.ok.length, 6, JSON.stringify(many.errors));
  const seqs = (await db.collection(C.assets).find({ institution: A.institution }).toArray()).map(a => a.seq as number).sort((a, b) => a - b);
  assert.deepEqual(seqs, [1, 2, 3, 4, 5, 6, 7]);
  await refused(m.register('clerkA', { ...body, requestKey: key('ast') }), 'serial_number_taken');
});
await check('custody and verification: self-custody, custodian and registrar refused; independent verification with a photo; same-key verification retried once', async () => {
  await refused(m.assignCustody('clerkA', { asset: assetId, custodian: 'syn-asset-custodian', reason: 'Self assignment attempt' }), 'self_custody_refused');
  await refused(m.assignCustody('clerkA', { asset: assetId, custodian: 'syn-contractor-cooling', reason: 'Contractor as custodian' }), 'custodian_not_eligible');
  await m.assignCustody('clerkA', { asset: assetId, custodian: 'syn-kitchen-lead', reason: 'Daily user' });
  await refused(m.verify('custodianAsVerifierA', { asset: assetId, requestKey: key('ver'), outcome: 'verified', conditionObserved: 'good', note: 'Seen in place today' }), 'self_verification_refused');
  await refused(m.verify('clerkA', { asset: assetId, requestKey: key('ver'), outcome: 'verified', conditionObserved: 'good', note: 'Seen in place today' }), 'verifier_not_independent');
  const up = await m.attachEvidence('verifierA', { asset: assetId, purpose: 'verification' }, 'image/jpeg', jpeg(1));
  assert.equal(await images.exists((await db.collection(C.assetEvidence).findOne({ id: up.evidence.id }))!.key as string), true);
  const body = { asset: assetId, requestKey: 'ver-mongo-same-key-01', outcome: 'verified', conditionObserved: 'good', note: '' };
  const all = settle(await Promise.allSettled(Array.from({ length: 5 }, () => m.verify('verifierA', body))));
  assert.equal(all.ok.length, 5, JSON.stringify(all.errors));
  assert.equal(new Set(all.ok.map(r => r.verification.id)).size, 1);
  assert.equal(await db.collection(C.assetVerifications).countDocuments({ assetId }), 1);
  const ev = await db.collection(C.assetEvidence).findOne({ id: up.evidence.id });
  assert.deepEqual([ev!.status, ev!.linkedTo], ['linked', all.ok[0].verification.id]);
});
await check('10 concurrent fault reports on one asset: exactly one open work order (partial unique index), the rest refused', async () => {
  const all = settle(await Promise.allSettled(Array.from({ length: 10 }, () => m.reportFault('kitchenA', { asset: assetId, requestKey: key('wo'), description: 'Not cooling since morning', severity: 'high' }))));
  assert.equal(all.ok.length, 1, JSON.stringify(all.errors));
  assert.ok(all.errors.every(e => e === 'fault_already_open'), JSON.stringify([...new Set(all.errors)]));
  orderId = all.ok[0].workOrder.id;
  assert.equal(await db.collection(C.workOrders).countDocuments({ assetId, open: true }), 1);
  assert.equal((await db.collection(C.assets).findOne({ id: assetId }))!.openWorkOrderId, orderId);
  const indexes = (await db.collection(C.workOrders).indexes()).map(i => i.name);
  assert.ok(indexes.includes('unique_assetId_open'));
});
await check('forced interleaving: a repair paused before commit while the order is reassigned; exactly one wins and the state is consistent', async () => {
  await m.assign('supervisorA', { workOrder: orderId, assignee: 'syn-contractor-cooling|' + people.contractorA.assignment.id });
  await m.attachEvidence('contractorA', { workOrder: orderId, purpose: 'repair' }, 'image/jpeg', jpeg(2));
  const p = pause();
  const repair = m.recordRepair('contractorA', { workOrder: orderId, summary: 'Replaced the thermostat', conditionAfter: 'good' });
  await p.at;
  const reassign = m.assign('supervisorA', { workOrder: orderId, assignee: 'syn-contractor-civil|' + people.contractor2A.assignment.id });
  await new Promise(r => setTimeout(r, 300));
  p.release();
  const all = settle(await Promise.allSettled([repair, reassign]));
  assert.equal(all.ok.length, 1, JSON.stringify(all.errors));
  assert.ok(['work_order_not_assignable', 'work_order_reassigned'].includes(all.errors[0]), all.errors[0]);
  const w = await db.collection(C.workOrders).findOne({ id: orderId });
  if (w!.status === 'repaired') assert.equal(w!.assignee.personId, 'syn-contractor-cooling');
  else { assert.equal(w!.status, 'assigned'); assert.equal(w!.assignee.personId, 'syn-contractor-civil'); assert.equal(w!.repair, undefined);
    // The new assignee repairs; the old one is now refused.
    await refused(m.recordRepair('contractorA', { workOrder: orderId, summary: 'Replaced the thermostat', conditionAfter: 'good' }), 'permission_denied');
    await m.attachEvidence('contractor2A', { workOrder: orderId, purpose: 'repair' }, 'image/jpeg', jpeg(3));
    await m.recordRepair('contractor2A', { workOrder: orderId, summary: 'Replaced the door hinge and thermostat', conditionAfter: 'good' }); }
  assert.equal((await db.collection(C.workOrders).findOne({ id: orderId }))!.status, 'repaired');
});
await check('two certifiers sign off concurrently: one closes the order, the asset returns to service once', async () => {
  const all = settle(await Promise.allSettled([m.signOff('certifierA', { workOrder: orderId, decision: 'approve', note: 'Cooling checked' }),
    m.signOff('certifier2A', { workOrder: orderId, decision: 'approve', note: 'Cooling checked' })]));
  assert.equal(all.ok.length, 1, JSON.stringify(all.errors));
  assert.deepEqual(all.errors, ['work_order_already_closed']);
  const w = await db.collection(C.workOrders).findOne({ id: orderId });
  assert.deepEqual([w!.status, w!.open], ['closed', undefined]);
  const a = await db.collection(C.assets).findOne({ id: assetId });
  assert.deepEqual([a!.status, a!.openWorkOrderId], ['in_service', undefined]);
  assert.equal(await db.collection('staff_evidence').countDocuments({ action: 'assets.workorder.signoff.approve', record: orderId }), 1);
});
await check('contractor and temple isolation; Ministry scope by jurisdiction; evidence photos private', async () => {
  const second = (await m.reportFault('kitchenA', { asset: assetId, requestKey: key('wo'), description: 'Door gasket torn at the bottom', severity: 'normal' })).workOrder;
  await m.assign('supervisorA', { workOrder: second.id, assignee: 'syn-contractor-cooling|' + people.contractorA.assignment.id });
  await refused(m.workOrder('contractor2A', second.id), 'permission_denied');
  await refused(m.attachEvidence('contractor2A', { workOrder: second.id, purpose: 'repair' }, 'image/jpeg', jpeg(4)), 'permission_denied');
  assert.deepEqual((await m.overview('contractor2A')).workOrders.map(w => w.id).filter(id => id === second.id), []);
  assert.equal((await m.overview('contractorA')).workOrders.some(w => w.id === second.id), true);
  await refused(m.asset('contractorA', assetId), 'permission_denied');
  await refused(m.asset('clerkB', assetId), 'permission_denied');
  await refused(m.assignCustody('clerkB', { asset: assetId, custodian: 'syn-kitchen-lead', reason: 'Cross temple' }), 'permission_denied');
  const ev = await db.collection(C.assetEvidence).findOne({ assetId, purpose: 'verification' });
  await refused(m.readEvidence('clerkB', ev!.id as string), 'permission_denied');
  await refused(m.readEvidence('dist1', ev!.id as string), 'permission_denied');
  assert.equal((await m.readEvidence('verifierA', ev!.id as string)).body.length > 0, true);
  const m1 = await m.ministryView('dist1');
  assert.ok(m1.rows.some(r => r.temple.id === A.institution && r.assets === 7 && r.verified === 1 && r.openOrders === 1));
  assert.deepEqual((await m.ministryView('dist2')).rows.map(r => r.temple.id), ['syn-temple-c']);
  await refused(m.ministryTemple('dist2', A.institution), 'permission_denied');
  const foreign = await db.collection('staff_evidence').find({ institution: B.institution, action: { $regex: '^assets\\.' }, outcome: 'denied' }).toArray();
  assert.ok(foreign.length >= 3 && foreign.every(e => e.detail?.crossTenant && !e.record));
});
await check('evidence chain verifies; every asset write has its allowed event, linked by record', async () => {
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const count = (action: string) => events.filter(e => e.action === action && e.outcome === 'allowed' && !e.detail?.replayed).length;
  assert.equal(count('assets.asset.register'), await db.collection(C.assets).countDocuments({}));
  assert.equal(count('assets.verification.record'), await db.collection(C.assetVerifications).countDocuments({}));
  assert.equal(count('assets.fault.report'), await db.collection(C.workOrders).countDocuments({}));
  assert.equal(count('assets.evidence.attach'), await db.collection(C.assetEvidence).countDocuments({}));
  assert.ok(events.filter(e => e.action.startsWith('assets.') && e.outcome === 'denied').length >= 15);
});

const chUrl = process.env.CLICKHOUSE_URL;
if (chUrl) await check('local ClickHouse mart: asset events reconcile with MongoDB per temple, action and outcome', async () => {
  if (!['127.0.0.1', 'localhost'].includes(new URL(chUrl).hostname)) throw new Error('local ClickHouse only');
  const user = process.env.CLICKHOUSE_USER ?? 'default', password = process.env.CLICKHOUSE_PASSWORD ?? '';
  const chDb = 'myprayer_assets_mart_' + Date.now();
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
    const groups = rowsOf(await sql("SELECT institution, action, outcome, count() AS n FROM myprayer_audit_events FINAL WHERE action LIKE 'assets.%' GROUP BY institution, action, outcome FORMAT JSONEachRow", chDb));
    const mongoGroups = (await db.collection('staff_evidence').aggregate([{ $match: { action: { $regex: '^assets\\.' } } },
      { $group: { _id: { i: '$institution', a: '$action', o: '$outcome' }, n: { $sum: 1 } } }]).toArray()).map(r => `${r._id.i ?? 'none'}|${r._id.a}|${r._id.o}|${r.n}`).sort();
    assert.deepEqual(groups.map(r => `${r.institution ?? 'none'}|${r.action}|${r.outcome}|${r.n}`).sort(), mongoGroups);
    assert.ok(groups.some(r => r.outcome === 'denied') && groups.some(r => r.action === 'assets.workorder.signoff.approve'));
    console.log(JSON.stringify({ clickhouse: (await sql('SELECT version()')).trim(), martEvents: final.length, assetGroups: groups.length,
      denied: groups.filter(r => r.outcome === 'denied').reduce((s, r) => s + Number(r.n), 0), allowed: groups.filter(r => r.outcome === 'allowed').reduce((s, r) => s + Number(r.n), 0) }));
  } finally { await sql('DROP DATABASE IF EXISTS ' + chDb).catch(() => undefined); }
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

// Local MongoDB replica-set validation for procurement and stores (module 7). Development only: synthetic data in a throwaway database that
// is dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-stores-check.ts
// With CLICKHOUSE_URL (localhost only), CLICKHOUSE_USER and CLICKHOUSE_PASSWORD set, the evidence outbox is also forwarded through the production
// sink into a scratch ClickHouse database and the stores events are reconciled with MongoDB (per temple, allowed and refused).
// Covers what the in-memory store cannot show: real concurrent transactions on the same request and stores lot (write conflicts retried by
// the driver), unique request keys under concurrent retries, a forced interleaving (an issue paused before commit while a competitor runs),
// gapless numbering, kitchen batch consumption of the issued lot, lineage both ways, two-temple isolation and the evidence chain.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { forwardOutbox, reconcileMart, verifyChain } from '../src/evidence.ts';
import { clickhouseSink, martDdl, readMart } from '../src/clickhouse.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { addDays } from '../src/hospitality-core.ts';
import { hospitalityCollections, mongoHospitality } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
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
const dbName = 'myprayer_stores_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => ({ ...assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) }) });
const actors: Record<string, unknown> = {
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator'), synthetic: true },
  approver: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1'), synthetic: true },
  kitchenA: { personId: 'syn-kitchen-lead', assignment: assignmentFor('kitchen-lead', A), synthetic: true },
  selfAdminA: { personId: 'syn-kitchen-lead', assignment: assignmentFor('appointed-administrator', A), synthetic: true },
  adminA: { personId: 'syn-appointed-administrator', assignment: assignmentFor('appointed-administrator', A), synthetic: true },
  keeperA: { personId: 'syn-asset-custodian', assignment: assignmentFor('asset-custodian', A), synthetic: true },
  keeperB: { personId: 'syn-asset-custodian-b', assignment: assignmentFor('asset-custodian', B), synthetic: true },
  // M07-02: a second storekeeper of temple A (receives transfers, counts).
  keeper2A: { personId: 'syn-asset-custodian-2', assignment: assignmentFor('asset-custodian', A), synthetic: true },
  officerA: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', A), synthetic: true },
  dist1: { personId: 'syn-jurisdiction-reviewer', assignment: ministry('jurisdiction-reviewer', 'syn-dist-1'), synthetic: true },
  dist2: { personId: 'syn-jurisdiction-reviewer-2', assignment: ministry('jurisdiction-reviewer', 'syn-dist-2'), synthetic: true },
};
const access = { activeActor: async (session: string) => actors[session] as never };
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
const st = services.stores, core = services.accommodation.core;
const today = istDay(new Date());
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => p + '-mongo-key-' + String(++n).padStart(6, '0');
let rice = '', requestId = '', requestNumber = '', lotId = '', batchCode = '';

await check('prasada activation (two people) for both temples; ingredient; request with self-approval refused and independent approval', async () => {
  for (const temple of [A.institution, B.institution]) {
    const change = await core.proposeModule('operator', { temple, module: 'prasada', state: 'active', reason: 'Synthetic activation' });
    await core.decideModule('approver', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
  }
  rice = (await services.kitchen.createIngredient('kitchenA', { code: 'RICE', name: 'Rice', unit: 'g' })).id;
  const r = (await st.createRequest('kitchenA', { requestKey: key('pr'), ingredient: rice, quantity: 10000, purpose: 'Mongo check request', requiredBy: addDays(today, 2) })).request;
  requestId = r.id; requestNumber = r.number;
  await refused(st.decideRequest('selfAdminA', { request: r.id, decision: 'approve', reason: 'Own request' }), 'self_review_refused');
  await refused(st.decideRequest('keeperA', { request: r.id, decision: 'approve', reason: 'Not an approver' }), 'permission_denied');
  const d = await st.decideRequest('adminA', { request: r.id, decision: 'approve', reason: 'Approved' });
  assert.equal(d.status, 'approved');
  assert.equal(await db.collection('staff_evidence').countDocuments({ action: 'stores.request.decide', outcome: 'denied', reason: 'self_review_refused', record: r.id }), 1);
});
await check('10 concurrent receipts of 2000 received against 10000 approved: exactly 5 succeed, never over-received, numbers gapless', async () => {
  const all = settle(await Promise.allSettled(Array.from({ length: 10 }, (_, i) => st.receive('keeperA', { request: requestId, requestKey: key('grn'), supplier: 'Synthetic Rice Mills',
    supplierRef: 'INV-M-' + i, supplierLot: 'RL-MONGO-1', receivedQty: 2000, acceptedQty: 2000, rejectedQty: 0, expiresOn: addDays(today, 120) }))));
  assert.equal(all.ok.length, 5, JSON.stringify(all.errors));
  assert.ok(all.errors.every(e => e === 'over_receipt' || e === 'request_fully_received'), JSON.stringify([...new Set(all.errors)]));
  const req = await db.collection(hospitalityCollections.purchaseRequests).findOne({ id: requestId });
  assert.deepEqual([req!.acceptedQty, req!.status, req!.receiptIds.length], [10000, 'received', 5]);
  const lot = await db.collection(hospitalityCollections.storesLots).findOne({ supplierLot: 'RL-MONGO-1' });
  assert.deepEqual([lot!.acceptedQty, lot!.onHand, lot!.receipts.length], [10000, 10000, 5]);
  lotId = lot!.id as string;
  const seqs = (await db.collection(hospitalityCollections.goodsReceipts).find({ requestId }).toArray()).map(g => g.seq as number).sort((a, b) => a - b);
  assert.deepEqual(seqs, [1, 2, 3, 4, 5]);
});
await check('one receipt retried concurrently with the same key: stock added once', async () => {
  const r = (await st.createRequest('kitchenA', { requestKey: key('pr'), ingredient: rice, quantity: 500, purpose: 'Mongo retry request', requiredBy: addDays(today, 2) })).request;
  await st.decideRequest('adminA', { request: r.id, decision: 'approve', reason: 'Approved' });
  const body = { request: r.id, requestKey: 'grn-mongo-same-key-01', supplier: 'Synthetic Rice Mills', supplierRef: 'INV-M-R', supplierLot: 'RL-MONGO-2', receivedQty: 300, acceptedQty: 300, rejectedQty: 0 };
  const all = settle(await Promise.allSettled(Array.from({ length: 6 }, () => st.receive('keeperA', body))));
  assert.equal(all.ok.length, 6, JSON.stringify(all.errors));
  assert.equal(all.ok.filter(x => !x.replayed).length, 1);
  assert.equal(new Set(all.ok.map(x => x.receipt.id)).size, 1);
  assert.equal((await db.collection(hospitalityCollections.storesLots).findOne({ supplierLot: 'RL-MONGO-2' }))!.onHand, 300);
  assert.equal(await db.collection(hospitalityCollections.goodsReceipts).countDocuments({ requestId: r.id }), 1);
});
await check('received cap (rejected included): 6000 received (5000 accepted) then 5000 refused; 8 racing mixed receipts for the remainder: one wins; exact boundary completes', async () => {
  const r = (await st.createRequest('kitchenA', { requestKey: key('pr'), ingredient: rice, quantity: 10000, purpose: 'Mongo received-cap request', requiredBy: addDays(today, 2) })).request;
  await st.decideRequest('adminA', { request: r.id, decision: 'approve', reason: 'Approved' });
  const base = { request: r.id, supplier: 'Synthetic Rice Mills', supplierLot: 'RL-MONGO-CAP', expiresOn: addDays(today, 120) };
  await st.receive('keeperA', { ...base, requestKey: key('grn'), supplierRef: 'INV-CAP-1', receivedQty: 6000, acceptedQty: 5000, rejectedQty: 1000, rejectionReason: 'Damp bags returned' });
  await refused(st.receive('keeperA', { ...base, requestKey: key('grn'), supplierRef: 'INV-CAP-2', receivedQty: 5000, acceptedQty: 5000, rejectedQty: 0 }), 'over_receipt');
  const race = settle(await Promise.allSettled(Array.from({ length: 8 }, (_, i) => st.receive('keeperA', { ...base, requestKey: key('grn'), supplierRef: 'INV-CAP-R' + i,
    receivedQty: 3000, acceptedQty: 2500, rejectedQty: 500, rejectionReason: 'Torn bags returned' }))));
  assert.equal(race.ok.length, 1, JSON.stringify(race.errors));
  assert.ok(race.errors.every(e => e === 'over_receipt'), JSON.stringify([...new Set(race.errors)]));
  await refused(st.receive('keeperA', { ...base, requestKey: key('grn'), supplierRef: 'INV-CAP-3', receivedQty: 1001, acceptedQty: 1001, rejectedQty: 0 }), 'over_receipt');
  const last = await st.receive('keeperA', { ...base, requestKey: key('grn'), supplierRef: 'INV-CAP-4', receivedQty: 1000, acceptedQty: 1000, rejectedQty: 0 });
  assert.deepEqual([last.request!.receivedQty, last.request!.acceptedQty, last.request!.rejectedQty, last.request!.status], [10000, 8500, 1500, 'received']);
  await refused(st.receive('keeperA', { ...base, requestKey: key('grn'), supplierRef: 'INV-CAP-5', receivedQty: 1, acceptedQty: 1, rejectedQty: 0 }), 'request_fully_received');
  const req = await db.collection(hospitalityCollections.purchaseRequests).findOne({ id: r.id });
  const receipts = await db.collection(hospitalityCollections.goodsReceipts).find({ requestId: r.id }).toArray();
  assert.deepEqual([req!.receivedQty, req!.acceptedQty, receipts.length], [receipts.reduce((s, g) => s + (g.receivedQty as number), 0), receipts.reduce((s, g) => s + (g.acceptedQty as number), 0), 3]);
  const lot = await db.collection(hospitalityCollections.storesLots).findOne({ supplierLot: 'RL-MONGO-CAP' });
  assert.deepEqual([lot!.acceptedQty, lot!.onHand], [8500, 8500]);
});
await check('20 concurrent issues of 700 from 10000 on hand: exactly 14 succeed, never negative, kitchen lot equals issued', async () => {
  const all = settle(await Promise.allSettled(Array.from({ length: 20 }, () => st.issue('keeperA', { storesLot: lotId, quantity: 700, requestKey: key('iss') }))));
  assert.equal(all.ok.length, 14, JSON.stringify([...new Set(all.errors)]));
  assert.ok(all.errors.every(e => e === 'insufficient_stores_stock'), JSON.stringify([...new Set(all.errors)]));
  const lot = await db.collection(hospitalityCollections.storesLots).findOne({ id: lotId });
  assert.deepEqual([lot!.onHand, lot!.issuedQty, lot!.issues.length], [200, 9800, 14]);
  const kitchen = await db.collection(hospitalityCollections.lots).findOne({ id: lot!.kitchenLotId });
  assert.deepEqual([kitchen!.lotCode, kitchen!.receivedQty, kitchen!.remaining, kitchen!.source.issues.length], ['RL-MONGO-1', 9800, 9800, 14]);
  assert.equal(await db.collection(hospitalityCollections.lots).countDocuments({ lotCode: 'RL-MONGO-1' }), 1, 'one kitchen lot per supplier lot');
});
await check('same-key issue retried concurrently: one issue; an issue larger than on hand is refused', async () => {
  const all = settle(await Promise.allSettled(Array.from({ length: 5 }, () => st.issue('keeperA', { storesLot: lotId, quantity: 50, requestKey: 'iss-mongo-same-key-01' }))));
  assert.equal(all.ok.length, 5, JSON.stringify(all.errors));
  assert.equal(new Set(all.ok.map(x => x.issue.id)).size, 1);
  assert.equal((await db.collection(hospitalityCollections.storesLots).findOne({ id: lotId }))!.onHand, 150);
  await refused(st.issue('keeperA', { storesLot: lotId, quantity: 151, requestKey: key('iss') }), 'insufficient_stores_stock');
});
await check('forced interleaving: an issue paused before commit while a competitor issues; the total never exceeds on hand', async () => {
  const p = pause();
  const first = st.issue('keeperA', { storesLot: lotId, quantity: 100, requestKey: key('iss') });
  await p.at;
  const second = st.issue('keeperA', { storesLot: lotId, quantity: 100, requestKey: key('iss') });
  await new Promise(r => setTimeout(r, 300));
  p.release();
  const all = settle(await Promise.allSettled([first, second]));
  assert.equal(all.ok.length, 1, JSON.stringify(all.errors));
  assert.deepEqual(all.errors, ['insufficient_stores_stock']);
  const lot = await db.collection(hospitalityCollections.storesLots).findOne({ id: lotId });
  assert.deepEqual([lot!.onHand, lot!.issuedQty], [50, 9950]);
});
await check('a prasada batch consumes the issued lot; stores, kitchen and batch reconcile to the supplier lot', async () => {
  const offering = await services.prasada.createOffering('officerA', { code: 'ANNA-M', name: 'Anna dana lunch', kind: 'meal', unit: 'plate', charge: 'free', perReservationLimit: 5 });
  const slot = await services.prasada.createSlot('officerA', { offering: offering.id, date: today, start: '00:00', end: '23:59', capacity: 10 });
  const plan = await services.kitchen.createPlan('kitchenA', { slot: slot.id, shift: 'midday', plannedQty: 40, menu: [{ ingredient: rice, perUnit: 150 }] });
  const batch = await services.kitchen.produce('kitchenA', { plan: plan.id, quantity: 40 });
  batchCode = batch.batchCode;
  assert.deepEqual(batch.lotsUsed.map(l => [l.lotCode, l.quantity]), [['RL-MONGO-1', 6000]]);
  const o = await st.overview('keeperA');
  const recon = o.recon.find(r => r.lot.id === lotId)!;
  assert.equal(recon.ok, true, JSON.stringify(recon.checks));
  assert.deepEqual([recon.accepted, recon.onHand, recon.issued, recon.kitchenRemaining, recon.batchConsumption], [10000, 50, 9950, 3950, 6000]);
});
await check('lineage both ways with refused events; Ministry scope; two-temple isolation', async () => {
  const forward = await st.lineage('kitchenA', { ref: requestNumber });
  assert.deepEqual(forward.batches.map(b => [b.batch.batchCode, b.fromTheseLots]), [[batchCode, 6000]]);
  const backward = await st.lineage('keeperA', { ref: batchCode });
  assert.deepEqual(backward.requests.map(r => r.number), [requestNumber]);
  assert.equal(backward.issues.length, 16);
  assert.ok(backward.events!.some(e => e.outcome === 'denied' && e.reason === 'self_review_refused'));
  assert.ok(backward.events!.some(e => e.outcome === 'denied' && e.reason === 'insufficient_stores_stock'));
  assert.ok(backward.events!.some(e => e.outcome === 'denied' && (e.reason === 'over_receipt' || e.reason === 'request_fully_received')));
  assert.equal((await st.lineage('dist1', { temple: A.institution, ref: requestNumber })).requests[0].number, requestNumber);
  await refused(st.lineage('dist2', { temple: A.institution, ref: requestNumber }), 'permission_denied');
  assert.deepEqual((await st.ministryView('dist2')).rows.map(r => r.temple.id), ['syn-temple-c']);
  await refused(st.issue('keeperB', { storesLot: lotId, quantity: 1, requestKey: key('iss') }), 'permission_denied');
  await refused(st.receive('keeperB', { request: requestId, requestKey: key('grn') }), 'permission_denied');
  await refused(st.lineage('keeperB', { ref: requestNumber }), 'not_found');
  const foreign = await db.collection('staff_evidence').find({ institution: B.institution, action: { $regex: '^stores\\.' }, outcome: 'denied' }).toArray();
  assert.ok(foreign.length >= 3 && foreign.filter(e => e.detail?.crossTenant).every(e => !e.record));
});
// ---- M07-02 (pre-GCP batch 2): returns, transfers, counts and acknowledgements under concurrency. ----
await check('M07-02: 12 racing returns and issues of 200 against 1000 on hand: never below zero; transfer received once; count approval vs issue; ack once; identities hold', async () => {
  const ops = services.storesOps;
  const r = (await st.createRequest('kitchenA', { requestKey: key('pr'), ingredient: rice, quantity: 3000, purpose: 'Mongo M07-02 request', requiredBy: addDays(today, 2) })).request;
  await st.decideRequest('adminA', { request: r.id, decision: 'approve', reason: 'Approved' });
  const g = (await st.receive('keeperA', { request: r.id, requestKey: key('grn'), supplier: 'Synthetic Rice Mills', supplierRef: 'INV-OPS-1', supplierLot: 'RL-MONGO-OPS',
    receivedQty: 3000, acceptedQty: 3000, rejectedQty: 0, expiresOn: addDays(today, 120) })).receipt;
  const lot = g.storesLotId!;
  // Move 2000 to the annex first so 1000 remain at main; then race 12 returns and issues of 200 at main.
  const trf = (await ops.dispatchTransfer('keeperA', { storesLot: lot, requestKey: key('trf'), quantity: 2000, from: 'main', to: 'annex' })).movement;
  const recv = settle(await Promise.allSettled([1, 2, 3].map(() => ops.receiveTransfer('keeper2A', { movement: trf.id }))));
  assert.equal(recv.ok.length, 1, JSON.stringify(recv.errors));
  assert.ok(recv.errors.every(e => e === 'transfer_not_in_transit' || e === 'concurrent_change_retry'), JSON.stringify(recv.errors));
  const race = settle(await Promise.allSettled(Array.from({ length: 12 }, (_, i) => i % 2
    ? ops.returnToSupplier('keeperA', { storesLot: lot, requestKey: key('rts'), quantity: 200, reason: 'Mongo race return' })
    : st.issue('keeperA', { storesLot: lot, requestKey: key('iss'), quantity: 200 }))));
  assert.equal(race.ok.length, 5, JSON.stringify(race.errors));
  assert.ok(race.errors.every(e => e === 'insufficient_stores_stock' || e === 'concurrent_change_retry'), JSON.stringify([...new Set(race.errors)]));
  let doc = await db.collection(hospitalityCollections.storesLots).findOne({ id: lot });
  assert.deepEqual([doc!.locations.main, doc!.locations.annex, doc!.onHand], [0, 2000, 2000]);
  assert.equal(doc!.acceptedQty + (doc!.countAdjustedQty ?? 0), doc!.onHand + doc!.issuedQty + (doc!.returnedQty ?? 0));
  // A count at the annex (counted 1990) and an issue from the annex race with the approval: either the approval lands first (then the issue
  // sees 1990) or the issue moves the book and the approval is refused as stale. Never both against the old book.
  const cnt = (await ops.count('keeper2A', { storesLot: lot, requestKey: key('cnt'), location: 'annex', counted: 1990, reason: 'Mongo count' })).movement;
  const both = await Promise.allSettled([ops.decideCount('adminA', { movement: cnt.id, decision: 'approve', reason: 'Mongo approval' }),
    st.issue('keeperA', { storesLot: lot, requestKey: key('iss'), quantity: 100, location: 'annex' })]);
  doc = await db.collection(hospitalityCollections.storesLots).findOne({ id: lot });
  const approvedFirst = both[0].status === 'fulfilled';
  assert.equal(both[1].status, 'fulfilled');
  assert.equal(doc!.locations.annex, approvedFirst ? 1890 : 1900, JSON.stringify(both.map(b => b.status === 'rejected' ? (b.reason as Error).message : 'ok')));
  if (!approvedFirst) assert.equal((both[0] as PromiseRejectedResult).reason.message, 'count_stale');
  assert.equal(doc!.acceptedQty + (doc!.countAdjustedQty ?? 0), doc!.onHand + doc!.issuedQty + (doc!.returnedQty ?? 0));
  // Four racing acknowledgements of one issue by the kitchen lead: recorded once.
  const anIssue = (await db.collection(hospitalityCollections.storeIssues).findOne({ storesLotId: lot }))!;
  const acks = settle(await Promise.allSettled([1, 2, 3, 4].map(() => ops.acknowledge('kitchenA', { issue: anIssue.id, receivedQty: anIssue.quantity }))));
  assert.equal(acks.ok.length, 1, JSON.stringify(acks.errors));
  assert.ok(acks.errors.every(e => e === 'issue_already_acknowledged' || e === 'concurrent_change_retry'), JSON.stringify(acks.errors));
  assert.equal(await db.collection('staff_evidence').countDocuments({ action: 'stores.issue.acknowledge', outcome: 'allowed' }), 1);
});
await check('evidence chain verifies; every stores write has its event', async () => {
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const issues = await db.collection(hospitalityCollections.storeIssues).countDocuments({});
  assert.equal(events.filter(e => e.action === 'stores.issue.record' && e.outcome === 'allowed' && !e.detail?.replayed).length, issues);
  assert.equal(events.filter(e => e.action === 'kitchen.stock.from_stores').length, issues);
});

const chUrl = process.env.CLICKHOUSE_URL;
if (chUrl) await check('local ClickHouse mart: stores events reconcile with MongoDB per temple, allowed and refused', async () => {
  if (!['127.0.0.1', 'localhost'].includes(new URL(chUrl).hostname)) throw new Error('local ClickHouse only');
  const user = process.env.CLICKHOUSE_USER ?? 'default', password = process.env.CLICKHOUSE_PASSWORD ?? '';
  const chDb = 'myprayer_stores_mart_' + Date.now();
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
    const groups = rowsOf(await sql("SELECT institution, action, outcome, count() AS n FROM myprayer_audit_events FINAL WHERE action LIKE 'stores.%' OR action = 'kitchen.stock.from_stores' GROUP BY institution, action, outcome FORMAT JSONEachRow", chDb));
    const mongoGroups = (await db.collection('staff_evidence').aggregate([{ $match: { action: { $regex: '^(stores\\.|kitchen\\.stock\\.from_stores$)' } } },
      { $group: { _id: { i: '$institution', a: '$action', o: '$outcome' }, n: { $sum: 1 } } }]).toArray()).map(r => `${r._id.i ?? 'none'}|${r._id.a}|${r._id.o}|${r.n}`).sort();
    assert.deepEqual(groups.map(r => `${r.institution ?? 'none'}|${r.action}|${r.outcome}|${r.n}`).sort(), mongoGroups);
    assert.ok(groups.some(r => r.outcome === 'denied') && groups.some(r => r.outcome === 'allowed'));
    console.log(JSON.stringify({ clickhouse: (await sql('SELECT version()')).trim(), martEvents: final.length, storesGroups: groups.length,
      denied: groups.filter(r => r.outcome === 'denied').reduce((s, r) => s + Number(r.n), 0), allowed: groups.filter(r => r.outcome === 'allowed').reduce((s, r) => s + Number(r.n), 0) }));
  } finally { await sql('DROP DATABASE IF EXISTS ' + chDb).catch(() => undefined); }
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

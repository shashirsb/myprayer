// Local MongoDB replica-set validation for pre-GCP batch 8 (M11-02 partial-day windows and priest remuneration, M11-03 endowment sevas and
// seva materials, M12-01 repeat-failure notices). Development only: synthetic data in a throwaway database that is dropped at the end.
//   MONGODB_URI='mongodb://127.0.0.1:27317/?replicaSet=rs0&directConnection=true' node dev/mongo-batch8-check.ts
// Covers what the in-memory store cannot show: real concurrent transactions. Each race would, without the day fence, the open keys, the claim
// keys, the payout lease or the lot version fence, let two transactions both pass a read-only check and both commit.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import type { Endowment } from '../src/devotee-store.ts';
import { verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { addDays } from '../src/hospitality-core.ts';
import { hospitalityCollections, mongoHospitality } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { Ingredient, SanitationArea, SanitationRound, StoresLot } from '../src/hospitality-store.ts';
import { mongoOfferings } from '../src/offerings-mongo.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import { localPayoutProvider } from '../src/sanitation-simulators.ts';
import { istDay } from '../src/settlement.ts';
import { reconcileLot } from '../src/stores.ts';
import { mongoTicketing } from '../src/ticketing-mongo.ts';
import type { CatalogueItem } from '../src/ticketing.ts';
import { fixtureTemples } from './registry.ts';
import { fixtureSevas } from './rituals-demo.ts';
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
const dbName = 'myprayer_batch8_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  leadA: { personId: 'syn-ritual-lead', assignment: assignmentFor('ritual-lead', A) },
  officerA: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', A) },
  priestA: { personId: 'syn-priest-1', assignment: assignmentFor('ritual-worker', A) },
  accountantA: { personId: 'syn-accountant', assignment: assignmentFor('accountant', A) },
  financeA: { personId: 'syn-finance-approver', assignment: assignmentFor('finance-approver', A) },
  keeperA: { personId: 'syn-keeper', assignment: assignmentFor('asset-custodian', A) },
  supervisorA: { personId: 'syn-sanitation-supervisor', assignment: assignmentFor('module-supervisor', A) },
  cleanerA: { personId: 'syn-cleaner', assignment: assignmentFor('housekeeper', A) },
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator') },
  approver1: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
};
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
const workforce = async (institution: string) => Object.values(people).reduce((acc, p) => {
  const found = acc.find(a => a.personId === p.personId) ?? (acc.push({ personId: p.personId, enabled: true, assignments: [] }), acc.at(-1)!);
  if (p.assignment.institution === institution) found.assignments.push(p.assignment);
  return acc;
}, [] as { personId: string; enabled: boolean; assignments: Assignment[] }[]);
let offset = 0;
const clock = () => new Date(Date.now() + offset);
const evidence = await mongoEvidence(db);
const registryStore = await mongoRegistry(db, evidence);
await db.collection('temple_registry').insertMany(fixtureTemples(new Date().toISOString()).map(t => ({ ...t })));
const ticketingStore = await mongoTicketing(db, evidence);
const offeringStore = await mongoOfferings(db, evidence);
const items = new Map<string, CatalogueItem>();
const fx = fixtureSevas(items, [A, B].map(t => ({ id: t.institution, stateScope: 'syn-state', jurisdiction: t.jurisdiction })));
await db.collection('ticketing_items').insertMany([...items.values()].map(i => ({ ...i })));
const store = await mongoHospitality(db, evidence, clock);
const payout = localPayoutProvider(clock);
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, evidenceLog: evidence, workforce: workforce as never, sanitationPayout: payout,
  catalogue: { item: id => ticketingStore.item(id), list: scope => ticketingStore.list(scope), definition: id => offeringStore.definition(id), revisions: it => ticketingStore.revisions(it) } });
const ops = services.ritualOps, m = services.rituals;
const C = hospitalityCollections;
for (const t of [A, B]) for (const module of ['rituals', 'sanitation']) {
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module, state: 'active', reason: 'Synthetic module change' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}
const S = { rudra: fx[A.institution]['Rudrabhisheka (synthetic)'], archane: fx[A.institution]['Sahasranama archane (synthetic)'] };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const today = istDay(clock());
const conflictish = (e: string) => e === 'transaction_conflict' || e === 'retry_exhausted';

await check('M11-02 racing overlapping windows on one day: one window', async () => {
  const day = addDays(today, 3);
  const r = settle(await Promise.allSettled(Array.from({ length: 6 }, (_, i) => ops.declareWindow('officerA', { requestKey: key('win'), day, from: `0${6 + (i % 3)}:00`.slice(-5), to: '10:00', category: 'grahana', reason: 'Synthetic window race' }))));
  assert.equal(r.ok.length, 1, r.errors.join());
  assert.ok(r.errors.every(e => e === 'window_overlaps_window' || conflictish(e)), r.errors.join());
  const doc = await db.collection(C.ritualDays).findOne({ institution: A.institution, day });
  assert.equal((doc?.windows ?? []).filter((w: { lifted?: unknown }) => !w.lifted).length, 1);
});
await check('M11-02 window against scheduling, raced: never a window over a scheduled ritual', async () => {
  for (let round = 0; round < Number(process.env.B8_ROUNDS ?? 5); round++) {
    const day = addDays(today, 5 + round);
    await Promise.allSettled([
      ops.declareWindow('officerA', { requestKey: key('win'), day, from: '09:00', to: '10:00', category: 'grahana', reason: 'Synthetic window vs schedule' }),
      m.schedule('leadA', { requestKey: key('rit'), seva: S.archane.id, date: day, start: '09:30', durationMinutes: '30' }),
    ]);
    const doc = await db.collection(C.ritualDays).findOne({ institution: A.institution, day });
    const windows = (doc?.windows ?? []).filter((w: { lifted?: unknown }) => !w.lifted);
    const scheduled = await db.collection(C.ritualOccurrences).countDocuments({ institution: A.institution, day, status: 'scheduled' });
    assert.ok(!(windows.length && scheduled), `round ${round}: window ${windows.length}, scheduled ${scheduled}`);
  }
});
let rateId = '';
await check('M11-02 racing rate proposals for one seva: one open proposal; approved by a second person', async () => {
  const r = settle(await Promise.allSettled(Array.from({ length: 6 }, () => ops.proposeRate('officerA', { requestKey: key('rrt'), seva: S.rudra.id, amount: '501', effectiveFrom: today, reason: 'Synthetic rate race' }))));
  assert.equal(r.ok.length, 1, r.errors.join());
  assert.ok(r.errors.every(e => e === 'rate_proposal_open' || conflictish(e)), r.errors.join());
  rateId = r.ok[0].rate.id;
  const d = settle(await Promise.allSettled([0, 1, 2].map(() => ops.decideRate('financeA', { rate: rateId, outcome: 'approved', note: 'Synthetic decision race' }))));
  assert.equal(d.ok.length, 1, d.errors.join());
  assert.equal(await db.collection(C.ritualRates).countDocuments({ institution: A.institution, status: 'approved' }), 1);
});
let statementId = '';
await check('M11-02 racing statement preparations: one statement per priest and month; one claim per ritual', async () => {
  const day = addDays(today, 1);
  const o = (await m.schedule('leadA', { requestKey: key('rit'), seva: S.rudra.id, date: day, start: '07:00', durationMinutes: '60' })).occurrences[0];
  await m.assign('leadA', { occurrence: o.id, priest: 'syn-priest-1', requestKey: key('asg') });
  offset = Date.parse(day + 'T07:10:00+05:30') - Date.now();
  await m.fulfil('priestA', { occurrence: o.id, requestKey: key('ful'), note: 'Performed (synthetic)' });
  const month = day.slice(0, 7);
  const next = new Date(Date.parse(month + '-01T12:00:00+05:30')); next.setUTCMonth(next.getUTCMonth() + 1); next.setUTCDate(2);
  offset = next.getTime() - Date.now();
  const r = settle(await Promise.allSettled(Array.from({ length: 6 }, () => ops.prepareStatement('accountantA', { requestKey: key('prm'), priest: 'syn-priest-1', month }))));
  assert.equal(r.ok.length, 1, r.errors.join());
  assert.ok(r.errors.every(e => e === 'statement_already_open' || e === 'nothing_to_pay' || conflictish(e)), r.errors.join());
  statementId = r.ok[0].statement.id;
  assert.equal(await db.collection(C.ritualStatements).countDocuments({ institution: A.institution, month }), 1);
  assert.equal(await db.collection(C.ritualPayClaims).countDocuments({ key: o.id }), 1);
});
await check('M11-02 racing payout releases: one provider payment, one journal entry; reconciliation holds', async () => {
  await ops.decideStatement('financeA', { statement: statementId, outcome: 'approved', note: 'Synthetic approval' });
  const r = settle(await Promise.allSettled(Array.from({ length: 6 }, () => ops.releasePayout('accountantA', { statement: statementId }))));
  assert.ok(r.ok.length >= 1, r.errors.join());
  await ops.sweep();
  const st = await db.collection(C.ritualStatements).findOne({ id: statementId });
  assert.equal(st?.status, 'paid');
  assert.equal([...payout.payments.values()].filter(p => p.key === statementId).length, 1, 'one provider payment');
  assert.equal(await db.collection(C.ritualJournal).countDocuments({ institution: A.institution }), 1);
  const rec = await ops.reconcile(A.institution) as Record<string, unknown>;
  assert.deepEqual([rec.journalEqualsPaid, rec.claimsMatchLines, rec.providerLedgerEqualsPaid], [true, true, true], JSON.stringify(rec));
});
await check('M11-03 racing endowment generation: one ritual per obligation day', async () => {
  offset = 0;
  const at = clock().toISOString();
  const e: Endowment = { id: randomUUID(), institution: A.institution, jurisdiction: A.jurisdiction, number: 'SYN/END/M1', requestKey: key('end'), fingerprint: 'syn', fund: 'general', corpusMinor: 1_000_000,
    donorMasked: 'S•••• D••••', obligation: { text: 'Monthly Rudrabhisheka (synthetic)', every: 'month', day: Number(addDays(today, 10).slice(8, 10)) > 28 ? 1 : Number(addDays(today, 10).slice(8, 10)) },
    status: 'funded', proposedBy: 'syn', proposedAt: at, performances: [], version: 1, history: [], policy: { version: 'ds', source: 'demo-default' }, synthetic: true } as Endowment;
  await db.collection(C.endowments).insertOne({ ...e });
  const link = (await ops.linkEndowment('leadA', { requestKey: key('esv'), endowment: e.id, seva: S.rudra.id, start: '05:30', durationMinutes: '30' })).link;
  const dup = settle(await Promise.allSettled([0, 1, 2].map(() => ops.linkEndowment('leadA', { requestKey: key('esv'), endowment: e.id, seva: S.rudra.id, start: '05:30', durationMinutes: '30' }))));
  assert.equal(dup.ok.length, 0, 'already linked');
  await Promise.allSettled(Array.from({ length: 5 }, () => ops.generate('leadA', { link: link.id })));
  const after = await db.collection(C.ritualEndowmentLinks).findOne({ id: link.id });
  const days = (after?.dues ?? []).filter((d: { outcome: string }) => d.outcome === 'scheduled').map((d: { day: string }) => d.day);
  assert.ok(days.length >= 1, 'due days scheduled');
  for (const d of days) assert.equal(await db.collection(C.ritualOccurrences).countDocuments({ institution: A.institution, day: d, itemId: S.rudra.id, start: '05:30', status: 'scheduled' }), 1, d);
});
await check('M11-03 racing material issues against one lot: stock never negative; the lot reconciles', async () => {
  const at = clock().toISOString();
  const ing: Ingredient = { id: randomUUID(), institution: A.institution, jurisdiction: A.jurisdiction, code: 'CAMPHOR', name: 'Camphor (synthetic)', unit: 'piece', status: 'active', createdBy: 'syn', createdAt: at, synthetic: true };
  const lot = { id: randomUUID(), institution: A.institution, jurisdiction: A.jurisdiction, ingredientId: ing.id, ingredientName: ing.name, unit: 'piece', supplierLot: 'SYN-1', supplier: 'Synthetic', acceptedQty: 9, issuedQty: 0,
    onHand: 9, status: 'available', receipts: [{ receiptId: randomUUID(), number: 'SYN/GRN/1', requestId: randomUUID(), requestNumber: 'SYN/PR/1', supplierRef: 'SYN', quantity: 9, at }], issues: [], version: 1, createdAt: at, synthetic: true } as StoresLot;
  await db.collection(C.ingredients).insertOne({ ...ing }); await db.collection(C.storesLots).insertOne({ ...lot });
  await ops.setMaterial('officerA', { seva: S.archane.id, ingredient: ing.id, perPerformance: '2' });
  const occ = (await m.schedule('leadA', { requestKey: key('rit'), seva: S.archane.id, date: addDays(today, 1), start: '18:00', durationMinutes: '30' })).occurrences[0];
  const r = settle(await Promise.allSettled(Array.from({ length: 8 }, () => ops.issueMaterial('keeperA', { requestKey: key('rmi'), occurrence: occ.id, ingredient: ing.id, storesLot: lot.id, quantity: '2', note: 'Synthetic race issue' }))));
  const l = await db.collection(C.storesLots).findOne({ id: lot.id }, { projection: { _id: 0 } }) as unknown as StoresLot;
  assert.ok(l.onHand >= 0, 'never negative');
  assert.equal(r.ok.length, 4, r.errors.join());
  assert.ok(r.errors.every(e => e === 'insufficient_stores_stock' || conflictish(e)), r.errors.join());
  assert.deepEqual([l.onHand, l.ritualIssuedQty], [1, 8]);
  assert.equal(await db.collection(C.ritualMaterialIssues).countDocuments({ storesLotId: lot.id }), 4);
  assert.equal(reconcileLot(l, null, []).ok, true);
});
await check('M12-01 racing repeat-failure sweeps: one notice per recipient and repeat; the location report counts it', async () => {
  const at = clock().toISOString();
  const area: SanitationArea = { id: randomUUID(), institution: A.institution, jurisdiction: A.jurisdiction, code: 'N-1', name: 'North toilets (synthetic)', category: 'toilets', location: 'North gate', checklistCode: 'TOILET',
    roomIds: [], assetIds: [], status: 'active', version: 1, requestKey: key('area'), fingerprint: 'syn', createdBy: 'syn', createdAt: at, history: [], policy: { version: 'sn', source: 'demo-default' } as never, synthetic: true };
  await db.collection(C.sanitationAreas).insertOne({ ...area });
  const round = (i: number): SanitationRound => ({ id: randomUUID(), institution: A.institution, jurisdiction: A.jurisdiction, number: 'SYN/SAN/' + i, seq: i, requestKey: key('rnd'), fingerprint: 'syn', areaId: area.id, areaCode: area.code,
    areaName: area.name, category: 'toilets', checklistId: 'syn', checklistCode: 'TOILET', checklistVersion: 1, checksum: 'syn', items: [{ ref: 'i1', text: 'Taps working', critical: false, photo: false }],
    day: today, start: `0${6 + i}:00`.slice(-5), startsAt: at, dueAt: at, slotKey: key('slot'), status: 'closed', previousAssignees: [], actionIds: [], reopenings: [],
    inspections: [{ kind: 'inspection', by: 'syn', role: 'module-supervisor', at, outcome: 'fail', results: [{ ref: 'i1', result: 'fail', severity: 'minor' }] }] } as unknown as SanitationRound);
  await db.collection(C.sanitationRounds).insertMany([round(1), round(2)].map(r => ({ ...r })));
  const r = settle(await Promise.allSettled(Array.from({ length: 4 }, () => services.sanitationInsights.sweep())));
  assert.equal(r.errors.length, 0, r.errors.join());
  const notes = await db.collection(C.ritualNotifications).countDocuments({ institution: A.institution, kind: 'repeat_failure' });
  assert.equal(notes, 2, 'the supervisor and the executive officer, once each');
  assert.equal(r.ok.reduce((s, x) => s + x.notified, 0), 2);
  const rep = await services.sanitationInsights.locations('supervisorA');
  assert.deepEqual([rep.locations.length, rep.repeats.length, rep.repeats[0].failures], [1, 1, 2]);
});
await check('Evidence chain verifies after the races; every refused race attempt is evidenced, none for temple B', async () => {
  const all = await evidence.all();
  assert.equal(verifyChain(all).ok, true);
  assert.ok(all.some(e => e.action === 'ritual.window.declare' && e.outcome === 'denied'));
  assert.equal(all.filter(e => e.action.startsWith('ritual.') && e.institution === B.institution && e.outcome === 'allowed' && !e.action.startsWith('ritual.module')).length, 0);
});

await client.db(dbName).dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

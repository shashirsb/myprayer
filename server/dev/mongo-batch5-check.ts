// Local MongoDB replica-set validation for pre-GCP batch 5 (M09 lease lifecycle and revenue office, M10 devotee support). Development only:
// synthetic data in a throwaway database that is dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true' node dev/mongo-batch5-check.ts
// Covers what the in-memory store cannot show: real concurrent transactions on the new collections (estate_lifecycle_records,
// grievance_support_records) and their partial unique indexes — racing bids, auction opens, deposit receipts, late fees, statement imports and
// journal exports; racing claims, releases, feedback, appeals, one-time-code checks and public submissions from one source — plus temple
// isolation and evidence without personal data.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { localAccountsSandbox } from '../src/hospitality-accounts.ts';
import { verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { addMonths, monthOf } from '../src/estate.ts';
import { hospitalityCollections, mongoHospitality } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import { localSmsProvider } from '../src/sanitation-simulators.ts';
import { istDay } from '../src/settlement.ts';
import { fixtureTemples } from './registry.ts';
import { assignmentFor, state, temples } from './roster.ts';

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
const db = client.db('myprayer_batch5_check_' + Date.now());
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: db.databaseName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => ({ ...assignmentFor(role, { institution: state, ...(jurisdiction ? { jurisdiction } : {}) }), id: role + '@' + (jurisdiction ?? 'state') });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  clerkA: { personId: 'syn-estate-clerk', assignment: assignmentFor('asset-custodian', A) },
  approverA: { personId: 'syn-administrator', assignment: assignmentFor('appointed-administrator', A) },
  accountantA: { personId: 'syn-accountant', assignment: assignmentFor('accountant', A) },
  accountantA2: { personId: 'syn-accountant-2', assignment: assignmentFor('accountant', A) },
  clerkB: { personId: 'syn-estate-clerk-b', assignment: assignmentFor('asset-custodian', B) },
  deskA: { personId: 'syn-helpdesk', assignment: assignmentFor('helpdesk-operator', A) },
  deskA2: { personId: 'syn-helpdesk-2', assignment: assignmentFor('helpdesk-operator', A) },
  deskB: { personId: 'syn-helpdesk-b', assignment: assignmentFor('helpdesk-operator', B) },
  operator: { personId: 'syn-registry-operator', assignment: assignmentFor('registry-operator', { institution: state }) },
  approver1: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
};
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
const evidence = await mongoEvidence(db);
const registryStore = await mongoRegistry(db, evidence);
await db.collection('temple_registry').insertMany(fixtureTemples(new Date(Date.now() - 2 * 86_400_000).toISOString()).map(t => ({ ...t })));
const clock = () => new Date();
const store = await mongoHospitality(db, evidence, clock);
const sms = localSmsProvider(clock);
const sandbox = localAccountsSandbox();
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, evidenceLog: evidence, grievanceKey: Buffer.alloc(32, 5), ritualDelivery: sms, destination: sandbox } as never);
const { estate: m, estateLifecycle: L, estateRevenue: R, grievances: g, support: S } = services;
const C = hospitalityCollections as Record<string, string>;
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
const race = async <T>(k: number, run: (i: number) => Promise<T>) => settle(await Promise.allSettled(Array.from({ length: k }, (_, i) => run(i))));
let n = 0;
const key = (p: string) => `${p}-b5-${Date.now()}-${++n}`;
const month = monthOf(istDay(new Date()));
for (const t of [A, B]) for (const module of ['estate', 'grievances'] as const) {
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module, state: 'active', reason: 'Batch 5 check activation' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}
let ref = 0;
const property = async (clerk = 'clerkA') => (await m.registerProperty(clerk, { requestKey: key('prp'), reference: 'SYN-B5-' + (++ref), name: 'Batch 5 shop ' + ref, kind: 'shop', location: 'Car street (synthetic)' })).property;
const activeLease = async () => {
  const p = await property();
  const { lease } = await m.proposeLease('clerkA', { property: p.id, requestKey: key('lse'), lesseeName: 'Synthetic Lessee ' + ref, rent: '4500', startMonth: addMonths(month, -3), termMonths: 12, dueDay: 5, purpose: 'Synthetic shop' });
  await m.decideLease('approverA', { lease: lease.id, decision: 'approve', reason: 'Synthetic approval' });
  return lease;
};

await check('M09-01 racing auction opens on one property: one open auction (partial unique index); racing equal bids: one wins', async () => {
  const p = await property();
  const today = istDay(new Date());
  const opens = await race(6, () => L.openAuction('clerkA', { property: p.id, requestKey: key('auc'), reserveRent: '5000', purpose: 'Shop', startMonth: addMonths(month, 1), termMonths: '11', closesOn: today }));
  assert.equal(opens.ok.length, 1, JSON.stringify(opens.errors)); assert.ok(opens.errors.every(e => e === 'auction_already_open'), opens.errors.join(','));
  const auction = (opens.ok[0] as { record: { id: string } }).record;
  const bids = await race(6, i => L.recordBid('clerkA', { auction: auction.id, requestKey: key('bid'), bidderName: 'Synthetic Bidder ' + i, amount: '5000' }));
  assert.equal(bids.ok.length, 1, JSON.stringify(bids.errors));
  const doc = await db.collection(C.estateRecords).findOne({ id: auction.id });
  assert.equal(doc!.data.bids.length, 1);
});
await check('M09-01 racing deposit receipts: received once, one journal entry; temple B refused', async () => {
  const lease = await activeLease();
  const { deposit } = await L.demandDeposit('clerkA', { lease: lease.id, requestKey: key('dep') });
  const got = await race(5, () => L.receiveDeposit('accountantA', { deposit: deposit.id, requestKey: key('dpr'), mode: 'cash' }));
  assert.equal(got.ok.length, 1, JSON.stringify(got.errors));
  const entries = await db.collection(C.estateJournal).countDocuments({ 'refs.deposit': deposit.id });
  assert.equal(entries, 1);
  await assert.rejects(L.receiveDeposit('clerkB', { deposit: deposit.id, requestKey: key('dpr'), mode: 'cash' }), (e: unknown) => e instanceof AccessError && e.status === 403);
});
await check('M09-02 racing late-fee assessments on one demand: one charge (dedupe index)', async () => {
  const lease = await activeLease();
  const { demand } = await m.raiseDemand('clerkA', { lease: lease.id, period: addMonths(month, -3), requestKey: key('dmd') });
  const fees = await race(5, () => L.assessLateFee('clerkA', { demand: demand.id, requestKey: key('chg') }));
  assert.equal(await db.collection(C.estateRecords).countDocuments({ type: 'charge', demandId: demand.id }), 1, JSON.stringify(fees.errors));
});
await check('M09-03 racing statement imports and journal exports: one statement per reference; each entry sent once', async () => {
  const imports = await race(4, () => R.importStatement('accountantA', { requestKey: key('stm'), statementRef: 'SYN-STMT-RACE', lines: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10) + ',10.00,UNKNOWN,Charges' }));
  assert.equal(imports.ok.length, 1, JSON.stringify(imports.errors));
  const exports = await race(5, () => R.exportJournal('accountantA', { requestKey: key('exp') }));
  const sentIds = (await db.collection(C.estateRecords).find({ type: 'export', status: 'sent' }).toArray()).flatMap(x => x.data.entryIds);
  assert.equal(new Set(sentIds).size, sentIds.length, 'no entry in two exports'); assert.ok(exports.ok.length >= 1, JSON.stringify(exports.errors));
  assert.equal(await db.collection(C.estateJournal).countDocuments({ institution: A.institution, exportId: { $exists: false } }), 0);
});

// ---- M10 ----
const phone = '9876501234';
const record = async (fields: Record<string, unknown> = {}) => (await g.recordForDevotee('deskA', { requestKey: key('grv'), channel: 'help-desk', language: 'en', category: 'darshan',
  description: 'SYNTHETIC-SECRET the queue display showed the wrong waiting time.', contactKind: 'phone', contact: phone, consent: 'yes', ...fields })).case;
const resolveDirect = async (id: string) => {
  const c = (await db.collection(C.grievances).findOne({ id }))!;
  const at = new Date().toISOString();
  await db.collection(C.grievances).updateOne({ id }, { $set: { status: 'resolved', version: c.version + 1, response: { requestKey: key('r'), text: 'Synthetic answer', by: 'syn-officer', role: 'grievance-officer', at, withinDeadline: true },
    resolution: { requestKey: key('z'), outcome: 'resolved', summary: 'Synthetic resolution', by: 'syn-officer', role: 'grievance-officer', at } } });
};
const codeA = (await registryStore.temple(A.institution))!.registryCode;
await check('M10-01 racing claims and releases of one valuable: one claim, one release, never by the claimant', async () => {
  const { item } = await S.recordFoundItem('deskA', { requestKey: key('fnd'), description: 'Gold ring', category: 'jewellery', foundAt: 'Shrine steps', storage: 'Strong room' });
  const claims = await race(4, i => S.claimItem(i % 2 ? 'deskA2' : 'deskA', { item: item.id, claimantName: 'Synthetic Owner ' + i, descriptionMatched: 'yes', identityKind: 'known-to-staff', identityChecked: 'yes' }));
  assert.equal(claims.ok.length, 1, JSON.stringify(claims.errors));
  const claimedBy = (await db.collection(C.supportRecords).findOne({ id: item.id }))!.data.claim.by;
  const other = claimedBy === 'syn-helpdesk' ? 'deskA2' : 'deskA';
  const releases = await race(4, () => S.releaseItem(other, { item: item.id }));
  assert.equal(releases.ok.length, 1, JSON.stringify(releases.errors));
  assert.equal((await db.collection(C.supportRecords).findOne({ id: item.id }))!.status, 'handed_over');
  await assert.rejects(S.claimItem('deskB', { item: item.id, claimantName: 'X Y', descriptionMatched: 'yes', identityKind: 'known-to-staff', identityChecked: 'yes' }), (e: unknown) => e instanceof AccessError && e.status === 403);
});
await check('M10-02 racing feedback and appeals on one resolved case: one feedback, one appeal reopening the case once', async () => {
  const c = await record();
  await resolveDirect(c.id);
  const auth = { reference: c.number, accessCode: g.accessCode(c.id) };
  const fb = await race(5, () => S.feedbackPublic(codeA, { ...auth, rating: '4' }));
  assert.equal(fb.ok.length, 1, JSON.stringify(fb.errors));
  const appeals = await race(5, () => S.appealPublic(codeA, { ...auth, requestKey: key('apl'), reason: 'Synthetic appeal reason for the race check' }));
  assert.equal(appeals.ok.length, 1, JSON.stringify(appeals.errors));
  const after = (await db.collection(C.grievances).findOne({ id: c.id }))!;
  assert.deepEqual([after.status, after.appeals, after.excludedOfficers], ['new', 1, ['syn-officer']]);
});
await check('M10-03 racing checks of one one-time code: used once; the code is stored only as a hash', async () => {
  const c = await record();
  await S.requestCode(codeA, { reference: c.number, purpose: 'status' });
  const text = [...sms.messages.values()].at(-1)!.body;
  const code = /is (\d{6})/.exec(text)![1];
  const checks = await race(5, () => S.verifyCode(codeA, { reference: c.number, purpose: 'status', code }));
  assert.equal(checks.ok.length, 1, JSON.stringify(checks.errors));
  const raw = JSON.stringify(await db.collection(C.supportRecords).find({ type: 'challenge' }).toArray());
  assert.ok(!raw.includes(code));
});
await check('M10-02 racing public submissions from one source: never more than the hourly limit', async () => {
  const codeB = (await registryStore.temple(B.institution))!.registryCode;
  const runs = await race(10, i => S.guardPublicIntake(codeB, { requestKey: key('pub'), language: 'en', category: 'darshan', description: 'Synthetic distinct complaint number ' + i + ' about the hall.' }, { address: '10.0.0.9' }));
  assert.equal(runs.ok.length, 5, JSON.stringify(runs.errors)); assert.ok(runs.errors.every(e => e === 'too_many_complaints'), runs.errors.join(','));
});
await check('evidence: chain intact; no phone numbers, complaint text, codes or names in batch 5 events', async () => {
  const events = (await evidence.all()).filter(e => /^(estate|grievance)\./.test(e.action));
  const raw = JSON.stringify(events);
  assert.ok(!raw.includes(phone) && !raw.includes('SYNTHETIC-SECRET') && !raw.includes('Synthetic Owner'));
  assert.ok((await verifyChain(await evidence.all())).ok !== false);
  assert.ok(events.some(e => e.outcome === 'denied'));
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

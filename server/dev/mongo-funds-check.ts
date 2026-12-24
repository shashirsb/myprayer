// Local MongoDB replica-set validation for fund collection (donations, reconciliation, hundi). Development only: synthetic data in a
// throwaway database that is dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-funds-check.ts
// Covers what the in-memory store cannot show: unique indexes under real concurrency, transactions that abort with their evidence,
// forced interleavings (a transaction paused before commit while a competitor runs), gapless numbering and the evidence chain.
import assert from 'node:assert/strict';
import { Long, MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { verifyChain } from '../src/evidence.ts';
import type { EvidenceEvent } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { fundCollections, mongoFunds } from '../src/funds-mongo.ts';
import { makeFunds } from '../src/funds.ts';
import { makeHundi } from '../src/hundi.ts';
import { makeFundCorrections } from '../src/fund-corrections.ts';
import { makeFundCertificates } from '../src/fund-certificates.ts';
import { makeFundValuables } from '../src/fund-valuables.ts';
import { makeFundAlerts } from '../src/fund-alerts.ts';
import { makeFundImages } from '../src/fund-images.ts';
import { makeFundBooks, migrateFunds } from '../src/fund-books.ts';
import { trialBalance } from '../src/fund-ledger.ts';
import { s3ConfigFromEnv, s3ObjectStore } from '../src/object-store.ts';
import { encodeJpeg } from '../src/receipt-image-process.ts';
import { looksSynthetic } from '../src/fixture.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import { istDay } from '../src/settlement.ts';
import { localAccountsSandbox } from '../src/hospitality-accounts.ts';
import { fixtureTemples } from './registry.ts';
import { assignmentFor, temples } from './roster.ts';
import { fundPolicyFixtures } from './fund-policy-fixtures.ts';

if (process.env.MYPRAYER_ENVIRONMENT === 'production' || process.env.NODE_ENV === 'production') throw new Error('development only');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI required (a local replica set)');
const results: { name: string; ok: boolean; error?: string }[] = [];
const check = async (name: string, fn: () => Promise<void>) => {
  try { await fn(); results.push({ name, ok: true }); } catch (error) { results.push({ name, ok: false, error: String((error as Error).stack ?? error).slice(0, 700) }); }
};
const client = new MongoClient(uri);
await client.connect();
const hello = await client.db('admin').command({ hello: 1 });
assert.ok(hello.setName, 'MONGODB_URI must point at a replica set');
const dbName = 'myprayer_funds_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => ({ ...assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) }) });
const actors: Record<string, unknown> = {
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator'), synthetic: true },
  approver: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1'), synthetic: true },
  counterA: { personId: 'syn-donation-counter-worker', assignment: assignmentFor('donation-counter-worker', A), synthetic: true },
  counterB: { personId: 'syn-donation-counter-worker-b', assignment: assignmentFor('donation-counter-worker', B), synthetic: true },
  accountantA: { personId: 'syn-accountant', assignment: assignmentFor('accountant', A), synthetic: true },
  reviewerA: { personId: 'syn-finance-approver', assignment: assignmentFor('finance-approver', A), synthetic: true },
  hundiA: { personId: 'syn-hundi-counter', assignment: assignmentFor('hundi-counter', A), synthetic: true },
  officerA: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', A), synthetic: true },
  selfWitness: { personId: 'syn-hundi-counter', assignment: assignmentFor('executive-officer', A), synthetic: true },
  custodianA: { personId: 'syn-asset-custodian', assignment: assignmentFor('asset-custodian', A), synthetic: true },
  custodian2A: { personId: 'syn-asset-custodian-2', assignment: assignmentFor('asset-custodian', A), synthetic: true },
  valuerA: { personId: 'syn-asset-valuer', assignment: assignmentFor('asset-valuer', A), synthetic: true },
  ministryFinance: { personId: 'syn-ministry-finance-reviewer', assignment: ministry('ministry-finance-reviewer'), synthetic: true },
};
const access = {
  activeActor: async (session: string) => actors[session] as never,
  // Development-shortcut equivalent for these checks (the real face step-up is exercised by the server tests and Chrome).
  requireFreshVerification: async () => ({ actor: 'x', bypass: true }),
};
// Pause hook: when armed, the next fund transaction waits before committing until released (forced interleaving).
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
const store = await mongoFunds(db, evidence, () => new Date(), { async beforeCommit() { const a = armed; if (a) { armed = null; a.reached(); await a.release; } } });
const options = { registry: registryStore, policies: fundPolicyFixtures };
const funds = makeFunds(store, access as never, options), hundi = makeHundi(store, access as never, options);
const corrections = makeFundCorrections(store, access as never, options), certificates = makeFundCertificates(store, access as never, options);
const fundSandbox = localAccountsSandbox();
const valuables = makeFundValuables(store, access as never, options), books = makeFundBooks(store, access as never, { ...options, destination: fundSandbox });
const alertLog: Record<string, unknown>[] = [];
const alerts = makeFundAlerts(store, access as never, { ...options, alertLog: line => { alertLog.push(line); } });
// Private S3-compatible object storage on loopback (optional here; the image check is reported as skipped without it).
const s3 = s3ConfigFromEnv(process.env, true);
const images = makeFundImages(store, access as never, { ...options, ...(s3 ? { images: s3ObjectStore(s3) } : {}) });
const today = istDay(new Date());
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };

await check('module activation (two people) and the gate', async () => {
  await refused(funds.issueDonation('counterA', { requestKey: 'mongo-key-00000', fund: 'general', amount: '1', mode: 'cash', donorKind: 'anonymous' }), 'funds_module_not_active');
  for (const temple of [A.institution, B.institution]) {
    const change = await funds.proposeModule('operator', { temple, state: 'active', reason: 'Synthetic activation' });
    await funds.decideModule('approver', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
  }
  assert.equal((await store.get('modules', A.institution))?.state, 'active');
});
await check('idempotent issue under concurrency: one receipt, gapless numbering, one donor record', async () => {
  const body = { requestKey: 'mongo-key-00001', fund: 'general', amount: '501', mode: 'cash', donorKind: 'named', donor: { name: 'Synthetic Mongo Donor' } };
  const all = await Promise.allSettled(Array.from({ length: 8 }, () => funds.issueDonation('counterA', body)));
  const ok = all.filter(r => r.status === 'fulfilled').map(r => (r as PromiseFulfilledResult<Awaited<ReturnType<typeof funds.issueDonation>>>).value);
  assert.equal(ok.length, 8);
  assert.equal(new Set(ok.map(r => r.receipt.id)).size, 1);
  assert.equal(ok.filter(r => !r.replayed).length, 1);
  assert.equal(await db.collection(fundCollections.donations).countDocuments({ requestKey: body.requestKey }), 1);
  assert.equal(await db.collection(fundCollections.donors).countDocuments({}), 1);
  const second = await funds.issueDonation('counterA', { ...body, requestKey: 'mongo-key-00002' });
  assert.equal(second.receipt.seq, 2, 'no number burned by the retries');
  await refused(funds.issueDonation('counterA', { ...body, amount: '502' }), 'request_key_reused');
});
await check('receipt series: boundaries, exhaustion without wrapping, independence per temple and from e-tickets (Red Team Phase 4)', async () => {
  const series = 'DON-' + istDay(new Date()).slice(0, 4);
  const counter = db.collection('fund_receipt_counters');
  const idA = A.institution + '|' + series, idB = B.institution + '|' + series;
  const issue = (session: string, key: string) => funds.issueDonation(session, { requestKey: key, fund: 'general', amount: '10', mode: 'cash', donorKind: 'anonymous' });
  const stored = async (id: string) => (await counter.findOne({ _id: id as never }, { promoteLongs: false })) as { seq: unknown } | null;
  // 10 billion and beyond: the counter is a 64-bit integer, so the next number after 9,999,999,999 is 10,000,000,000 (11 digits, no truncation, no repeat).
  await counter.updateOne({ _id: idA as never }, { $set: { seq: Long.fromNumber(9_999_999_998) } });
  const a = (await issue('counterA', 'mongo-key-b0001')).receipt, b = (await issue('counterA', 'mongo-key-b0002')).receipt, c = (await issue('counterA', 'mongo-key-b0003')).receipt;
  assert.deepEqual([a.seq, b.seq, c.seq], [9_999_999_999, 10_000_000_000, 10_000_000_001]);
  assert.match(c.number, /\/DON-\d{4}\/10000000001$/);
  // Another temple keeps its own series (this one has issued only the receipts of the checks above).
  const other = (await issue('counterB', 'mongo-key-b0004')).receipt;
  assert.ok(other.seq < 100, 'temple B is unaffected by the size of temple A\'s series');
  assert.notEqual(other.number.split('/')[0], c.number.split('/')[0]);
  // The end of the safe range: the last number is issued, the next is refused, nothing is written and the counter keeps its value.
  await counter.updateOne({ _id: idA as never }, { $set: { seq: Long.fromNumber(Number.MAX_SAFE_INTEGER - 1) } });
  const last = (await issue('counterA', 'mongo-key-b0005')).receipt;
  assert.equal(last.seq, Number.MAX_SAFE_INTEGER);
  const before = await db.collection(fundCollections.donations).countDocuments({});
  await refused(issue('counterA', 'mongo-key-b0006'), 'receipt_series_exhausted');
  assert.equal(await db.collection(fundCollections.donations).countDocuments({}), before, 'no receipt written when the series is exhausted');
  // Past the 64-bit end MongoDB itself refuses the increment: no wrap to a negative or repeated number.
  await counter.updateOne({ _id: idA as never }, { $set: { seq: Long.MAX_VALUE } });
  await refused(issue('counterA', 'mongo-key-b0007'), 'receipt_series_exhausted');
  const end = await stored(idA);
  assert.ok(Long.isLong(end!.seq) && end!.seq.equals(Long.MAX_VALUE), 'counter keeps its value after the refused increment');
  // A negative counter (corruption) is refused rather than issued from.
  await counter.updateOne({ _id: idA as never }, { $set: { seq: Long.fromNumber(-5) } });
  await refused(issue('counterA', 'mongo-key-b0008'), 'receipt_series_exhausted');
  // Duplicate detection: the unique index refuses a second receipt with the same number even if a counter is set back.
  await counter.updateOne({ _id: idA as never }, { $set: { seq: Long.fromNumber(9_999_999_999) } });
  await refused(issue('counterA', 'mongo-key-b0009'), 'concurrent_change_retry');   // the unique number index refuses the repeat; nothing is written
  assert.equal(await db.collection(fundCollections.donations).countDocuments({ number: a.number }), 1);
  // Independent of e-tickets: tickets use their own counters (collections and keys), never the fund receipt counter.
  assert.equal(await db.collection('ticket_counters').countDocuments({ '_id.offeringId': { $exists: true }, 'last': { $exists: true }, '_id.institution': A.institution, 'code': 'DON' }), 0);
  assert.ok(await counter.findOne({ _id: idB as never }), 'temple B has its own counter document');
  await counter.updateOne({ _id: idA as never }, { $set: { seq: Long.fromNumber(10_000_000_001) } });
  await counter.updateOne({ _id: idB as never }, { $set: { seq: Long.fromNumber(2) } });
});
await check('remittance race (forced interleaving): a receipt joins one remittance only', async () => {
  const r = (await funds.issueDonation('counterA', { requestKey: 'mongo-key-00003', fund: 'general', amount: '300', mode: 'cash', donorKind: 'anonymous' })).receipt;
  const gate = pause();
  const first = funds.recordRemittance('accountantA', { reference: 'MONGO-RACE-1', kind: 'bank_deposit', depositedOn: today, amount: '300', receipts: [r.id] });
  await gate.at;   // the first transaction has claimed the receipt and waits before committing
  const second = funds.recordRemittance('accountantA', { reference: 'MONGO-RACE-2', kind: 'bank_deposit', depositedOn: today, amount: '300', receipts: [r.id] });
  setTimeout(() => gate.release(), 300);
  const [x, y] = await Promise.allSettled([first, second]);
  assert.equal(x.status, 'fulfilled');
  assert.equal(y.status, 'rejected');
  assert.equal((y as PromiseRejectedResult).reason.message, 'receipt_already_remitted');
  assert.equal(await db.collection(fundCollections.remittances).countDocuments({ receiptIds: r.id }), 1);
  await refused(funds.recordRemittance('accountantA', { reference: 'MONGO-RACE-1', kind: 'bank_deposit', depositedOn: today, amount: '1', receipts: [r.id] }), 'receipt_already_remitted');
});
await check('variance review: the preparer is refused, an independent reviewer decides; evidence rolls back with refused transactions', async () => {
  const r = (await funds.issueDonation('counterA', { requestKey: 'mongo-key-00004', fund: 'annadana', amount: '100', mode: 'cash', donorKind: 'anonymous' })).receipt;
  const rem = await funds.recordRemittance('accountantA', { reference: 'MONGO-VAR-1', kind: 'bank_deposit', depositedOn: today, amount: '99', receipts: [r.id] });
  assert.equal(rem.status, 'variance_review');
  const before = await db.collection('staff_evidence').countDocuments({ action: 'funds.remittance.accept' });
  await refused(funds.reviewRemittance('accountantA', { remittance: rem.id, decision: 'accept', reason: 'Self review attempt' }), 'permission_denied');
  assert.equal((await funds.reviewRemittance('reviewerA', { remittance: rem.id, decision: 'accept', reason: 'Bank short one rupee' })).status, 'variance_accepted');
  await refused(funds.reviewRemittance('reviewerA', { remittance: rem.id, decision: 'accept', reason: 'Again' }), 'remittance_not_in_review');
  assert.equal(await db.collection('staff_evidence').countDocuments({ action: 'funds.remittance.accept' }), before + 1);
});
await check('hundi: racing opens, witness rules, racing finalizations; one reseal; matched remittance', async () => {
  const box = await hundi.registerBox('hundiA', { code: 'HB-MONGO', location: 'Synthetic gate', fund: 'general', seal: 'SEAL-M-1' });
  const opens = await Promise.allSettled([0, 1, 2].map(i => hundi.open('hundiA', { box: box.id, requestKey: 'mongo-hun-0000' + i, sealFound: 'SEAL-M-1', sealIntact: 'yes' })));
  assert.equal(opens.filter(o => o.status === 'fulfilled').length, 1);
  assert.ok(opens.filter(o => o.status === 'rejected').every(o => (o as PromiseRejectedResult).reason.message === 'box_already_open'));
  const opening = (opens.find(o => o.status === 'fulfilled') as PromiseFulfilledResult<Awaited<ReturnType<typeof hundi.open>>>).value.opening;
  await hundi.count('hundiA', { opening: opening.id, lines: { n500: '4', c5: '3' } });
  await refused(hundi.witness('selfWitness', { opening: opening.id, decision: 'attest', observedTotal: '2015' }), 'self_witness_refused');
  await hundi.witness('officerA', { opening: opening.id, decision: 'attest', observedTotal: '2015' });
  const finals = await Promise.allSettled([hundi.finalize('hundiA', { opening: opening.id, newSeal: 'SEAL-M-2' }), hundi.finalize('hundiA', { opening: opening.id, newSeal: 'SEAL-M-3' })]);
  assert.equal(finals.filter(f => f.status === 'fulfilled').length, 1);
  const saved = await store.get('boxes', box.id);
  assert.equal(saved!.sealHistory.length, 2);
  assert.equal(saved!.openOpeningId, undefined);
  assert.equal((await hundi.remit('accountantA', { opening: opening.id, reference: 'MONGO-HUN-DEP', depositedOn: today, amount: '2015' })).status, 'remitted');
});
await check('corrections: void-and-reissue keeps the original; concurrent decisions apply once; the journal stays balanced', async () => {
  const r = (await funds.issueDonation('counterA', { requestKey: 'mongo-key-00010', fund: 'general', amount: '250', mode: 'cash', donorKind: 'named', donor: { name: 'Synthetic Mongo Donor' } })).receipt;
  const c = await corrections.requestDonation('counterA', { receipt: r.id, action: 'reissue', reason: 'Fund should be annadana', fund: 'annadana', amount: '250', mode: 'cash', donorKind: 'named', donor: { name: 'Synthetic Mongo Donor' } });
  await refused(corrections.requestDonation('accountantA', { receipt: r.id, action: 'void', reason: 'Second pending correction' }), 'correction_already_pending');
  const decided = await Promise.allSettled([0, 1, 2].map(() => corrections.decide('reviewerA', { correction: c.id, decision: 'approve', reason: 'Independent approval' })));
  assert.equal(decided.filter(d => d.status === 'fulfilled').length, 1, JSON.stringify(decided.map(d => d.status === 'rejected' ? d.reason.message : 'ok')));
  assert.ok(decided.filter(d => d.status === 'rejected').every(d => ['correction_already_decided'].includes((d as PromiseRejectedResult).reason.message)));
  const old = await store.get('donations', r.id);
  assert.equal(old!.status, 'voided');
  assert.equal(await db.collection(fundCollections.donations).countDocuments({ 'replaces.id': r.id }), 1, 'one reissue');
  const entries = await store.find('journal', { institution: A.institution }, 10000);
  assert.equal(trialBalance(entries).balanced, true);
  assert.equal(new Set(entries.map(e => e.sourceKey)).size, entries.length);
});
await check('hundi adjustment after finalization, independently approved, supersedes a variance', async () => {
  const box = await hundi.registerBox('hundiA', { code: 'HB-MONGO-ADJ', location: 'Synthetic hall', fund: 'general', seal: 'SEAL-MA-1' });
  const { opening } = await hundi.open('hundiA', { box: box.id, requestKey: 'mongo-hun-adj-01', sealFound: 'SEAL-MA-1', sealIntact: 'yes' });
  await hundi.count('hundiA', { opening: opening.id, lines: { n100: '5' } });
  await hundi.witness('officerA', { opening: opening.id, decision: 'attest', observedTotal: '500' });
  await hundi.finalize('hundiA', { opening: opening.id, newSeal: 'SEAL-MA-2' });
  await hundi.remit('accountantA', { opening: opening.id, reference: 'MONGO-ADJ-DEP', depositedOn: today, amount: '400' });
  const c = await corrections.requestAdjustment('hundiA', { opening: opening.id, lines: { n100: '4' }, reason: 'Recount found one note double counted' });
  await refused(corrections.decide('hundiA', { correction: c.id, decision: 'approve', reason: 'Self approval' }), 'permission_denied');
  await corrections.decide('reviewerA', { correction: c.id, decision: 'approve', reason: 'Independent approval' });
  const o = await store.get('openings', opening.id);
  assert.equal(o!.count!.totalMinor, 50000);
  assert.equal(o!.adjustments![0].totalMinor, 40000);
  assert.equal(o!.status, 'remitted');
  assert.equal(trialBalance(await store.find('journal', { institution: A.institution }, 10000)).balanced, true);
});
await check('sample certificate: concurrent requests leave one active certificate; independent issue numbers it per financial year', async () => {
  const r = (await funds.issueDonation('counterA', { requestKey: 'mongo-key-00011', fund: 'general', amount: '1500', mode: 'upi', reference: 'UPI-MONGO-CERT', donorKind: 'named', donor: { name: 'Synthetic Mongo Donor' } })).receipt;
  await funds.recordRemittance('accountantA', { reference: 'MONGO-SETTLE-CERT', kind: 'settlement', depositedOn: today, amount: '1500', receipts: [r.id] });
  const asks = await Promise.allSettled([0, 1, 2].map(() => certificates.request('accountantA', { receipt: r.id })));
  assert.equal(asks.filter(a => a.status === 'fulfilled').length, 1);
  assert.equal(await db.collection(fundCollections.certificates).countDocuments({ receiptId: r.id, active: true }), 1);
  const cert = (asks.find(a => a.status === 'fulfilled') as PromiseFulfilledResult<Awaited<ReturnType<typeof certificates.request>>>).value;
  const issued = await certificates.decide('reviewerA', { certificate: cert.id, decision: 'issue', reason: 'Independent issue' });
  assert.match(issued.number!, /\/TXC-\d{4}-\d{2}\/000001$/);
});
await check('valuables: numbered register, concurrent transfers take effect once, valuation and verification', async () => {
  const box = await hundi.registerBox('hundiA', { code: 'HB-MONGO-VAL', location: 'Synthetic hall', fund: 'general', seal: 'SEAL-MV-1' });
  const { opening } = await hundi.open('hundiA', { box: box.id, requestKey: 'mongo-hun-val-01', sealFound: 'SEAL-MV-1', sealIntact: 'yes' });
  await hundi.count('hundiA', { opening: opening.id, lines: { n100: '1' }, finds: { 1: { category: 'gold', description: 'Synthetic gold ring', quantity: '1', weightGrams: '2.5' } } });
  await hundi.witness('officerA', { opening: opening.id, decision: 'attest', observedTotal: '100' });
  await hundi.finalize('hundiA', { opening: opening.id, newSeal: 'SEAL-MV-2' });
  const [v] = await store.find('valuables', { openingId: opening.id });
  assert.match(v.registerNumber!, /\/VAL-\d{4}\/\d{6}$/);
  await hundi.custody('custodianA', { valuable: v.id, registerRef: 'VR-MONGO-1' });
  const moves = await Promise.allSettled([0, 1, 2].map(() => valuables.transfer('custodianA', { valuable: v.id, to: 'syn-asset-custodian-2', location: 'Strong room B', reason: 'Moving to strong room B' })));
  assert.equal(moves.filter(m => m.status === 'fulfilled').length, 1, JSON.stringify(moves.map(m => m.status === 'rejected' ? m.reason.message : 'ok')));
  await valuables.acceptTransfer('custodian2A', { valuable: v.id, decision: 'accept' });
  await valuables.value('valuerA', { valuable: v.id, value: '15000', basis: 'Synthetic assay' });
  await valuables.verify('custodianA', { valuable: v.id, outcome: 'missing', note: 'Not found at verification' });
  const alert = await db.collection(fundCollections.alerts).findOne({ sourceKey: 'valuable:' + v.id, open: true });
  assert.equal(alert?.level, 'ministry');
  await valuables.verify('valuerA', { valuable: v.id, outcome: 'present', note: 'Found in the other tray' });
  const saved = await store.get('valuables', v.id);
  assert.deepEqual(saved!.history!.map(h => h.action), ['recorded', 'received', 'transfer_requested', 'transferred', 'valued', 'verified', 'verified']);
});
await check('variance alerts: concurrent sweeps raise one alert per source; acknowledgement and resolution', async () => {
  const r = (await funds.issueDonation('counterA', { requestKey: 'mongo-key-00012', fund: 'general', amount: '700', mode: 'cash', donorKind: 'anonymous' })).receipt;
  const rem = await funds.recordRemittance('accountantA', { reference: 'MONGO-ALERT-1', kind: 'bank_deposit', depositedOn: today, amount: '690', receipts: [r.id] });
  await Promise.all([alerts.sweep(), alerts.sweep(), alerts.sweep(), alerts.sweep()]);
  const raised = await db.collection(fundCollections.alerts).find({ 'source.ref': 'MONGO-ALERT-1' }).toArray();
  assert.equal(raised.length, 1);
  await alerts.acknowledge('reviewerA', { alert: raised[0].id, note: 'Checking with the bank' });
  await funds.reviewRemittance('reviewerA', { remittance: rem.id, decision: 'accept', reason: 'Bank short ten rupees' });
  await Promise.all([alerts.sweep(), alerts.sweep()]);
  assert.equal((await store.get('alerts', raised[0].id))!.status, 'resolved');
  assert.equal(alertLog.filter(l => l.alert === raised[0].id && l.action === 'resolve').length, 1);
});
await check('photos on MongoDB + private S3-compatible storage: key-only reference, metadata removed, replacement deleted, stale pending swept', async () => {
  if (!s3) throw new Error('skipped: MYPRAYER_OBJECT_STORE_* not set');
  const objects = s3ObjectStore(s3);
  const r = (await funds.issueDonation('counterA', { requestKey: 'mongo-key-00013', fund: 'general', amount: '50', mode: 'cash', donorKind: 'anonymous' })).receipt;
  const jpeg = (shade: number) => encodeJpeg({ width: 320, height: 240, rgb: Uint8Array.from({ length: 320 * 240 * 3 }, (_, i) => (Math.floor(i / 3) % 320 + shade) % 256) }, 85);
  const first = await images.attach('counterA', 'donation', r.id, 'image/jpeg', jpeg(0));
  const saved = await db.collection(fundCollections.donations).findOne({ id: r.id });
  assert.match(saved!.image.key, /^receipt-images\/v1\/[0-9a-f-]{36}\.jpg$/);
  assert.equal(JSON.stringify(saved).length < 4000, true, 'no image bytes in MongoDB');
  assert.ok(await objects.get(first.image.key));
  const read = await images.read('accountantA', 'donation', r.id);
  assert.equal(read.data.subarray(0, 2).toString('hex'), 'ffd8');
  const second = await images.attach('counterA', 'donation', r.id, 'image/jpeg', jpeg(90));
  assert.equal(second.image.version, 2);
  assert.equal(await objects.get(first.image.key), null, 'replaced object deleted from storage');
  const stale = 'receipt-images/v1/00000000-0000-4000-8000-00000000abcd.jpg';
  await objects.put(stale, jpeg(30), 'image/jpeg');
  await db.collection(fundCollections.imageObjects).insertOne({ key: stale, institution: A.institution, owner: 'donation:x', state: 'pending', createdAt: '2020-01-01T00:00:00.000Z', updatedAt: '2020-01-01T00:00:00.000Z' });
  assert.ok((await images.sweep()).deleted >= 1);
  assert.equal(await objects.get(stale), null);
  await objects.delete(second.image.key);
});
await check('migration from prior-release records: interrupted run, clean retry, idempotent rerun, unchanged balances', async () => {
  const beforeEntries = await store.find('journal', { institution: A.institution }, 10000);
  const before = trialBalance(beforeEntries);
  // Remove what this release adds, as if the records were written by the previous release.
  await db.collection(fundCollections.journal).deleteMany({});
  await db.collection(fundCollections.openings).updateMany({}, { $unset: { acknowledgementNumber: '' } });
  await db.collection(fundCollections.valuables).updateMany({}, { $unset: { registerNumber: '', history: '', version: '' } });
  await assert.rejects(migrateFunds(store, options, { stopAfter: 3 }), /migration_interrupted/);
  const second = await migrateFunds(store, options);
  assert.ok(second.journal > 0 && second.acknowledgements >= 3 && second.valuables >= 1, JSON.stringify(second));
  const after = trialBalance(await store.find('journal', { institution: A.institution }, 10000));
  assert.equal(after.balanced, true);
  const afterEntries = await store.find('journal', { institution: A.institution }, 10000);
  const sig = (es: typeof afterEntries) => new Map(es.map(e => [e.sourceKey, e.lines.map(l => l.account + (l.fund ? ':' + l.fund : '') + '=' + (l.debitMinor - l.creditMinor)).sort().join(' ')]));
  const [b, a] = [sig(beforeEntries), sig(afterEntries)];
  const diff = [...new Set([...b.keys(), ...a.keys()])].filter(k => b.get(k) !== a.get(k)).map(k => ({ k, live: b.get(k), migrated: a.get(k) }));
  assert.deepEqual(diff, [], 'journal entries differ from the live postings');
  assert.deepEqual(after.rows.map(r => [r.account, r.fund ?? '', r.balanceMinor]), before.rows.map(r => [r.account, r.fund ?? '', r.balanceMinor]));
  const third = await migrateFunds(store, options);
  assert.deepEqual([third.journal, third.acknowledgements, third.valuables], [0, 0, 0]);
  assert.equal(await db.collection(fundCollections.openings).countDocuments({ status: { $in: ['finalized', 'remitted'] }, acknowledgementNumber: { $exists: false } }), 0);
});
await check('journal read for finance staff (scoped) and Ministry escalations', async () => {
  const report = await books.ledger('accountantA', {});
  assert.equal(report.period.balanced && report.cumulative.balanced, true);
  assert.ok(report.entries.every(e => e.institution === A.institution));
});
await check('ledger export (pre-GCP batch 2, SH-02): four concurrent exports under different keys send every entry exactly once', async () => {
  const runs = await Promise.allSettled(['MONGO-EXP-01', 'MONGO-EXP-02', 'MONGO-EXP-03', 'MONGO-EXP-04'].map(k => books.exportLedger('accountantA', { requestKey: k })));
  const sent = runs.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof books.exportLedger>>> => r.status === 'fulfilled');
  assert.ok(sent.length >= 1, JSON.stringify(runs.map(r => r.status === 'rejected' ? (r.reason as Error).message : 'ok')));
  assert.ok(runs.every(r => r.status === 'fulfilled' || ['nothing_to_export', 'concurrent_change_retry'].includes((r.reason as Error).message)));
  const journal = await db.collection('fund_journal').find({ institution: A.institution }).toArray();
  assert.ok(journal.length > 0 && journal.every(e => typeof e.exportId === 'string'), 'every entry exported');
  const ids = sent.flatMap(r => r.value.export.entryIds);
  assert.equal(new Set(ids).size, ids.length, 'no entry in two batches');
  const inSandbox = [...fundSandbox.received.values()].filter(x => x.batch.institution === A.institution).flatMap(x => x.batch.entries.map(e => e.sourceKey));
  assert.equal(new Set(inSandbox).size, inSandbox.length);
  assert.equal(inSandbox.length, journal.length);
});
await check('two-temple isolation and synthetic markers for cutover', async () => {
  const r = (await funds.issueDonation('counterA', { requestKey: 'mongo-key-00005', fund: 'general', amount: '10', mode: 'cash', donorKind: 'anonymous' })).receipt;
  await refused(funds.donorDetail('counterB', { receipt: r.id, purpose: 'donor_request' }), 'permission_denied');
  const foreign = await db.collection('staff_evidence').findOne({ action: 'funds.donor.read', outcome: 'denied', institution: B.institution });
  assert.equal(foreign?.detail?.crossTenant, true);
  for (const name of Object.values(fundCollections)) for (const doc of await db.collection(name).find({}).toArray()) assert.ok(looksSynthetic(doc), name + ' record is marked synthetic');
});
await check('evidence chain verifies and no donor detail entered it', async () => {
  const events = (await db.collection('staff_evidence').find({}, { projection: { _id: 0, outbox: 0 } }).sort({ seq: 1 }).toArray()) as unknown as EvidenceEvent[];
  assert.equal(verifyChain(events).ok, true);
  assert.equal(JSON.stringify(events).includes('Synthetic Mongo Donor'), false);
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

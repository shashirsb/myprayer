// Local MongoDB replica-set validation for fund collection (donations, reconciliation, hundi). Development only: synthetic data in a
// throwaway database that is dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-funds-check.ts
// Covers what the in-memory store cannot show: unique indexes under real concurrency, transactions that abort with their evidence,
// forced interleavings (a transaction paused before commit while a competitor runs), gapless numbering and the evidence chain.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { verifyChain } from '../src/evidence.ts';
import type { EvidenceEvent } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { fundCollections, mongoFunds } from '../src/funds-mongo.ts';
import { makeFunds } from '../src/funds.ts';
import { makeHundi } from '../src/hundi.ts';
import { looksSynthetic } from '../src/fixture.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import { istDay } from '../src/settlement.ts';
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

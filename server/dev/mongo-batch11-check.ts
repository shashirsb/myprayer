// Local MongoDB replica-set validation for pre-GCP batch 11 (SH-01 shared bank reconciliation, SH-05 assistive helpers). Development only:
// synthetic data in a throwaway database that is dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27417/?replicaSet=rs0&directConnection=true' node dev/mongo-batch11-check.ts
// Covers what the in-memory store cannot show: real concurrent transactions. Without the unique claim and transaction keys (bankLines) and the
// unique open suggestion (helperSuggestions), racing imports could match one book movement twice or record one bank transaction twice, and
// racing helper runs could leave two undecided suggestions for the same complaint.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { hospitalityCollections, mongoHospitality, mongoWorkforce } from '../src/hospitality-mongo.ts';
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
const dbName = 'myprayer_batch11_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  operator: { personId: 'p-operator', assignment: ministry('registry-operator') },
  approver1: { personId: 'p-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
  approver2: { personId: 'p-registry-approver-2', assignment: ministry('registry-approver', 'syn-dist-2') },
  accA: { personId: 'p-accountant', assignment: assignmentFor('accountant', A) },
  accA2: { personId: 'p-accountant-2', assignment: assignmentFor('accountant', A) },
  accB: { personId: 'p-accountant-b', assignment: assignmentFor('accountant', B) },
  deskA: { personId: 'p-desk', assignment: assignmentFor('helpdesk-operator', A) },
  deskB: { personId: 'p-desk-b', assignment: assignmentFor('helpdesk-operator', B) },
};
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
const byPerson = new Map<string, Assignment[]>();
for (const p of Object.values(people)) byPerson.set(p.personId, [...(byPerson.get(p.personId) ?? []), p.assignment]);
await db.collection('staff_accounts').insertMany([...byPerson].map(([personId, assignments]) => ({ id: personId, personId, enabled: true, synthetic: true, assignments })));
const evidence = await mongoEvidence(db);
const registryStore = await mongoRegistry(db, evidence);
await db.collection('temple_registry').insertMany(fixtureTemples(new Date().toISOString()).map(t => ({ ...t })));
const clock = () => new Date();
const store = await mongoHospitality(db, evidence, clock);
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, evidenceLog: evidence, workforce: mongoWorkforce(db) });
const C = hospitalityCollections;
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const today = istDay(clock());
const core = services.accommodation.core;
const activate = async (temple: string, module: string, who = 'approver1') => {
  const change = await core.proposeModule('operator', { temple, module, state: 'active', reason: 'Synthetic module change' });
  return core.decideModule(who, { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
};
const fixtureEntry = async (institution: string, reference: string, amountMinor: number) => {
  const id = randomUUID();
  await db.collection(C.journal).insertOne({ id, institution, jurisdiction: institution === A.institution ? 'syn-dist-1' : 'syn-dist-2', sourceKey: 'synthetic:' + id, kind: 'synthetic_fixture', module: 'shared',
    businessDay: today, postedAt: clock().toISOString(), postedBy: 'system:check', lines: [{ account: 'HSP-1200', name: 'Bank', debitMinor: amountMinor, creditMinor: 0 }, { account: '9999-DEMO', name: 'Contra', debitMinor: 0, creditMinor: amountMinor }],
    totalMinor: amountMinor, refs: { reference }, memo: 'Synthetic fixture ' + reference, mapVersion: 'check', synthetic: true });
  return id;
};
const statement = (who: string, lines: string) => services.bankSettlement.importStatement(who, { requestKey: key('bst'), statementRef: key('STMT'), lines });

await check('SH-01 racing statements: one book movement is matched to exactly one line across concurrent imports', async () => {
  const entry = await fixtureEntry(A.institution, 'DEP-RACE-1', 150_000);
  const r = settle(await Promise.allSettled(Array.from({ length: 8 }, (_, i) => statement(i % 2 ? 'accA' : 'accA2', `${today},CR,1500,DEP-RACE-1,RACE-TXN-${i},SYN`))));
  assert.equal(r.ok.length, 8, r.errors.join());
  const lines = await db.collection(C.bankLines).find({ reference: 'DEP-RACE-1' }).toArray();
  assert.equal(lines.length, 8);
  assert.equal(lines.filter(l => l.status === 'matched').length, 1, lines.map(l => l.status).join());
  assert.equal(lines.find(l => l.status === 'matched')!.match.entryId, entry);
});
await check('SH-01 racing statements: one bank transaction is recorded once; repeats in other statements are duplicates', async () => {
  const r = settle(await Promise.allSettled(Array.from({ length: 6 }, () => statement('accA', `${today},CR,999,NOREF-1,SAME-TXN-77,SYN`))));
  assert.equal(r.ok.length, 6, r.errors.join());
  const lines = await db.collection(C.bankLines).find({ bankTxnId: 'SAME-TXN-77' }).toArray();
  assert.equal(lines.filter(l => l.status !== 'duplicate').length, 1, lines.map(l => l.status).join());
  assert.equal(await db.collection(C.bankLines).countDocuments({ institution: A.institution, txnKey: 'txn:SAME-TXN-77' }), 1);
});
await check('SH-01 racing manual matches of two lines to one movement: one wins; the importer cannot review; temple B cannot', async () => {
  const entry = await fixtureEntry(A.institution, 'DEP-MANUAL-1', 70_000);
  const s1 = await statement('accA', `${today},CR,700.01,ZZ-1,MAN-1,SYN`), s2 = await statement('accA', `${today},CR,700.02,ZZ-2,MAN-2,SYN`);
  const [l1, l2] = [s1.lines[0], s2.lines[0]];
  assert.equal(l1.status, 'unmatched');
  await assert.rejects(services.bankSettlement.review('accA', { line: l1.id, action: 'match', target: 'journal:' + entry, reason: 'Self review' }), (e: unknown) => e instanceof AccessError && e.status === 403);
  await assert.rejects(services.bankSettlement.review('accB', { line: l1.id, action: 'match', target: 'journal:' + entry, reason: 'Other temple' }), (e: unknown) => e instanceof AccessError && e.status === 403);
  const r = settle(await Promise.allSettled([l1, l2, l1, l2].map(l => services.bankSettlement.review('accA2', { line: l.id, action: 'match', target: 'journal:' + entry, reason: 'Synthetic manual match race' }))));
  assert.equal(r.ok.length, 1, 'one manual match: ' + r.errors.join());
  assert.equal(await db.collection(C.bankLines).countDocuments({ claim: A.institution + '|journal|' + entry }), 1);
});
await check('SH-05 racing helper runs: one open suggestion per helper and complaint; racing decisions: one decision', async () => {
  await activate(A.institution, 'grievances');
  const c = (await services.grievances.recordForDevotee('deskA', { requestKey: key('grv'), channel: 'help-desk', language: 'en', category: 'other', description: 'A guard demanded a bribe at the east gate; call 9876500999.' })).case;
  const r = settle(await Promise.allSettled(Array.from({ length: 8 }, () => services.assistive.suggest('deskA', { helper: 'grievance-triage', case: c.id }))));
  assert.equal(r.ok.filter(x => !x.replayed).length, 1, r.errors.join());
  assert.equal(await db.collection(C.helperSuggestions).countDocuments({ subjectId: c.id, open: true }), 1);
  const sid = r.ok[0].suggestion.id;
  const d = settle(await Promise.allSettled(['accept', 'dismiss', 'accept'].map(decision => services.assistive.review('deskA', { suggestion: sid, decision, reason: 'Synthetic decision race' }))));
  assert.equal(d.ok.length, 1, d.errors.join());
  await assert.rejects(services.assistive.suggest('deskB', { helper: 'grievance-triage', case: c.id }), (e: unknown) => e instanceof AccessError && e.status === 403);
});
await check('evidence chain verifies; no narration, complaint text or phone number in batch 11 events', async () => {
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const text = JSON.stringify(events.filter(e => e.action.startsWith('bank.') || e.action.startsWith('assist.')));
  for (const secret of ['demanded a bribe', '9876500999', ',SYN']) assert.equal(text.includes(secret), false, 'free text in evidence: ' + secret);
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

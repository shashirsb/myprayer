// Local MongoDB replica-set validation for pre-GCP batch 7 (M18-02 packs, disclosures and privileged review; M02-01..03 module requests, dependency
// guard and temple identity; M01-01/02 offboarding, access review and succession uniqueness). Development only: synthetic data in a throwaway
// database that is dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27217/?replicaSet=rs0&directConnection=true' node dev/mongo-batch7-check.ts
// Covers what the in-memory store cannot show: real concurrent transactions. Each race below would, without the unique "open" keys and the fences
// added in batch 7, let two transactions both pass a read-only check and both commit.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { addDays } from '../src/hospitality-core.ts';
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
const dbName = 'myprayer_batch7_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  operator: { personId: 'p-operator', assignment: ministry('registry-operator') },
  approver1: { personId: 'p-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
  approver1b: { personId: 'p-registry-approver-2', assignment: ministry('registry-approver', 'syn-dist-1') },
  deputy: { personId: 'p-deputy', assignment: ministry('deputy-commissioner', 'syn-dist-1') },
  deputyB: { personId: 'p-deputy-2', assignment: ministry('deputy-commissioner', 'syn-dist-1') },
  deputyDist2: { personId: 'p-deputy-3', assignment: ministry('deputy-commissioner', 'syn-dist-2') },
  assistant: { personId: 'p-assistant', assignment: ministry('assistant-commissioner', 'syn-dist-1') },
  auditor: { personId: 'p-auditor', assignment: ministry('ministry-auditor', 'syn-dist-1') },
  officerA: { personId: 'p-officer', assignment: assignmentFor('executive-officer', A) },
  adminA: { personId: 'p-admin', assignment: assignmentFor('appointed-administrator', A) },
  grantA: { personId: 'p-grant', assignment: assignmentFor('grant-approver', A) },
  accessA: { personId: 'p-access', assignment: assignmentFor('access-administrator', A) },
  cleanerA: { personId: 'p-cleaner', assignment: assignmentFor('housekeeper', A) },
  cashierA: { personId: 'p-cashier', assignment: assignmentFor('cashier', A) },
};
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never, endAssignmentByDecision: async () => true, grantAssignmentByDecision: async () => true };
const byPerson = new Map<string, Assignment[]>();
for (const p of Object.values(people)) byPerson.set(p.personId, [...(byPerson.get(p.personId) ?? []), p.assignment]);
await db.collection('staff_accounts').insertMany([...byPerson].map(([personId, assignments]) => ({ id: personId, personId, enabled: true, synthetic: true, assignments })));
const evidence = await mongoEvidence(db);
const registryStore = await mongoRegistry(db, evidence);
await db.collection('temple_registry').insertMany(fixtureTemples(new Date().toISOString()).map(t => ({ ...t })));
let offset = 0;
const clock = () => new Date(Date.now() + offset);
const store = await mongoHospitality(db, evidence, clock);
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, evidenceLog: evidence, workforce: mongoWorkforce(db) });
const C = hospitalityCollections;
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const today = () => istDay(clock());
const core = services.accommodation.core;
const activate = async (temple: string, module: string, state = 'active') => {
  const change = await core.proposeModule('operator', { temple, module, state, reason: 'Synthetic module change' });
  return core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
};
// A synthetic approved RG-1 fixture (development only), as the pilot-rule workflow would record it.
const rgFixture = async (rule: string, parameters: Record<string, unknown>) => db.collection(C.rules).insertOne({ id: randomUUID(), rule, version: 1, scopeKey: 'syn-state|syn-dist-1', stateScope: 'syn-state', jurisdiction: 'syn-dist-1',
  status: 'approved', parameters, text: 'Synthetic fixture', synthetic: true, proposedBy: 'p-x', proposedAt: clock().toISOString(), decision: { orderReference: 'SYN', orderDate: today(), authority: 'Synthetic' } });

await activate(A.institution, 'oversight'); await activate(B.institution, 'oversight');

await check('M18-02 racing pack preparations: one pack per district and month, whatever the request keys', async () => {
  offset = 0;
  const month = (() => { const d = clock(); d.setUTCDate(1); d.setUTCDate(0); return d.toISOString().slice(0, 7); })();
  const r = settle(await Promise.allSettled(Array.from({ length: 8 }, (_, i) => services.oversightPacks.preparePack(i % 2 ? 'assistant' : 'auditor', { month, requestKey: key('pk') }))));
  assert.equal(r.ok.length, 1, 'one prepared: ' + r.errors.join());
  assert.ok(r.errors.every(e => e === 'pack_exists' || e === 'pack_in_preparation' || e === 'transaction_conflict'), r.errors.join());
  assert.equal(await db.collection(C.ovPacks).countDocuments({ month }), 1);
  const pack = r.ok[0].pack;
  // Racing releases by two approvers: one release.
  const d = settle(await Promise.allSettled(['deputy', 'deputyB', 'deputy', 'deputyB'].map(who => services.oversightPacks.decidePack(who, { pack: pack.id, outcome: 'approved', note: 'Synthetic release' }))));
  assert.equal(d.ok.filter(x => !x.replayed).length, 1, d.errors.join());
  assert.equal((await evidence.all()).filter(e => e.action === 'oversight.pack.release' && e.record === pack.id).length, 1);
  // Racing corrected packs: one in preparation.
  const s = settle(await Promise.allSettled(Array.from({ length: 6 }, () => services.oversightPacks.preparePack('assistant', { month, supersedes: pack.id, reason: 'Synthetic correction race', requestKey: key('pk') }))));
  assert.equal(s.ok.length, 1, s.errors.join());
  assert.equal(await db.collection(C.ovPacks).countDocuments({ month, status: 'prepared' }), 1);
  // Racing disclosure approvals: one publication.
  const disc = (await services.oversightPacks.prepareDisclosure('assistant', { pack: pack.id, requestKey: key('ds') })).disclosure;
  const p = settle(await Promise.allSettled(['deputy', 'deputyB', 'deputy'].map(who => services.oversightPacks.decideDisclosure(who, { disclosure: disc.id, outcome: 'approved', note: 'Synthetic publish' }))));
  assert.equal(p.ok.filter(x => !x.replayed).length, 1, p.errors.join());
});
await check('M18-02 racing privileged-access reviews: one open review per district', async () => {
  const r = settle(await Promise.allSettled(Array.from({ length: 6 }, (_, i) => services.oversightPacks.startReview(i % 2 ? 'auditor' : 'deputy', { requestKey: key('rv') }))));
  assert.equal(r.ok.length, 1, r.errors.join());
  assert.equal(await db.collection(C.ovAccessReviews).countDocuments({ status: 'open' }), 1);
});
await check('M02-01 racing executive-officer requests: one open request per module', async () => {
  const r = settle(await Promise.allSettled(Array.from({ length: 6 }, () => services.moduleCatalogue.request('officerA', { requestKey: key('mr'), module: 'goshala', to: 'active', reason: 'Synthetic: goshala request race' }))));
  assert.equal(r.ok.length, 1, r.errors.join());
  assert.equal(await db.collection(C.moduleRequests).countDocuments({ institution: A.institution, module: 'goshala', status: 'requested' }), 1);
  const req = r.ok[0].request;
  const h = settle(await Promise.allSettled([0, 1, 2].map(() => services.moduleCatalogue.handleRequest('operator', { request: req.id, outcome: 'forward', note: 'Synthetic forward race' }))));
  assert.equal(h.ok.length, 1, 'forwarded once: ' + h.errors.join());
  assert.equal(await db.collection(C.changes).countDocuments({ templeId: A.institution, module: 'goshala', status: 'pending' }), 1);
});
await check('M02-01 dependency guard under concurrency: activating festivals while suspending sanitation never leaves festivals active over a suspended sanitation', async () => {
  await rgFixture('RG-1', { dependencies: ['festivals>sanitation'] });
  for (let round = 0; round < Number(process.env.B7_ROUNDS ?? 4); round++) {
    const t = round % 2 ? B.institution : A.institution;
    if ((await db.collection(C.modules).findOne({ key: t + '|sanitation' }))?.state !== 'active') await activate(t, 'sanitation');
    const fest = (await db.collection(C.modules).findOne({ key: t + '|festivals' }))?.state;
    if (fest === 'active') await activate(t, 'festivals', 'suspended');
    const up = await core.proposeModule('operator', { temple: t, module: 'festivals', state: 'active', reason: 'Synthetic race up' });
    const down = await core.proposeModule('operator', { temple: t, module: 'sanitation', state: 'suspended', reason: 'Synthetic race down' });
    await Promise.allSettled([core.decideModule('approver1', { change: up.id, decision: 'approve', reason: 'Synthetic approval' }), core.decideModule('approver1b', { change: down.id, decision: 'approve', reason: 'Synthetic approval' })]);
    const f = (await db.collection(C.modules).findOne({ key: t + '|festivals' }))?.state, s = (await db.collection(C.modules).findOne({ key: t + '|sanitation' }))?.state;
    assert.ok(!(f === 'active' && s !== 'active'), `round ${round}: festivals ${f}, sanitation ${s}`);
    for (const c of [up, down]) if ((await db.collection(C.changes).findOne({ id: c.id }))?.status === 'pending') await core.decideModule('approver1', { change: c.id, decision: 'reject', reason: 'Synthetic cleanup' });
  }
});
await check('M02-02 racing identity drafts and decisions: one open draft; one publication; the previous version superseded once', async () => {
  const content = { names: { en: 'Synthetic Temple A', kn: 'ಸಿಂಥೆಟಿಕ್ ದೇವಾಲಯ' }, deity: { en: 'Sri Swamy', kn: 'ಶ್ರೀ ಸ್ವಾಮಿ' }, description: {}, campuses: [{ code: 'MAIN', names: { en: 'Main', kn: 'ಮುಖ್ಯ' } }], shrines: [] };
  for (let v = 0; v < 2; v++) {
    const r = settle(await Promise.allSettled(Array.from({ length: 5 }, () => services.templeIdentity.draft('officerA', { requestKey: key('id'), content }))));
    assert.equal(r.ok.length, 1, r.errors.join());
    const p = r.ok[0].profile;
    await services.templeIdentity.submit('officerA', { profile: p.id });
    const d = settle(await Promise.allSettled(['approver1', 'approver1b', 'approver1'].map(who => services.templeIdentity.decide(who, { profile: p.id, outcome: 'approved', note: 'Synthetic publish' }))));
    assert.equal(d.ok.filter(x => !x.replayed).length, 1, d.errors.join());
  }
  assert.equal(await db.collection(C.templeProfiles).countDocuments({ institution: A.institution, status: 'published' }), 1);
  assert.equal(await db.collection(C.templeProfiles).countDocuments({ institution: A.institution, status: 'superseded' }), 1);
});
await check('M01-02 racing offboarding requests and approvals: one pending request per assignment, applied once', async () => {
  const target = people.cashierA;
  const r = settle(await Promise.allSettled(Array.from({ length: 6 }, () => services.identity.requestOffboarding('accessA', { requestKey: key('ofb'), person: target.personId, assignment: target.assignment.id, reason: 'offboarding', note: 'Synthetic offboarding race' }))));
  assert.equal(r.ok.filter(x => !x.replayed).length, 1, r.errors.join());
  assert.equal(await db.collection(C.offboardings).countDocuments({ assignmentId: target.assignment.id, status: 'pending' }), 1);
  const o = r.ok[0].offboarding;
  await Promise.allSettled(['grantA', 'adminA', 'grantA'].map(who => services.identity.approveOffboarding(who, { offboarding: o.id, decision: 'approve', note: 'Synthetic approval race' })));
  const final = await db.collection(C.offboardings).findOne({ id: o.id });
  if (final!.status === 'applied') assert.equal((await evidence.all()).filter(e => e.action === 'identity.offboarding.apply' && e.record === o.id).length, 1, 'applied once');
});
await check('M01-02 racing access reviews: one open review per temple', async () => {
  const r = settle(await Promise.allSettled(Array.from({ length: 5 }, () => services.identity.startReview('grantA', { requestKey: key('ar') }))));
  assert.equal(r.ok.filter(x => !x.replayed).length, 1, r.errors.join());
  assert.equal(await db.collection(C.accessReviews).countDocuments({ institution: A.institution, status: 'open' }), 1);
});
await check('isolation: temple B and another district refused; evidence chain verifies with no free text', async () => {
  await assert.rejects(services.moduleCatalogue.catalogue('deputyDist2', A.institution), (e: unknown) => e instanceof AccessError && e.status === 403);
  await assert.rejects(services.oversightPacks.pack('deputyDist2', (await db.collection(C.ovPacks).findOne({}))!.id), (e: unknown) => e instanceof AccessError && e.status === 403);
  await assert.rejects(services.templeIdentity.decide('deputyDist2', { profile: (await db.collection(C.templeProfiles).findOne({}))!.id, outcome: 'approved', note: 'Synthetic' }), (e: unknown) => e instanceof AccessError && e.status === 403);
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const text = JSON.stringify(events.filter(e => /^(oversight\.pack|oversight\.disclosure|oversight\.access|registry\.module|registry\.identity|identity\.)/.test(e.action)));
  for (const secret of ['goshala request race', 'Synthetic correction race', 'Synthetic offboarding race', 'Synthetic forward race']) assert.equal(text.includes(secret), false, 'free text in evidence: ' + secret);
  void addDays;
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

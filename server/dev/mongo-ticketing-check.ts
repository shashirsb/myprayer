// Local MongoDB replica-set validation for the ticketing journey slices (registry/activation and tariffs). Development only:
// synthetic data in a throwaway database that is dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-ticketing-check.ts
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import type { Db } from 'mongodb';
import { verifyChain } from '../src/evidence.ts';
import type { EvidenceEvent } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import { makeRegistry } from '../src/registry.ts';
import { mongoTicketing } from '../src/ticketing-mongo.ts';
import { makeTicketing } from '../src/ticketing.ts';
import { assignmentFor, temples } from './roster.ts';
import { fixtureTemples } from './registry.ts';

if (process.env.MYPRAYER_ENVIRONMENT === 'production' || process.env.NODE_ENV === 'production') throw new Error('development only');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI required');
const results: { name: string; ok: boolean; error?: string }[] = [];
const check = async (name: string, fn: () => Promise<void>) => {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error: String((error as Error).stack ?? error).slice(0, 700) }); }
};

const client = new MongoClient(uri);
await client.connect();
const hello = await client.db('admin').command({ hello: 1 });
assert.ok(hello.setName, 'MONGODB_URI must point at a replica set');
const dbName = 'myprayer_ticketing_check_' + Date.now();
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [templeA, templeB] = temples;
const ministry = (role: string, jurisdiction?: string) => {
  const assignment = assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
  return { ...assignment, id: assignment.id + (jurisdiction ? '@' + jurisdiction : '') };
};
const actors: Record<string, any> = {
  officerA: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', templeA), synthetic: true },
  officerB: { personId: 'syn-executive-officer-b', assignment: assignmentFor('executive-officer', templeB), synthetic: true },
  adminA: { personId: 'syn-appointed-administrator', assignment: assignmentFor('appointed-administrator', templeA), synthetic: true },
  adminB: { personId: 'syn-appointed-administrator-b', assignment: assignmentFor('appointed-administrator', templeB), synthetic: true },
  selfA: { personId: 'syn-executive-officer', assignment: assignmentFor('appointed-administrator', templeA), synthetic: true },
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator'), synthetic: true },
  approver1: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1'), synthetic: true },
  approver2: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-2'), synthetic: true },
  operatorAsApprover: { personId: 'syn-registry-operator', assignment: ministry('registry-approver'), synthetic: true },
};
const access = { activeActor: async (session: string) => actors[session] };
const inject = { afterAppend: false };

// Builds the services the server uses, over a fresh connection, so persistence is read back through a new client.
async function services(db: Db) {
  const real = await mongoEvidence(db);
  const evidence = { ...real, async append(input: Parameters<typeof real.append>[0], session?: Parameters<typeof real.append>[1]) {
    const event = await real.append(input, session);
    if (session && inject.afterAppend) { inject.afterAppend = false; throw new Error('injected failure after evidence append'); }
    return event;
  } };
  const registryStore = await mongoRegistry(db, evidence);
  const registry = makeRegistry(registryStore, access);
  const ticketing = makeTicketing(await mongoTicketing(db, evidence), access, registry);
  return { evidence: real, registryStore, registry, ticketing };
}
const status = async (run: () => Promise<unknown>) => { try { await run(); return 200; } catch (error: any) { return error.status ?? String(error.message); } };

const db = client.db(dbName);
// Pre-registry state, as a database from the tariff slice would have it: oversight summaries and catalogue records, no registry.
await db.collection('ministry_temple_summary').insertMany([
  { id: 'legacy-t1', name: 'Legacy Temple One', institution: 'legacy-one', jurisdiction: 'syn-dist-1', stateScope: 'syn-state', inspection: 'Current', exceptions: 0 },
  { id: 'legacy-t2', name: 'Legacy Temple Two', institution: 'legacy-two', jurisdiction: 'syn-dist-1', stateScope: 'syn-state', inspection: 'Current', exceptions: 0 },
]);
await db.collection('ticketing_items').insertMany([
  { id: '11111111-1111-4111-8111-111111111111', institution: 'legacy-one', jurisdiction: 'syn-dist-1', kind: 'seva', name: 'Legacy seva' },
  { id: '22222222-2222-4222-8222-222222222222', institution: 'legacy-orphan', jurisdiction: 'syn-dist-9', kind: 'darshan', name: 'Orphan darshan' },
]);
// Fixture registry records for the two synthetic temples used below (A set-up, B disabled).
await db.collection('temple_registry').insertMany(fixtureTemples().filter(t => t.id === templeA.institution || t.id === templeB.institution));
let s = await services(db);
const all = async () => (await s.evidence.all()) as EvidenceEvent[];

await check('backfill: insert-only, idempotent; existing catalogue keeps set-up, summary-only starts disabled; fixture records untouched; evidenced', async () => {
  const first = await s.registryStore.backfill();
  assert.deepEqual(first.sort(), ['legacy-one', 'legacy-orphan', 'legacy-two']);
  assert.deepEqual(await s.registryStore.backfill(), [], 'second run inserts nothing');
  const one = await s.registryStore.temple('legacy-one'), two = await s.registryStore.temple('legacy-two'), orphan = await s.registryStore.temple('legacy-orphan');
  assert.deepEqual([one?.ticketing.state, two?.ticketing.state, orphan?.ticketing.state, orphan?.stateScope], ['setup', 'disabled', 'setup', 'unscoped']);
  assert.equal((await s.registryStore.temple(templeB.institution))?.origin, 'fixture');
  const events = (await all()).filter(e => e.action === 'registry.temple.backfill');
  assert.equal(events.length, 3);
  assert.ok(events.every(e => e.actor === 'system:registry-backfill' && e.detail?.beforeState === 'none'));
  assert.equal(await db.collection('ticketing_items').countDocuments(), 2, 'catalogue records preserved');
});

let onboard = '';
await check('onboarding: proposal and approval each commit with their audit event; the new ID is unique and starts disabled', async () => {
  const proposal = await s.registry.proposeOnboarding('operator', { id: 'syn-temple-m', name: 'Synthetic Temple M', jurisdiction: 'syn-dist-1', reason: 'Synthetic onboarding' });
  onboard = proposal.change;
  assert.equal(await db.collection('temple_registry_changes').countDocuments({ id: onboard, status: 'pending' }), 1);
  assert.equal(await status(() => s.registry.proposeOnboarding('operator', { id: 'syn-temple-m', name: 'Again', jurisdiction: 'syn-dist-1', reason: 'Duplicate' })), 409);
  assert.equal(await status(() => s.registry.proposeOnboarding('operator', { id: templeA.institution, name: 'Taken', jurisdiction: 'syn-dist-1', reason: 'Taken' })), 409);
  assert.equal(await status(() => s.registry.approve('operatorAsApprover', { change: onboard, reason: 'Self' })), 403);
  assert.equal(await status(() => s.registry.approve('approver2', { change: onboard, reason: 'Other district' })), 403);
  const decisions = await Promise.all([1, 2].map(() => status(() => s.registry.approve('approver1', { change: onboard, reason: 'Synthetic decision' }))));
  assert.deepEqual(decisions.sort(), [200, 409]);
  const temple = await s.registryStore.temple('syn-temple-m');
  assert.deepEqual([temple?.ticketing.state, temple?.version, temple?.origin, temple?.lastChangeId], ['disabled', 1, 'onboarding', onboard]);
  const events = (await all()).filter(e => e.record === onboard);
  const reasons = events.map(e => [e.action, e.outcome, e.reason ?? null]);
  for (const expected of [['registry.temple.onboard.propose', 'allowed', null], ['registry.temple.onboard.approve', 'denied', 'self_approval'],
    ['registry.temple.onboard.approve', 'denied', 'temple_scope_mismatch'], ['registry.temple.onboard.approve', 'allowed', null],
    ['registry.temple.onboard.approve', 'denied', 'change_already_decided']]) assert.ok(reasons.some(r => JSON.stringify(r) === JSON.stringify(expected)), JSON.stringify(expected));
  const approved = events.find(e => e.action === 'registry.temple.onboard.approve' && e.outcome === 'allowed')!;
  assert.deepEqual(approved.approvals, [events.find(e => e.action === 'registry.temple.onboard.propose')!.id]);
});

await check('activation: a failure after the audit insert rolls back the registry update, the decision and the audit event', async () => {
  const proposal = await s.registry.proposeTicketing('operator', { temple: templeB.institution, state: 'setup', seva: 'on', reason: 'Synthetic activation' });
  const before = await db.collection('staff_evidence').countDocuments({ action: 'registry.ticketing.approve', outcome: 'allowed' });
  inject.afterAppend = true;
  assert.match(String(await status(() => s.registry.approve('approver1', { change: proposal.change, reason: 'Injected' }))), /injected failure/);
  assert.equal((await s.registryStore.temple(templeB.institution))?.ticketing.state, 'disabled');
  assert.equal((await s.registryStore.change(proposal.change))?.status, 'pending');
  assert.equal(await db.collection('staff_evidence').countDocuments({ action: 'registry.ticketing.approve', outcome: 'allowed' }), before);
  assert.equal(await db.collection('staff_evidence').countDocuments({ action: 'registry.ticketing.approve', reason: 'write_unconfirmed' }), 1);
  // The same change then commits cleanly.
  assert.equal(await status(() => s.registry.approve('approver1', { change: proposal.change, reason: 'Synthetic decision' })), 200);
  assert.deepEqual((await s.registryStore.temple(templeB.institution))?.ticketing, { state: 'setup', kinds: ['seva'] });
});

await check('activation: one pending change per temple (unique index); invalid transition refused; refusals audited with before state', async () => {
  const first = await s.registry.proposeTicketing('operator', { temple: templeB.institution, state: 'live', seva: 'on', reason: 'Go live' });
  assert.equal(await status(() => s.registry.proposeTicketing('operator', { temple: templeB.institution, state: 'disabled', reason: 'Parallel' })), 409);
  assert.equal(await status(() => s.registry.approve('approver1', { change: first.change, reason: 'Synthetic decision' })), 200);
  assert.equal(await status(() => s.registry.proposeTicketing('operator', { temple: templeB.institution, state: 'setup', seva: 'on', reason: 'Not allowed from live' })), 400);
  const refusals = (await all()).filter(e => e.action === 'registry.ticketing.propose' && e.outcome === 'denied').map(e => [e.reason, e.detail?.beforeState ?? null]);
  assert.deepEqual(refusals, [['change_already_pending', null], ['invalid_module_change', 'live']]);
});

await check('catalogue gate on MongoDB: disabled and kind-not-enabled writes refused and audited; enabled kind commits', async () => {
  assert.equal(await status(() => s.ticketing.create('officerB', { name: 'Common Seva', kind: 'darshan' })), 409);
  const itemB = await s.ticketing.create('officerB', { name: 'Common Seva', kind: 'seva' });
  const itemA = await s.ticketing.create('officerA', { name: 'Common Seva', kind: 'seva' });
  assert.notEqual(itemA.id, itemB.id);
  assert.equal(await status(() => s.ticketing.create('officerA', { name: 'Legacy probe', kind: 'seva' })), 200);
  const refusal = (await all()).find(e => e.action === 'ticketing.item.create' && e.reason === 'service_kind_not_enabled');
  assert.deepEqual([refusal?.institution, refusal?.detail?.ticketingState, refusal?.detail?.enabledKinds], [templeB.institution, 'live', ['seva']]);
});

await check('two-temple isolation on MongoDB: identical names stay separate; cross-temple reads, proposals and approvals refused and audited', async () => {
  const listA = await s.ticketing.catalogue('officerA');
  const listB = await s.ticketing.catalogue('officerB');
  assert.ok(listA.every(i => i.institution === templeA.institution) && listB.every(i => i.institution === templeB.institution));
  const itemB = listB.find(i => i.name === 'Common Seva')!;
  assert.equal((await s.ticketing.catalogue('officerA', itemB.id)).length, 0, 'direct read by ID returns nothing');
  const effectiveOn = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
  const tariffB = await s.ticketing.propose('officerB', { item: itemB.id, amount: '75', effectiveOn, reason: 'Temple B rate' });
  assert.equal(await status(() => s.ticketing.propose('officerA', { item: itemB.id, amount: '1', effectiveOn, reason: 'Cross temple' })), 403);
  assert.equal(await status(() => s.ticketing.approve('adminA', { tariff: tariffB.id, reason: 'Cross temple' })), 403);
  assert.equal(await status(() => s.registry.temple('officerA', templeB.institution)), 404);
  assert.equal(await status(() => s.registry.proposeTicketing('officerA', { temple: templeA.institution, state: 'disabled', reason: 'Staff' })), 403);
  assert.equal((await all()).filter(e => e.action === 'registry.ticketing.propose' && e.actor === 'syn-executive-officer').at(-1)?.reason, 'permission_denied');
  assert.equal(await status(() => s.ticketing.approve('adminB', { tariff: tariffB.id, reason: 'Temple B decision' })), 200);
  const crossed = (await all()).filter(e => e.outcome === 'denied' && e.reason === 'temple_scope_mismatch' && e.detail?.assignmentInstitution === templeA.institution);
  assert.deepEqual(crossed.map(e => e.action).sort(), ['registry.temple.read', 'ticketing.catalogue.read', 'ticketing.tariff.approve', 'ticketing.tariff.propose']);
  assert.ok(crossed.every(e => e.institution === templeB.institution));
});

let suspendedTariff = '';
await check('suspension: writes refused; existing catalogue and tariffs stay readable', async () => {
  const itemB = (await s.ticketing.catalogue('officerB')).find(i => i.name === 'Common Seva')!;
  const effectiveOn = new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10);
  suspendedTariff = (await s.ticketing.propose('officerB', { item: itemB.id, amount: '80', effectiveOn, reason: 'Before suspension' })).id;
  const change = await s.registry.proposeTicketing('operator', { temple: templeB.institution, state: 'suspended', seva: 'on', reason: 'Synthetic order' });
  assert.equal(await status(() => s.registry.approve('approver1', { change: change.change, reason: 'Synthetic decision' })), 200);
  assert.equal(await status(() => s.ticketing.approve('adminB', { tariff: suspendedTariff, reason: 'Blocked' })), 409);
  assert.equal(await status(() => s.ticketing.create('officerB', { name: 'Blocked', kind: 'seva' })), 409);
  const detail = await s.ticketing.catalogue('officerB', itemB.id);
  assert.equal(detail[0].tariffs.length, 2);
});

await check('tariff slice on MongoDB still holds: atomic proposal, self/out-of-scope/duplicate approval refused and audited', async () => {
  const item = await s.ticketing.create('officerA', { name: 'Synthetic darshan', kind: 'darshan' });
  const effectiveOn = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
  inject.afterAppend = true;
  assert.match(String(await status(() => s.ticketing.propose('officerA', { item: item.id, amount: '90', effectiveOn, reason: 'Rolled back' }))), /injected failure/);
  assert.equal(await db.collection('ticketing_tariffs').countDocuments({ itemId: item.id }), 0);
  const tariff = await s.ticketing.propose('officerA', { item: item.id, amount: '125.50', effectiveOn, reason: 'Synthetic proposal' });
  assert.equal(await status(() => s.ticketing.approve('selfA', { tariff: tariff.id, reason: 'Self' })), 403);
  assert.equal(await status(() => s.ticketing.approve('adminB', { tariff: tariff.id, reason: 'Other temple' })), 403);
  const decisions = await Promise.all([1, 2].map(() => status(() => s.ticketing.approve('adminA', { tariff: tariff.id, reason: 'Decision' }))));
  assert.deepEqual(decisions.sort(), [200, 409]);
  const reasons = (await all()).filter(e => e.action === 'ticketing.tariff.approve' && e.record === tariff.id && e.outcome === 'denied').map(e => e.reason).sort();
  assert.deepEqual(reasons, ['self_approval', 'tariff_already_approved', 'temple_scope_mismatch']);
});

await check('persistence: a new client reads the same registry, changes and audit chain; every event has an outbox row', async () => {
  // temple B changes: set-up, live, suspended, plus the activation whose first approval was rolled back and later committed (counted once).
  const second = new MongoClient(uri);
  await second.connect();
  try {
    const db2 = second.db(dbName);
    s = await services(db2);
    const b = await s.registryStore.temple(templeB.institution);
    assert.deepEqual([b?.ticketing.state, b?.version], ['suspended', 4], 'fixture 1, set-up 2, live 3, suspended 4; the rolled-back attempt left no trace');
    assert.equal((await s.registryStore.changes(templeB.institution)).length, 3);
    assert.equal((await s.registryStore.temple('syn-temple-m'))?.origin, 'onboarding');
    const events = await all();
    assert.equal(verifyChain(events).ok, true);
    assert.equal(await db2.collection('staff_evidence').countDocuments({ 'outbox.status': { $ne: 'pending' } }), 0);
    const indexes = (await db2.collection('temple_registry').indexes()).map(i => i.name);
    assert.ok(indexes.includes('stable_temple_id'));
    assert.ok((await db2.collection('temple_registry_changes').indexes()).some(i => i.name === 'one_pending_change_per_temple'));
    console.log(JSON.stringify({ evidenceEvents: events.length, registry: await db2.collection('temple_registry').countDocuments(),
      changes: await db2.collection('temple_registry_changes').countDocuments() }));
  } finally { await second.close(); }
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

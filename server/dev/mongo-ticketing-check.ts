// Local MongoDB replica-set validation for the ticketing journey slices (registry/activation and tariffs). Development only:
// synthetic data in a throwaway database that is dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-ticketing-check.ts
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import type { Db } from 'mongodb';
import { verifyChain } from '../src/evidence.ts';
import { transactionRunner } from '../src/registry-mongo.ts';
import type { EvidenceEvent } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { forwardOutbox, memoryMart, reconcileMart } from '../src/evidence.ts';
import type { MartRow, OutboxSource } from '../src/evidence.ts';
import { martTotals, traceReceipt } from '../src/lineage.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import { digest, makeRegistry } from '../src/registry.ts';
import { mongoTicketing } from '../src/ticketing-mongo.ts';
import { makeTicketing } from '../src/ticketing.ts';
import { assignmentFor, temples } from './roster.ts';
import { fixtureTemples } from './registry.ts';
import { makeOfferings } from '../src/offerings.ts';
import { mongoOfferings } from '../src/offerings-mongo.ts';
import { localDay } from '../src/ticketing.ts';
import { makeSlots, startInstant } from '../src/slots.ts';
import { admissionTicketNumber, makeBookings, signCallback, type Receipt } from '../src/bookings.ts';
import { mongoBookings } from '../src/bookings-mongo.ts';
import { makePrinting } from '../src/printing.ts';
import { mongoPrinting } from '../src/printing-mongo.ts';
import { mongoDevices } from '../src/devices-mongo.ts';
import { makeDeviceAdmin } from '../src/device-admin.ts';
import { batchMessage, makeGateDevices } from '../src/gate-devices.ts';
import { mongoGateDevices } from '../src/gate-devices-mongo.ts';
import { generateKeyPairSync, sign as signWith } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { localTestPrinter } from '../src/printer-adapter.ts';
import { syntheticDevices } from './devices.ts';
import { AccessError } from '../src/access.ts';
import { makeAdmission } from '../src/admission.ts';
import { mongoAdmission } from '../src/admission-mongo.ts';
import { makeRefunds } from '../src/refunds.ts';
import { mongoRefunds } from '../src/refunds-mongo.ts';
import { localRefundProvider } from '../src/refund-provider.ts';
import { randomBytes, randomUUID } from 'node:crypto';
import { mongoSlots } from '../src/slots-mongo.ts';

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
  operator2: { personId: 'syn-registry-operator-2', assignment: ministry('registry-operator'), synthetic: true },
  publisher: { personId: 'syn-catalogue-publisher', assignment: ministry('catalogue-publisher'), synthetic: true },
  reviewer1: { personId: 'syn-catalogue-reviewer', assignment: ministry('catalogue-reviewer', 'syn-dist-1'), synthetic: true },
  reviewer2: { personId: 'syn-catalogue-reviewer', assignment: ministry('catalogue-reviewer', 'syn-dist-2'), synthetic: true },
  selfReviewer: { personId: 'syn-executive-officer', assignment: ministry('catalogue-reviewer', 'syn-dist-1'), synthetic: true },
  operatorAsApprover: { personId: 'syn-registry-operator', assignment: ministry('registry-approver'), synthetic: true },
};
// Face/liveness step-up stand-in for the print gate (the real mechanism is exercised by the server and Chrome tests): a session counts as
// verified for 'print:<counter>' for 120 seconds after `stepUps.set`.
const stepUps = new Map<string, { purpose: string; at: number }>();
const access = {
  activeActor: async (session: string) => actors[session],
  async requirePrintVerification(session: string, counter: string) {
    const v = stepUps.get(session);
    if (!v || v.purpose !== 'print:' + counter) throw new AccessError(403, 'fresh_verification_required');
    if (clock().getTime() - v.at > 120_000) throw new AccessError(403, 'stale_verification');
    return { actor: session, bypass: false as const, verifiedAt: new Date(v.at).toISOString() };
  },
  async stepUpStatus() { return { fresh: false as const }; },
};
const verified = (session: string, counter = 'syn-counter-01') => stepUps.set(session, { purpose: 'print:' + counter, at: clock().getTime() });
const inject = { afterAppend: false };
// Race hook: when set, the next catalogue/tariff transaction pauses after taking its snapshot and before its module fence.
type Pause = { reached: () => void; release: Promise<void> };
const race: { pause?: Pause; review?: Pause; capacity?: Pause; convert?: Pause; claim?: Pause; supersede?: Pause; redeem?: Pause; revoke?: Pause } = {};
const secrets = { qrSecret: randomBytes(32).toString('hex'), paymentSecret: randomBytes(32).toString('hex') };
const pauseAt = (point: 'pause' | 'review' | 'capacity' | 'convert' | 'claim' | 'supersede' | 'redeem' | 'revoke') => {
  let reached!: () => void; let release!: () => void;
  const at = new Promise<void>(resolve => { reached = resolve; });
  race[point] = { reached: () => reached(), release: new Promise<void>(resolve => { release = resolve; }) };
  return { at, release: () => release() };
};
// Controllable clock for hold expiry.
let offset = 0;
// The gate's server clock in these checks. Admission refuses scans outside the ticket's booked slot (IST, exact window), so gate checks
// pin it inside the window of the slot they scan (openGate); booking and printing keep the ordinary clock. `frozen` stops it moving.
const gateTime: { at?: number; pinnedAt?: number; frozen?: boolean } = {};
const gateClock = () => gateTime.at === undefined ? clock() : new Date(gateTime.at + (gateTime.frozen ? 0 : Date.now() - gateTime.pinnedAt!));
const clock = () => new Date(Date.now() + offset);
// The submission a reviewer is looking at: the pending one, read from the database.
const pendingSubmission = async (item: string) => (await db.collection('ticketing_items').findOne({ id: item }))?.review?.submission as string | undefined;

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
  const afterSnapshot = async () => { const p = race.pause; if (!p) return; race.pause = undefined; p.reached(); await p.release; };
  const ticketingStore = await mongoTicketing(db, evidence, { afterSnapshot });
  const ticketing = makeTicketing(ticketingStore, access, registry);
  const beforeReviewWrite = async () => { const p = race.review; if (!p) return; race.review = undefined; p.reached(); await p.release; };
  const offeringStore = await mongoOfferings(db, evidence, { beforeReviewWrite });
  const offerings = makeOfferings(offeringStore, ticketingStore, registryStore, access);
  const beforeCapacity = async () => { const p = race.capacity; if (!p) return; race.capacity = undefined; p.reached(); await p.release; };
  const slotStore = await mongoSlots(db, evidence, { beforeCapacity });
  const slots = makeSlots(slotStore, ticketingStore, registryStore, offeringStore, access, { clock, holdSeconds: 600 });
  const beforeConvert = async () => { const p = race.convert; if (!p) return; race.convert = undefined; p.reached(); await p.release; };
  const bookingStore = await mongoBookings(db, evidence, clock, { beforeConvert });
  const bookings = makeBookings(bookingStore, slotStore, registryStore, access, { clock, ...secrets, simulator: true });
  const hook = (point: 'claim' | 'supersede') => async () => { const p = race[point]; if (!p) return; race[point] = undefined; p.reached(); await p.release; };
  const printStore = await mongoPrinting(db, evidence, clock, { beforeClaim: hook('claim'), afterSupersede: hook('supersede') });
  const testPrinter = localTestPrinter();
  const devices = await mongoDevices(db, evidence);
  const deviceAdmin = makeDeviceAdmin(devices, access, { clock });
  const printing = makePrinting(printStore, registryStore, access, devices, testPrinter, { clock, qrSecret: secrets.qrSecret, testPrinter });
  const admissionStore = await mongoAdmission(db, evidence, gateClock, { beforeRedeem: async () => { const p = race.redeem; if (!p) return; race.redeem = undefined; p.reached(); await p.release; } });
  const admission = makeAdmission(admissionStore, registryStore, access, { clock: gateClock, qrSecret: secrets.qrSecret });
  const refundProvider = localRefundProvider();
  const refundStore = await mongoRefunds(db, evidence, clock, { beforeRevoke: async () => { const p = race.revoke; if (!p) return; race.revoke = undefined; p.reached(); await p.release; } });
  const refunds = makeRefunds(refundStore, access, refundProvider, { clock });
  const gateDeviceStore = await mongoGateDevices(db, evidence);
  const gateDevices = makeGateDevices(gateDeviceStore, access, admission, { clock: gateClock, registry: registryStore });
  return { evidence: real, registryStore, registry, ticketing, offerings, slots, bookings, bookingStore, printing, printStore, testPrinter, admission, refunds, refundProvider, devices, deviceAdmin, gateDevices };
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
// A record as the previous slice (26925f8) wrote it: earlier state name and no public registry code.
await db.collection('temple_registry').insertOne({ id: 'syn-temple-old', name: 'Earlier-format Temple', jurisdiction: 'syn-dist-1', stateScope: 'syn-state', status: 'active',
  ticketing: { state: 'live', kinds: ['seva'] }, version: 3, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', origin: 'onboarding' });
// Fixture registry records for the two synthetic temples used below (A set-up, B disabled).
await db.collection('temple_registry').insertMany(fixtureTemples().filter(t => t.id === templeA.institution || t.id === templeB.institution));
let s = await services(db);
const all = async () => (await s.evidence.all()) as EvidenceEvent[];

await check('migration: earlier state names mapped and a public registry code issued without clashing with fixture codes; idempotent; evidenced', async () => {
  assert.deepEqual(await s.registryStore.migrate(), ['syn-temple-old']);
  assert.deepEqual(await s.registryStore.migrate(), []);
  const old = await s.registryStore.temple('syn-temple-old');
  assert.deepEqual([old?.ticketing.state, old?.version, old?.id], ['active', 3, 'syn-temple-old']);
  assert.match(old!.registryCode, /^TR-SYN-STATE-\d{6}$/);
  const fixtureCodes = (await db.collection('temple_registry').find({ origin: 'fixture' }).toArray()).map(t => t.registryCode);
  assert.ok(!fixtureCodes.includes(old!.registryCode));
  const event = (await all()).find(e => e.action === 'registry.temple.migrate')!;
  assert.deepEqual([event.detail?.beforeState, event.detail?.afterState, event.detail?.beforeRegistryCode], ['live', 'active', 'none']);
});

await check('backfill: insert-only, idempotent; existing catalogue keeps configuring, summary-only starts not requested; codes issued; external IDs kept; evidenced', async () => {
  const first = await s.registryStore.backfill();
  assert.deepEqual(first.sort(), ['legacy-one', 'legacy-orphan', 'legacy-two']);
  assert.deepEqual(await s.registryStore.backfill(), [], 'second run inserts nothing');
  const one = await s.registryStore.temple('legacy-one'), two = await s.registryStore.temple('legacy-two'), orphan = await s.registryStore.temple('legacy-orphan');
  assert.deepEqual([one?.ticketing.state, two?.ticketing.state, orphan?.ticketing.state, orphan?.stateScope], ['configuring', 'not_requested', 'configuring', 'unscoped']);
  assert.deepEqual(one?.externalIds, [{ scheme: 'oversight-summary', value: 'legacy-t1' }]);
  const codes = (await db.collection('temple_registry').find({}).toArray()).map(t => t.registryCode);
  assert.equal(new Set(codes).size, codes.length, 'public registry codes unique');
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
  assert.deepEqual([temple?.ticketing.state, temple?.version, temple?.origin, temple?.lastChangeId], ['not_requested', 1, 'onboarding', onboard]);
  assert.match(temple!.registryCode, /^TR-SYN-STATE-\d{6}$/);
  const events = (await all()).filter(e => e.record === onboard);
  const reasons = events.map(e => [e.action, e.outcome, e.reason ?? null]);
  for (const expected of [['registry.temple.onboard.propose', 'allowed', null], ['registry.temple.onboard.approve', 'denied', 'self_approval'],
    ['registry.temple.onboard.approve', 'denied', 'temple_scope_mismatch'], ['registry.temple.onboard.approve', 'allowed', null],
    ['registry.temple.onboard.approve', 'denied', 'change_already_decided']]) assert.ok(reasons.some(r => JSON.stringify(r) === JSON.stringify(expected)), JSON.stringify(expected));
  const approved = events.find(e => e.action === 'registry.temple.onboard.approve' && e.outcome === 'allowed')!;
  assert.deepEqual(approved.approvals, [events.find(e => e.action === 'registry.temple.onboard.propose')!.id]);
});

await check('activation: a failure after the audit insert rolls back the registry update, the decision and the audit event', async () => {
  const proposal = await s.registry.proposeTicketing('operator', { temple: templeB.institution, state: 'configuring', seva: 'on', reason: 'Synthetic activation' });
  const before = await db.collection('staff_evidence').countDocuments({ action: 'registry.ticketing.approve', outcome: 'allowed' });
  inject.afterAppend = true;
  assert.match(String(await status(() => s.registry.approve('approver1', { change: proposal.change, reason: 'Injected' }))), /injected failure/);
  assert.equal((await s.registryStore.temple(templeB.institution))?.ticketing.state, 'not_requested');
  assert.equal((await s.registryStore.change(proposal.change))?.status, 'pending');
  assert.equal(await db.collection('staff_evidence').countDocuments({ action: 'registry.ticketing.approve', outcome: 'allowed' }), before);
  assert.equal(await db.collection('staff_evidence').countDocuments({ action: 'registry.ticketing.approve', reason: 'write_unconfirmed' }), 1);
  // The same change then commits cleanly.
  assert.equal(await status(() => s.registry.approve('approver1', { change: proposal.change, reason: 'Synthetic decision' })), 200);
  assert.deepEqual((await s.registryStore.temple(templeB.institution))?.ticketing, { state: 'configuring', kinds: ['seva'] });
});

await check('activation: one pending change per temple (unique index); invalid transition refused; refusals audited with before state', async () => {
  const first = await s.registry.proposeTicketing('operator', { temple: templeB.institution, state: 'active', seva: 'on', reason: 'Go live' });
  assert.equal(await status(() => s.registry.proposeTicketing('operator', { temple: templeB.institution, state: 'retired', reason: 'Parallel' })), 409);
  assert.equal(await status(() => s.registry.approve('approver1', { change: first.change, reason: 'Synthetic decision' })), 200);
  assert.equal(await status(() => s.registry.proposeTicketing('operator', { temple: templeB.institution, state: 'configuring', seva: 'on', reason: 'Not allowed from active' })), 400);
  const refusals = (await all()).filter(e => e.action === 'registry.ticketing.propose' && e.outcome === 'denied').map(e => [e.reason, e.detail?.beforeState ?? null]);
  assert.deepEqual(refusals, [['change_already_pending', null], ['invalid_module_change', 'active']]);
});

await check('catalogue gate on MongoDB: disabled and kind-not-enabled writes refused and audited; enabled kind commits', async () => {
  assert.equal(await status(() => s.ticketing.create('officerB', { name: 'Common Seva', kind: 'darshan' })), 409);
  const itemB = await s.ticketing.create('officerB', { name: 'Common Seva', kind: 'seva' });
  const itemA = await s.ticketing.create('officerA', { name: 'Common Seva', kind: 'seva' });
  assert.notEqual(itemA.id, itemB.id);
  assert.equal(await status(() => s.ticketing.create('officerA', { name: 'Legacy probe', kind: 'seva' })), 200);
  const refusal = (await all()).find(e => e.action === 'ticketing.item.create' && e.reason === 'service_kind_not_enabled');
  assert.deepEqual([refusal?.institution, refusal?.detail?.ticketingState, refusal?.detail?.enabledKinds], [templeB.institution, 'active', ['seva']]);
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
  // Tenant-safe evidence: attempts by temple A staff belong to temple A and carry no field of temple B.
  const crossed = (await all()).filter(e => e.detail?.crossTenant === true && e.institution === templeA.institution);
  assert.deepEqual(crossed.map(e => e.action).sort(), ['registry.temple.read', 'ticketing.catalogue.read', 'ticketing.tariff.approve', 'ticketing.tariff.propose']);
  assert.ok(crossed.every(e => !e.record && !JSON.stringify(e).includes(templeB.institution) && !JSON.stringify(e).includes(itemB.id)));
  assert.ok(!(await all()).some(e => e.institution === templeB.institution && JSON.stringify(e).includes('syn-executive-officer"') && e.outcome === 'denied'));
});

let suspendedTariff = '';
await check('suspension: writes refused; existing catalogue and tariffs stay readable', async () => {
  const itemB = (await s.ticketing.catalogue('officerB')).find(i => i.name === 'Common Seva')!;
  const effectiveOn = new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10);
  suspendedTariff = (await s.ticketing.propose('officerB', { item: itemB.id, amount: '80', effectiveOn, reason: 'Before suspension' })).id;
  // Deterministic race: the proposal takes its snapshot, the suspension commits, then the proposal reaches its fence.
  const change = await s.registry.proposeTicketing('operator', { temple: templeB.institution, state: 'suspended', seva: 'on', reason: 'Synthetic order' });
  let reached!: () => void; let release!: () => void;
  const atFence = new Promise<void>(resolve => { reached = resolve; });
  race.pause = { reached: () => reached(), release: new Promise<void>(resolve => { release = resolve; }) };
  const later = new Date(Date.now() + 6 * 86400_000).toISOString().slice(0, 10);
  const racing = status(() => s.ticketing.propose('officerB', { item: itemB.id, amount: '81', effectiveOn: later, reason: 'Racing the suspension' }));
  await atFence;
  assert.equal(await status(() => s.registry.approve('approver1', { change: change.change, reason: 'Synthetic decision' })), 200);
  release();
  assert.equal(await racing, 409, 'the proposal that read the old settings is refused');
  assert.equal(await db.collection('ticketing_tariffs').countDocuments({ itemId: itemB.id, effectiveOn: later }), 0);
  const raceRefusal = (await all()).filter(e => e.action === 'ticketing.tariff.propose' && e.reason === 'ticketing_suspended').at(-1);
  assert.equal(raceRefusal?.detail?.decidedInTransaction, true);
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
  assert.deepEqual(reasons, ['self_approval', 'tariff_already_approved']);
  const foreign = (await all()).filter(e => e.action === 'ticketing.tariff.approve' && e.actor === 'syn-appointed-administrator-b' && e.detail?.referenceDigest === digest(tariff.id));
  assert.deepEqual(foreign.map(e => [e.institution, e.reason, e.record ?? null]), [[templeB.institution, 'temple_scope_mismatch', null]]);
});

await check('concurrent bursts: no catalogue or tariff write commits after a committed suspension or kind removal (evidence order = commit order)', async () => {
  const onboarded = await s.registry.proposeOnboarding('operator', { id: 'syn-temple-r', name: 'Race Temple', jurisdiction: 'syn-dist-1', reason: 'Race fixture' });
  await s.registry.approve('approver1', { change: onboarded.change, reason: 'Synthetic decision' });
  actors.officerR = { personId: 'syn-executive-officer-r', assignment: assignmentFor('executive-officer', { institution: 'syn-temple-r', jurisdiction: 'syn-dist-1' }), synthetic: true };
  for (const state of ['configuring', 'active']) {
    const c = await s.registry.proposeTicketing('operator', { temple: 'syn-temple-r', state, darshan: 'on', seva: 'on', reason: 'Race setup' });
    await s.registry.approve('approver1', { change: c.change, reason: 'Synthetic decision' });
  }
  for (const [label, target] of [['kind removal', { state: 'active', seva: 'on' }], ['suspension', { state: 'suspended', seva: 'on' }]] as const) {
    const c = await s.registry.proposeTicketing('operator', { temple: 'syn-temple-r', ...target, reason: 'Race ' + label });
    const kind = label === 'kind removal' ? 'darshan' : 'seva';
    // Four writers loop continuously; the transition is approved while they run, and they stop shortly after it commits.
    let stop = false, n = 0;
    const outcomes: { name: string; status: unknown }[] = [];
    const writer = async () => { while (!stop) { const name = label + ' ' + n++; outcomes.push({ name, status: await status(() => s.ticketing.create('officerR', { name, kind })) }); } };
    const writers = Array.from({ length: 4 }, writer);
    await new Promise(r => setTimeout(r, 150));
    assert.equal(await status(() => s.registry.approve('approver1', { change: c.change, reason: 'Synthetic decision' })), 200, label);
    await new Promise(r => setTimeout(r, 150));
    stop = true;
    await Promise.all(writers);
    const events = await all();
    const transition = events.find(e => e.record === c.change && e.action === 'registry.ticketing.approve' && e.outcome === 'allowed')!;
    const committed = await db.collection('ticketing_items').find({ institution: 'syn-temple-r', name: { $regex: '^' + label } }).toArray();
    const succeeded = outcomes.filter(o => o.status === 200), refused = outcomes.filter(o => o.status === 409);
    assert.equal(committed.length, succeeded.length, label + ': committed items = successes');
    assert.equal(succeeded.length + refused.length, outcomes.length, label + ': every write either committed or was refused; others: ' + JSON.stringify(outcomes.filter(o => o.status !== 200 && o.status !== 409).map(o => String(o.status).slice(0, 300))));
    assert.ok(succeeded.length > 0 && refused.length > 0, label + ': the burst spans the transition');
    const allowed = events.filter(e => e.action === 'ticketing.item.create' && e.outcome === 'allowed' && committed.some(item => item.id === e.record));
    assert.equal(allowed.length, committed.length);
    assert.equal(allowed.filter(e => e.seq > transition.seq).length, 0, label + ': writes committed after the transition');
    const deniedAfter = events.filter(e => e.action === 'ticketing.item.create' && e.outcome === 'denied' && e.institution === 'syn-temple-r' && e.seq > transition.seq);
    assert.equal(deniedAfter.length, refused.length, label + ': every refusal evidenced after the transition');
    const results = outcomes.map(o => o.status);
    console.log(JSON.stringify({ race: label, writes: results.length, committedBefore: committed.length, refusedAfter: refused.length, transitionSeq: transition.seq }));
  }
});

await check('reject and withdraw: scope-checked, audited, history retained, pending lock freed; EO request/setup/submit cannot activate without the Ministry', async () => {
  const proposal = await s.registry.proposeTicketing('operator', { temple: templeA.institution, state: 'active', darshan: 'on', seva: 'on', reason: 'Withdraw me' });
  assert.equal(await status(() => s.registry.withdraw('operator2', { change: proposal.change, reason: 'Not mine' })), 403);
  assert.equal(await status(() => s.registry.reject('approver2', { change: proposal.change, reason: 'Other district' })), 403);
  assert.equal(await status(() => s.registry.withdraw('operator', { change: proposal.change, reason: 'Proposed in error' })), 200);
  const next = await s.registry.proposeTicketing('operator', { temple: templeA.institution, state: 'retired', reason: 'Lock is free' });
  assert.equal(await status(() => s.registry.reject('approver1', { change: next.change, reason: 'Not now' })), 200);
  assert.equal(await status(() => s.registry.reject('approver1', { change: next.change, reason: 'Again' })), 409);
  const history = await s.registryStore.changes(templeA.institution);
  assert.deepEqual(history.slice(0, 2).map(c => c.status), ['rejected', 'withdrawn']);
  // EO path on temple M (onboarded above, not requested).
  actors.officerM = { personId: 'syn-executive-officer-m', assignment: assignmentFor('executive-officer', { institution: 'syn-temple-m', jurisdiction: 'syn-dist-1' }), synthetic: true };
  await s.registry.request('officerM', { seva: 'on', reason: 'Request' });
  await s.registry.saveSetup('officerM', { seva: 'on', reason: 'Setup' });
  const submitted = await s.registry.submit('officerM', { reason: 'Submit' });
  assert.equal((await s.registryStore.temple('syn-temple-m'))?.ticketing.state, 'awaiting_approval');
  assert.equal(await status(() => s.registry.withdraw('officerA', { change: submitted.change, reason: 'Other temple' })), 403);
  assert.equal(await status(() => s.registry.reject('approver1', { change: submitted.change, reason: 'Incomplete' })), 200);
  assert.equal((await s.registryStore.temple('syn-temple-m'))?.ticketing.state, 'configuring');
  const again = await s.registry.submit('officerM', { reason: 'Resubmit' });
  assert.equal(await status(() => s.registry.approve('approver1', { change: again.change, reason: 'Synthetic decision' })), 200);
  assert.equal((await s.registryStore.temple('syn-temple-m'))?.ticketing.state, 'active');
  const actions = (await all()).filter(e => e.institution === 'syn-temple-m' && e.outcome === 'allowed' && e.action.startsWith('registry.module.')).map(e => e.action);
  assert.deepEqual(actions, ['registry.module.request', 'registry.module.setup', 'registry.module.submit', 'registry.module.activation.reject', 'registry.module.submit', 'registry.module.activation.approve']);
});

await check('publication on MongoDB: versioned statewide definition, independent temple instances and prices, local review with history, legacy unreviewed, single eligibility rule', async () => {
  // Temple A to active (Ministry two-person); temple M is active with seva (above).
  const go = await s.registry.proposeTicketing('operator', { temple: templeA.institution, state: 'active', darshan: 'on', seva: 'on', reason: 'Activate A' });
  await s.registry.approve('approver1', { change: go.change, reason: 'Synthetic decision' });
  const def = await s.offerings.publish('publisher', { code: 'SW-ARCHANE', name: 'Archane', kind: 'seva', reason: 'Statewide' });
  assert.equal(await status(() => s.offerings.publish('publisher', { code: 'SW-ARCHANE', name: 'Again', kind: 'seva', reason: 'Duplicate code' })), 409);
  assert.equal(await status(() => s.offerings.publish('officerA', { code: 'SW-X', name: 'X', kind: 'seva', reason: 'Staff' })), 403);
  const v2 = await s.offerings.publish('publisher', { definition: def.definition, name: 'Archane (general)', reason: 'Revision' });
  assert.equal(v2.version, 2);
  assert.deepEqual((await db.collection('ticketing_definition_versions').find({ definitionId: def.definition }).toArray()).map(v => v.version), [1, 2]);
  const instA = await s.offerings.adopt('officerA', { definition: def.definition });
  const instM = await s.offerings.adopt('officerM', { definition: def.definition });
  assert.notEqual(instA.id, instM.id);
  assert.equal(await status(() => s.offerings.adopt('officerA', { definition: def.definition })), 409, 'unique index one_instance_per_definition');
  const today = localDay(new Date());
  const price = async (officer: string, admin: string, item: string, amount: string) => {
    const t = await s.ticketing.propose(officer, { item, amount, effectiveOn: today, reason: 'Synthetic rate' });
    assert.equal(await status(() => s.ticketing.approve(admin, { tariff: t.id, reason: 'Synthetic decision' })), 200);
  };
  actors.adminM = { personId: 'syn-appointed-administrator-m', assignment: assignmentFor('appointed-administrator', { institution: 'syn-temple-m', jurisdiction: 'syn-dist-1' }), synthetic: true };
  await price('officerA', 'adminA', instA.id, '50');
  await price('officerM', 'adminM', instM.id, '65');
  const codeA = (await s.registryStore.temple(templeA.institution))!.registryCode, codeM = (await s.registryStore.temple('syn-temple-m'))!.registryCode;
  assert.deepEqual((await s.offerings.publicCatalogue(codeA))!.offerings.map(o => [o.name, o.amountMinor]), [['Archane (general)', 5000]]);
  assert.deepEqual((await s.offerings.publicCatalogue(codeM))!.offerings.map(o => [o.name, o.amountMinor]), [['Archane (general)', 6500]]);

  // Local offerings with identical names, different prices; pending and rejected never list; history kept.
  const localA = await s.ticketing.create('officerA', { name: 'Common Seva', kind: 'seva' });
  const localM = await s.ticketing.create('officerM', { name: 'Common Seva', kind: 'seva' });
  await price('officerA', 'adminA', localA.id, '11');
  await price('officerM', 'adminM', localM.id, '22');
  const listed = async (code: string) => (await s.offerings.publicCatalogue(code))!.offerings.map(o => o.name + ':' + o.amountMinor).sort();
  assert.deepEqual(await listed(codeA), ['Archane (general):5000']);
  await s.offerings.submit('officerA', { item: localA.id, reason: 'Submit A' });
  await s.offerings.submit('officerM', { item: localM.id, reason: 'Submit M' });
  assert.deepEqual(await listed(codeA), ['Archane (general):5000'], 'pending does not list');
  assert.equal(await status(async () => s.offerings.decide('reviewer2', { item: localA.id, submission: await pendingSubmission(localA.id), decision: 'approve', reason: 'Other district' })), 403);
  assert.equal(await status(async () => s.offerings.decide('selfReviewer', { item: localA.id, submission: await pendingSubmission(localA.id), decision: 'approve', reason: 'Self' })), 403);
  const both = await Promise.all([status(async () => s.offerings.decide('reviewer1', { item: localA.id, submission: await pendingSubmission(localA.id), decision: 'approve', reason: 'R' })),
    status(async () => s.offerings.decide('reviewer1', { item: localA.id, submission: await pendingSubmission(localA.id), decision: 'reject', reason: 'R' }))]);
  assert.deepEqual(both.sort(), [200, 409]);
  await s.offerings.decide('reviewer1', { item: localM.id, submission: await pendingSubmission(localM.id), decision: 'reject', reason: 'Incomplete' });
  assert.ok(!(await listed(codeM)).some(n => n.startsWith('Common Seva')), 'rejected does not list');
  await s.offerings.submit('officerM', { item: localM.id, reason: 'Resubmit' });
  await s.offerings.decide('reviewer1', { item: localM.id, submission: await pendingSubmission(localM.id), decision: 'approve', reason: 'Fixed' });
  assert.deepEqual(await listed(codeM), ['Archane (general):6500', 'Common Seva:2200']);
  const storedM = await db.collection('ticketing_items').findOne({ id: localM.id });
  assert.deepEqual(storedM?.review.history.map((h: { action: string }) => h.action), ['submit', 'reject', 'submit', 'approve']);
  assert.ok(!(await listed(codeA)).includes('Common Seva:2200') && !(await listed(codeM)).includes('Common Seva:1100'));

  // Legacy item (inserted above, no review): unreviewed, unlisted even with an approved tariff; submittable through the legacy filter.
  const legacy = await db.collection('ticketing_items').findOne({ id: '11111111-1111-4111-8111-111111111111' });
  assert.equal(legacy?.review, undefined);
  const eligibility = await s.offerings.eligibility('legacy-one', [legacy as never]);
  assert.ok(eligibility[0].reasons.includes('offering_not_approved') && eligibility[0].reasons.includes('module_not_active'));
  actors.officerLegacy = { personId: 'syn-executive-officer-legacy', assignment: assignmentFor('executive-officer', { institution: 'legacy-one', jurisdiction: 'syn-dist-1' }), synthetic: true };
  assert.equal(await status(() => s.offerings.submit('officerLegacy', { item: legacy!.id, reason: 'Legacy submit' })), 200);
  assert.equal((await db.collection('ticketing_items').findOne({ id: legacy!.id }))?.review.status, 'submitted');

  // Withdrawal of the definition unlists both instances; temple records stay.
  await s.offerings.withdrawDefinition('publisher', { definition: def.definition, reason: 'Withdraw' });
  const approvedA = (await db.collection('ticketing_items').findOne({ id: localA.id }))?.review.status === 'approved';
  assert.deepEqual(await listed(codeA), approvedA ? ['Common Seva:1100'] : [], 'only temple A\'s own local offering remains, if approved');
  assert.ok(!(await listed(codeA)).some(n => n.startsWith('Archane')) && !(await listed(codeM)).some(n => n.startsWith('Archane')));
  assert.equal(await db.collection('ticketing_items').countDocuments({ definitionId: def.definition }), 2);
  const evts = await all();
  assert.ok(evts.some(e => e.action === 'ticketing.offering.approve' && e.reason === 'temple_scope_mismatch' && e.institution === templeA.institution));
  assert.ok(evts.some(e => e.action === 'ticketing.offering.approve' && e.reason === 'self_approval'));
  console.log(JSON.stringify({ publicA: await listed(codeA), publicM: await listed(codeM) }));
});

await check('stale offering decision on MongoDB: a decision delayed inside its transaction while the submission is rejected and resubmitted is refused; the new submission stays pending', async () => {
  const item = await s.ticketing.create('officerA', { name: 'Interleaved seva', kind: 'seva' });
  await s.offerings.submit('officerA', { item: item.id, reason: 'First submission' });
  const first = (await pendingSubmission(item.id))!;
  for (const stale of ['approve', 'reject'] as const) {
    const firstNow = (await pendingSubmission(item.id))!;
    let reached!: () => void; let release!: () => void;
    const atWrite = new Promise<void>(resolve => { reached = resolve; });
    race.review = { reached: () => reached(), release: new Promise<void>(resolve => { release = resolve; }) };
    const delayed = status(() => s.offerings.decide('reviewer1', { item: item.id, submission: firstNow, decision: stale, reason: 'Delayed ' + stale }));
    await atWrite;   // the delayed decision has passed its checks and holds a snapshot in which firstNow is pending
    assert.equal(await status(() => s.offerings.decide('reviewer1', { item: item.id, submission: firstNow, decision: 'reject', reason: 'Decided first' })), 200);
    await s.offerings.submit('officerA', { item: item.id, reason: 'Resubmission' });
    const second = (await pendingSubmission(item.id))!;
    release();
    assert.equal(await delayed, 409, stale);
    const stored = await db.collection('ticketing_items').findOne({ id: item.id });
    assert.deepEqual([stored?.review.status, stored?.review.submission], ['submitted', second], stale + ': the resubmission stays pending');
    const evts = await all();
    const allowedOnFirst = evts.filter(e => e.outcome === 'allowed' && e.record === item.id && e.action !== 'ticketing.offering.submit' && e.approvals?.includes(firstNow));
    assert.equal(allowedOnFirst.length, 1, stale + ': only the decision that committed first');
    assert.equal(allowedOnFirst[0].detail?.decisionReason, 'Decided first');
    const refusal = evts.filter(e => e.record === item.id && e.reason === 'offering_submission_changed').at(-1);
    assert.deepEqual([refusal?.outcome, refusal?.detail?.submission], ['denied', firstNow]);
    assert.equal((await db.collection('ticketing_items').findOne({ id: item.id }))?.review.history.filter((h: { action: string }) => h.action !== 'submit').length,
      stale === 'approve' ? 1 : 2, stale + ': no extra decision entry');
  }
  assert.notEqual(first, await pendingSubmission(item.id));
});

// ---- Slots and holds ----
let slotState: { itemA: string; itemM: string; slotA: string; slotM: string } | undefined;
await check('slots on MongoDB: identical name and time in two temples, independent prices and inventory; unique start; cross-temple refused', async () => {
  actors.cashierA = { personId: 'syn-cashier-a', assignment: assignmentFor('cashier', templeA), synthetic: true };
  actors.cashierM = { personId: 'syn-cashier-m', assignment: assignmentFor('cashier', { institution: 'syn-temple-m', jurisdiction: 'syn-dist-1' }), synthetic: true };
  const day = (n: number) => localDay(new Date(clock().getTime() + n * 86400_000));
  const approvedOffering = async (officer: string, admin: string, amount: string) => {
    const item = await s.ticketing.create(officer, { name: 'Morning Seva', kind: 'seva' });
    const t = await s.ticketing.propose(officer, { item: item.id, amount, effectiveOn: day(0), reason: 'Synthetic rate' });
    await s.ticketing.approve(admin, { tariff: t.id, reason: 'Synthetic decision' });
    await s.offerings.submit(officer, { item: item.id, reason: 'Submit' });
    await s.offerings.decide('reviewer1', { item: item.id, submission: await pendingSubmission(item.id), decision: 'approve', reason: 'Approve' });
    return item.id;
  };
  const itemA = await approvedOffering('officerA', 'adminA', '30'), itemM = await approvedOffering('officerM', 'adminM', '60');
  const slotA = await s.slots.createSlot('officerA', { item: itemA, date: day(1), start: '06:00', end: '07:00', capacity: '3' });
  const slotM = await s.slots.createSlot('officerM', { item: itemM, date: day(1), start: '06:00', end: '07:00', capacity: '5' });
  assert.equal(await status(() => s.slots.createSlot('officerA', { item: itemA, date: day(1), start: '06:00', end: '06:30', capacity: '3' })), 409, 'unique index one_slot_per_item_start');
  assert.equal(await status(() => s.slots.createHold('cashierA', { slot: slotM.id, quantity: 1, requestKey: 'cross-temple-0001' })), 403);
  const codeA = (await s.registryStore.temple(templeA.institution))!.registryCode, codeM = (await s.registryStore.temple('syn-temple-m'))!.registryCode;
  const pa = (await s.slots.availability(codeA, day(1)))!.slots.filter(x => x.name === 'Morning Seva'), pm = (await s.slots.availability(codeM, day(1)))!.slots.filter(x => x.name === 'Morning Seva');
  assert.deepEqual(pa.map(x => [x.start, x.remaining, x.amountMinor]), [['06:00', 3, 3000]]);
  assert.deepEqual(pm.map(x => [x.start, x.remaining, x.amountMinor]), [['06:00', 5, 6000]]);
  slotState = { itemA, itemM, slotA: slotA.id, slotM: slotM.id };
});

await check('last-place contention on MongoDB: ten concurrent holds for one remaining place grant exactly one; capacity enforced by the database', async () => {
  const { slotA } = slotState!;
  assert.equal(await status(() => s.slots.createHold('cashierA', { slot: slotA, quantity: 2, requestKey: 'contention-base-01' })), 200);
  const results = await Promise.all(Array.from({ length: 10 }, (_, i) => status(() => s.slots.createHold('cashierA', { slot: slotA, quantity: 1, requestKey: 'contention-' + String(i).padStart(4, '0') }))));
  assert.deepEqual(results.sort(), [200, 409, 409, 409, 409, 409, 409, 409, 409, 409]);
  const slot = await db.collection('ticketing_slots').findOne({ id: slotA });
  const active = await db.collection('ticketing_holds').find({ slotId: slotA, status: 'active' }).toArray();
  assert.deepEqual([slot?.held, slot?.capacity, active.reduce((sum, h) => sum + h.quantity, 0)], [3, 3, 3]);
  assert.equal((await all()).filter(e => e.action === 'ticketing.hold.create' && e.reason === 'slot_sold_out').length, 9);
});

await check('duplicate requests on MongoDB: concurrent retries with one key create one hold and one increment; a changed payload is refused', async () => {
  const { slotM } = slotState!;
  const burst = await Promise.all(Array.from({ length: 6 }, () => s.slots.createHold('cashierM', { slot: slotM, quantity: 2, requestKey: 'duplicate-key-0001' }).catch(e => e)));
  assert.equal(new Set(burst.map(r => r.hold?.id)).size, 1, 'one hold');
  assert.equal(burst.filter(r => r.replayed === false).length, 1);
  assert.equal((await db.collection('ticketing_slots').findOne({ id: slotM }))?.held, 2, 'one increment');
  assert.equal(await db.collection('ticketing_holds').countDocuments({ requestKey: 'duplicate-key-0001' }), 1);
  const changed = await status(() => s.slots.createHold('cashierM', { slot: slotM, quantity: 3, requestKey: 'duplicate-key-0001' }));
  assert.equal(changed, 409);
  assert.equal((await all()).filter(e => e.reason === 'request_key_reused').length, 1);
});

await check('expiry races on MongoDB: concurrent sweeps and a release close each hold once and return places once; a lapsed place is re-held without overselling', async () => {
  const { slotM } = slotState!;
  const h1 = (await s.slots.createHold('cashierM', { slot: slotM, quantity: 1, requestKey: 'expiry-race-0001' })).hold;
  await s.slots.createHold('cashierM', { slot: slotM, quantity: 2, requestKey: 'expiry-race-0002' });
  assert.equal((await db.collection('ticketing_slots').findOne({ id: slotM }))?.held, 5);
  offset += 601_000;
  // The sweep is global: every active hold in any temple whose expiry has passed is due (temple A's contention holds too).
  const dueBefore = await db.collection('ticketing_holds').countDocuments({ status: 'active', expiresAt: { $lte: clock().toISOString() } });
  const outcome = await Promise.all([s.slots.expireDue(), s.slots.expireDue(), s.slots.expireDue(),
    status(() => s.slots.releaseHold('cashierM', { hold: h1.id, reason: 'Released at expiry' }))]);
  const closedBySweeps = (outcome[0] as number) + (outcome[1] as number) + (outcome[2] as number);
  const releaseWon = outcome[3] === 200;
  assert.equal(closedBySweeps + (releaseWon ? 1 : 0), dueBefore, 'every due hold closed exactly once');
  assert.equal(await db.collection('ticketing_holds').countDocuments({ status: 'active', expiresAt: { $lte: clock().toISOString() } }), 0);
  assert.equal((await db.collection('ticketing_slots').findOne({ id: slotM }))?.held, 0);
  const expiries = (await all()).filter(e => e.action === 'ticketing.hold.expire');
  assert.equal(new Set(expiries.map(e => e.record)).size, expiries.length, 'no double expiry');
  // Fill, let it lapse, then a new hold sweeps first and takes the places.
  await s.slots.createHold('cashierM', { slot: slotM, quantity: 5, requestKey: 'expiry-refill-0001' });
  offset += 601_000;
  assert.equal(await status(() => s.slots.createHold('cashierM', { slot: slotM, quantity: 5, requestKey: 'expiry-refill-0002' })), 200);
  assert.equal((await db.collection('ticketing_slots').findOne({ id: slotM }))?.held, 5);
});

await check('price snapshot on MongoDB: an existing hold keeps its tariff after a newer tariff for the slot date is approved', async () => {
  const { itemA, slotA } = slotState!;
  offset += 601_000;   // let the contention holds lapse
  const before = (await s.slots.createHold('cashierA', { slot: slotA, quantity: 1, requestKey: 'snapshot-0001' })).hold;
  // The slot's own date: recomputing "tomorrow" here drifts past midnight IST when the check runs late in the evening.
  const day1 = (await db.collection('ticketing_slots').findOne({ id: slotA }))!.date as string;
  const t = await s.ticketing.propose('officerA', { item: itemA, amount: '35', effectiveOn: day1, reason: 'New rate' });
  await s.ticketing.approve('adminA', { tariff: t.id, reason: 'Synthetic decision' });
  const after = (await s.slots.createHold('cashierA', { slot: slotA, quantity: 1, requestKey: 'snapshot-0002' })).hold;
  const stored = await db.collection('ticketing_holds').findOne({ id: before.id });
  assert.deepEqual([stored?.unit.amountMinor, stored?.totalMinor, after.unitAmountMinor], [3000, 3000, 3500]);
});

await check('suspension during a hold on MongoDB (forced interleaving): the hold that read the old settings is refused; nothing held; existing holds kept and releasable', async () => {
  const { slotM } = slotState!;
  const before = await db.collection('ticketing_slots').findOne({ id: slotM });
  offset += 601_000;
  await s.slots.expireDue();
  const kept = (await s.slots.createHold('cashierM', { slot: slotM, quantity: 1, requestKey: 'suspend-kept-0001' })).hold;
  const pause = pauseAt('capacity');
  const racing = status(() => s.slots.createHold('cashierM', { slot: slotM, quantity: 1, requestKey: 'suspend-race-0001' }));
  await pause.at;   // the hold has passed eligibility and holds a snapshot in which temple M is active
  const change = await s.registry.proposeTicketing('operator', { temple: 'syn-temple-m', state: 'suspended', seva: 'on', reason: 'Synthetic order' });
  assert.equal(await status(() => s.registry.approve('approver1', { change: change.change, reason: 'Synthetic decision' })), 200);
  pause.release();
  assert.equal(await racing, 409);
  assert.equal(await db.collection('ticketing_holds').countDocuments({ requestKey: 'suspend-race-0001' }), 0);
  const refusal = (await all()).filter(e => e.action === 'ticketing.hold.create' && e.outcome === 'denied').at(-1);
  assert.deepEqual([refusal?.reason, refusal?.detail?.decidedInTransaction], ['ticketing_suspended', true]);
  assert.equal((await db.collection('ticketing_slots').findOne({ id: slotM }))?.held, 1, 'only the kept hold');
  assert.equal((await db.collection('ticketing_holds').findOne({ id: kept.id }))?.status, 'active', 'existing hold preserved');
  assert.equal(await status(() => s.slots.releaseHold('cashierM', { hold: kept.id, reason: 'Recovery' })), 200);
  assert.equal((await db.collection('ticketing_slots').findOne({ id: slotM }))?.held, 0);
  assert.ok(before);
});

await check('end boundary on MongoDB (forced interleaving): a hold that passed its checks before the end but writes after it is refused with a fresh clock; earlier holds are not renewed', async () => {
  const { itemA } = slotState!;
  const startDate = localDay(new Date(clock().getTime() + 2 * 86400_000));
  const slot = await s.slots.createSlot('officerA', { item: itemA, date: startDate, start: '06:00', end: '07:00', capacity: '5' });
  const end = startInstant(startDate, '07:00').getTime();
  assert.equal(slot.endsAt, new Date(end).toISOString());
  offset = end - 1000 - Date.now();   // one second before the end
  const early = (await s.slots.createHold('cashierA', { slot: slot.id, quantity: 1, requestKey: 'boundary-early-0001' })).hold;
  assert.equal(early.expiresAt, new Date(end).toISOString(), 'expiry capped at the end');
  const pause = pauseAt('capacity');
  const racing = status(() => s.slots.createHold('cashierA', { slot: slot.id, quantity: 1, requestKey: 'boundary-race-0001' }));
  await pause.at;   // eligibility and the application-level end check passed before the end
  offset = end + 1 - Date.now();   // the end passes while the transaction waits
  pause.release();
  assert.equal(await racing, 409);
  assert.equal(await db.collection('ticketing_holds').countDocuments({ requestKey: 'boundary-race-0001' }), 0);
  const refusal = (await all()).filter(e => e.action === 'ticketing.hold.create' && e.outcome === 'denied').at(-1);
  assert.deepEqual([refusal?.reason, refusal?.detail?.decidedInTransaction], ['slot_ended', true]);
  assert.equal((await db.collection('ticketing_slots').findOne({ id: slot.id }))?.held, 1);
  // Exactly at the end and after it, the application check refuses directly; public availability excludes the slot.
  offset = end - Date.now();
  assert.equal(await status(() => s.slots.createHold('cashierA', { slot: slot.id, quantity: 1, requestKey: 'boundary-at-0001' })), 409);
  const codeA = (await s.registryStore.temple(templeA.institution))!.registryCode;
  assert.ok(!(await s.slots.availability(codeA, startDate))!.slots.some(x => x.start === '06:00' && x.name === 'Morning Seva'));
  // A retry of the early request returns it unchanged (no renewal).
  const retry = await s.slots.createHold('cashierA', { slot: slot.id, quantity: 1, requestKey: 'boundary-early-0001' });
  assert.deepEqual([retry.replayed, retry.hold.id, retry.hold.expiresAt], [true, early.id, early.expiresAt]);
  assert.equal(await s.slots.expireDue(), 1);
  assert.equal((await db.collection('ticketing_slots').findOne({ id: slot.id }))?.held, 0);
  offset = 0;
});

// ---- Bookings, synthetic payment callbacks, tickets/receipts ----
let bookingSlot = '';
const pay = (order: { id: string; amountMinor: number; institution: string }, fields: Record<string, unknown> = {}, code?: string) => (async () => {
  const temple = code ?? (await s.registryStore.temple(order.institution))!.registryCode;
  const raw = JSON.stringify({ eventId: 'evt_' + randomUUID().replaceAll('-', ''), orderId: order.id, temple, amountMinor: order.amountMinor, currency: 'INR', status: 'captured', occurredAt: clock().toISOString(), ...fields });
  return { raw, result: await s.bookings.callback(raw, signCallback(secrets.paymentSecret, raw)) };
})();
const newHold = async (cashier: string, slot: string, quantity = 1) => (await s.slots.createHold(cashier, { slot, quantity, requestKey: 'bk-' + randomUUID().slice(0, 18) })).hold;

await check('booking on MongoDB: rollback of an injected failure leaves hold, capacity, order, numbering and events untouched; the same callback then books exactly once', async () => {
  offset = 0;
  const { itemA } = slotState!;
  const slot = await s.slots.createSlot('officerA', { item: itemA, date: localDay(new Date(clock().getTime() + 3 * 86400_000)), start: '08:00', end: '09:00', capacity: '10' });
  bookingSlot = slot.id;
  const hold = await newHold('cashierA', slot.id, 2);
  const order = await s.bookings.createOrder('cashierA', { hold: hold.id });
  assert.equal(order.amountMinor, hold.totalMinor);
  const counterBefore = await db.collection('ticketing_receipt_counters').countDocuments();
  inject.afterAppend = true;   // throws inside the confirmation transaction after its first evidence write
  const raw = JSON.stringify({ eventId: 'evt_rollback_0001', orderId: order.id, temple: (await s.registryStore.temple(templeA.institution))!.registryCode, amountMinor: order.amountMinor, currency: 'INR', status: 'captured', occurredAt: clock().toISOString() });
  assert.match(String(await status(() => s.bookings.callback(raw, signCallback(secrets.paymentSecret, raw)))), /injected failure/);
  assert.equal((await db.collection('ticketing_holds').findOne({ id: hold.id }))?.status, 'active');
  assert.deepEqual([(await db.collection('ticketing_slots').findOne({ id: slot.id }))?.held, (await db.collection('ticketing_slots').findOne({ id: slot.id }))?.booked ?? 0], [2, 0]);
  assert.equal((await db.collection('ticketing_orders').findOne({ id: order.id }))?.status, 'pending');
  assert.equal(await db.collection('ticketing_bookings').countDocuments({ orderId: order.id }), 0);
  assert.equal(await db.collection('ticketing_receipts').countDocuments({ orderId: order.id }), 0);
  assert.equal(await db.collection('payment_events').countDocuments({ eventId: 'evt_rollback_0001' }), 0);
  assert.equal(await db.collection('ticketing_receipt_counters').countDocuments(), counterBefore);
  const retried = await s.bookings.callback(raw, signCallback(secrets.paymentSecret, raw));
  assert.deepEqual([retried.status, retried.body.outcome], [200, 'booked']);
  const slotNow = await db.collection('ticketing_slots').findOne({ id: slot.id });
  assert.deepEqual([slotNow?.held, slotNow?.booked], [0, 2]);
  const receipt = await db.collection('ticketing_receipts').findOne({ orderId: order.id });
  assert.ok(receipt?.number.endsWith('/000001'));
});

await check('booking contention on MongoDB: concurrent captures of one order issue one receipt; concurrent captures of different orders get unique sequential numbers; places consumed once', async () => {
  const hold = await newHold('cashierA', bookingSlot, 1);
  const order = await s.bookings.createOrder('cashierA', { hold: hold.id });
  assert.equal((await pay(order, { status: 'failed' })).result.body.outcome, 'failed_recorded');
  const same = await Promise.all(Array.from({ length: 5 }, () => pay(order)));
  assert.deepEqual(same.map(r => r.result.body.outcome).sort(), ['booked', 'duplicate_capture', 'duplicate_capture', 'duplicate_capture', 'duplicate_capture']);
  assert.equal(await db.collection('ticketing_receipts').countDocuments({ orderId: order.id }), 1);
  const paid = await db.collection('ticketing_orders').findOne({ id: order.id });
  assert.deepEqual([paid?.status, 'reason' in (paid ?? {})], ['paid', false], 'a paid order keeps no stale failure reason');
  const orders = await Promise.all(Array.from({ length: 5 }, async () => s.bookings.createOrder('cashierA', { hold: (await newHold('cashierA', bookingSlot, 1)).id })));
  const many = await Promise.all(orders.map(o => pay(o)));
  assert.ok(many.every(r => r.result.body.outcome === 'booked'));
  const seqs = (await db.collection('ticketing_receipts').find({ institution: templeA.institution }).toArray()).map(r => r.seq).sort((a, b) => a - b);
  assert.deepEqual(seqs, [1, 2, 3, 4, 5, 6, 7]);
  const concurrentReceipts = await db.collection('ticketing_receipts').find({ orderId: { $in: orders.map(o => o.id) } }).toArray();
  assert.equal(new Set(concurrentReceipts.map(r => r.ticketRange.code)).size, 1);
  const starts = concurrentReceipts.map(r => Number(r.ticketRange.first)).sort((a, b) => a - b);
  assert.deepEqual(starts, Array.from({length: orders.length}, (_, i) => starts[0] + i));
  const slot = await db.collection('ticketing_slots').findOne({ id: bookingSlot });
  assert.deepEqual([slot?.held, slot?.booked], [0, 8]);
  // Duplicate number blocked by the unique index.
  const existing = await db.collection('ticketing_receipts').findOne({ institution: templeA.institution, seq: 3 });
  await assert.rejects(db.collection('ticketing_receipts').insertOne({ ...existing, _id: undefined, id: randomUUID(), bookingId: randomUUID() } as never), /E11000/);
});

await check('callbacks on MongoDB: duplicate replay, failed, late, amount and tenant mismatch are retained and evidenced; late capture never resurrects places', async () => {
  const hold = await newHold('cashierA', bookingSlot, 1);
  const order = await s.bookings.createOrder('cashierA', { hold: hold.id });
  const failed = await pay(order, { status: 'failed' });
  assert.equal(failed.result.body.outcome, 'failed_recorded');
  const replay = await s.bookings.callback(failed.raw, signCallback(secrets.paymentSecret, failed.raw));
  assert.deepEqual([replay.body.outcome, replay.body.replayed], ['failed_recorded', true]);
  assert.equal((await pay(order, { amountMinor: order.amountMinor + 100 })).result.body.reason, 'amount_mismatch');
  const codeM = (await s.registryStore.temple('syn-temple-m'))!.registryCode;
  assert.equal((await pay(order, {}, codeM)).result.body.reason, 'tenant_mismatch');
  assert.equal((await db.collection('ticketing_orders').findOne({ id: order.id }))?.status, 'failed');
  offset += 601_000;
  await s.slots.expireDue();
  const before = await db.collection('ticketing_slots').findOne({ id: bookingSlot });
  const late = await pay(order);
  assert.deepEqual([late.result.body.outcome, late.result.body.reason], ['late_unfulfilled', 'hold_expired']);
  const after = await db.collection('ticketing_slots').findOne({ id: bookingSlot });
  assert.deepEqual([after?.held, after?.booked], [before?.held, before?.booked], 'no resurrected places');
  assert.equal(await db.collection('ticketing_receipts').countDocuments({ orderId: order.id }), 0);
  assert.deepEqual((await db.collection('payment_events').find({ orderId: order.id }).sort({ receivedAt: 1 }).toArray()).map(e => e.outcome),
    ['failed_recorded', 'rejected', 'rejected', 'late_unfulfilled']);
  const bad = await s.bookings.callback(failed.raw, '0'.repeat(64));
  assert.equal(bad.status, 401);
  const evts = (await all()).filter(e => e.action === 'payment.callback');
  for (const reason of ['amount_mismatch', 'tenant_mismatch', 'hold_expired', 'signature_invalid']) assert.ok(evts.some(e => e.reason === reason), reason);
  offset = 0;
});

await check('expiry racing confirmation on MongoDB (forced interleaving): the hold expires while a capture waits inside its transaction; the capture retries on a fresh clock and is late', async () => {
  const hold = await newHold('cashierA', bookingSlot, 1);
  const order = await s.bookings.createOrder('cashierA', { hold: hold.id });
  const pause = pauseAt('convert');
  const racing = pay(order);
  await pause.at;   // the capture read the hold as active and unexpired
  offset = Date.parse(hold.expiresAt) - Date.now() + 1;
  assert.equal(await s.slots.expireDue(), 1, 'the sweep commits first');
  pause.release();
  const result = await racing;
  assert.deepEqual([result.result.body.outcome, result.result.body.reason], ['late_unfulfilled', 'hold_expired']);
  assert.equal((await db.collection('ticketing_holds').findOne({ id: hold.id }))?.status, 'expired');
  assert.equal(await db.collection('ticketing_receipts').countDocuments({ orderId: order.id }), 0);
  const slot = await db.collection('ticketing_slots').findOne({ id: bookingSlot });
  assert.deepEqual([slot?.held, slot?.booked], [0, 8]);
  offset = 0;
});

await check('tickets on MongoDB: two temples number independently; QR verifies with safe fields only; modified and foreign QRs fail', async () => {
  const { itemM } = slotState!;
  // Temple M was suspended by an earlier check; reactivate it through the Ministry two-person path.
  const reactivate = await s.registry.proposeTicketing('operator', { temple: 'syn-temple-m', state: 'active', seva: 'on', reason: 'Resume after synthetic order' });
  await s.registry.approve('approver1', { change: reactivate.change, reason: 'Synthetic decision' });
  const slotM = await s.slots.createSlot('officerM', { item: itemM, date: localDay(new Date(clock().getTime() + 3 * 86400_000)), start: '08:00', end: '09:00', capacity: '5' });
  const holdM = await newHold('cashierM', slotM.id, 1);
  const orderM = await s.bookings.createOrder('cashierM', { hold: holdM.id });
  assert.equal(await status(() => s.bookings.createOrder('cashierA', { hold: holdM.id })), 403, 'cross-temple order');
  assert.equal((await pay(orderM)).result.body.outcome, 'booked');
  const receiptM = await db.collection('ticketing_receipts').findOne({ orderId: orderM.id });
  const receiptA = await db.collection('ticketing_receipts').findOne({ institution: templeA.institution, seq: 1 });
  assert.ok(receiptM?.number.endsWith('/000001') && receiptM.number.startsWith('TR-SYN-STATE-'));
  const codeA = (await s.registryStore.temple(templeA.institution))!.registryCode, codeM = (await s.registryStore.temple('syn-temple-m'))!.registryCode;
  const ok = await s.bookings.verify(receiptA!.qr, codeA);
  assert.equal(ok.valid, true);
  assert.ok(!JSON.stringify(ok).includes(receiptA!.bookingId) && !JSON.stringify(ok).includes(templeA.institution));
  assert.equal((await s.bookings.verify(receiptA!.qr, codeM)).valid, false, 'foreign temple');
  const [p, body, mac] = receiptA!.qr.split('.');
  assert.equal((await s.bookings.verify([p, body, (mac[0] === 'A' ? 'B' : 'A') + mac.slice(1)].join('.'), codeA)).valid, false, 'modified signature');
  const changed = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), n: receiptM!.number })).toString('base64url');
  assert.equal((await s.bookings.verify([p, changed, mac].join('.'), codeA)).valid, false, 'modified payload');
});

// ---- Ticket printing: originals capped at the paid quantity, approved reprints with DUPLICATE copies and invalidated QRs ----
let printSlot = '';
const paidReceipt = async (cashier: string, slot: string, quantity: number) => {
  const order = await s.bookings.createOrder(cashier, { hold: (await newHold(cashier, slot, quantity)).id });
  assert.equal((await pay(order)).result.body.outcome, 'booked');
  return (await db.collection<Receipt>('ticketing_receipts').findOne({ orderId: order.id }))!;
};
const printKey = () => 'pk-' + randomUUID().replaceAll('-', '').slice(0, 20);
const ticketsOf = (receiptId: string) => db.collection('ticketing_tickets').find({ receiptId }).sort({ index: 1 }).toArray();

await check('printing on MongoDB: 5 paid print as 3 then 2; a sixth original is refused; concurrent batches never exceed the paid quantity; an idempotent key returns one batch', async () => {
  offset = 0;
  actors.supervisorA = { personId: 'syn-ticketing-supervisor-a', assignment: assignmentFor('ticketing-supervisor', templeA), synthetic: true };
  actors.supervisorM = { personId: 'syn-ticketing-supervisor-m', assignment: assignmentFor('ticketing-supervisor', { institution: 'syn-temple-m', jurisdiction: 'syn-dist-1' }), synthetic: true };
  actors.selfSupervisorA = { personId: 'syn-cashier-a', assignment: assignmentFor('ticketing-supervisor', templeA), synthetic: true };
  const fixture = syntheticDevices([templeA.institution, 'syn-temple-m']);
  await db.collection('ticketing_counters').insertMany(fixture.counters.map(c => ({ ...c })));
  await db.collection('ticketing_printers').insertMany(fixture.printers.map(p => ({ ...p })));
  verified('cashierA'); verified('cashierM');
  const { itemA } = slotState!;
  printSlot = (await s.slots.createSlot('officerA', { item: itemA, date: localDay(new Date(clock().getTime() + 4 * 86400_000)), start: '08:00', end: '09:00', capacity: '40' })).id;
  const receipt = await paidReceipt('cashierA', printSlot, 5);
  const first = await s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: receipt.id, count: 3, requestKey: printKey() });
  const second = await s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: receipt.id, count: 2, requestKey: printKey() });
  assert.deepEqual([...first.batch.numbers, ...second.batch.numbers], [1, 2, 3, 4, 5].map(i => admissionTicketNumber(receipt, i)));
  assert.equal(await status(() => s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: receipt.id, count: 1, requestKey: printKey() })), 409);
  assert.equal((await db.collection('ticketing_receipts').findOne({ id: receipt.id }))?.originalsPrinted, 5);
  assert.equal(new Set((await ticketsOf(receipt.id)).map(t => t.qr)).size, 5);
  // Concurrency: two batches of 3 against 5, then six single prints against what is left.
  const other = await paidReceipt('cashierA', printSlot, 5);
  const race2 = await Promise.all([3, 3].map(count => status(() => s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: other.id, count, requestKey: printKey() }))));
  assert.deepEqual(race2.sort(), [200, 409]);
  const singles = await Promise.all(Array.from({ length: 6 }, () => status(() => s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: other.id, count: 1, requestKey: printKey() }))));
  assert.deepEqual(singles.filter(x => x === 200).length, 2);
  assert.deepEqual((await ticketsOf(other.id)).map(t => t.index), [1, 2, 3, 4, 5]);
  assert.equal((await db.collection('ticketing_receipts').findOne({ id: other.id }))?.originalsPrinted, 5);
  // Idempotency: the same key four times at once -> one batch.
  const third = await paidReceipt('cashierA', printSlot, 4);
  const key = printKey();
  const same = await Promise.all(Array.from({ length: 4 }, () => s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: third.id, count: 2, requestKey: key }).catch(e => e)));
  const batches = same.filter(r => r.batch).map(r => r.batch.id);
  assert.equal(new Set(batches).size, 1, 'one batch');
  assert.ok(same.every(r => r.batch || r.status === 409), JSON.stringify(same.map(r => r.status ?? 'ok')));
  assert.equal((await ticketsOf(third.id)).length, 2);
  assert.equal(await status(() => s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: third.id, count: 1, requestKey: key })), 409, 'reused key, different count');
});

await check('printing on MongoDB (forced interleaving): a print paused before its claim while another print takes the remaining originals is refused; rollback of an injected failure leaves no tickets', async () => {
  const receipt = await paidReceipt('cashierA', printSlot, 3);
  const pause = pauseAt('claim');
  const slow = status(() => s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: receipt.id, count: 2, requestKey: printKey() }));
  await pause.at;   // the slow print read the receipt with 0 printed and is about to claim 2
  assert.equal(await status(() => s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: receipt.id, count: 2, requestKey: printKey() })), 200, 'the fast print commits first');
  pause.release();
  assert.equal(await slow, 409, 'the paused print is refused on the fresh state');
  assert.deepEqual([(await db.collection('ticketing_receipts').findOne({ id: receipt.id }))?.originalsPrinted, (await ticketsOf(receipt.id)).length], [2, 2]);
  // Rollback: a failure after the batch's evidence write -> no tickets, no batch, no claim; the same key then succeeds once.
  const key = printKey();
  inject.afterAppend = true;
  assert.match(String(await status(() => s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: receipt.id, count: 1, requestKey: key }))), /injected failure/);
  assert.deepEqual([(await db.collection('ticketing_receipts').findOne({ id: receipt.id }))?.originalsPrinted, (await ticketsOf(receipt.id)).length,
    await db.collection('ticketing_print_batches').countDocuments({ requestKey: key })], [2, 2, 0]);
  assert.equal(await status(() => s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: receipt.id, count: 1, requestKey: key })), 200);
  assert.deepEqual((await ticketsOf(receipt.id)).map(t => t.index), [1, 2, 3]);
  // Unique indexes: no second ticket at a position or with an existing number.
  const [t1] = await ticketsOf(receipt.id);
  await assert.rejects(db.collection('ticketing_tickets').insertOne({ ...t1, _id: undefined, id: randomUUID(), number: 'X-unique-probe', serial: '99999999999' } as never), /one_original_per_position/);
  await assert.rejects(db.collection('ticketing_tickets').insertOne({ ...t1, _id: undefined, id: randomUUID(), index: 99, serial: '99999999999' } as never), /ticket_number/);
  await assert.rejects(db.collection('ticketing_tickets').insertOne({ ...t1, _id: undefined, id: randomUUID(), index: 99, number: 'X-unique-probe' } as never), /ticket_serial_per_offering/);
});

await check('reprints on MongoDB: reason required; one pending request per ticket under concurrency; self-approval and another temple refused; concurrent approvals give one copy', async () => {
  const receipt = await paidReceipt('cashierA', printSlot, 2);
  await s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: receipt.id, count: 2, requestKey: printKey() });
  const [t1] = await ticketsOf(receipt.id);
  assert.equal(await status(() => s.printing.requestReprint('cashierA', { ticket: t1.id, reason: '' })), 400);
  const requests = await Promise.all(Array.from({ length: 5 }, () => s.printing.requestReprint('cashierA', { ticket: t1.id, reason: 'Torn at the counter' }).catch(e => e)));
  const made = requests.filter(r => r.id);
  assert.deepEqual([made.length, requests.filter(r => r.status === 409).length], [1, 4]);
  assert.equal(await db.collection('ticketing_reprints').countDocuments({ ticketId: t1.id, status: 'pending' }), 1);
  const request = made[0];
  assert.equal(await status(() => s.printing.decideReprint('selfSupervisorA', { request: request.id, decision: 'approve' })), 403, 'self-approval');
  assert.equal(await status(() => s.printing.decideReprint('supervisorM', { request: request.id, decision: 'approve' })), 403, 'another temple');
  const approvals = await Promise.all(Array.from({ length: 3 }, () => status(() => s.printing.decideReprint('supervisorA', { request: request.id, decision: 'approve' }))));
  assert.deepEqual(approvals.sort(), [200, 409, 409]);
  const ticket = await db.collection('ticketing_tickets').findOne({ id: t1.id });
  assert.deepEqual([ticket?.copy, ticket?.copies.length], [2, 2]);
  assert.equal((await all()).filter(e => e.action === 'ticketing.ticket.reprint.approve' && e.record === request.id).length, 1);
  assert.ok((await all()).some(e => e.action === 'ticketing.ticket.reprint.decide' && e.reason === 'self_approval_refused'));
});

await check('reprint switch-over on MongoDB (forced interleaving): while an approval is uncommitted the old QR still verifies and the new one does not; at commit the old QR is void and the new one valid', async () => {
  const receipt = await paidReceipt('cashierA', printSlot, 1);
  await s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: receipt.id, count: 1, requestKey: printKey() });
  const [t1] = await ticketsOf(receipt.id);
  const codeA = (await s.registryStore.temple(templeA.institution))!.registryCode;
  const request = await s.printing.requestReprint('cashierA', { ticket: t1.id, reason: 'Ink smudged' });
  const pause = pauseAt('supersede');
  const approving = s.printing.decideReprint('supervisorA', { request: request.id, decision: 'approve' });
  await pause.at;   // the ticket is switched to copy 2 inside the transaction, not yet committed
  assert.equal((await s.printing.verify(t1.qr, codeA)).valid, true, 'old QR still valid before commit');
  assert.equal((await db.collection('ticketing_tickets').findOne({ id: t1.id }))?.copy, 1, 'uncommitted copy not visible');
  pause.release();
  await approving;
  const now = await db.collection('ticketing_tickets').findOne({ id: t1.id });
  assert.deepEqual(await s.printing.verify(t1.qr, codeA), { valid: false, reason: 'superseded', number: t1.number, copy: 1 });
  const fresh = await s.printing.verify(now!.qr, codeA);
  assert.deepEqual([fresh.valid, (fresh as { ticket: { duplicate: boolean } }).ticket.duplicate], [true, true]);
  // A second approved reprint voids copies 1 and 2.
  const again = await s.printing.requestReprint('cashierA', { ticket: t1.id, reason: 'Lost the duplicate' });
  await s.printing.decideReprint('supervisorA', { request: again.id, decision: 'approve' });
  const latest = await db.collection('ticketing_tickets').findOne({ id: t1.id });
  assert.equal(latest?.copy, 3);
  assert.equal((await s.printing.verify(now!.qr, codeA)).valid, false);
  assert.equal((await s.printing.verify(latest!.qr, codeA)).valid, true);
  // The approved duplicate is dispatched once, even when printed concurrently; it prints copy 3 with the watermark.
  verified('cashierA');
  const sends = await Promise.all(Array.from({ length: 4 }, () => s.printing.printReprint('cashierA', { request: again.id, printer: 'syn-printer-01' }).catch(e => e)));
  const sent = sends.filter(o => o.job);
  assert.deepEqual([sent.length, sends.filter(o => o.status === 409).length], [1, 3]);
  assert.deepEqual([sent[0].job.copies, sent[0].job.status], [[3], 'printed']);
  assert.equal(await db.collection('ticketing_print_jobs').countDocuments({ reprintId: again.id }), 1);
  assert.match(s.testPrinter.latest(sent[0].job.id)!.document, /data-watermark/);
});

await check('printing two temples on MongoDB: numbering per temple; another temple cannot print, request or verify', async () => {
  const { itemM } = slotState!;
  const slotM = await s.slots.createSlot('officerM', { item: itemM, date: localDay(new Date(clock().getTime() + 4 * 86400_000)), start: '08:00', end: '09:00', capacity: '5' });
  const rm = await paidReceipt('cashierM', slotM.id, 1);
  const ra = await paidReceipt('cashierA', printSlot, 1);
  assert.equal(await status(() => s.printing.printOriginals('cashierM', { printer: 'syn-printer-01', receipt: ra.id, count: 1, requestKey: printKey() })), 403);
  await s.printing.printOriginals('cashierM', { printer: 'syn-printer-01', receipt: rm.id, count: 1, requestKey: printKey() });
  await s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: ra.id, count: 1, requestKey: printKey() });
  const [tm] = await ticketsOf(rm.id), [ta] = await ticketsOf(ra.id);
  assert.ok(tm.number.startsWith((await s.registryStore.temple('syn-temple-m'))!.registryCode));
  assert.equal(await status(() => s.printing.requestReprint('cashierM', { ticket: ta.id, reason: 'Cross-temple probe' })), 403);
  const codeM = (await s.registryStore.temple('syn-temple-m'))!.registryCode;
  assert.equal((await s.printing.verify(ta.qr, codeM)).valid, false);
  const leaks = (await all()).filter(e => e.institution === 'syn-temple-m' && e.outcome === 'denied' && String(e.action).startsWith('ticketing.ticket'));
  assert.ok(leaks.length >= 2 && leaks.every(e => !JSON.stringify(e).includes(ta.number)));
});

await check('print gate on MongoDB: a station that is not a counter, another counter\'s printer, a missing or stale step-up are refused and evidenced; nothing is claimed or written', async () => {
  const receipt = await paidReceipt('cashierA', printSlot, 2);
  actors.cashierA99 = { ...actors.cashierA, assignment: { ...actors.cashierA.assignment, station: 'syn-counter-99' } };
  actors.cashierA2 = { ...actors.cashierA, personId: 'syn-cashier-a2', assignment: { ...actors.cashierA.assignment, station: 'syn-counter-02' } };
  verified('cashierA99', 'syn-counter-99'); verified('cashierA2', 'syn-counter-02');
  const attempt = (who: string, printer: string) => s.printing.printOriginals(who, { printer, receipt: receipt.id, count: 1, requestKey: printKey() }).then(() => 'ok', e => e.message);
  assert.equal(await attempt('cashierA99', 'syn-printer-01'), 'counter_not_assigned');
  assert.equal(await attempt('cashierA2', 'syn-printer-01'), 'printer_not_assigned');
  stepUps.delete('cashierA');
  assert.equal(await attempt('cashierA', 'syn-printer-01'), 'fresh_verification_required');
  verified('cashierA'); offset += 121_000;
  assert.equal(await attempt('cashierA', 'syn-printer-01'), 'stale_verification');
  offset = 0;
  assert.deepEqual([(await db.collection('ticketing_receipts').findOne({ id: receipt.id }))?.originalsPrinted ?? 0, (await ticketsOf(receipt.id)).length,
    await db.collection('ticketing_print_jobs').countDocuments({ receiptId: receipt.id })], [0, 0, 0]);
  const reasons = (await all()).filter(e => e.action === 'ticketing.ticket.print' && e.outcome === 'denied' && e.record === receipt.id).map(e => e.reason);
  assert.deepEqual(reasons.sort(), ['counter_not_assigned', 'fresh_verification_required', 'printer_not_assigned', 'stale_verification']);
  verified('cashierA2', 'syn-counter-02');
  assert.equal(await attempt('cashierA2', 'syn-printer-02'), 'ok', 'counter 02 prints on its own printer');
});

await check('print recovery on MongoDB: a job that fails before paper persists with its tickets and retries once under concurrency with the same numbers and QRs; an unknown outcome or adapter crash is never retried', async () => {
  verified('cashierA');
  const receipt = await paidReceipt('cashierA', printSlot, 3);
  s.testPrinter.script('syn-printer-01', 'jam_before_paper');
  const { job } = await s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: receipt.id, count: 3, requestKey: printKey() });
  assert.equal(job!.status, 'failed_no_paper');
  const stored = await db.collection('ticketing_print_jobs').findOne({ id: job!.id });
  assert.deepEqual([stored?.status, stored?.attempts.map((a: { phase: string }) => a.phase)], ['failed_no_paper', ['sent', 'failed']]);
  const before = (await ticketsOf(receipt.id)).map(t => [t.number, t.qr]);
  assert.equal((await db.collection('ticketing_receipts').findOne({ id: receipt.id }))?.originalsPrinted, 3);
  const retries = await Promise.all(Array.from({ length: 5 }, () => s.printing.retryJob('cashierA', { job: job!.id }).then(r => r.job.status, e => e.status)));
  assert.deepEqual(retries.sort(), [409, 409, 409, 409, 'printed']);
  const after = await db.collection('ticketing_print_jobs').findOne({ id: job!.id });
  assert.deepEqual(after?.attempts.map((a: { phase: string }) => a.phase), ['sent', 'failed', 'sent', 'printed']);
  assert.deepEqual((await ticketsOf(receipt.id)).map(t => [t.number, t.qr]), before, 'same tickets, numbers and QRs');
  // Unknown outcome, and an adapter that throws: both become uncertain and are never retried.
  s.testPrinter.script('syn-printer-01', 'no_response');
  const other = await paidReceipt('cashierA', printSlot, 1);
  const unknown = (await s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: other.id, count: 1, requestKey: printKey() })).job!;
  assert.equal(unknown.status, 'uncertain');
  assert.equal(await status(() => s.printing.retryJob('cashierA', { job: unknown.id })), 409);
  const send = s.testPrinter.send;
  s.testPrinter.send = async () => { throw new Error('printer process crashed'); };
  try {
    const third = await paidReceipt('cashierA', printSlot, 1);
    const crashed = (await s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: third.id, count: 1, requestKey: printKey() })).job!;
    assert.deepEqual([crashed.status, crashed.lastError], ['uncertain', 'adapter_error']);
  } finally { s.testPrinter.send = send; }
});

await check('ticketing suspension on MongoDB: printing originals and approved duplicates of paid tickets continues with every control; new holds are refused', async () => {
  verified('cashierM');
  const { itemM } = slotState!;
  const slotM = await s.slots.createSlot('officerM', { item: itemM, date: localDay(new Date(clock().getTime() + 5 * 86400_000)), start: '08:00', end: '09:00', capacity: '5' });
  const receipt = await paidReceipt('cashierM', slotM.id, 2);
  const suspend = await s.registry.proposeTicketing('operator', { temple: 'syn-temple-m', state: 'suspended', seva: 'on', reason: 'Synthetic suspension' });
  await s.registry.approve('approver1', { change: suspend.change, reason: 'Synthetic decision' });
  assert.equal((await s.registryStore.temple('syn-temple-m'))!.ticketing.state, 'suspended');
  assert.equal(await status(() => s.slots.createHold('cashierM', { slot: slotM.id, quantity: 1, requestKey: 'suspended-m-0001' })), 409, 'no new booking');
  stepUps.delete('cashierM');
  assert.equal(await status(() => s.printing.printOriginals('cashierM', { printer: 'syn-printer-01', receipt: receipt.id, count: 2, requestKey: printKey() })), 403, 'step-up still required');
  verified('cashierM');
  const { job } = await s.printing.printOriginals('cashierM', { printer: 'syn-printer-01', receipt: receipt.id, count: 2, requestKey: printKey() });
  assert.equal(job!.status, 'printed');
  assert.equal(await status(() => s.printing.printOriginals('cashierM', { printer: 'syn-printer-01', receipt: receipt.id, count: 1, requestKey: printKey() })), 409, 'cap still applies');
  const [t1] = await ticketsOf(receipt.id);
  const request = await s.printing.requestReprint('cashierM', { ticket: t1.id, reason: 'Torn during suspension' });
  await s.printing.decideReprint('supervisorM', { request: request.id, decision: 'approve' });
  const duplicate = await s.printing.printReprint('cashierM', { request: request.id, printer: 'syn-printer-01' });
  assert.deepEqual([duplicate.job.status, duplicate.job.copies], ['printed', [2]]);
});

// ---- Gate redemption ----
const gateScan = (who: string, qr: string, scanId = 'mscan-' + randomUUID().replaceAll('-', '').slice(0, 24)) => s.admission.scan(who, { qr, scanId, deviceId: 'mongo-gate-device' });
const printedTickets = async (quantity: number) => {
  verified('cashierA');
  const receipt = await paidReceipt('cashierA', printSlot, quantity);
  await s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: receipt.id, count: quantity, requestKey: printKey() });
  return { receipt, list: await ticketsOf(receipt.id) };
};
const ticketDoc = (id: string) => db.collection('ticketing_tickets').findOne({ id });
// Offline scans are confirmed only through an enrolled gate device's signed batch: one device per (gate actor, label).
const gateDeviceKeys = new Map<string, { id: string; key: KeyObject; seq: number; institution: string; gate: string }>();
const signedReplay = async (who: string, label: string, scans: { scanId: string; seq: number; qr: string; scannedAt: string }[]) => {
  let d = gateDeviceKeys.get(who + label);
  if (!d) {
    const { institution, station } = actors[who].assignment!;
    const support = 'support@' + institution;
    actors[support] ??= { personId: 'syn-device-support-' + institution, assignment: assignmentFor('device-support', { institution, jurisdiction: 'syn-dist-1' }), synthetic: true };
    const { code } = await s.gateDevices.issueCode(support, { gate: station, name: 'Mongo device ' + label });
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const jwk = publicKey.export({ format: 'jwk' });
    const device = await s.gateDevices.enroll(who, { code, publicKey: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y } });
    d = { id: device.id, key: privateKey, seq: 0, institution, gate: station! };
    gateDeviceKeys.set(who + label, d);
  }
  const batch = { institution: d.institution, gate: d.gate, deviceId: d.id, batchId: 'mbatch-' + randomUUID().replaceAll('-', '').slice(0, 20), batchSeq: ++d.seq, scans };
  return s.gateDevices.submitBatch(who, { batch, signature: signWith('sha256', Buffer.from(batchMessage(batch)), { key: d.key, dsaEncoding: 'ieee-p1363' }).toString('base64url') }) as Promise<{ results: any[]; replayed: boolean; flags: string[] }>;
};
const slotWindow = async (slotId: string) => { const slot = (await db.collection('ticketing_slots').findOne({ id: slotId }))!; return { opensAt: Date.parse(slot.startsAt), closesAt: Date.parse(`${slot.date}T${slot.end}:00+05:30`) }; };
const openGate = async (slotId: string, offsetMs = 30 * 60_000, frozen = false) => { gateTime.at = (await slotWindow(slotId)).opensAt + offsetMs; gateTime.pinnedAt = Date.now(); gateTime.frozen = frozen; };

await check('gate on MongoDB: concurrent scans of one ticket admit once; one admitted scan per ticket is also a unique index; a retried scan ID is idempotent; an injected failure rolls back', async () => {
  actors.gateA = { personId: 'syn-gate-a', assignment: assignmentFor('gate-verifier', templeA), synthetic: true };
  actors.gateA2 = { personId: 'syn-gate-a2', assignment: assignmentFor('gate-verifier', templeA), synthetic: true };
  actors.gateM = { personId: 'syn-gate-m', assignment: assignmentFor('gate-verifier', { institution: 'syn-temple-m', jurisdiction: 'syn-dist-1' }), synthetic: true };
  await openGate(printSlot);
  const { list } = await printedTickets(3);
  const [t1, t2, t3] = list;
  const outcomes = await Promise.all(Array.from({ length: 10 }, (_, i) => gateScan(i % 2 ? 'gateA2' : 'gateA', t1.qr).then(r => r.outcome + ':' + (r.reason ?? ''))));
  assert.deepEqual([outcomes.filter(o => o === 'admitted:').length, outcomes.filter(o => o === 'refused:already_admitted').length], [1, 9], outcomes.join(','));
  assert.equal(await db.collection('admission_scans').countDocuments({ ticketId: t1.id, outcome: 'admitted' }), 1);
  const admitted = await db.collection('admission_scans').findOne({ ticketId: t1.id, outcome: 'admitted' });
  await assert.rejects(db.collection('admission_scans').insertOne({ ...admitted, _id: undefined, scanId: 'probe-second-admission' } as never), /one_admission_per_ticket/);
  // The same scan ID sent four times at once: one decision; the others replay it or are told it is in progress.
  const same = await Promise.all(Array.from({ length: 4 }, () => gateScan('gateA', t2.qr, 'mscan-same-id-000001').then(r => (r.replayed ? 'replayed:' : 'decided:') + r.outcome, e => 'error:' + e.message)));
  assert.equal(same.filter(x => x === 'decided:admitted').length, 1, same.join(','));
  assert.ok(same.every(x => x === 'decided:admitted' || x === 'replayed:admitted' || x === 'error:scan_in_progress'), same.join(','));
  assert.equal(await db.collection('admission_scans').countDocuments({ scanId: 'mscan-same-id-000001' }), 1);
  // Rollback: a failure after the scan's evidence write leaves no scan and no admission; the same scan ID then admits once.
  inject.afterAppend = true;
  assert.match(String(await status(() => gateScan('gateA', t3.qr, 'mscan-rollback-0001'))), /injected failure/);
  assert.deepEqual([(await ticketDoc(t3.id))?.admittedAt, await db.collection('admission_scans').countDocuments({ scanId: 'mscan-rollback-0001' })], [undefined, 0]);
  assert.equal((await gateScan('gateA', t3.qr, 'mscan-rollback-0001')).outcome, 'admitted');
});

await check('gate refusals on MongoDB: receipt QR, superseded copy, refunded (synthetic state), another temple and invalid codes; each audited', async () => {
  const { receipt, list: [t1, t2, t3] } = await printedTickets(3);
  assert.equal((await gateScan('gateA', receipt.qr)).reason, 'receipt_not_admission');
  const request = await s.printing.requestReprint('cashierA', { ticket: t1.id, reason: 'Torn in the queue' });
  await s.printing.decideReprint('supervisorA', { request: request.id, decision: 'approve' });
  assert.equal((await gateScan('gateA', t1.qr)).reason, 'superseded');
  assert.equal((await gateScan('gateA', (await ticketDoc(t1.id))!.qr)).outcome, 'admitted');
  await db.collection('ticketing_tickets').updateOne({ id: t2.id }, { $set: { status: 'refunded' } });   // synthetic refunded state
  assert.equal((await gateScan('gateA', t2.qr)).reason, 'refunded');
  assert.equal((await gateScan('gateA', 'MPT1.e30.AAAA')).reason, 'invalid_code');
  assert.equal((await gateScan('gateA', t3.qr.slice(0, -2) + 'AA')).reason, 'invalid_code');
  const reasons = (await all()).filter(e => e.action === 'ticketing.admission.redeem' && e.outcome === 'denied').map(e => e.reason);
  for (const r of ['receipt_not_admission', 'superseded', 'refunded', 'invalid_code', 'already_admitted']) assert.ok(reasons.includes(r), r);
});

await check('scan racing reprint approval on MongoDB (forced interleavings): never two admissions', async () => {
  // (1) The scan read the ticket (copy 1 current), then the approval commits copy 2; the scan's conditional write fails, it re-reads: superseded.
  const { list: [a1, b1, c1] } = await printedTickets(3);
  const r1 = await s.printing.requestReprint('cashierA', { ticket: a1.id, reason: 'Race one' });
  const pause = pauseAt('redeem');
  const scanning = gateScan('gateA', a1.qr);
  await pause.at;
  await s.printing.decideReprint('supervisorA', { request: r1.id, decision: 'approve' });
  pause.release();
  assert.equal((await scanning).reason, 'superseded');
  assert.equal((await gateScan('gateA', (await ticketDoc(a1.id))!.qr)).outcome, 'admitted');
  assert.equal(await db.collection('admission_scans').countDocuments({ ticketId: a1.id, outcome: 'admitted' }), 1);
  // (2) The approval switched copies but has not committed; a scan of copy 1 arrives. It cannot admit: after the commit it is superseded.
  const r2 = await s.printing.requestReprint('cashierA', { ticket: b1.id, reason: 'Race two' });
  const hold2 = pauseAt('supersede');
  const approving = s.printing.decideReprint('supervisorA', { request: r2.id, decision: 'approve' });
  await hold2.at;
  const racing = gateScan('gateA', b1.qr);
  await new Promise(resolve => setTimeout(resolve, 150));
  hold2.release();
  await approving;
  const raced = await racing;
  assert.equal(raced.reason, 'superseded', JSON.stringify(raced));
  assert.equal((await ticketDoc(b1.id))?.admittedAt, undefined, 'copy 1 did not admit');
  // (3) The scan committed first: the approval is refused because the ticket is used; copy 1 stays the only copy.
  const r3 = await s.printing.requestReprint('cashierA', { ticket: c1.id, reason: 'Race three' });
  assert.equal((await gateScan('gateA', c1.qr)).outcome, 'admitted');
  assert.equal(await status(() => s.printing.decideReprint('supervisorA', { request: r3.id, decision: 'approve' })), 409);
  assert.equal((await ticketDoc(c1.id))?.copy, 1);
  assert.equal(await status(() => s.printing.requestReprint('cashierA', { ticket: c1.id, reason: 'After use' })), 409);
});

await check('offline replay on MongoDB: pending until replayed; processed in device order; idempotent; flags for late, gap and revocation; another temple refused', async () => {
  const { list: [t1, t2, t3] } = await printedTickets(3);
  // The whole server moves into the booked window for this check (the reprint below must be issued after the offline scans).
  const gateWas = { ...gateTime };
  delete gateTime.at;
  offset = (await slotWindow(printSlot)).opensAt + 30 * 60_000 - Date.now();
  verified('cashierA');
  const at = (m: number) => new Date(gateClock().getTime() - m * 60_000).toISOString();
  const queue = [{ scanId: 'moff-000003', seq: 3, qr: t1.qr, scannedAt: at(2) }, { scanId: 'moff-000001', seq: 1, qr: t1.qr, scannedAt: at(20) },
    { scanId: 'moff-000005', seq: 5, qr: t2.qr, scannedAt: at(1) }, { scanId: 'moff-000002', seq: 2, qr: t3.qr, scannedAt: at(3) }];
  assert.equal((await ticketDoc(t1.id))?.admittedAt, undefined);
  const r = await s.printing.requestReprint('cashierA', { ticket: t3.id, reason: 'Replaced while the gate was offline' });
  await s.printing.decideReprint('supervisorA', { request: r.id, decision: 'approve' });
  const { results } = await signedReplay('gateA', 'offline', queue);
  assert.deepEqual(results.map(x => x.seq + ':' + x.outcome + ':' + (x.reason ?? '')), ['1:admitted:', '2:refused:superseded', '3:refused:already_admitted', '5:admitted:']);
  const flags = Object.fromEntries(results.map(x => [x.seq, x.flags]));
  assert.ok(flags[1].includes('late_replay') && flags[2].includes('revoked_after_scan') && flags[5].includes('sequence_gap'));
  const again = await signedReplay('gateA', 'offline', queue);
  assert.ok(again.results.every(x => 'replayed' in x && x.replayed));
  assert.equal(await db.collection('admission_scans').countDocuments({ deviceId: gateDeviceKeys.get('gateAoffline')!.id }), 4);
  // Another temple's gate replaying this temple's ticket: refused as foreign, nothing of temple A recorded under M.
  const foreign = await signedReplay('gateM', 'offline-m', [{ scanId: 'moff-m-000001', seq: 1, qr: t2.qr, scannedAt: at(1) }]);
  assert.equal(foreign.results[0].reason, 'foreign_temple');
  const mEvents = (await all()).filter(e => e.institution === 'syn-temple-m' && e.action === 'ticketing.admission.redeem');
  assert.ok(mEvents.length >= 1 && mEvents.every(e => !JSON.stringify(e).includes(t2.number)));
  offset = 0; Object.assign(gateTime, gateWas);
});

// ---- Refunds and settlement ----
const refundOf = (id: string) => db.collection('ticketing_refunds').findOne({ id });
const ledgerOf = (orderId: string) => db.collection('settlement_ledger').find({ orderId }).toArray();
let refundSlot = '';
const printedOrder = async (quantity: number) => {
  if (!refundSlot) refundSlot = (await s.slots.createSlot('officerA', { item: slotState!.itemA, date: localDay(new Date(clock().getTime() + 7 * 86400_000)), start: '08:00', end: '09:00', capacity: '60' })).id;
  verified('cashierA');
  const receipt = await paidReceipt('cashierA', refundSlot, quantity);
  await s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: receipt.id, count: quantity, requestKey: printKey() });
  return { receipt, list: await ticketsOf(receipt.id), order: (await db.collection('ticketing_orders').findOne({ id: receipt.orderId }))! };
};

await check('gate devices on MongoDB: one device per code under concurrent enrollment; one decision per batch under concurrent uploads; one batch per number; revoked, forged and foreign batches decide nothing', async () => {
  // Its own slot (the shared print slot is nearly full), booked and printed before it starts; the gate clock sits inside its window.
  const gdSlot = (await s.slots.createSlot('officerA', { item: slotState!.itemA, date: localDay(new Date(clock().getTime() + 6 * 86400_000)), start: '12:00', end: '13:00', capacity: '10' })).id;
  verified('cashierA');
  const gdReceipt = await paidReceipt('cashierA', gdSlot, 3);
  await s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: gdReceipt.id, count: 3, requestKey: printKey() });
  const [t1, t2, t3] = await ticketsOf(gdReceipt.id);
  await openGate(gdSlot);
  actors.supportA ??= { personId: 'syn-device-support-a', assignment: assignmentFor('device-support', templeA), synthetic: true };
  actors.supervisorA ??= { personId: 'syn-ticketing-supervisor-a', assignment: assignmentFor('ticketing-supervisor', templeA), synthetic: true };
  const keyPair = () => { const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }); const j = publicKey.export({ format: 'jwk' }); return { privateKey, jwk: { kty: j.kty, crv: j.crv, x: j.x, y: j.y } }; };
  // Six concurrent enrollments with one code: exactly one device.
  const { code } = await s.gateDevices.issueCode('supportA', { gate: 'syn-counter-01', name: 'Race tablet' });
  const pairs = Array.from({ length: 6 }, keyPair);
  const enrolled = await Promise.all(pairs.map(p => status(() => s.gateDevices.enroll('gateA', { code, publicKey: p.jwk }))));
  assert.deepEqual(enrolled.sort(), [200, 400, 400, 400, 400, 400]);
  const device = (await db.collection('gate_devices').find({ name: 'Race tablet' }).toArray());
  assert.equal(device.length, 1);
  const winner = pairs.find(p => p.jwk.x === device[0].publicKey.x)!;
  const d = { id: device[0].id as string, institution: templeA.institution, gate: 'syn-counter-01' };
  const signedBatch = (batchSeq: number, scans: { scanId: string; seq: number; qr: string; scannedAt: string }[], key = winner.privateKey, batchId = 'mrace-' + randomUUID().slice(0, 18)) => {
    const batch = { ...d, deviceId: d.id, batchId, batchSeq, scans };
    return { batch, signature: signWith('sha256', Buffer.from(batchMessage(batch)), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url') };
  };
  const at = new Date(gateClock().getTime() - 60_000).toISOString();
  // The same batch uploaded five times at once: one decision; the rest are in progress or get the stored results.
  const b1 = signedBatch(1, [{ scanId: 'mgd-000001', seq: 1, qr: t1.qr, scannedAt: at }]);
  const uploads = await Promise.all(Array.from({ length: 5 }, () => s.gateDevices.submitBatch('gateA', b1).then(r => r.replayed ? 'replayed' : 'decided', e => e.message)));
  assert.equal(uploads.filter(x => x === 'decided').length, 1, uploads.join(','));
  // An interrupted batch (accepted, never finished) is recovered by exactly one of several concurrent resends after a minute.
  await db.collection('gate_device_batches').insertOne({ institution: templeA.institution, deviceId: 'syn-stuck-device', batchId: 'mstuck-direct', batchSeq: 999, messageDigest: 'x', gate: 'syn-counter-01',
    status: 'processing', receivedAt: new Date(Date.now() - 120_000).toISOString(), by: 'syn', flags: [], scanIds: [] } as never);
  const store = await mongoGateDevices(db, s.evidence as never);
  const won = await Promise.all(Array.from({ length: 5 }, () => store.claimResume(templeA.institution, 'syn-stuck-device', 'mstuck-direct', new Date(Date.now() - 60_000).toISOString(), new Date().toISOString())));
  assert.deepEqual(won.filter(Boolean).length, 1, 'one claim wins');
  assert.ok(uploads.every(x => ['decided', 'replayed', 'batch_in_progress'].includes(x)), uploads.join(','));
  assert.equal(await db.collection('admission_scans').countDocuments({ ticketId: t1.id, outcome: 'admitted' }), 1);
  // Two different batches with the same number at once: one is accepted, the other is out of order (or in progress).
  const twin = await Promise.all([signedBatch(2, [{ scanId: 'mgd-000002', seq: 2, qr: t2.qr, scannedAt: at }]), signedBatch(2, [{ scanId: 'mgd-000003', seq: 3, qr: t3.qr, scannedAt: at }])]
    .map(b => s.gateDevices.submitBatch('gateA', b).then(() => 'accepted', e => e.message)));
  assert.deepEqual(twin.sort(), ['accepted', 'batch_out_of_order']);
  assert.equal(await db.collection('gate_device_batches').countDocuments({ deviceId: d.id }), 2);
  await assert.rejects(db.collection('gate_device_batches').insertOne({ institution: templeA.institution, deviceId: d.id, batchId: 'probe', batchSeq: 1 } as never), /batch_number_once/);
  // Forged (another key), then revoked: nothing decided.
  const forged = signedBatch(3, [{ scanId: 'mgd-000004', seq: 4, qr: t3.qr, scannedAt: at }], keyPair().privateKey);
  assert.equal(await status(() => s.gateDevices.submitBatch('gateA', forged)), 403);
  await s.gateDevices.revoke('supervisorA', { device: d.id, reason: 'Lost during the race test' });
  assert.equal((await status(() => s.gateDevices.submitBatch('gateA', signedBatch(3, [{ scanId: 'mgd-000005', seq: 5, qr: t3.qr, scannedAt: at }])))), 403);
  const decidedScans = await db.collection('admission_scans').countDocuments({ scanId: { $in: ['mgd-000004', 'mgd-000005'] } });
  assert.equal(decidedScans, 0);
  // Temple M's gate cannot use temple A's device.
  actors.gateM ??= { personId: 'syn-gate-m', assignment: assignmentFor('gate-verifier', { institution: 'syn-temple-m', jurisdiction: 'syn-dist-1' }), synthetic: true };
  assert.equal(await status(() => s.gateDevices.submitBatch('gateM', signedBatch(9, [{ scanId: 'mgd-000009', seq: 9, qr: t3.qr, scannedAt: at }]))), 403);
  const denied = (await all()).filter(e => e.action === 'ticketing.gate_device.batch' && e.outcome === 'denied').map(e => e.institution + ':' + e.reason);
  for (const r of ['syn-temple-a:invalid_signature', 'syn-temple-a:device_revoked', 'syn-temple-m:unknown_device']) assert.ok(denied.includes(r), r + ' in ' + denied.join(','));
  for (const [collection, index] of [['gate_devices', 'gate_device_per_temple'], ['gate_device_enrollments', 'enrollment_code'], ['gate_device_batches', 'batch_once']]) {
    assert.ok((await db.collection(collection).indexes()).some(i => i.name === index), index);
  }
  assert.ok(!JSON.stringify(await db.collection('gate_device_enrollments').find({}).toArray()).includes(code), 'codes are stored as digests only');
});

await check('admission window on MongoDB: exact booked slot (IST) on the server clock — boundaries, offline replay after the window, one admission per ticket; refusals audited', async () => {
  // Its own slot (the shared print slot is nearly full): booked and printed before the slot starts.
  const windowSlot = (await s.slots.createSlot('officerA', { item: slotState!.itemA, date: localDay(new Date(clock().getTime() + 6 * 86400_000)), start: '10:00', end: '11:00', capacity: '10' })).id;
  verified('cashierA');
  const windowReceipt = await paidReceipt('cashierA', windowSlot, 4);
  await s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: windowReceipt.id, count: 4, requestKey: printKey() });
  const [t1, t2, t3, t4] = await ticketsOf(windowReceipt.id);
  const { opensAt, closesAt } = await slotWindow(windowSlot);
  const pin = (ms: number) => { gateTime.at = ms; gateTime.pinnedAt = Date.now(); gateTime.frozen = true; };
  pin(opensAt - 1);
  assert.equal((await gateScan('gateA', t1.qr)).reason, 'too_early');
  pin(opensAt);
  assert.equal((await gateScan('gateA', t1.qr)).outcome, 'admitted');
  pin(closesAt - 1);
  assert.equal((await gateScan('gateA', t2.qr)).outcome, 'admitted');
  pin(closesAt);
  assert.equal((await gateScan('gateA', t3.qr)).reason, 'too_late');
  assert.equal((await gateScan('gateA', t1.qr)).reason, 'already_admitted');
  // Offline, recorded 2 minutes before the end, replayed 5 minutes after it: refused on the server clock and flagged.
  pin(closesAt + 5 * 60_000);
  const { results } = await signedReplay('gateA', 'window', [{ scanId: 'mwin-000001', seq: 1, qr: t4.qr, scannedAt: new Date(closesAt - 2 * 60_000).toISOString() }]);
  assert.deepEqual([results[0].reason, results[0].flags.includes('device_time_in_window')], ['too_late', true]);
  assert.equal((await ticketDoc(t4.id))?.admittedAt, undefined);
  assert.equal(await db.collection('admission_scans').countDocuments({ ticketId: t1.id, outcome: 'admitted' }), 1);
  const refused = (await all()).filter(e => e.action === 'ticketing.admission.redeem' && (e.reason === 'too_early' || e.reason === 'too_late'));
  assert.equal(refused.length, 3);
  assert.ok(refused.every(e => e.detail?.opensAt === new Date(opensAt).toISOString() && e.detail?.closesAt === new Date(closesAt).toISOString() && typeof e.detail?.decidedAt === 'string'));
  await openGate(printSlot);
});

await check('refund on MongoDB end to end: independent approval revokes receipt and tickets atomically; the gate refuses them; places return; one collection and one payout', async () => {
  // Every refund ends with the Executive Officer (refund.approve); the check service is not wired here, so the EO decides directly.
  actors.financeA = { personId: 'syn-finance-a', assignment: assignmentFor('executive-officer', templeA), synthetic: true };
  actors.financeM = { personId: 'syn-finance-m', assignment: assignmentFor('executive-officer', { institution: 'syn-temple-m', jurisdiction: 'syn-dist-1' }), synthetic: true };
  actors.selfFinanceA = { personId: 'syn-cashier-a', assignment: assignmentFor('executive-officer', templeA), synthetic: true };
  actors.accountantA = { personId: 'syn-accountant-a', assignment: assignmentFor('accountant', templeA), synthetic: true };
  const { receipt, list, order } = await printedOrder(2);
  const bookedBefore = (await db.collection('ticketing_slots').findOne({ id: refundSlot }))?.booked;
  const refund = await s.refunds.request('cashierA', { order: order.id, reason: 'Devotee cannot attend' });
  assert.equal(await status(() => s.refunds.decide('selfFinanceA', { refund: refund.id, decision: 'approve' })), 403);
  assert.equal(await status(() => s.refunds.decide('financeM', { refund: refund.id, decision: 'approve' })), 403);
  const done = await s.refunds.decide('financeA', { refund: refund.id, decision: 'approve' });
  assert.equal(done.status, 'refunded');
  assert.deepEqual((await db.collection('ticketing_tickets').find({ receiptId: receipt.id }).toArray()).map(t => t.status), ['refunded', 'refunded']);
  assert.equal((await db.collection('ticketing_receipts').findOne({ id: receipt.id }))?.status, 'refunded');
  for (const t of list) assert.equal((await gateScan('gateA', t.qr)).reason, 'refunded');
  assert.equal((await db.collection('ticketing_slots').findOne({ id: refundSlot }))?.booked, bookedBefore - 2);
  assert.deepEqual((await ledgerOf(order.id)).map(e => e.kind).sort(), ['collection', 'refund']);
  assert.ok((await all()).some(e => e.action === 'refund.decide' && e.record === refund.id && e.reason === 'self_approval_refused'));
  // The other temple's attempt is filed under that temple (cross-tenant), naming nothing of temple A's order.
  const cross = (await all()).filter(e => e.action === 'refund.decide' && e.reason === 'temple_scope_mismatch' && e.institution === 'syn-temple-m');
  assert.ok(cross.length >= 1 && cross.every(e => !JSON.stringify(e).includes(order.id)));
});

await check('refund vs redemption on MongoDB (forced interleavings): never admitted and refunded', async () => {
  // (1) Approval read the tickets (none admitted) and pauses; an admission commits; the approval cannot revoke it and is refused.
  const a = await printedOrder(1);
  await openGate(refundSlot);   // scans below happen inside the refund slot's booked window
  const r1 = await s.refunds.request('cashierA', { order: a.order.id, reason: 'Race one' });
  const pause = pauseAt('revoke');
  const approving = status(() => s.refunds.decide('financeA', { refund: r1.id, decision: 'approve' }));
  await pause.at;
  assert.equal((await gateScan('gateA', a.list[0].qr)).outcome, 'admitted');
  pause.release();
  assert.equal(await approving, 409);
  assert.deepEqual([(await refundOf(r1.id))?.status, (await db.collection('ticketing_tickets').findOne({ id: a.list[0].id }))?.status, (await ledgerOf(a.order.id)).length], ['pending', undefined, 1]);
  // (2) A scan read the ticket and pauses; the approval commits; the scan's conditional write fails and it re-reads: refunded.
  const b = await printedOrder(1);
  const r2 = await s.refunds.request('cashierA', { order: b.order.id, reason: 'Race two' });
  const hold = pauseAt('redeem');
  const scanning = gateScan('gateA', b.list[0].qr);
  await hold.at;
  assert.equal((await s.refunds.decide('financeA', { refund: r2.id, decision: 'approve' })).status, 'refunded');
  hold.release();
  assert.equal((await scanning).reason, 'refunded');
  assert.equal((await db.collection('ticketing_tickets').findOne({ id: b.list[0].id }))?.admittedAt, undefined);
  assert.equal(await db.collection('ticketing_tickets').countDocuments({ admittedAt: { $exists: true }, status: 'refunded' }), 0);
});

await check('refund idempotency on MongoDB: concurrent requests and approvals decide once; declined and lost-response payouts retried concurrently pay out and record once; rollback leaves nothing', async () => {
  const { order, receipt } = await printedOrder(2);
  const requests = await Promise.all(Array.from({ length: 5 }, () => s.refunds.request('cashierA', { order: order.id, reason: 'Concurrent request' }).then(r => r.id, e => e.message)));
  assert.equal(requests.filter(x => x === 'refund_exists').length, 4, requests.join(','));
  assert.equal(await db.collection('ticketing_refunds').countDocuments({ orderId: order.id }), 1);
  const refundId = requests.find(x => x !== 'refund_exists')!;
  // Rollback first: a failure inside the approval transaction leaves tickets, receipt, slot, order and refund unchanged.
  const bookedBefore = (await db.collection('ticketing_slots').findOne({ id: refundSlot }))?.booked;
  inject.afterAppend = true;
  assert.match(String(await status(() => s.refunds.decide('financeA', { refund: refundId, decision: 'approve' }))), /injected failure/);
  assert.deepEqual([(await refundOf(refundId))?.status, (await db.collection('ticketing_receipts').findOne({ id: receipt.id }))?.status,
    await db.collection('ticketing_tickets').countDocuments({ receiptId: receipt.id, status: 'refunded' }), (await db.collection('ticketing_slots').findOne({ id: refundSlot }))?.booked,
    (await db.collection('ticketing_orders').findOne({ id: order.id }))?.status], ['pending', undefined, 0, bookedBefore, 'paid']);
  s.refundProvider.script('decline');
  const approvals = await Promise.all(Array.from({ length: 3 }, () => status(() => s.refunds.decide('financeA', { refund: refundId, decision: 'approve' }))));
  assert.deepEqual(approvals.sort(), [200, 409, 409]);
  assert.equal((await refundOf(refundId))?.status, 'failed');
  await Promise.all(Array.from({ length: 5 }, () => status(() => s.refunds.retry('financeA', { refund: refundId }))));
  assert.equal((await refundOf(refundId))?.status, 'refunded');
  assert.equal([...s.refundProvider.payouts.values()].filter(p => p.orderId === order.id).length, 1);
  assert.equal((await ledgerOf(order.id)).filter(e => e.kind === 'refund').length, 1);
  const payout = (await ledgerOf(order.id)).find(e => e.kind === 'refund')!;
  await assert.rejects(db.collection('settlement_ledger').insertOne({ ...payout, _id: undefined, id: randomUUID() } as never), /one_payout_per_refund/);
  // Lost response after payout: failed, then a retry completes with the same payout.
  const other = await printedOrder(1);
  const r = await s.refunds.request('cashierA', { order: other.order.id, reason: 'Lost response' });
  s.refundProvider.script('timeout_after_payout');
  assert.equal((await s.refunds.decide('financeA', { refund: r.id, decision: 'approve' })).status, 'failed');
  assert.equal((await s.refunds.retry('financeA', { refund: r.id })).status, 'refunded');
  assert.equal([...s.refundProvider.payouts.values()].filter(p => p.orderId === other.order.id).length, 1);
  assert.equal((await ledgerOf(other.order.id)).filter(e => e.kind === 'refund').length, 1);
});

await check('captured-but-unfulfilled and reconciliation on MongoDB: the late payment is a collection and an exception until refunded; the statement balances by counter, shift and day', async () => {
  const hold = await newHold('cashierA', refundSlot, 1);
  const order = await s.bookings.createOrder('cashierA', { hold: hold.id });
  offset = Date.parse(hold.expiresAt) - Date.now() + 1000;
  assert.equal((await pay(order)).result.body.outcome, 'late_unfulfilled');
  offset = 0;
  assert.deepEqual((await ledgerOf(order.id)).map(e => e.kind + ':' + e.fulfilment), ['collection:unfulfilled']);
  let report = await s.refunds.reconcile('accountantA', {});
  assert.ok(report.exceptions.unfulfilledNotRefunded.some(o => o.orderId === order.id));
  const refund = await s.refunds.request('cashierA', { order: order.id, reason: 'Paid after the hold expired' });
  assert.equal((await s.refunds.decide('financeA', { refund: refund.id, decision: 'approve' })).status, 'refunded');
  report = await s.refunds.reconcile('accountantA', {});
  assert.ok(!report.exceptions.unfulfilledNotRefunded.some(o => o.orderId === order.id));
  assert.deepEqual([report.checks.collectionsMatchPayments, report.checks.refundsMatchPayouts], [true, true]);
  // Independent recomputation from the database: ledger totals per counter and shift for today.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(clock());
  const rows = await db.collection('settlement_ledger').aggregate([{ $match: { institution: templeA.institution, businessDay: today } },
    { $group: { _id: { c: '$counter', s: '$shift' }, gross: { $sum: { $cond: [{ $eq: ['$kind', 'collection'] }, '$amountMinor', 0] } }, refunds: { $sum: { $cond: [{ $eq: ['$kind', 'refund'] }, '$amountMinor', 0] } } } }]).toArray();
  for (const row of rows) {
    const mine = report.byDayCounterShift.find(r => r.key === `${today}|${row._id.c}|${row._id.s}`)!;
    assert.deepEqual([mine.gross, mine.refunds, mine.net], [row.gross, row.refunds, row.gross - row.refunds]);
  }
  assert.ok(rows.length >= 1);
});

await check('gate exceptions on MongoDB: one pending request per ticket; concurrent approvals admit once; forced interleavings against redemption, refund and reprint; quarantined batch resolved without admission', async () => {
  actors.supervisorA ??= { personId: 'syn-ticketing-supervisor-a', assignment: assignmentFor('ticketing-supervisor', templeA), synthetic: true };
  actors.supportA ??= { personId: 'syn-device-support-a', assignment: assignmentFor('device-support', templeA), synthetic: true };
  // One ticket per receipt (a refund covers a whole order), on a slot of its own, booked and printed before it starts.
  const exSlot = (await s.slots.createSlot('officerA', { item: slotState!.itemA, date: localDay(new Date(clock().getTime() + 5 * 86400_000)), start: '14:00', end: '15:00', capacity: '10' })).id;
  const one = async () => { verified('cashierA'); const receipt = await paidReceipt('cashierA', exSlot, 1);
    await s.printing.printOriginals('cashierA', { printer: 'syn-printer-01', receipt: receipt.id, count: 1, requestKey: printKey() });
    return { receipt, ticket: (await ticketsOf(receipt.id))[0], order: (await db.collection('ticketing_orders').findOne({ id: receipt.orderId }))! }; };
  const b: Awaited<ReturnType<typeof one>>[] = []; for (let i = 0; i < 8; i++) b.push(await one());
  const { opensAt } = await slotWindow(exSlot);
  const pin = (ms: number) => { gateTime.at = ms; gateTime.pinnedAt = Date.now(); gateTime.frozen = true; };
  pin(opensAt - 10 * 60_000);
  const request = (i: number) => s.admission.requestException('gateA', { qr: b[i].ticket.qr, reason: 'Arrived early with an elderly devotee' });
  // Four concurrent requests for one ticket: one pending exception (also a partial unique index).
  const reqs = await Promise.all(Array.from({ length: 4 }, () => status(() => request(6))));
  assert.deepEqual(reqs.sort(), [200, 409, 409, 409]);
  assert.equal(await db.collection('admission_exceptions').countDocuments({ ticketId: b[6].ticket.id, status: 'pending' }), 1);
  const ex: Awaited<ReturnType<typeof request>>[] = [];
  for (let i = 0; i < 6; i++) ex.push(await request(i));
  const ex7 = await request(7);   // for the forced reprint interleaving below
  // Five concurrent approvals: one admission.
  const approvals = await Promise.all(Array.from({ length: 5 }, () => status(() => s.admission.decideException('supervisorA', { exception: ex[0].id, decision: 'approve' }))));
  assert.deepEqual(approvals.sort(), [200, 409, 409, 409, 409]);
  assert.equal(await db.collection('admission_scans').countDocuments({ ticketId: b[0].ticket.id, outcome: 'admitted' }), 1);
  assert.equal(await status(() => s.admission.decideException('gateA', { exception: ex[1].id, decision: 'approve' })), 403, 'gate staff cannot approve');
  // (1) Approval read the ticket and pauses before its conditional write; a normal scan admits at the opening instant; the approval re-reads: void.
  pin(opensAt);
  let pause = pauseAt('redeem');
  const approving = status(() => s.admission.decideException('supervisorA', { exception: ex[1].id, decision: 'approve' }));
  await pause.at;
  race.redeem = undefined;
  assert.equal((await gateScan('gateA', b[1].ticket.qr)).outcome, 'admitted');
  pause.release();
  assert.equal(await approving, 409);
  assert.deepEqual([(await db.collection('admission_exceptions').findOne({ id: ex[1].id }))?.status, (await db.collection('admission_exceptions').findOne({ id: ex[1].id }))?.voidReason], ['void', 'already_admitted']);
  // (2) A scan read the ticket and pauses; the approval admits; the scan re-reads: already admitted.
  pause = pauseAt('redeem');
  const scanning = gateScan('gateA', b[2].ticket.qr);
  await pause.at;
  assert.equal((await s.admission.decideException('supervisorA', { exception: ex[2].id, decision: 'approve' })).status, 'approved');
  pause.release();
  assert.equal((await scanning).reason, 'already_admitted');
  // (3) Approval pauses; the refund is approved (tickets revoked); the approval re-reads: refunded, void. Never admitted and refunded.
  const refund = await s.refunds.request('cashierA', { order: b[3].order.id, reason: 'Cannot attend' });
  pause = pauseAt('redeem');
  const approving3 = status(() => s.admission.decideException('supervisorA', { exception: ex[3].id, decision: 'approve' }));
  await pause.at;
  assert.equal((await s.refunds.decide('financeA', { refund: refund.id, decision: 'approve' })).status, 'refunded');
  pause.release();
  assert.equal(await approving3, 409);
  assert.equal((await db.collection('admission_exceptions').findOne({ id: ex[3].id }))?.voidReason, 'refunded');
  // (4) A reprint is approved first: the exception names the old copy and is void; an admitted ticket cannot be reprinted.
  const r4 = await s.printing.requestReprint('cashierA', { ticket: b[4].ticket.id, reason: 'Torn in the queue' });
  await s.printing.decideReprint('supervisorA', { request: r4.id, decision: 'approve' });
  assert.equal(await status(() => s.admission.decideException('supervisorA', { exception: ex[4].id, decision: 'approve' })), 409);
  assert.equal((await db.collection('admission_exceptions').findOne({ id: ex[4].id }))?.voidReason, 'superseded');
  assert.equal(await status(() => s.printing.requestReprint('cashierA', { ticket: b[0].ticket.id, reason: 'After admission' })), 409);
  // (4b) Forced: the approval read the ticket (copy 1) and pauses before its conditional write; a reprint approval commits copy 2;
  // the approval's conditional write fails, it re-reads: superseded, void. The old copy is never admitted.
  const r7 = await s.printing.requestReprint('cashierA', { ticket: b[7].ticket.id, reason: 'Torn while waiting' });
  pause = pauseAt('redeem');
  const approving7 = status(() => s.admission.decideException('supervisorA', { exception: ex7.id, decision: 'approve' }));
  await pause.at;
  await s.printing.decideReprint('supervisorA', { request: r7.id, decision: 'approve' });
  pause.release();
  assert.equal(await approving7, 409);
  assert.deepEqual([(await db.collection('admission_exceptions').findOne({ id: ex7.id }))?.voidReason, (await ticketDoc(b[7].ticket.id))?.admittedAt, (await ticketDoc(b[7].ticket.id))?.copy], ['superseded', undefined, 2]);
  // Rejection with a reason; then a repeat decision is refused.
  await s.admission.decideException('supervisorA', { exception: ex[5].id, decision: 'reject', note: 'Wrong day booked' });
  assert.equal(await status(() => s.admission.decideException('supervisorA', { exception: ex[5].id, decision: 'approve' })), 409);
  assert.equal(await db.collection('ticketing_tickets').countDocuments({ admittedAt: { $exists: true }, status: 'refunded' }), 0);
  for (const x of b) assert.ok(await db.collection('admission_scans').countDocuments({ ticketId: x.ticket.id, outcome: 'admitted' }) <= 1);
  assert.ok((await db.collection('admission_exceptions').indexes()).some(i => i.name === 'one_pending_exception_per_ticket'));
  // Quarantine: a revoked device's signed batch is stored once as evidence; resolving it admits nobody.
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const j = publicKey.export({ format: 'jwk' });
  const { code } = await s.gateDevices.issueCode('supportA', { gate: 'syn-counter-01', name: 'Quarantine tablet' });
  const device = await s.gateDevices.enroll('gateA', { code, publicKey: { kty: j.kty, crv: j.crv, x: j.x, y: j.y } });
  await s.gateDevices.revoke('supervisorA', { device: device.id, reason: 'Tablet lost' });
  const batch = { institution: templeA.institution, gate: 'syn-counter-01', deviceId: device.id, batchId: 'mquar-000001', batchSeq: 1,
    scans: [{ scanId: 'mquar-scan-0001', seq: 1, qr: b[6].ticket.qr, scannedAt: new Date(opensAt - 60_000).toISOString() }] };
  const body = { batch, signature: signWith('sha256', Buffer.from(batchMessage(batch)), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url') };
  assert.equal(await status(() => s.gateDevices.submitBatch('gateA', body)), 403);
  assert.equal(await status(() => s.gateDevices.submitBatch('gateA', body)), 403);
  const quarantined = await db.collection('gate_device_quarantine').find({ deviceId: device.id }).toArray();
  assert.equal(quarantined.length, 1);
  assert.ok(!JSON.stringify(quarantined).includes(b[6].ticket.qr), 'no raw codes');
  assert.equal(await db.collection('admission_scans').countDocuments({ scanId: 'mquar-scan-0001' }), 0);
  // Gate staff clear the device's pending scans: three concurrent clears record once; nothing admitted; the record stays quarantined.
  const clears = await Promise.all(Array.from({ length: 3 }, () => status(() => s.gateDevices.clearQuarantineLocal('gateA', { device: device.id, batch: 'mquar-000001', reason: 'Visitor sent for a fresh scan' }))));
  assert.deepEqual(clears.sort(), [200, 409, 409]);
  assert.deepEqual([(await db.collection('gate_device_quarantine').findOne({ id: quarantined[0].id }))?.status, (await ticketDoc(b[6].ticket.id))?.admittedAt], ['quarantined', undefined]);
  const resolved = await Promise.all(Array.from({ length: 3 }, () => status(() => s.gateDevices.resolveQuarantine('supervisorA', { quarantine: quarantined[0].id, reason: 'Visitor rescanned at gate 1' }))));
  assert.deepEqual(resolved.sort(), [200, 409, 409]);
  assert.equal((await ticketDoc(b[6].ticket.id))?.admittedAt, undefined, 'resolution admits nobody');
  const decided = (await all()).filter(e => e.action === 'ticketing.admission.exception.decide').map(e => e.outcome + ':' + (e.reason ?? ''));
  for (const x of ['allowed:', 'denied:already_admitted', 'denied:refunded', 'denied:superseded', 'denied:exception_already_decided', 'denied:permission_denied']) assert.ok(decided.includes(x), x + ' in ' + decided.join(','));
  await openGate(printSlot);
});

await check('persistence: a new client reads the same registry, changes and audit chain; every event has an outbox row', async () => {
  // temple B changes: set-up, live, suspended, plus the activation whose first approval was rolled back and later committed (counted once).
  const second = new MongoClient(uri);
  await second.connect();
  try {
    const db2 = second.db(dbName);
    s = await services(db2);
    const b = await s.registryStore.temple(templeB.institution);
    assert.deepEqual([b?.ticketing.state, b?.version], ['suspended', 4], 'fixture 1, configuring 2, active 3, suspended 4; the rolled-back attempt left no trace');
    assert.equal((await s.registryStore.changes(templeB.institution)).length, 3);
    assert.equal((await s.registryStore.temple('syn-temple-m'))?.origin, 'onboarding');
    const events = await all();
    assert.equal(verifyChain(events).ok, true);
    assert.equal(await db2.collection('staff_evidence').countDocuments({ 'outbox.status': { $ne: 'pending' } }), 0);
    const indexes = (await db2.collection('temple_registry').indexes()).map(i => i.name);
    assert.ok(indexes.includes('stable_temple_id') && indexes.includes('public_registry_code') && indexes.includes('external_ids'));
    assert.ok((await db2.collection('ticketing_items').indexes()).some(i => i.name === 'one_instance_per_definition'));
    assert.ok((await db2.collection('ticketing_holds').indexes()).some(i => i.name === 'idempotent_request_key'));
    assert.ok((await db2.collection('ticketing_slots').indexes()).some(i => i.name === 'one_slot_per_item_start'));
    for (const [collection, index] of [['ticketing_receipts', 'receipt_number_per_series'], ['ticketing_receipts', 'one_receipt_per_booking'], ['payment_events', 'idempotent_payment_event'],
      ['ticketing_orders', 'one_order_per_hold'], ['ticketing_bookings', 'one_booking_per_order']]) {
      assert.ok((await db2.collection(collection).indexes()).some(i => i.name === index), index);
    }
    // Every booking has exactly one receipt; every slot's booked count equals its bookings that were not refunded (refunds return places).
    const refundedOrders = new Set((await db2.collection('ticketing_orders').find({ status: { $in: ['refunding', 'refunded'] }, bookingId: { $exists: true } }).toArray()).map(o => o.id));
    for (const slot of await db2.collection('ticketing_slots').find({ booked: { $gt: 0 } }).toArray()) {
      const booked = (await db2.collection('ticketing_bookings').find({ slotId: slot.id }).toArray()).filter(b => !refundedOrders.has(b.orderId));
      assert.equal(slot.booked, booked.reduce((sum, b) => sum + b.quantity, 0));
      assert.ok(slot.held + slot.booked <= slot.capacity);
    }
    assert.equal(await db2.collection('ticketing_receipts').countDocuments(), await db2.collection('ticketing_bookings').countDocuments());
    for (const [collection, index] of [['ticketing_tickets', 'ticket_number'], ['ticketing_tickets', 'one_original_per_position'], ['ticketing_print_batches', 'idempotent_print_batch'],
      ['ticketing_reprints', 'one_pending_reprint_per_ticket'], ['ticketing_print_jobs', 'one_job_per_reprint'], ['ticketing_counters', 'counter_per_temple'], ['ticketing_printers', 'printer_per_temple'],
      ['admission_scans', 'idempotent_scan'], ['admission_scans', 'one_admission_per_ticket'], ['ticketing_refunds', 'one_open_refund_per_order'],
      ['settlement_ledger', 'one_collection_per_order'], ['settlement_ledger', 'one_payout_per_refund']]) {
      assert.ok((await db2.collection(collection).indexes()).some(i => i.name === index), index);
    }
    // Originals never exceed the paid quantity; each ticket's copy history matches its current copy; one pending reprint per ticket at most.
    for (const receipt of await db2.collection('ticketing_receipts').find({ originalsPrinted: { $gt: 0 } }).toArray()) {
      assert.ok(receipt.originalsPrinted <= receipt.quantity);
      assert.equal(await db2.collection('ticketing_tickets').countDocuments({ receiptId: receipt.id }), receipt.originalsPrinted);
    }
    for (const ticket of await db2.collection('ticketing_tickets').find().toArray()) {
      assert.deepEqual(ticket.copies.map((c: { copy: number }) => c.copy), Array.from({ length: ticket.copy }, (_, i) => i + 1));
    }
    // Settlement: one collection per captured payment, one payout per completed refund, never a ticket both admitted and refunded.
    const captured = await db2.collection('payment_events').find({ status: 'captured', outcome: { $in: ['booked', 'late_unfulfilled'] } }).toArray();
    assert.equal(await db2.collection('settlement_ledger').countDocuments({ kind: 'collection' }), captured.length);
    assert.equal(await db2.collection('settlement_ledger').countDocuments({ kind: 'refund' }), await db2.collection('ticketing_refunds').countDocuments({ status: 'refunded' }));
    assert.equal(await db2.collection('ticketing_tickets').countDocuments({ admittedAt: { $exists: true }, status: 'refunded' }), 0);
    // Every admitted ticket has exactly one admitted scan, and that scan names the ticket's admission.
    for (const ticket of await db2.collection('ticketing_tickets').find({ admittedAt: { $exists: true } }).toArray()) {
      const admittedScans = await db2.collection('admission_scans').find({ ticketId: ticket.id, outcome: 'admitted' }).toArray();
      assert.deepEqual([admittedScans.length, admittedScans[0]?.scanId], [1, ticket.admittedScanId]);
    }
    assert.equal(await db2.collection('admission_scans').countDocuments({ outcome: 'admitted' }), await db2.collection('ticketing_tickets').countDocuments({ admittedAt: { $exists: true } }));
    assert.equal((await db2.collection('ticketing_reprints').aggregate([{ $match: { status: 'pending' } }, { $group: { _id: '$ticketId', n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }]).toArray()).length, 0);
    // Every active hold's places are counted exactly once in its slot.
    for (const slot of await db2.collection('ticketing_slots').find({}).toArray()) {
      const active = await db2.collection('ticketing_holds').find({ slotId: slot.id, status: 'active' }).toArray();
      assert.equal(slot.held, active.reduce((sum, h) => sum + h.quantity, 0), 'held matches active holds for slot ' + slot.id);
      assert.ok(slot.held + (slot.booked ?? 0) <= slot.capacity);
    }
    assert.ok((await db2.collection('ticketing_definitions').indexes()).some(i => i.name === 'statewide_code'));
    assert.equal((await s.offerings.versions((await db2.collection('ticketing_definitions').findOne({ code: 'SW-ARCHANE' }))!.id)).length, 2);
    assert.ok((await db2.collection('temple_registry_changes').indexes()).some(i => i.name === 'one_pending_change_per_temple'));
    console.log(JSON.stringify({ evidenceEvents: events.length, registry: await db2.collection('temple_registry').countDocuments(),
      changes: await db2.collection('temple_registry_changes').countDocuments() }));
  } finally { await second.close(); }
});

await check('device administration on MongoDB: register, assign, move, disable; concurrent moves and registrations have one winner; a failed evidence append rolls the change back; another temple is refused', async () => {
  s = await services(db);
  actors.supportA = { personId: 'syn-device-support-a', assignment: assignmentFor('device-support', templeA), synthetic: true };
  actors.supportM = { personId: 'syn-device-support-m', assignment: assignmentFor('device-support', { institution: 'syn-temple-m', jurisdiction: 'syn-dist-1' }), synthetic: true };
  const printers = db.collection('ticketing_printers'), counters = db.collection('ticketing_counters');
  const deviceEvents = async () => (await all()).filter(e => e.action.startsWith('ticketing.device.'));
  const before = (await deviceEvents()).length;
  // Concurrent registrations of the same ID: exactly one.
  const regs = await Promise.all(Array.from({ length: 6 }, () => status(() => s.deviceAdmin.registerCounter('supportA', { id: 'syn-counter-07', name: 'Counter 7' }))));
  assert.deepEqual(regs.sort(), [200, 409, 409, 409, 409, 409]);
  assert.equal(await counters.countDocuments({ institution: templeA.institution, id: 'syn-counter-07' }), 1);
  await s.deviceAdmin.registerCounter('supportA', { id: 'syn-counter-08', name: 'Counter 8' });
  await s.deviceAdmin.registerPrinter('supportA', { id: 'syn-printer-07', name: 'Printer 7' });
  assert.equal((await s.deviceAdmin.assignPrinter('supervisorA', { printer: 'syn-printer-07', counter: 'syn-counter-07', reason: 'Initial assignment', version: 1 })).version, 2);
  // Concurrent moves from the same version: one commits, the rest are refused as stale.
  const moves = await Promise.all(['syn-counter-08', 'syn-counter-03', 'syn-counter-08', 'syn-counter-03'].map(counter =>
    status(() => s.deviceAdmin.assignPrinter('supervisorA', { printer: 'syn-printer-07', counter, reason: 'Concurrent move', version: 2 }))));
  assert.deepEqual(moves.sort(), [200, 409, 409, 409]);
  const moved = (await printers.findOne({ institution: templeA.institution, id: 'syn-printer-07' }))!;
  assert.equal(moved.version, 3);
  assert.equal((await deviceEvents()).filter(e => e.action === 'ticketing.device.printer.assign' && e.outcome === 'allowed' && e.detail?.reason === 'Concurrent move').length, 1);
  // Disable with a failing evidence append: the transaction rolls back, so neither the change nor an event remains.
  inject.afterAppend = true;
  assert.notEqual(await status(() => s.deviceAdmin.setStatus('supervisorA', { kind: 'printer', id: 'syn-printer-07', status: 'disabled', reason: 'Rollback probe' })), 200);
  assert.equal((await printers.findOne({ institution: templeA.institution, id: 'syn-printer-07' }))!.status, 'active');
  assert.ok(!(await deviceEvents()).some(e => e.detail?.reason === 'Rollback probe' && e.outcome === 'allowed'));
  await s.deviceAdmin.setStatus('supervisorA', { kind: 'printer', id: 'syn-printer-07', status: 'disabled', reason: 'Out of paper stock' });
  assert.deepEqual([(await printers.findOne({ institution: templeA.institution, id: 'syn-printer-07' }))!.status, (await s.devices.printer(templeA.institution, 'syn-printer-07'))!.disabledReason], ['disabled', 'Out of paper stock']);
  await s.deviceAdmin.setStatus('supervisorA', { kind: 'printer', id: 'syn-printer-07', status: 'active', reason: 'Stock arrived' });
  assert.equal((await printers.findOne({ institution: templeA.institution, id: 'syn-printer-07' }))!.disabledReason, undefined);
  // Another temple: temple M's supervisor acting on A's printer ID finds nothing; A is unchanged; the refusal is filed under M.
  assert.equal(await status(() => s.deviceAdmin.setStatus('supervisorM', { kind: 'printer', id: 'syn-printer-07', status: 'disabled', reason: 'Cross temple' })), 404);
  assert.equal((await printers.findOne({ institution: templeA.institution, id: 'syn-printer-07' }))!.status, 'active');
  const crossDenial = (await deviceEvents()).at(-1)!;
  assert.deepEqual([crossDenial.institution, crossDenial.outcome, crossDenial.reason], ['syn-temple-m', 'denied', 'not_found']);
  // The ticketing supervisor registers devices since device support was folded into that role; a cashier still may not.
  assert.equal(await status(() => s.deviceAdmin.registerCounter('supervisorA', { id: 'syn-counter-09', name: 'Supervisor registers' })), 200);
  assert.equal(await status(() => s.deviceAdmin.registerCounter('cashierA', { id: 'syn-counter-10', name: 'Wrong role' })), 403);
  const overview = await s.deviceAdmin.overview('supervisorA');
  assert.ok(overview.counters.every(c => c.institution === templeA.institution));
  assert.ok(verifyChain(await all()).ok);
  console.log(JSON.stringify({ devices: { events: (await deviceEvents()).length - before, counters: overview.counters.length } }));
});

await check('burst writes: 240 appends with 64 in flight (plain refusals and evidenced transactions, two temples) all succeed; chain, outbox and business writes stay one-to-one', async () => {
  s = await services(db);
  const scratch = db.collection<{ id: string }>('stress_business');
  const before = (await all()).length;
  const tx = transactionRunner(db);
  let next = 0; const failures: string[] = []; const ids: string[] = [];
  const at = new Date();
  const worker = async () => {
    for (let i = next++; i < 240; i = next++) {
      const id = randomUUID(), institution = i % 2 ? templeB.institution : 'syn-temple-a';
      try {
        if (i % 3 === 0) await s.evidence.append({ actor: 'syn-burst', action: 'synthetic.burst.refusal', outcome: 'denied', reason: 'synthetic', institution, record: id, policyVersion: 'syn', at });
        else { await tx(async session => { await scratch.insertOne({ id }, { session }); await (s.evidence as unknown as { append(i: unknown, s: unknown): Promise<unknown> }).append({ actor: 'syn-burst', action: 'synthetic.burst.write', outcome: 'allowed', institution, record: id, policyVersion: 'syn', at }, session); }); ids.push(id); }
      } catch (error) { failures.push((error as Error).message); }
    }
  };
  await Promise.all(Array.from({ length: 64 }, worker));
  assert.deepEqual(failures, []);
  const events = await all();
  assert.equal(events.length, before + 240);
  assert.equal(verifyChain(events).ok, true);
  assert.equal(new Set(events.map(e => e.id)).size, events.length);
  const writes = events.filter(e => e.action === 'synthetic.burst.write');
  assert.deepEqual(writes.map(e => e.record).sort(), ids.sort(), 'each committed write has exactly one event');
  assert.equal(await scratch.countDocuments(), ids.length);
  assert.equal(await db.collection('staff_evidence').countDocuments({ 'outbox.row': { $exists: true } }), events.length, 'one outbox row per event');
  await scratch.drop();
});

await check('lineage into the mart from the MongoDB outbox: interrupted delivery resumes, a full replay adds nothing, totals reconcile, and an auditor traces a refunded booking', async () => {
  s = await services(db);   // the persistence check left `s` on its own, now closed, client
  const outbox = s.evidence as unknown as OutboxSource;
  const mart = memoryMart();
  let writes = 0;
  // Writes 3-5 fail: the batch and its first two row retries, so the forwarder treats the mart as down. Write 6 lands but its
  // acknowledgement is lost, so those rows are sent again later.
  const flaky = { async write(rows: MartRow[]) { ++writes; if (writes >= 3 && writes <= 5) throw new Error('connection reset');
    await mart.write(rows); if (writes === 6) throw new Error('response lost'); } };
  const drain = async (sink: { write(rows: MartRow[]): Promise<void> }) => { for (;;) { const r = await forwardOutbox(outbox, sink, 25); if (!r.sent || r.failed) return r; } };
  assert.ok((await drain(flaky)).failed, 'the mart goes down at the third batch and the forwarder stops');
  const left = await db.collection('staff_evidence').countDocuments({ 'outbox.status': 'pending' });
  assert.ok(left > 0, 'undelivered events stay pending in the same documents as the evidence');
  for (let run = 0; run < 5 && await db.collection('staff_evidence').countDocuments({ 'outbox.status': 'pending' }); run++) await drain(flaky);
  assert.equal(await db.collection('staff_evidence').countDocuments({ 'outbox.status': 'pending' }), 0);
  assert.ok(mart.arrivals.length > mart.rows.size, 'the lost acknowledgement caused re-sent rows, collapsed by event_id');
  const events = await all();
  assert.deepEqual(reconcileMart(events, [...mart.rows.values()]), { missing: [], duplicates: 0, altered: [], outOfOrder: false, consistent: true });
  // Full replay: mark every outbox row pending again (as after restoring the mart) and forward; the mart still holds one row per event.
  const arrivals = mart.arrivals.length;
  await db.collection('staff_evidence').updateMany({}, { $set: { 'outbox.status': 'pending' } });
  await drain(mart);
  assert.equal(mart.arrivals.length, arrivals + events.length);
  assert.equal(mart.rows.size, events.length);
  assert.equal(reconcileMart(events, [...mart.rows.values()]).consistent, true);
  for (const institution of new Set(events.map(e => e.institution).filter((i): i is string => !!i))) assert.equal(martTotals(events, mart.arrivals, institution).matches, true, institution);
  // The refunded booking: from the tariff and offering approvals through payment, print, gate refusal, refund and payout.
  const refund = (await db.collection('ticketing_refunds').findOne({ status: 'refunded', kind: 'booking' }))!;
  const order = (await db.collection('ticketing_orders').findOne({ id: refund.orderId }))!;
  const receipt = (await db.collection('ticketing_receipts').findOne({ id: order.receiptId }))!;
  const trace = traceReceipt(events, receipt.number, [...mart.rows.values()])!;
  const stages = trace.stages;
  for (const stage of ['catalogue', 'tariff', 'slot', 'booking', 'payment', 'refund', 'settlement']) assert.ok(stages.includes(stage as never), stage + ' in ' + stages.join(','));
  assert.ok(trace.allIntact && trace.mart!.consistent && trace.mart!.missing === 0);
  assert.ok(trace.steps.every(step => events.find(e => e.seq === step.seq)!.institution === trace.institution), 'one temple only');
  console.log(JSON.stringify({ lineage: { receipt: receipt.number, steps: trace.steps.length, refused: trace.refused, stages, martRows: mart.rows.size, arrivals: mart.arrivals.length } }));
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

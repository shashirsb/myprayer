// Local MongoDB replica-set validation for the calendar and ritual fulfilment (module 11). Development only: synthetic data in a throwaway
// database that is dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-rituals-check.ts
// Full scope (Module 11): cross-temple priest assignments racing at A and B (shared priest-day fence), notification deduplication under
// concurrent replays and concurrent delivery runs (lease claim), and a cancellation settled concurrently against the real MongoDB ticketing
// slot, booking and refund stores (one refund per paid order, slot closed once).
// With CLICKHOUSE_URL (localhost only), CLICKHOUSE_USER and CLICKHOUSE_PASSWORD set, the evidence outbox is also forwarded through the production
// sink into a scratch ClickHouse database and the ritual events are reconciled with MongoDB (per temple, action and outcome).
// Covers what the in-memory store cannot show: real concurrent transactions on one seva time (partial unique index), one priest assigned to
// overlapping rituals at once (priest fence, write conflicts retried by the driver), a blackout racing a recurrence on the same day (calendar
// day fence), fulfilment racing cancellation, forced interleavings of a paused assignment and a paused schedule, isolation, read-only Ministry
// scope and the evidence chain. The seva catalogue is the real MongoDB ticketing store, read only.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { forwardOutbox, reconcileMart, verifyChain } from '../src/evidence.ts';
import { clickhouseSink, martDdl, readMart } from '../src/clickhouse.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { addDays } from '../src/hospitality-core.ts';
import { hospitalityCollections, mongoHospitality } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { mongoOfferings } from '../src/offerings-mongo.ts';
import { mongoBookings } from '../src/bookings-mongo.ts';
import { mongoRefunds } from '../src/refunds-mongo.ts';
import { mongoSlots } from '../src/slots-mongo.ts';
import { makeRefunds } from '../src/refunds.ts';
import { localRefundProvider } from '../src/refund-provider.ts';
import { localRitualDelivery, makeRitualBookingLink } from '../src/ritual-bookings.ts';
import { randomUUID } from 'node:crypto';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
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
const dbName = 'myprayer_rituals_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  leadA: { personId: 'syn-ritual-lead', assignment: assignmentFor('ritual-lead', A) },
  officerA: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', A) },
  priestA: { personId: 'syn-priest-1', assignment: assignmentFor('ritual-worker', A) },
  priest2A: { personId: 'syn-priest-2', assignment: assignmentFor('ritual-worker', A) },
  leadB: { personId: 'syn-ritual-lead-b', assignment: assignmentFor('ritual-lead', B) },
  priestB: { personId: 'syn-priest-1', assignment: assignmentFor('ritual-worker', B) },
  dist1: { personId: 'syn-jurisdiction-reviewer', assignment: ministry('jurisdiction-reviewer', 'syn-dist-1') },
  dist2: { personId: 'syn-jurisdiction-reviewer-2', assignment: ministry('jurisdiction-reviewer', 'syn-dist-2') },
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator') },
  approver1: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
};
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
// The temple workforce (priest eligibility) from the same synthetic people.
const workforce = async (institution: string) => Object.values(people).reduce((acc, p) => {
  const found = acc.find(a => a.personId === p.personId) ?? (acc.push({ personId: p.personId, enabled: true, assignments: [] }), acc.at(-1)!);
  if (p.assignment.institution === institution) found.assignments.push(p.assignment);
  return acc;
}, [] as { personId: string; enabled: boolean; assignments: Assignment[] }[]);
let armed: { reached: () => void; release: Promise<void> } | null = null;
const pause = () => {
  let reached!: () => void, release!: () => void;
  const at = new Promise<void>(r => { reached = r; });
  armed = { reached: () => reached(), release: new Promise<void>(r => { release = r; }) };
  return { at, release: () => release() };
};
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
const catalogueBefore = JSON.stringify(await db.collection('ticketing_items').find({}, { projection: { _id: 0 } }).sort({ id: 1 }).toArray());
const store = await mongoHospitality(db, evidence, clock, { async beforeCommit() { const a = armed; if (a) { armed = null; a.reached(); await a.release; } } });
// The real MongoDB ticketing stores behind the cancellation link (read and closed by the link; refunds requested through the refund workflow
// with the local synthetic refund provider only).
const slotStore = await mongoSlots(db, evidence);
const bookingStore = await mongoBookings(db, evidence, clock);
const refundStore = await mongoRefunds(db, evidence, clock);
const refundService = makeRefunds(refundStore, access as never, localRefundProvider(), { clock });
const delivery = localRitualDelivery();
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, evidenceLog: evidence, workforce: workforce as never,
  catalogue: { item: id => ticketingStore.item(id), list: scope => ticketingStore.list(scope), definition: id => offeringStore.definition(id), revisions: it => ticketingStore.revisions(it) },
  ritualBookings: makeRitualBookingLink({ slots: slotStore, bookings: bookingStore, refunds: refundService, refundStore, clock }), ritualDelivery: delivery });
const m = services.rituals;
// The module is activated per temple by the two-person Ministry decision (refused for every write before).
for (const t of [A, B]) {
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module: 'rituals', state: 'active', reason: 'Synthetic module change' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}
const C = hospitalityCollections;
const S = { rudra: fx[A.institution]['Rudrabhisheka (synthetic)'], archane: fx[A.institution]['Sahasranama archane (synthetic)'], kumkum: fx[B.institution]['Kumkumarchane (synthetic)'] };
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const today = istDay(new Date());
const day = (k: number) => addDays(today, k);
const once = async (date: string, start: string, seva = S.rudra.id, who = 'leadA', duration = '60') =>
  (await m.schedule(who, { requestKey: key('rit'), seva, date, start, durationMinutes: duration })).occurrences[0];
const overlapsFor = async (personId: string) => {
  const list = await db.collection(C.ritualOccurrences).find({ priestId: personId, status: { $in: ['scheduled', 'fulfilled'] } }).toArray();
  let clashes = 0;
  for (const x of list) for (const y of list) if (x.id < y.id && x.institution === y.institution && Date.parse(x.startsAt) < Date.parse(y.endsAt) && Date.parse(y.startsAt) < Date.parse(x.endsAt)) clashes++;
  return clashes;
};

await check('journey on a replica set: weekly series skips a blackout day, priest assigned, fulfilled by the priest, cancelled with a reason', async () => {
  await m.declareBlackout('officerA', { requestKey: key('blk'), day: day(4), category: 'grahana', reason: 'Synthetic grahana closure' });
  await refused(m.declareBlackout('leadA', { requestKey: key('blk'), day: day(5), category: 'grahana', reason: 'Lead attempt' }), 'permission_denied');
  const weekdays = [day(2), day(4), day(6)].map(d => String(new Date(d + 'T12:00:00Z').getUTCDay()));
  const r = await m.schedule('leadA', { requestKey: key('rit'), seva: S.archane.id, date: day(1), until: day(7), repeat: 'weekly', weekdays, start: '18:00', durationMinutes: '30' });
  assert.deepEqual(r.occurrences.map(o => o.day), [day(2), day(6)]); assert.deepEqual(r.series.skipped, [{ day: day(4), reason: 'blackout:grahana' }]);
  await refused(m.schedule('leadA', { requestKey: key('rit'), seva: S.rudra.id, date: day(4), start: '07:00' }), 'blackout_day');
  await refused(m.declareBlackout('officerA', { requestKey: key('blk'), day: day(2), category: 'other', reason: 'Busy day attempt' }), 'rituals_scheduled_on_day');
  const o = r.occurrences[0];
  await m.assign('leadA', { occurrence: o.id, priest: 'syn-priest-1', requestKey: key('asg') });
  await refused(m.fulfil('priestA', { occurrence: o.id, requestKey: key('ful') }), 'not_started');
  offset = Date.parse(o.startsAt) + 10 * 60_000 - Date.now();
  try {
    await refused(m.fulfil('priest2A', { occurrence: o.id, requestKey: key('ful') }), 'not_assigned_priest');
    const fk = key('ful');
    const done = await m.fulfil('priestA', { occurrence: o.id, requestKey: fk, note: 'Performed (synthetic)' });
    assert.equal(done.occurrence.status, 'fulfilled');
    assert.equal((await m.fulfil('priestA', { occurrence: o.id, requestKey: fk, note: 'Performed (synthetic)' })).replayed, true);
  } finally { offset = 0; }
  const c = await m.cancel('leadA', { occurrence: r.occurrences[1].id, requestKey: key('cnl'), category: 'temple-closure', reason: 'Synthetic closure' });
  assert.equal(c.occurrence.status, 'cancelled');
  const stored = await db.collection(C.ritualOccurrences).findOne({ id: r.occurrences[1].id });
  assert.equal(stored!.live, undefined, 'a cancelled occurrence releases its seva time');
  await once(day(6), '18:00', S.archane.id);
});
await check('racing schedules for one seva time (real transactions): exactly one live occurrence; the same key replays', async () => {
  const all = settle(await Promise.allSettled(Array.from({ length: 8 }, () => m.schedule('leadA', { requestKey: key('rit'), seva: S.rudra.id, date: day(8), start: '07:00' }))));
  assert.equal(all.ok.length, 1, all.errors.join(','));
  assert.ok(all.errors.every(e => e === 'occurrence_exists' || e === 'concurrent_change_retry'), all.errors.join(','));
  assert.equal(await db.collection(C.ritualOccurrences).countDocuments({ slotKey: `${S.rudra.id}|${day(8)}|07:00`, live: true }), 1);
  const k = key('rit');
  const same = settle(await Promise.allSettled([1, 2, 3].map(() => m.schedule('leadA', { requestKey: k, seva: S.rudra.id, date: day(9), start: '07:00', repeat: 'daily', until: day(11) }))));
  assert.equal(new Set(same.ok.map(r => r.series.id)).size, 1, same.errors.join(','));
  assert.equal(await db.collection(C.ritualSeries).countDocuments({ requestKey: k }), 1);
  assert.equal(await db.collection(C.ritualOccurrences).countDocuments({ seriesId: same.ok[0].series.id }), 3);
  const indexes = await db.collection(C.ritualOccurrences).indexes();
  assert.ok(indexes.some(i => i.unique && JSON.stringify(i.key) === JSON.stringify({ slotKey: 1, live: 1 })), 'unique (slotKey, live) partial index');
});
await check('one priest assigned to six overlapping rituals at once: exactly one assignment, no overlap stored', async () => {
  const occs = [];
  for (const [i, t] of ['06:00', '06:10', '06:20', '06:30', '06:40', '06:50'].entries()) occs.push(await once(day(12), t, i % 2 ? S.archane.id : S.rudra.id));
  const all = settle(await Promise.allSettled(occs.map(o => m.assign('leadA', { occurrence: o.id, priest: 'syn-priest-2', requestKey: key('asg') }))));
  assert.equal(all.ok.length, 1, all.errors.join(','));
  assert.ok(all.errors.every(e => e === 'priest_unavailable' || e === 'concurrent_change_retry'), all.errors.join(','));
  assert.equal(await overlapsFor('syn-priest-2'), 0);
  // Two different priests racing for one ritual: one assignment; the other needs a reason to replace it.
  const o = await once(day(13), '07:00');
  const pair = settle(await Promise.allSettled(['syn-priest-1', 'syn-priest-2'].map(p => m.assign('leadA', { occurrence: o.id, priest: p, requestKey: key('asg') }))));
  assert.equal(pair.ok.length, 1, pair.errors.join(','));
  assert.ok(pair.errors.every(e => e === 'reassign_reason_required' || e === 'priest_unavailable' || e === 'concurrent_change_retry'), pair.errors.join(','));
});
await check('forced interleaving: an assignment paused before commit while the same priest is assigned to an overlapping ritual', async () => {
  const x = await once(day(14), '07:00'), y = await once(day(14), '07:30', S.archane.id);
  const gate = pause();
  const first = m.assign('leadA', { occurrence: x.id, priest: 'syn-priest-1', requestKey: key('asg') });
  await gate.at;
  const second = m.assign('leadA', { occurrence: y.id, priest: 'syn-priest-1', requestKey: key('asg') }).then(() => 'ok', (e: Error) => e.message);
  await new Promise(r => setTimeout(r, 300));
  gate.release();
  await first;
  assert.equal(await second, 'priest_unavailable');
  assert.equal(await overlapsFor('syn-priest-1'), 0);
});
await check('blackout racing a recurrence on the same day: never both; a paused schedule makes the blackout re-check', async () => {
  for (let i = 0; i < 4; i++) {
    const d = day(20 + i * 3);
    const [bo, sc] = await Promise.allSettled([m.declareBlackout('officerA', { requestKey: key('blk'), day: d, category: 'repairs', reason: 'Synthetic race' }),
      m.schedule('leadA', { requestKey: key('rit'), seva: S.archane.id, date: addDays(d, -1), until: addDays(d, 1), repeat: 'daily', start: '05:00', durationMinutes: '30' })]);
    const dayDoc = await db.collection(C.ritualDays).findOne({ key: A.institution + ':' + d });
    const live = await db.collection(C.ritualOccurrences).countDocuments({ institution: A.institution, day: d, status: 'scheduled' });
    assert.ok(!(dayDoc?.blackout && live > 0), `round ${i}: blackout and ${live} occurrence(s) on ${d}`);
    if (bo.status === 'fulfilled') assert.equal(live, 0); else assert.equal((bo.reason as Error).message === 'rituals_scheduled_on_day' || (bo.reason as Error).message === 'concurrent_change_retry', true);
    assert.equal(sc.status, 'fulfilled', 'the series itself succeeds (skipping the day when the blackout won): ' + (sc.status === 'rejected' ? (sc.reason as Error).message : ''));
  }
  const d = day(34);
  const gate = pause();
  const sched = m.schedule('leadA', { requestKey: key('rit'), seva: S.rudra.id, date: d, start: '05:00' });
  await gate.at;
  const blk = m.declareBlackout('officerA', { requestKey: key('blk'), day: d, category: 'repairs', reason: 'Synthetic interleaving' }).then(() => 'ok', (e: Error) => e.message);
  await new Promise(r => setTimeout(r, 300));
  gate.release();
  await sched;
  assert.equal(await blk, 'rituals_scheduled_on_day');
});
await check('fulfilment racing cancellation: exactly one outcome', async () => {
  const o = await once(day(1), '06:00', S.rudra.id, 'leadA', '30');
  await m.assign('leadA', { occurrence: o.id, priest: 'syn-priest-1', requestKey: key('asg') });
  offset = Date.parse(o.startsAt) + 5 * 60_000 - Date.now();
  try {
    const all = settle(await Promise.allSettled([m.fulfil('priestA', { occurrence: o.id, requestKey: key('ful') }), m.cancel('leadA', { occurrence: o.id, requestKey: key('cnl'), category: 'other', reason: 'Synthetic race' }),
      m.fulfil('leadA', { occurrence: o.id, requestKey: key('ful'), note: 'On behalf (synthetic)' })]));
    assert.equal(all.ok.length, 1, all.errors.join(','));
    assert.ok(all.errors.every(e => e === 'occurrence_not_scheduled' || e === 'concurrent_change_retry'), all.errors.join(','));
  } finally { offset = 0; }
  const stored = await db.collection(C.ritualOccurrences).findOne({ id: o.id });
  assert.ok(['fulfilled', 'cancelled'].includes(stored!.status));
});
await check('temple isolation and read-only Ministry scope by jurisdiction; no priest identities for the Ministry', async () => {
  const a = await once(day(3), '09:00');
  await m.assign('leadA', { occurrence: a.id, priest: 'syn-priest-1', requestKey: key('asg') });
  const b = await once(day(3), '09:00', S.kumkum.id, 'leadB');
  // The same person at temple B at the same time: refused without naming A's ritual (CR-6 cross-temple check).
  await refused(m.assign('leadB', { occurrence: b.id, priest: 'syn-priest-1', requestKey: key('asg') }), 'priest_unavailable_elsewhere');
  await refused(m.occurrence('leadB', a.id), 'permission_denied');
  await refused(m.assign('leadB', { occurrence: a.id, priest: 'syn-priest-1', requestKey: key('asg') }), 'permission_denied');
  await refused(m.cancel('leadB', { occurrence: a.id, requestKey: key('cnl'), category: 'other', reason: 'Cross temple' }), 'permission_denied');
  await refused(m.fulfil('priestB', { occurrence: a.id, requestKey: key('ful') }), 'permission_denied');
  await refused(m.schedule('leadB', { requestKey: key('rit'), seva: S.rudra.id, date: day(3), start: '10:00' }), 'seva_not_found');
  assert.ok(!(await m.overview('leadB', { from: today, days: '31' })).occurrences.some(o => o.institution !== B.institution));
  const m1 = await m.ministryView('dist1');
  assert.ok(m1.rows.find(r => r.temple.id === A.institution)!.scheduledAhead > 0 && m1.rows.find(r => r.temple.id === B.institution)!.scheduledAhead === 1);
  const drill = await m.ministryTemple('dist1', A.institution);
  assert.ok(!JSON.stringify(drill).includes('syn-priest') && !JSON.stringify(m1).includes('syn-priest'), 'no priest identities');
  assert.deepEqual((await m.ministryView('dist2')).rows.map(r => r.temple.id), ['syn-temple-c']);
  await refused(m.ministryTemple('dist2', A.institution), 'permission_denied');
  await refused(m.schedule('dist1', { requestKey: key('rit'), seva: S.rudra.id, date: day(3), start: '11:00' }), 'permission_denied');
  await refused(m.declareBlackout('dist1', { requestKey: key('blk'), day: day(40), category: 'other', reason: 'Ministry attempt' }), 'permission_denied');
  const elsewhere = await db.collection('staff_evidence').find({ institution: B.institution, reason: 'priest_unavailable_elsewhere' }).toArray();
  assert.ok(elsewhere.length >= 1 && elsewhere.every(e => !JSON.stringify(e).includes(a.id) && !JSON.stringify(e).includes(A.institution)), 'B evidence never names A');
  const foreign = await db.collection('staff_evidence').find({ institution: B.institution, action: { $regex: '^ritual\\.' }, outcome: 'denied', reason: { $ne: 'priest_unavailable_elsewhere' } }).toArray();
  assert.ok(foreign.length >= 5 && foreign.every(e => e.detail?.crossTenant && !e.record), JSON.stringify(foreign.map(e => e.reason)));
});
await check('cross-temple: one priest assigned at A and B to overlapping rituals at the same moment (six rounds): exactly one each round, no overlap stored', async () => {
  for (let round = 0; round < 6; round++) {
    const d = day(60 + round);
    const a = await once(d, '07:00'), b = await once(d, '07:30', S.kumkum.id, 'leadB');
    const all = settle(await Promise.allSettled([m.assign('leadA', { occurrence: a.id, priest: 'syn-priest-1', requestKey: key('asg') }), m.assign('leadB', { occurrence: b.id, priest: 'syn-priest-1', requestKey: key('asg') })]));
    assert.equal(all.ok.length, 1, `round ${round}: ` + all.errors.join(','));
    assert.ok(all.errors.every(e => e === 'priest_unavailable_elsewhere' || e === 'concurrent_change_retry'), all.errors.join(','));
    const fence = await db.collection(C.ritualPriestDays).findOne({ key: 'syn-priest-1:' + d });
    assert.equal(fence!.slots.length, 1, 'one slot in the shared priest-day fence');
  }
  const list = await db.collection(C.ritualOccurrences).find({ priestId: 'syn-priest-1', status: 'scheduled' }).toArray();
  let clashes = 0;
  for (const x of list) for (const y of list) if (x.id < y.id && Date.parse(x.startsAt) < Date.parse(y.endsAt) && Date.parse(y.startsAt) < Date.parse(x.endsAt)) clashes++;
  assert.equal(clashes, 0, 'no overlap across temples');
});
await check('notifications: concurrent replays of one assignment create one notification per channel; concurrent delivery runs send each once', async () => {
  const o = await once(day(70), '18:00', S.archane.id, 'leadA', '30');
  const k = key('asg');
  const all = settle(await Promise.allSettled([1, 2, 3, 4].map(() => m.assign('leadA', { occurrence: o.id, priest: 'syn-priest-2', requestKey: k }))));
  assert.ok(all.ok.length >= 1, all.errors.join(','));
  assert.deepEqual((await db.collection(C.ritualNotifications).find({ occurrenceId: o.id }).toArray()).map(n => n.channel).sort(), ['in-app', 'sms']);
  const indexes = await db.collection(C.ritualNotifications).indexes();
  assert.ok(indexes.some(i => i.unique && JSON.stringify(i.key) === JSON.stringify({ dedupeKey: 1 })), 'unique dedupe key');
  const before = delivery.calls;
  const runs = await Promise.all([m.deliver(), m.deliver(), m.deliver()]);
  const sent = runs.reduce((t, r) => t + r.sent, 0);
  assert.equal(sent, await db.collection(C.ritualNotifications).countDocuments({ channel: 'sms', status: 'sent' }));
  assert.equal(delivery.calls - before, sent, 'each message claimed and sent once');
  // Scoped to this occurrence: the earlier fulfil-versus-cancel race may leave a cancellation SMS timestamped on its shifted clock, not yet due.
  assert.equal(await db.collection(C.ritualNotifications).countDocuments({ occurrenceId: o.id, channel: 'sms', status: { $ne: 'sent' } }), 0);
});
await check('cancellation settled concurrently against MongoDB ticketing stores: slot closed once, one refund per paid order, impact complete', async () => {
  const d = day(80);
  const o = await once(d, '07:00');
  const now = new Date().toISOString();
  const slotId = randomUUID();
  await db.collection('ticketing_slots').insertOne({ id: slotId, institution: A.institution, jurisdiction: A.jurisdiction, itemId: S.rudra.id, kind: 'seva', date: d, start: '07:00', end: '08:00',
    startsAt: new Date(Date.parse(d + 'T01:30:00Z')).toISOString(), capacity: 10, held: 0, booked: 3, status: 'open', version: 1, createdBy: 'syn-executive-officer', createdAt: now, updatedAt: now } as never);
  const orders = [1, 2, 3].map(i => ({ id: randomUUID(), receiptId: randomUUID(), amount: 15000 * i }));
  for (const [i, x] of orders.entries()) {
    await db.collection('ticketing_orders').insertOne({ id: x.id, institution: A.institution, jurisdiction: A.jurisdiction, holdId: randomUUID(), slotId, itemId: S.rudra.id, amountMinor: x.amount, currency: 'INR',
      status: 'paid', createdBy: 'syn-cashier', createdAt: now, expiresAt: now, updatedAt: now, bookingId: randomUUID(), receiptId: x.receiptId, counter: 'syn-counter-01', shift: 'synthetic', service: 'seva' } as never);
    await db.collection('ticketing_receipts').insertOne({ id: x.receiptId, institution: A.institution, jurisdiction: A.jurisdiction, bookingId: randomUUID(), orderId: x.id, registryCode: 'SYN-A', templeName: 'Synthetic Temple A',
      series: 'SYN', seq: 9000 + i, number: 'SYN/RCPT/' + (9000 + i), qr: 'synthetic', issuedAt: now, quantity: i + 1, unitAmountMinor: 15000, totalMinor: x.amount, offeringName: 'Rudrabhisheka (synthetic)', kind: 'seva', slot: {} } as never);
  }
  const c = await m.cancel('leadA', { occurrence: o.id, requestKey: key('cnl'), category: 'temple-closure', reason: 'Synthetic closure with bookings' });
  assert.equal(c.occurrence.impact!.state, 'complete', JSON.stringify(c.occurrence.impact));
  // A crash after the refund requests is simulated by marking the impact pending again; six settles and two sweeps race.
  await db.collection(C.ritualOccurrences).updateOne({ id: o.id }, { $set: { impactPending: true } });
  const raced = settle(await Promise.allSettled([...Array.from({ length: 6 }, () => m.settle(o.id)), m.sweep(), m.sweep()]));
  assert.ok(raced.errors.every(e => e === 'concurrent_change_retry' || /WriteConflict|TransientTransaction/.test(e)), raced.errors.join(','));
  for (const x of orders) assert.equal(await db.collection('ticketing_refunds').countDocuments({ orderId: x.id }), 1, 'one refund per order');
  assert.equal((await db.collection('ticketing_slots').findOne({ id: slotId }))!.status, 'closed');
  assert.equal(await db.collection('staff_evidence').countDocuments({ action: 'ticketing.slot.update', record: slotId, 'detail.source': 'ritual.cancellation' }), 1, 'slot closed once');
  const after = await db.collection(C.ritualOccurrences).findOne({ id: o.id });
  assert.equal(after!.impactPending, undefined); assert.ok(after!.impact.orders.every((x: { outcome: string }) => ['refund_exists', 'refund_requested'].includes(x.outcome)));
  const rec = await m.reconciliation('leadA', { from: d, to: d });
  assert.equal(rec.rows.length, 1); assert.equal(rec.totals.orders, 3); assert.equal(rec.totals.pending, 3); assert.deepEqual(rec.rows[0].exceptions, []);
});
await check('evidence chain verifies; every ritual write has its allowed event; the seva catalogue is unchanged', async () => {
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const count = (action: string) => events.filter(e => e.action === action && e.outcome === 'allowed' && !e.detail?.replayed).length;
  assert.equal(count('ritual.occurrence.schedule'), await db.collection(C.ritualOccurrences).countDocuments({}));
  assert.equal(count('ritual.series.create'), await db.collection(C.ritualSeries).countDocuments({}));
  assert.equal(count('ritual.occurrence.fulfil'), await db.collection(C.ritualOccurrences).countDocuments({ status: 'fulfilled' }));
  assert.equal(count('ritual.occurrence.cancel'), await db.collection(C.ritualOccurrences).countDocuments({ status: 'cancelled' }));
  assert.equal(count('ritual.priest.assign'), (await db.collection(C.ritualOccurrences).find({}).toArray()).reduce((s, o) => s + o.history.filter((h: { action: string }) => h.action === 'assigned' || h.action === 'reassigned').length, 0));
  assert.ok(events.filter(e => e.action.startsWith('ritual.') && e.outcome === 'denied').length >= 15);
  assert.equal(JSON.stringify(await db.collection('ticketing_items').find({}, { projection: { _id: 0 } }).sort({ id: 1 }).toArray()), catalogueBefore, 'catalogue read only');
});

const chUrl = process.env.CLICKHOUSE_URL;
if (chUrl) await check('local ClickHouse mart: ritual events reconcile with MongoDB per temple, action and outcome', async () => {
  if (!['127.0.0.1', 'localhost'].includes(new URL(chUrl).hostname)) throw new Error('local ClickHouse only');
  const user = process.env.CLICKHOUSE_USER ?? 'default', password = process.env.CLICKHOUSE_PASSWORD ?? '';
  const chDb = 'myprayer_rituals_mart_' + Date.now();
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
    const groups = rowsOf(await sql("SELECT institution, action, outcome, count() AS n FROM myprayer_audit_events FINAL WHERE action LIKE 'ritual.%' GROUP BY institution, action, outcome FORMAT JSONEachRow", chDb));
    const mongoGroups = (await db.collection('staff_evidence').aggregate([{ $match: { action: { $regex: '^ritual\\.' } } },
      { $group: { _id: { i: '$institution', a: '$action', o: '$outcome' }, n: { $sum: 1 } } }]).toArray()).map(r => `${r._id.i ?? 'none'}|${r._id.a}|${r._id.o}|${r.n}`).sort();
    assert.deepEqual(groups.map(r => `${r.institution ?? 'none'}|${r.action}|${r.outcome}|${r.n}`).sort(), mongoGroups);
    assert.ok(groups.some(r => r.outcome === 'denied') && groups.some(r => r.action === 'ritual.priest.assign'));
    console.log(JSON.stringify({ clickhouse: (await sql('SELECT version()')).trim(), martEvents: final.length, ritualGroups: groups.length,
      denied: groups.filter(r => r.outcome === 'denied').reduce((s, r) => s + Number(r.n), 0), allowed: groups.filter(r => r.outcome === 'allowed').reduce((s, r) => s + Number(r.n), 0) }));
  } finally { await sql('DROP DATABASE IF EXISTS ' + chDb).catch(() => undefined); }
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

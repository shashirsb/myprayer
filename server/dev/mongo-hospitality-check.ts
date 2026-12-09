// Local MongoDB replica-set validation for accommodation and food/prasada. Development only: synthetic data in a throwaway database that is
// dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-hospitality-check.ts
// With CLICKHOUSE_URL (localhost only), CLICKHOUSE_USER and CLICKHOUSE_PASSWORD set, the evidence outbox is also forwarded through the production
// sink into a scratch ClickHouse database and the mart is reconciled with MongoDB (event for event, per temple, allowed and refused).
// Covers what the in-memory store cannot show: real concurrent transactions on the same inventory counters (write conflicts retried by the
// driver), unique indexes under concurrent retries, forced interleavings (a transaction paused before commit while a competitor runs),
// releases applied once, gapless numbering, two-temple isolation and the evidence chain.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { forwardOutbox, reconcileMart, verifyChain } from '../src/evidence.ts';
import type { MartRow } from '../src/evidence.ts';
import { clickhouseSink, martDdl, readMart } from '../src/clickhouse.ts';
import { martTotals } from '../src/lineage.ts';
import type { EvidenceEvent } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { looksSynthetic } from '../src/fixture.ts';
import { randomBytes } from 'node:crypto';
import { addDays } from '../src/hospitality-core.ts';
import { hospitalityCollections, mongoHospitality } from '../src/hospitality-mongo.ts';
import { localAccountsSandbox, trialBalance } from '../src/hospitality-accounts.ts';
import { signHospitalityCallback } from '../src/hospitality-payments.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { localTestPrinter } from '../src/printer-adapter.ts';
import { localRefundProvider } from '../src/refund-provider.ts';
import { syntheticDevices } from './devices.ts';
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
const dbName = 'myprayer_hospitality_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => ({ ...assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) }) });
const actors: Record<string, unknown> = {
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator'), synthetic: true },
  approver: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1'), synthetic: true },
  officerA: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', A), synthetic: true },
  officerB: { personId: 'syn-executive-officer-b', assignment: assignmentFor('executive-officer', B), synthetic: true },
  adminA: { personId: 'syn-appointed-administrator', assignment: assignmentFor('appointed-administrator', A), synthetic: true },
  deskA: { personId: 'syn-accommodation-worker', assignment: assignmentFor('accommodation-worker', A), synthetic: true },
  deskB: { personId: 'syn-accommodation-worker-b', assignment: assignmentFor('accommodation-worker', B), synthetic: true },
  supervisorA: { personId: 'syn-accommodation-supervisor', assignment: assignmentFor('accommodation-supervisor', A), synthetic: true },
  serverA: { personId: 'syn-meal-worker', assignment: assignmentFor('meal-worker', A), synthetic: true },
  serverB: { personId: 'syn-meal-worker-b', assignment: assignmentFor('meal-worker', B), synthetic: true },
  kitchenA: { personId: 'syn-kitchen-lead', assignment: assignmentFor('kitchen-lead', A), synthetic: true },
  housekeeperA: { personId: 'syn-housekeeper', assignment: assignmentFor('housekeeper', A), synthetic: true },
  housekeeper2A: { personId: 'syn-housekeeper-2', assignment: assignmentFor('housekeeper', A), synthetic: true },
  custodianA: { personId: 'syn-asset-custodian', assignment: assignmentFor('asset-custodian', A), synthetic: true },
  accountantA: { personId: 'syn-accountant', assignment: assignmentFor('accountant', A), synthetic: true },
  financeA: { personId: 'syn-finance-approver', assignment: assignmentFor('finance-approver', A), synthetic: true },
  ruleReviewer: { personId: 'syn-registry-reviewer', assignment: ministry('registry-approver', 'syn-dist-1'), synthetic: true },
  ruleDecider: { personId: 'syn-registry-decider', assignment: ministry('registry-approver'), synthetic: true },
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
let offset = 0;
const clock = () => new Date(Date.now() + offset);
const store = await mongoHospitality(db, evidence, clock, { async beforeCommit() { const a = armed; if (a) { armed = null; a.reached(); await a.release; } } });
// The same service wiring as the local stack: local test payment provider, local refund provider, sandbox accounts destination, synthetic
// guest ID policy with a throwaway key, synthetic counters and the local test printer (no device, provider or ledger is reached).
const refunds = localRefundProvider(), sandbox = localAccountsSandbox(), printer = localTestPrinter();
const paymentSecret = randomBytes(32).toString('hex');
const fixture = syntheticDevices([A.institution, B.institution]);
const devices = { counter: async (i: string, id: string) => fixture.counters.find(c => c.institution === i && c.id === id) ?? null,
  printer: async (i: string, id: string) => fixture.printers.find(p => p.institution === i && p.id === id) ?? null,
  printersFor: async (i: string, c: string) => fixture.printers.filter(p => p.institution === i && p.counterId === c) };
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, onlinePayments: true, paymentSecret, refunds, simulator: true, destination: sandbox,
  guestIdKey: randomBytes(32), syntheticIdPolicy: true, devices, adapter: printer });
const acc = services.accommodation, pr = services.prasada;
const core = acc.core;
const today = istDay(new Date());
const day = (n: number) => addDays(today, n);
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => p + '-mongo-key-' + String(++n).padStart(6, '0');
const guest = (i: number) => ({ name: 'Synthetic Mongo Guest ' + i, phone: '90000' + String(i).padStart(5, '0') });
let paidType = '', freeSlot = '', paidSlot = '';

await check('module activation (two people) per temple and module', async () => {
  for (const temple of [A.institution, B.institution]) for (const module of ['accommodation', 'prasada']) {
    const change = await core.proposeModule('operator', { temple, module, state: 'active', reason: 'Synthetic activation' });
    await core.decideModule('approver', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
  }
  assert.equal((await core.moduleOf(A.institution, 'accommodation')).state, 'active');
});
await check('setup with an independently approved rate', async () => {
  const facility = await acc.createFacility('officerA', { code: 'GH-M', name: 'Mongo guest house', location: 'Synthetic street' });
  const type = await acc.createRoomType('officerA', { facility: facility.id, code: 'DBL-M', name: 'Double', units: 3, maxGuests: 2, charge: 'paid' });
  paidType = type.id;
  const rate = await core.proposeRate('officerA', { module: 'accommodation', target: type.id, amount: '500', effectiveFrom: today, reason: 'Synthetic rate' });
  await refused(core.decideRate('officerA', { rate: rate.id, decision: 'approve', reason: 'Own' }), 'permission_denied');
  await core.decideRate('adminA', { rate: rate.id, decision: 'approve', reason: 'Approved' });
  assert.equal((await core.rateOn(store, type.id, today))?.amountMinor, 50000);
});
await check('20 concurrent bookings for 3 rooms: exactly 3 succeed, counters never exceed units, numbers gapless', async () => {
  const all = settle(await Promise.allSettled(Array.from({ length: 20 }, (_, i) => acc.book('deskA', { requestKey: key('acm'), roomType: paidType, checkIn: day(2), checkOut: day(4),
    rooms: 1, guests: 1, guest: guest(i), payment: { mode: 'cash' } }))));
  assert.equal(all.ok.length, 3, JSON.stringify(all.errors.slice(0, 3)));
  assert.ok(all.errors.every(e => e === 'no_availability'), JSON.stringify([...new Set(all.errors)]));
  const nights = await db.collection(hospitalityCollections.nights).find({ roomTypeId: paidType }).toArray();
  assert.deepEqual(nights.map(x => x.booked).sort(), [3, 3]);
  assert.deepEqual(all.ok.map(r => r.booking.seq).sort(), [1, 2, 3]);
  const refusedEvents = await db.collection('staff_evidence').countDocuments({ action: 'accommodation.booking.create', outcome: 'denied', reason: 'no_availability' });
  assert.equal(refusedEvents, 17);
});
await check('overlapping stays race on a shared night: never above the units on any night', async () => {
  const ranges = [[5, 7], [6, 8], [6, 7], [5, 6], [7, 9], [6, 9], [5, 9], [8, 9]];
  const all = settle(await Promise.allSettled(ranges.flatMap(([f, t], i) => [0, 1].map(j => acc.book('deskA', { requestKey: key('acm'), roomType: paidType, checkIn: day(f), checkOut: day(t),
    rooms: 1, guests: 1, guest: guest(100 + i * 2 + j), payment: { mode: 'cash' } })))));
  const nights = await db.collection(hospitalityCollections.nights).find({ roomTypeId: paidType, date: { $gte: day(5), $lte: day(8) } }).toArray();
  assert.ok(nights.every(x => x.booked <= 3), JSON.stringify(nights.map(x => [x.date, x.booked])));
  const live = await db.collection(hospitalityCollections.bookings).find({ roomTypeId: paidType, status: 'confirmed' }).toArray();
  for (const x of nights) assert.equal(x.booked, live.filter(b => (b.nights as string[]).includes(x.date)).length, 'counter equals the bookings holding ' + x.date);
  assert.ok(all.ok.length >= 3 && all.errors.every(e => e === 'no_availability'));
});
await check('idempotent create under concurrent retries: one booking, one hold', async () => {
  const body = { requestKey: 'retry-mongo-000001', roomType: paidType, checkIn: day(20), checkOut: day(21), rooms: 2, guests: 2, guest: guest(500), payment: { mode: 'cash' } };
  const all = settle(await Promise.allSettled(Array.from({ length: 8 }, () => acc.book('deskA', body))));
  assert.equal(all.ok.length, 8, JSON.stringify(all.errors));
  assert.equal(new Set(all.ok.map(r => r.booking.id)).size, 1);
  assert.equal(all.ok.filter(r => !r.replayed).length, 1);
  assert.equal((await db.collection(hospitalityCollections.nights).findOne({ roomTypeId: paidType, date: day(20) }))?.booked, 2);
});
await check('concurrent cancellations release once; a booking paused before commit loses to a competing booking of the last room', async () => {
  const target = (await db.collection(hospitalityCollections.bookings).findOne({ requestKey: 'retry-mongo-000001' }))!;
  const all = settle(await Promise.allSettled(Array.from({ length: 6 }, () => acc.cancel('deskA', { booking: target.id, reason: 'Synthetic cancellation' }))));
  assert.ok(all.ok.length >= 1);
  assert.equal(all.ok.filter(r => !r.replayed).length, 1);
  assert.equal((await db.collection(hospitalityCollections.nights).findOne({ roomTypeId: paidType, date: day(20) }))?.booked, 0, 'released exactly once');
  // Forced interleaving: two rooms are free on day 30; booking X (2 rooms) pauses before commit; booking Y (2 rooms) runs to completion;
  // X's transaction then conflicts, retries on fresh data and is refused.
  const p = pause();
  const x = acc.book('deskA', { requestKey: key('acm'), roomType: paidType, checkIn: day(30), checkOut: day(31), rooms: 2, guests: 2, guest: guest(600), payment: { mode: 'cash' } });
  await p.at;
  const y = acc.book('deskA', { requestKey: key('acm'), roomType: paidType, checkIn: day(30), checkOut: day(31), rooms: 2, guests: 2, guest: guest(601), payment: { mode: 'cash' } });
  await new Promise(r => setTimeout(r, 300));
  p.release();
  const [rx, ry] = await Promise.allSettled([x, y]);
  const outcomes = [rx.status, ry.status].sort();
  assert.deepEqual(outcomes, ['fulfilled', 'rejected']);
  assert.equal(((rx.status === 'rejected' ? rx : ry) as PromiseRejectedResult).reason.message, 'no_availability');
  assert.equal((await db.collection(hospitalityCollections.nights).findOne({ roomTypeId: paidType, date: day(30) }))?.booked, 2);
});
await check('unit decrease racing with bookings never leaves a night above the units', async () => {
  const runs = await Promise.allSettled([
    ...Array.from({ length: 6 }, (_, i) => acc.book('deskA', { requestKey: key('acm'), roomType: paidType, checkIn: day(40), checkOut: day(41), rooms: 1, guests: 1, guest: guest(700 + i), payment: { mode: 'cash' } })),
    acc.updateRoomType('officerA', { roomType: paidType, units: 1, reason: 'Synthetic repair' }),
  ]);
  const type = (await store.get('roomTypes', paidType))!;
  const nights = await db.collection(hospitalityCollections.nights).find({ roomTypeId: paidType, date: { $gte: today } }).toArray();
  assert.ok(nights.every(x => x.booked + x.blocked <= type.units), JSON.stringify({ units: type.units, nights: nights.map(x => [x.date, x.booked]) }));
  assert.ok(runs.some(r => r.status === 'fulfilled'));
});
await check('prasada: 30 concurrent coupons for 25 places, quantity limits, and concurrent serving never exceeds a coupon', async () => {
  const free = await pr.createOffering('officerA', { code: 'ANNA-M', name: 'Anna dana', kind: 'meal', unit: 'plate', charge: 'free', perReservationLimit: 5 });
  const slot = await pr.createSlot('kitchenA', { offering: free.id, date: today, start: '00:00', end: '23:59', capacity: 25 });
  freeSlot = slot.id;
  const all = settle(await Promise.allSettled(Array.from({ length: 30 }, () => pr.issue('serverA', { requestKey: key('prs'), slot: slot.id, quantity: 1 }))));
  assert.equal(all.ok.length, 25);
  assert.ok(all.errors.every(e => e === 'no_availability'));
  assert.equal((await store.get('slots', slot.id))!.allocated, 25);
  assert.deepEqual(all.ok.map(r => r.coupon.seq).sort((a, b) => a - b), Array.from({ length: 25 }, (_, i) => i + 1));
  // Serving: 8 servers race on one coupon of quantity 1 → one serves, seven are refused.
  const one = all.ok[0].coupon;
  const serve = settle(await Promise.allSettled(Array.from({ length: 8 }, () => pr.fulfil('serverA', { coupon: one.id, requestKey: key('srv'), quantity: 1 }))));
  assert.equal(serve.ok.length, 1);
  assert.ok(serve.errors.every(e => e === 'already_fulfilled'), JSON.stringify(serve.errors));
  // The same fulfilment retried concurrently counts once.
  const two = all.ok[1].coupon;
  const retry = { coupon: two.id, requestKey: 'serve-retry-mongo-0001', quantity: 1 };
  const again = settle(await Promise.allSettled(Array.from({ length: 6 }, () => pr.fulfil('serverA', retry))));
  assert.equal(again.ok.length, 6);
  assert.equal(again.ok.filter(r => !r.replayed).length, 1);
  assert.equal((await store.get('slots', slot.id))!.fulfilled, 2);
});
await check('prasada: paid coupon with approved price, cancellation releases once with refund due', async () => {
  const paid = await pr.createOffering('officerA', { code: 'LADDU-M', name: 'Laddu', kind: 'prasada', unit: 'packet', charge: 'paid', perReservationLimit: 10 });
  const rate = await core.proposeRate('officerA', { module: 'prasada', target: paid.id, amount: '25', effectiveFrom: today, reason: 'Synthetic price' });
  await core.decideRate('adminA', { rate: rate.id, decision: 'approve', reason: 'Approved' });
  const slot = await pr.createSlot('officerA', { offering: paid.id, date: today, start: '00:00', end: '23:59', capacity: 20 });
  paidSlot = slot.id;
  await refused(pr.issue('serverA', { requestKey: key('prs'), slot: slot.id, quantity: 11, payment: { mode: 'cash' } }), 'quantity_limit_exceeded');
  const c = (await pr.issue('serverA', { requestKey: key('prs'), slot: slot.id, quantity: 4, payment: { mode: 'upi', reference: 'UPI-MONGO-1' } })).coupon;
  assert.equal(c.amountMinor, 10000);
  const all = settle(await Promise.allSettled(Array.from({ length: 5 }, () => pr.cancel('serverA', { coupon: c.id, reason: 'Synthetic cancellation' }))));
  assert.equal(all.ok.filter(r => !r.replayed).length, 1);
  assert.equal((await store.get('slots', slot.id))!.allocated, 0);
  assert.equal((await store.get('coupons', c.id))!.cancelled?.refundDueMinor, 10000);
});
let hkType = '';
await check('housekeeping: concurrent room registration never exceeds units; concurrent claims and check-out retries create one task and one claim', async () => {
  const facility = await acc.createFacility('officerA', { code: 'GH-HK', name: 'Housekeeping block', location: 'Synthetic lane' });
  const type = await acc.createRoomType('officerA', { facility: facility.id, code: 'HK-M', name: 'Cottage', units: 3, maxGuests: 2, charge: 'free' });
  hkType = type.id;
  const reg = settle(await Promise.allSettled(['H1', 'H2', 'H3', 'H4', 'H5'].map(label => services.housekeeping.registerRoom('officerA', { roomType: type.id, label }))));
  assert.equal(reg.ok.length, 3, JSON.stringify(reg.errors));
  assert.ok(reg.errors.every(e => e === 'rooms_exceed_units'));
  const b = (await acc.book('deskA', { requestKey: key('acm'), roomType: type.id, checkIn: today, checkOut: day(1), rooms: 1, guests: 1, guest: guest(800) })).booking;
  await acc.checkIn('deskA', { booking: b.id });
  const outs = settle(await Promise.allSettled(Array.from({ length: 5 }, () => acc.checkOut('deskA', { booking: b.id }))));
  assert.ok(outs.ok.length >= 1);
  const tasks = await db.collection(hospitalityCollections.tasks).find({ bookingId: b.id }).toArray();
  assert.equal(tasks.length, 1, 'one turnover task');
  const claims = settle(await Promise.allSettled(['housekeeperA', 'housekeeper2A', 'housekeeperA', 'housekeeper2A'].map(who => services.housekeeping.assign(who, { task: tasks[0].id }))));
  assert.equal(claims.ok.length, 1, JSON.stringify(claims.errors));
  const winner = claims.ok[0].assignedTo === 'syn-housekeeper' ? 'housekeeperA' : 'housekeeper2A';
  await services.housekeeping.start(winner, { task: tasks[0].id });
  await services.housekeeping.complete(winner, { task: tasks[0].id });
  const inspections = settle(await Promise.allSettled(Array.from({ length: 4 }, () => services.housekeeping.inspect('supervisorA', { task: tasks[0].id, result: 'pass', note: 'Clean' }))));
  assert.equal(inspections.ok.length, 1);
  const releases = settle(await Promise.allSettled(Array.from({ length: 4 }, () => services.housekeeping.release('supervisorA', { room: tasks[0].roomId }))));
  assert.equal(releases.ok.length, 1);
  assert.equal((await store.get('rooms', tasks[0].roomId))!.status, 'ready');
});
await check('room readiness on MongoDB: one registered room; after check-out concurrent same-day bookings are refused until the Ready release, then exactly one wins; a fault racing with same-day bookings never oversells ready rooms', async () => {
  const facility = await acc.createFacility('officerA', { code: 'GH-RR', name: 'Readiness block', location: 'Synthetic lane' });
  const one = await acc.createRoomType('officerA', { facility: facility.id, code: 'RR-1', name: 'Single cell', units: 1, maxGuests: 1, charge: 'free' });
  await services.housekeeping.registerRoom('officerA', { roomType: one.id, label: 'R1' });
  const req = (requestKey: string) => ({ requestKey, roomType: one.id, checkIn: today, checkOut: day(1), rooms: 1, guests: 1, guest: guest(810) });
  const first = (await acc.book('deskA', req(key('acm')))).booking;
  await acc.checkIn('deskA', { booking: first.id });
  await acc.checkOut('deskA', { booking: first.id });
  const sameKey = key('acm');
  const refusedAll = async (stage: string) => {
    const tries = settle(await Promise.allSettled([...Array.from({ length: 5 }, () => acc.book('deskA', req(key('acm')))), acc.book('deskA', req(sameKey)), acc.book('deskA', req(sameKey))]));
    assert.equal(tries.ok.length, 0, stage);
    assert.ok(tries.errors.every(e => e === 'rooms_not_ready'), stage + ': ' + JSON.stringify(tries.errors));
  };
  await refusedAll('dirty');
  const [task] = await db.collection(hospitalityCollections.tasks).find({ bookingId: first.id }).toArray();
  await services.housekeeping.assign('housekeeperA', { task: task.id });
  await services.housekeeping.start('housekeeperA', { task: task.id });
  await refusedAll('cleaning');
  await services.housekeeping.complete('housekeeperA', { task: task.id });
  await services.housekeeping.inspect('supervisorA', { task: task.id, result: 'pass', note: 'Clean' });
  await refusedAll('inspected, not released');
  await services.housekeeping.release('supervisorA', { room: task.roomId });
  const race = settle(await Promise.allSettled([...Array.from({ length: 5 }, () => acc.book('deskA', req(key('acm')))), ...Array.from({ length: 3 }, () => acc.book('deskA', req(sameKey)))]));
  assert.equal(new Set(race.ok.map(r => r.booking.id)).size, 1, JSON.stringify(race.errors));
  assert.ok(race.errors.every(e => e === 'no_availability'), JSON.stringify(race.errors));
  const night = await db.collection(hospitalityCollections.nights).findOne({ roomTypeId: one.id, date: today });
  assert.equal(night!.booked, 1);
  await acc.checkIn('deskA', { booking: race.ok[0].booking.id });
  // Two rooms, one faulted while four same-day bookings race (the fault bumps the room type's version, so they serialize). The outcome
  // depends on commit order, read from the evidence chain (seq is the commit order): a booking committed before the fault was sold
  // against two ready rooms; after the fault only one room is ready. So bookings committed after the fault never exceed the ready rooms
  // left (1 minus those already sold), and the total never exceeds the two units. With the fault first, exactly one booking is made.
  // (Before 2026-12-09 this asserted exactly one booking, which failed intermittently on MongoDB 7 when two bookings committed before the fault.)
  const two = await acc.createRoomType('officerA', { facility: facility.id, code: 'RR-2', name: 'Twin cell', units: 2, maxGuests: 1, charge: 'free' });
  const r21 = await services.housekeeping.registerRoom('officerA', { roomType: two.id, label: 'R21' });
  await services.housekeeping.registerRoom('officerA', { roomType: two.id, label: 'R22' });
  const [fault, ...books] = await Promise.allSettled([services.housekeeping.reportFault('housekeeperA', { room: r21.id, note: 'Broken latch on door' }),
    ...Array.from({ length: 4 }, () => acc.book('deskA', { ...req(key('acm')), roomType: two.id }))]);
  assert.equal(fault.status, 'fulfilled');
  const made = settle(books as PromiseSettledResult<{ booking: { id: string } }>[]);
  assert.ok(made.errors.every(e => e === 'no_availability' || e === 'rooms_not_ready'), JSON.stringify(made.errors));
  const seqOf = async (filter: object) => (await db.collection('staff_evidence').findOne({ ...filter, outcome: 'allowed' }))!.seq as number;
  const faultSeq = await seqOf({ action: 'housekeeping.room.fault', record: r21.id });
  const bookedSeq = await Promise.all(made.ok.map(b => seqOf({ action: 'accommodation.booking.create', record: b.booking.id })));
  const before = bookedSeq.filter(s => s < faultSeq).length, after = bookedSeq.filter(s => s > faultSeq).length;
  assert.ok(made.ok.length >= 1 && before + after <= 2 && after <= Math.max(0, 1 - before), JSON.stringify({ faultSeq, bookedSeq, errors: made.errors }));
  const twoNight = await db.collection(hospitalityCollections.nights).findOne({ roomTypeId: two.id, date: today });
  assert.equal(twoNight!.booked, made.ok.length, 'counter matches bookings');
});
await check('room faults linked to one asset on MongoDB (M06-04 / M08-03): concurrent faults on two rooms open one work order and both tasks link it; completion waits for sign-off', async () => {
  const facility = await acc.createFacility('officerA', { code: 'GH-WO', name: 'Work order block', location: 'Synthetic lane' });
  const type = await acc.createRoomType('officerA', { facility: facility.id, code: 'WO-2', name: 'Twin linked', units: 2, maxGuests: 1, charge: 'free' });
  const w1 = await services.housekeeping.registerRoom('officerA', { roomType: type.id, label: 'W1' });
  const w2 = await services.housekeeping.registerRoom('officerA', { roomType: type.id, label: 'W2' });
  const heater = (await services.assets.register('custodianA', { requestKey: key('ast'), name: 'Shared heater', category: 'furniture', location: 'Block W', condition: 'good', serialNumber: 'SYN-WO-1' })).asset;
  const faults = settle(await Promise.allSettled([w1, w2].map(r => services.housekeeping.reportFault('housekeeperA', { room: r.id, note: 'No hot water in bathroom', asset: heater.id }))));
  assert.equal(faults.ok.length, 2, JSON.stringify(faults.errors));
  const orders = await db.collection(hospitalityCollections.workOrders).find({ assetId: heater.id }).toArray();
  assert.equal(orders.length, 1, 'one open order per asset');
  assert.deepEqual(faults.ok.map(t => t.workOrder!.id), [orders[0].id, orders[0].id]);
  assert.deepEqual(faults.ok.map(t => t.workOrder!.opened).sort(), [false, true]);
  const t = faults.ok[0];
  await services.housekeeping.assign('housekeeperA', { task: t.id });
  await services.housekeeping.start('housekeeperA', { task: t.id });
  await refused(services.housekeeping.complete('housekeeperA', { task: t.id }), 'work_order_open');
});
await check('kitchen: concurrent batches drawing on one lot never overdraw it; serving draws batches inside the coupon transaction', async () => {
  const rice = await services.kitchen.createIngredient('kitchenA', { code: 'RICE-M', name: 'Rice', unit: 'g' });
  const lot = await services.kitchen.receiveLot('kitchenA', { ingredient: rice.id, lotCode: 'RM-1', supplier: 'Synthetic Stores', quantity: 1000, expiresOn: day(5) });
  const offering = await pr.createOffering('officerA', { code: 'PONGAL-M', name: 'Pongal', kind: 'prasada', unit: 'cup', charge: 'free', perReservationLimit: 5 });
  const slot = await pr.createSlot('officerA', { offering: offering.id, date: today, start: '00:00', end: '23:59', capacity: 10 });
  const plan = await services.kitchen.createPlan('kitchenA', { slot: slot.id, shift: 'midday', plannedQty: 40, menu: [{ ingredient: rice.id, perUnit: 100 }] });
  // 8 batches of 2 units (200 g each) race for 1000 g: exactly 5 succeed.
  const runs = settle(await Promise.allSettled(Array.from({ length: 8 }, () => services.kitchen.produce('kitchenA', { plan: plan.id, quantity: 2 }))));
  assert.equal(runs.ok.length, 5, JSON.stringify(runs.errors));
  assert.ok(runs.errors.every(e => e === 'insufficient_stock'));
  const fresh = (await store.get('lots', lot.id))!;
  assert.deepEqual([fresh.remaining, fresh.status], [0, 'depleted']);
  const coupons = await Promise.all(Array.from({ length: 6 }, () => pr.issue('serverA', { requestKey: key('prs'), slot: slot.id, quantity: 2 }).catch(() => null)));
  const issued = coupons.filter(Boolean).map(c => c!.coupon);
  const served = settle(await Promise.allSettled(issued.map(c => pr.fulfil('serverA', { coupon: c.id, requestKey: key('srv'), quantity: 2 }))));
  const batches = await db.collection(hospitalityCollections.batches).find({ planId: plan.id }).toArray();
  assert.equal(batches.reduce((s, b) => s + b.servedQty, 0), served.ok.length * 2, 'served from batches = coupons served');
  assert.ok(batches.every(b => b.servedQty <= b.producedQty));
});
let onlineBooking = '';
await check('online payments on MongoDB: concurrent identical callbacks apply once; concurrent expiry sweeps release once; journal entries unique per source', async () => {
  const type = await acc.createRoomType('officerA', { facility: (await db.collection(hospitalityCollections.facilities).findOne({ code: 'GH-M' }))!.id, code: 'ONL-M', name: 'Online double', units: 2, maxGuests: 2, charge: 'paid' });
  const rate = await services.accommodation.core.proposeRate('officerA', { module: 'accommodation', target: type.id, amount: '700', effectiveFrom: today, reason: 'Synthetic rate' });
  await services.accommodation.core.decideRate('adminA', { rate: rate.id, decision: 'approve', reason: 'Approved' });
  const b = (await acc.book('deskA', { requestKey: key('acm'), roomType: type.id, checkIn: day(3), checkOut: day(4), rooms: 1, guests: 1, guest: guest(900), payment: { mode: 'online' } })).booking;
  onlineBooking = b.id;
  const orderId = (b.payment as { orderId: string }).orderId;
  const raw = JSON.stringify({ eventId: 'evt-mongo-capture-1', orderId, amountMinor: 70000, currency: 'INR', status: 'captured', providerRef: 'synpay_mongo_1' });
  const sig = signHospitalityCallback(paymentSecret, raw);
  const results = await Promise.all(Array.from({ length: 6 }, () => services.payments!.callback(raw, sig)));
  assert.equal(results.filter(r => 'outcome' in r.body && r.body.outcome === 'applied' && !r.body.replayed).length, 1, JSON.stringify(results.map(r => r.body)));
  assert.equal((await store.get('bookings', b.id))!.status, 'confirmed');
  assert.equal(await db.collection(hospitalityCollections.journal).countDocuments({ sourceKey: 'payment|' + b.id }), 1);
  // Held coupon expires under concurrent sweeps: places return once.
  const k = (await db.collection(hospitalityCollections.offerings).findOne({ code: 'LADDU-M' }))!;
  const slot = (await db.collection(hospitalityCollections.slots).findOne({ offeringId: k.id }))!;
  const held = (await pr.issue('serverA', { requestKey: key('prs'), slot: slot.id, quantity: 3, payment: { mode: 'online' } })).coupon;
  const before = (await store.get('slots', slot.id))!.allocated;
  offset += 16 * 60_000;
  const sweeps = await Promise.all(Array.from({ length: 4 }, () => services.sweep()));
  offset -= 16 * 60_000;
  assert.equal(sweeps.reduce((s, x) => s + (x.expired?.expired ?? 0), 0), 1);
  assert.equal((await store.get('slots', slot.id))!.allocated, before - 3);
  assert.equal((await store.get('coupons', held.id))!.status, 'expired');
});
await check('online cancellation refunds once under concurrent cancels; accounts stay balanced; deposits never exceed holdings under concurrency', async () => {
  const all = settle(await Promise.allSettled(Array.from({ length: 5 }, () => acc.cancel('deskA', { booking: onlineBooking, reason: 'Synthetic cancellation' }))));
  assert.equal(all.ok.filter(r => !r.replayed).length, 1);
  const b = (await store.get('bookings', onlineBooking))!;
  const order = (await store.get('payments', (b.payment as { orderId: string }).orderId))!;
  assert.deepEqual([order.status, refunds.payouts.size], ['refunded', 1]);
  const journal = await db.collection(hospitalityCollections.journal).find({ institution: A.institution }).project({ _id: 0 }).toArray();
  const tb = trialBalance(journal as never);
  assert.equal(tb.balanced, true);
  const cash = tb.rows.find(r => r.account === 'HSP-1100')!.balanceMinor;
  const deposits = settle(await Promise.allSettled(Array.from({ length: 4 }, (_, i) => services.accounts.recordDeposit('accountantA', { reference: 'DEP-MONGO-' + i, amount: String(cash / 100 / 2), depositedOn: today }))));
  assert.equal(deposits.ok.length, 2, JSON.stringify(deposits.errors));
  assert.ok(deposits.errors.every(e => e === 'deposit_exceeds_holding'));
  assert.equal(trialBalance((await db.collection(hospitalityCollections.journal).find({ institution: A.institution }).project({ _id: 0 }).toArray()) as never).rows.find(r => r.account === 'HSP-1100')!.balanceMinor, 0);
});
await check('guest ID on MongoDB: concurrent captures keep one sealed record; no clear number in any collection; retention purge erases it once', async () => {
  const b = (await db.collection(hospitalityCollections.bookings).findOne({ roomTypeId: hkType, status: 'checked_out' }))!;
  const fresh = (await acc.book('deskA', { requestKey: key('acm'), roomType: hkType, checkIn: day(1), checkOut: day(2), rooms: 1, guests: 1, guest: guest(950) })).booking;
  const runs = settle(await Promise.allSettled(Array.from({ length: 5 }, (_, i) => services.guestIds.capture('deskA', { booking: fresh.id, docType: 'synthetic-id-card', number: 'SYN7766554' + i, purposeAcknowledged: 'yes' }))));
  assert.equal(runs.ok.length, 1, JSON.stringify(runs.errors));
  assert.ok(runs.errors.every(e => e === 'guest_id_already_captured'));
  const raw = JSON.stringify(await db.collection(hospitalityCollections.guestIds).find({}).toArray()) + JSON.stringify(await db.collection('staff_evidence').find({}).toArray());
  assert.ok(!/SYN7766554\d/.test(raw), 'the number is sealed, never stored or evidenced in clear');
  assert.equal((await services.guestIds.reveal('supervisorA', { booking: fresh.id, reason: 'Synthetic verification on MongoDB' })).value.startsWith('SYN7766554'), true);
  offset += 40 * 86_400_000;
  const purges = await Promise.all([services.guestIds.purgeDue(), services.guestIds.purgeDue(), services.guestIds.purgeDue()]);
  offset -= 40 * 86_400_000;
  assert.equal(purges.reduce((s, p) => s + p.purged, 0), 1);
  assert.equal((await db.collection(hospitalityCollections.guestIds).findOne({ bookingId: fresh.id }))!.status, 'purged');
  assert.ok(b);
});
await check('slips on MongoDB: concurrent originals with different keys print one; concurrent reprint decisions decide once; the reprint is used once', async () => {
  const b = (await acc.book('deskA', { requestKey: key('acm'), roomType: hkType, checkIn: day(6), checkOut: day(7), rooms: 1, guests: 1, guest: guest(960) })).booking;
  const prints = settle(await Promise.allSettled(Array.from({ length: 5 }, () => services.slips.printOriginal('deskA', { kind: 'booking', target: b.id, counter: 'syn-counter-01', printer: 'syn-printer-01', requestKey: key('slip') }))));
  assert.equal(prints.ok.length, 1, JSON.stringify(prints.errors));
  assert.ok(prints.errors.every(e => e === 'original_already_printed'));
  const req = await services.slips.requestReprint('deskA', { kind: 'booking', target: b.id, reason: 'Synthetic lost slip' });
  const decisions = settle(await Promise.allSettled(Array.from({ length: 4 }, () => services.slips.decideReprint('supervisorA', { reprint: req.reprint.id, outcome: 'approved', reason: 'Checked identity' }))));
  assert.equal(decisions.ok.length, 1);
  const dups = settle(await Promise.allSettled(Array.from({ length: 4 }, () => services.slips.printReprint('deskA', { reprint: req.reprint.id, counter: 'syn-counter-01', printer: 'syn-printer-01', requestKey: key('rps') }))));
  assert.equal(dups.ok.length, 1, JSON.stringify(dups.errors));
  assert.equal(dups.ok[0].job.copy, 2);
});
await check('pilot rules on MongoDB: concurrent proposals keep one open version; review and recorded decision by different people', async () => {
  const props = settle(await Promise.allSettled(Array.from({ length: 4 }, () => services.rules.propose('operator', { rule: 'HX-5', jurisdiction: 'syn-dist-1', text: 'Synthetic proposal text for HX-5 on MongoDB (fixture).', reason: 'Synthetic' }))));
  assert.equal(props.ok.length, 1, JSON.stringify(props.errors));
  const v = props.ok[0];
  await refused(services.rules.review('operator', { version: v.id, recommendation: 'approve', note: 'Own review' }), 'permission_denied');
  await services.rules.review('ruleReviewer', { version: v.id, recommendation: 'approve', note: 'Synthetic review' });
  await refused(services.rules.decide('ruleReviewer', { version: v.id, outcome: 'approved', orderReference: 'SYN-M-1', orderDate: today, authority: 'Synthetic', note: 'Reviewer deciding' }), 'self_review_refused');
  const d = await services.rules.decide('ruleDecider', { version: v.id, outcome: 'approved', orderReference: 'SYN-M-1', orderDate: today, authority: 'Synthetic department (fixture)', note: 'Recorded' });
  assert.equal(d.status, 'approved');
});
await check('two-temple isolation, synthetic markers and the evidence chain', async () => {
  const booking = (await db.collection(hospitalityCollections.bookings).findOne({ status: 'confirmed' }))!;
  await refused(acc.checkIn('deskB', { booking: booking.id }), 'permission_denied');
  const coupon = (await db.collection(hospitalityCollections.coupons).findOne({ status: 'reserved' }))!;
  await refused(pr.fulfil('serverB', { coupon: coupon.id, requestKey: key('srv') }), 'permission_denied');
  await refused(pr.fulfil('serverB', { coupon: coupon.number, requestKey: key('srv') }), 'permission_denied');
  const foreign = await db.collection('staff_evidence').find({ outcome: 'denied', institution: B.institution, 'detail.crossTenant': true }).toArray();
  assert.ok(foreign.length >= 2 && foreign.every(e => !e.record));
  for (const name of Object.values(hospitalityCollections)) for (const doc of await db.collection(name).find({}).toArray()) {
    // Inventory counters and provider events carry no actor; they belong to synthetic room types and orders.
    if (name === hospitalityCollections.nights || name === hospitalityCollections.paymentEvents) continue;
    assert.ok(looksSynthetic(doc), name + ' record is marked synthetic');
  }
  const events = (await db.collection('staff_evidence').find({}, { projection: { _id: 0, outbox: 0 } }).sort({ seq: 1 }).toArray()) as unknown as EvidenceEvent[];
  assert.equal(verifyChain(events).ok, true);
  assert.equal(JSON.stringify(events).includes('Synthetic Mongo Guest'), false);
  assert.ok(freeSlot && paidSlot);
});

const chUrl = process.env.CLICKHOUSE_URL;
if (chUrl) await check('local ClickHouse mart: outbox delivery reconciles with MongoDB, per temple, allowed and refused, no guest details', async () => {
  if (!['127.0.0.1', 'localhost'].includes(new URL(chUrl).hostname)) throw new Error('local ClickHouse only');
  const user = process.env.CLICKHOUSE_USER ?? 'default', password = process.env.CLICKHOUSE_PASSWORD ?? '';
  const chDb = 'myprayer_hospitality_mart_' + Date.now();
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
    assert.equal(await db.collection('staff_evidence').countDocuments({ 'outbox.status': 'pending' }), 0);
    const events = await evidence.all();
    const final = await readMart(endpoint, user, password, true);
    const recon = reconcileMart(events, final);
    assert.deepEqual([recon.missing, recon.duplicates, recon.altered, final.length], [[], 0, [], events.length]);
    for (const t of [A.institution, B.institution]) assert.equal(martTotals(events, final as MartRow[], t).matches, true, t);
    const rowsOf = (text: string) => text.split('\n').filter(Boolean).map(l => JSON.parse(l));
    const groups = rowsOf(await sql("SELECT institution, action, outcome, count() AS n FROM myprayer_audit_events FINAL WHERE action LIKE 'accommodation.%' OR action LIKE 'prasada.%' OR action LIKE 'hospitality.%' GROUP BY institution, action, outcome ORDER BY institution, action, outcome FORMAT JSONEachRow", chDb));
    const mongoGroups = (await db.collection('staff_evidence').aggregate([{ $match: { action: { $regex: '^(accommodation|prasada|hospitality)\\.' } } },
      { $group: { _id: { i: '$institution', a: '$action', o: '$outcome' }, n: { $sum: 1 } } }]).toArray()).map(r => `${r._id.i ?? 'none'}|${r._id.a}|${r._id.o}|${r.n}`).sort();
    // Events without a temple (a forged or malformed provider callback names none) are grouped as 'none' on both sides.
    assert.deepEqual(groups.map(r => `${r.institution ?? 'none'}|${r.action}|${r.outcome}|${r.n}`).sort(), mongoGroups);
    assert.ok(groups.some(r => r.outcome === 'denied') && groups.some(r => r.outcome === 'allowed'));
    const dump = await sql('SELECT * FROM myprayer_audit_events FINAL FORMAT JSONEachRow', chDb);
    assert.equal(dump.includes('Synthetic Mongo Guest'), false, 'no guest names in the mart');
    assert.equal(/90000\d{5}/.test(dump), false, 'no guest phone numbers in the mart');
    assert.equal(/SYN7766554\d/.test(dump), false, 'no guest ID numbers in the mart');
    const foreign = rowsOf(await sql(`SELECT record FROM myprayer_audit_events FINAL WHERE institution = '${B.institution}' AND outcome = 'denied' AND (action LIKE 'accommodation.%' OR action LIKE 'prasada.%') FORMAT JSONEachRow`, chDb));
    assert.ok(foreign.length >= 2 && foreign.every(r => r.record === null), 'cross-temple refusals carry no foreign record');
    console.log(JSON.stringify({ clickhouse: (await sql('SELECT version()')).trim(), martEvents: final.length, hospitalityGroups: groups.length,
      denied: groups.filter(r => r.outcome === 'denied').reduce((s, r) => s + Number(r.n), 0), allowed: groups.filter(r => r.outcome === 'allowed').reduce((s, r) => s + Number(r.n), 0) }));
  } finally { await sql('DROP DATABASE IF EXISTS ' + chDb).catch(() => undefined); }
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

// Local MongoDB replica-set validation for pilgrim amenities (module 14). Development only: synthetic data in a throwaway database that is dropped
// at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-amenities-check.ts
// With CLICKHOUSE_URL (localhost only), CLICKHOUSE_USER and CLICKHOUSE_PASSWORD set, the evidence outbox is also forwarded through the production
// sink into a scratch ClickHouse database and the amenity events are reconciled with MongoDB (per temple, action and outcome).
// Covers what the in-memory store cannot show: real concurrent transactions on request keys and temple-unique codes, the point's version fence
// (racks and occupancy under concurrent deposits), one return per deposit, committed wrong-code counts, one open handover per counter and one
// acceptance, the tonsure slot and service-day fences, one parked pass per plate and class capacity, one current route revision, the unclaimed sweep
// running twice at once, the workforce read from staff_accounts, isolation, the Ministry view and the evidence chain.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { clickhouseSink, martDdl, readMart } from '../src/clickhouse.ts';
import { forwardOutbox, reconcileMart, verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { addDays } from '../src/hospitality-core.ts';
import { hospitalityCollections, mongoHospitality, mongoWorkforce } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
import { localRefundProvider } from '../src/refund-provider.ts';
import { localSmsProvider } from '../src/sanitation-simulators.ts';
import { fixtureTemples } from './registry.ts';
import { assignmentFor, temples } from './roster.ts';

if (process.env.MYPRAYER_ENVIRONMENT === 'production' || process.env.NODE_ENV === 'production') throw new Error('development only');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI required (a local replica set)');
const results: { name: string; ok: boolean; ms: number; error?: string }[] = [];
const check = async (name: string, fn: () => Promise<void>) => {
  const started = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - started }); } catch (error) { results.push({ name, ok: false, ms: Date.now() - started, error: String((error as Error).stack ?? error).slice(0, 1200) }); }
};
const client = new MongoClient(uri, { maxPoolSize: 50 });
await client.connect();
const hello = await client.db('admin').command({ hello: 1 });
assert.ok(hello.setName, 'MONGODB_URI must point at a replica set');
const dbName = 'myprayer_amenities_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const at = (role: string, place: typeof A | typeof B, station?: string): Assignment => { const a = assignmentFor(role, place); return station ? { ...a, id: a.id + '@' + station, station } : a; };
const people: Record<string, { personId: string; assignment: Assignment }> = {
  officerA: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', A) },
  approverA: { personId: 'syn-appointed-administrator', assignment: assignmentFor('appointed-administrator', A) },
  supervisorA: { personId: 'syn-amenity-supervisor', assignment: assignmentFor('module-supervisor', A) },
  attendantA: { personId: 'syn-attendant', assignment: at('cashier', A, 'syn-amenity-01') },
  attendant2A: { personId: 'syn-attendant-2', assignment: at('cashier', A, 'syn-amenity-01') },
  attendant3A: { personId: 'syn-attendant-3', assignment: at('cashier', A, 'syn-amenity-01') },
  parkingA: { personId: 'syn-parking-attendant', assignment: at('cashier', A, 'syn-parking-01') },
  accountantA: { personId: 'syn-accountant', assignment: assignmentFor('accountant', A) },
  financeA: { personId: 'syn-finance-approver', assignment: assignmentFor('finance-approver', A) },
  finance2A: { personId: 'syn-finance-approver-2', assignment: assignmentFor('finance-approver', A) },
  barberA: { personId: 'syn-barber', assignment: assignmentFor('ritual-worker', A) },
  barber2A: { personId: 'syn-barber-2', assignment: assignmentFor('ritual-worker', A) },
  officerB: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', B) },
  supervisorB: { personId: 'syn-amenity-supervisor', assignment: assignmentFor('module-supervisor', B) },
  attendantB: { personId: 'syn-attendant', assignment: at('cashier', B, 'syn-amenity-01') },
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator') },
  approver1: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
  dist1: { personId: 'syn-jurisdiction-reviewer', assignment: ministry('jurisdiction-reviewer', 'syn-dist-1') },
  dist2: { personId: 'syn-jurisdiction-reviewer-2', assignment: ministry('jurisdiction-reviewer', 'syn-dist-2') },
};
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
const byPerson = new Map<string, Assignment[]>();
for (const p of Object.values(people)) byPerson.set(p.personId, [...(byPerson.get(p.personId) ?? []), p.assignment]);
await db.collection('staff_accounts').insertMany([...byPerson].map(([personId, assignments]) => ({ id: personId, personId, enabled: true, synthetic: true, assignments })));
const evidence = await mongoEvidence(db);
const registryStore = await mongoRegistry(db, evidence);
await db.collection('temple_registry').insertMany(fixtureTemples(new Date().toISOString()).map(t => ({ ...t })));
let offset = 0;
const clock = () => new Date(Date.now() + offset);
const store = await mongoHospitality(db, evidence, clock);
const refundProvider = localRefundProvider();
const sms = localSmsProvider(clock);
const services = makeHospitalityServices(store, access as never, { refunds: refundProvider, ritualDelivery: sms, registry: registryStore, clock, evidenceLog: evidence, workforce: mongoWorkforce(db), grievanceKey: Buffer.alloc(32, 7) });
const am = services.amenities, ops = services.amenityOps;
const C = hospitalityCollections;
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const today = istDay(new Date()), tomorrow = addDays(today, 1);

for (const t of [A, B]) {
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module: 'amenities', state: 'active', reason: 'Synthetic module change' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}
const point = async (who: 'A' | 'B', fields: Record<string, unknown>) => {
  const p = (await am.registerPoint('officer' + who, { requestKey: key('amp'), name: 'Synthetic point', location: 'East gate', station: 'syn-amenity-01', opens: '00:00', closes: '23:59', reason: 'Synthetic registration', ...fields })).point;
  return (await am.setStatus('supervisor' + who, { point: p.id, status: 'open', reason: 'Synthetic opening' })).point;
};

await check('registration: one point per request key and per temple-unique code under concurrency', async () => {
  const body = { requestKey: key('amp'), code: 'RACE-1', kind: 'footwear', name: 'Race point', location: 'Gate', station: 'syn-amenity-01', capacity: 5, opens: '06:00', closes: '20:00', reason: 'Synthetic race' };
  const same = settle(await Promise.allSettled(Array.from({ length: 6 }, () => am.registerPoint('officerA', body))));
  assert.equal(new Set(same.ok.map(r => r.point.id)).size, 1, JSON.stringify(same.errors));
  const codes = settle(await Promise.allSettled(Array.from({ length: 5 }, () => am.registerPoint('officerA', { ...body, requestKey: key('amp'), code: 'RACE-2' }))));
  assert.equal(codes.ok.length, 1);
  assert.ok(codes.errors.every(e => e === 'point_code_taken'), JSON.stringify(codes.errors));
  // The same code at temple B is allowed (temple-unique).
  await am.registerPoint('officerB', { ...body, requestKey: key('amp'), code: 'RACE-2' });
});

const fw = await point('A', { code: 'FW-1', kind: 'footwear', capacity: 3 });
await am.takeCharge('attendantA', { point: fw.id });
await check('deposits: concurrent deposits never exceed capacity; racks are distinct; occupancy matches the records', async () => {
  const all = settle(await Promise.allSettled(Array.from({ length: 8 }, (_, i) => am.deposit('attendantA', { point: fw.id, requestKey: key('adp'), items: 1, description: 'Sandals ' + i }))));
  assert.equal(all.ok.length, 3, JSON.stringify(all.errors));
  assert.ok(all.errors.every(e => e === 'point_full'), JSON.stringify(all.errors));
  assert.deepEqual(all.ok.map(r => r.deposit.rack).sort(), [1, 2, 3]);
  assert.equal(new Set(all.ok.map(r => r.deposit.token)).size, 3);
  const p = await db.collection(C.amenityPoints).findOne({ id: fw.id });
  assert.equal(p!.occupancy, await db.collection(C.amenityDeposits).countDocuments({ pointId: fw.id, held: true }));
  assert.equal(p!.occupancy, 3);
});
await check('returns: five concurrent returns of one deposit return it once; the rack is reused', async () => {
  const [d] = await db.collection(C.amenityDeposits).find({ pointId: fw.id, held: true }).sort({ seq: 1 }).limit(1).toArray();
  const code = services.amenities.ctx.checkCode(d.id, 4);
  const all = settle(await Promise.allSettled(Array.from({ length: 5 }, () => am.reclaim('attendantA', { token: d.token, checkCode: code }))));
  assert.equal(all.ok.length, 1, JSON.stringify(all.errors));
  assert.ok(all.errors.every(e => e === 'deposit_not_held'), JSON.stringify(all.errors));
  const next = await am.deposit('attendantA', { point: fw.id, requestKey: key('adp'), items: 1, description: 'Shoes' });
  assert.equal(next.deposit.rack, d.rack);
});
await check('wrong check codes: concurrent wrong codes are all counted and lock the deposit; the right code is then refused', async () => {
  const [d] = await db.collection(C.amenityDeposits).find({ pointId: fw.id, held: true }).sort({ seq: -1 }).limit(1).toArray();
  const right = services.amenities.ctx.checkCode(d.id, 4), wrong = right === '0000' ? '1111' : '0000';
  const all = settle(await Promise.allSettled(Array.from({ length: 4 }, () => am.reclaim('attendantA', { token: d.token, checkCode: wrong }))));
  assert.equal(all.ok.length, 0);
  const rec = await db.collection(C.amenityDeposits).findOne({ id: d.id });
  assert.ok(rec!.checkFailures >= 3 && rec!.locked === true, JSON.stringify([rec!.checkFailures, rec!.locked, all.errors]));
  await refused(am.reclaim('attendantA', { token: d.token, checkCode: right }), 'deposit_locked');
});
await check('handover: one open handover per counter; two incoming attendants accept concurrently, one wins', async () => {
  const offers = settle(await Promise.allSettled([1, 2].map(() => am.handover('attendantA', { point: fw.id, count: 3, requestKey: key('aho') }))));
  assert.equal(offers.ok.length, 1, JSON.stringify(offers.errors));
  const ho = offers.ok[0].handover;
  await refused(am.deposit('attendantA', { point: fw.id, requestKey: key('adp'), items: 1, description: 'Blocked' }), 'handover_in_progress');
  const accepts = settle(await Promise.allSettled(['attendant2A', 'attendant3A'].map(who => am.acceptHandover(who, { handover: ho.id, count: 3 }))));
  assert.equal(accepts.ok.length, 1, JSON.stringify(accepts.errors));
  const p = await db.collection(C.amenityPoints).findOne({ id: fw.id });
  assert.equal(p!.custodian.personId, accepts.ok[0].handover.to!.personId);
  assert.equal(await db.collection(C.amenityHandovers).countDocuments({ pointId: fw.id, open: true }), 0);
});
await check('tonsure: the slot fence holds under concurrent bookings; one check-in per barber', async () => {
  const hall = await point('A', { code: 'TN-1', kind: 'tonsure', capacity: 4 });
  await am.setBarbers('supervisorA', { point: hall.id, day: tomorrow, barbers: 'syn-barber\nsyn-barber-2' });
  const all = settle(await Promise.allSettled(Array.from({ length: 6 }, (_, i) => ops.tonsure.book('attendantA', { point: hall.id, requestKey: key('atn'), day: tomorrow, start: '10:00', persons: 1, devoteeName: 'Devotee ' + i }))));
  assert.equal(all.ok.length, 1, JSON.stringify(all.errors));
  assert.ok(all.errors.every(e => e === 'slot_full'), JSON.stringify(all.errors));
  const slot = await db.collection(C.amenitySlots).findOne({ key: hall.id + '|' + tomorrow + '|10:00' });
  assert.equal(slot!.booked, 1);
  await am.setBarbers('supervisorA', { point: hall.id, day: today, barbers: 'syn-barber' });
  const walk = await Promise.all([1, 2].map(i => ops.tonsure.book('attendantA', { point: hall.id, requestKey: key('atn'), walkIn: 'true', persons: 1, devoteeName: 'Walk-in ' + i }).catch(() => null)));
  const booked = walk.filter(x => x !== null);
  if (booked.length >= 1) {
    const ins = settle(await Promise.allSettled(booked.map(w => ops.tonsure.checkIn('attendantA', { appointment: w!.appointment.id, barber: 'syn-barber' }))));
    assert.equal(ins.ok.length, 1, JSON.stringify(ins.errors));
  }
});
await check('parking: one parked pass per plate under concurrency; class capacity holds', async () => {
  const lot = await point('A', { code: 'PK-1', kind: 'parking', station: 'syn-parking-01', classes: 'car:3,bus:1' });
  const same = settle(await Promise.allSettled(Array.from({ length: 4 }, () => ops.parking.park('parkingA', { point: lot.id, vehicleClass: 'car', plate: 'KA01AB1234', requestKey: key('apk') }))));
  assert.equal(same.ok.length, 1, JSON.stringify(same.errors));
  assert.ok(same.errors.every(e => e === 'vehicle_already_parked' || e === 'parking_full'), JSON.stringify(same.errors));
  const many = settle(await Promise.allSettled(Array.from({ length: 5 }, (_, i) => ops.parking.park('parkingA', { point: lot.id, vehicleClass: 'car', plate: 'KA02CD10' + i + i, requestKey: key('apk') }))));
  assert.equal(many.ok.length, 2, JSON.stringify(many.errors));
  const p = await db.collection(C.amenityPoints).findOne({ id: lot.id });
  assert.equal(p!.classOccupancy.car, 3);
  assert.equal(await db.collection(C.amenityVehicles).countDocuments({ pointId: lot.id, parked: true }), 3);
});
await check('fee journal (pre-GCP batch 1): concurrent paid parking and same-key retries post exactly one balanced entry per pass', async () => {
  const lot = await point('A', { code: 'PK-J', kind: 'parking', station: 'syn-parking-01', classes: 'car:3' });
  await am.proposeFee('officerA', { point: lot.id, unit: 'car', amount: '30', reason: 'Synthetic parking fee' });
  await am.decideFee('approverA', { point: lot.id, decision: 'approve', note: 'Synthetic approval' });
  const same = { point: lot.id, vehicleClass: 'car', plate: 'KA07JJ0007', requestKey: key('apk'), payment: { mode: 'cash' } };
  const retries = settle(await Promise.allSettled(Array.from({ length: 4 }, () => ops.parking.park('parkingA', same))));
  const many = settle(await Promise.allSettled(Array.from({ length: 4 }, (_, i) => ops.parking.park('parkingA', { point: lot.id, vehicleClass: 'car', plate: 'KA08JJ00' + i + i, requestKey: key('apk'), payment: { mode: 'upi', reference: 'SYNUPI00' + i } }))));
  assert.ok(retries.ok.length >= 1, JSON.stringify(retries.errors));
  assert.equal(new Set(retries.ok.map(r => r.pass.id)).size, 1, 'one pass for the retried request');
  const passes = await db.collection(C.amenityVehicles).find({ pointId: lot.id }).toArray();
  assert.equal(passes.length, 1 + many.ok.length);
  const entries = await db.collection(C.amenityJournal).find({ 'refs.source': { $in: passes.map(p => p.id) } }).toArray();
  assert.equal(entries.length, passes.length, 'one entry per charged pass');
  assert.ok(entries.every(e => e.lines.reduce((s: number, l: { debitMinor: number; creditMinor: number }) => s + l.debitMinor - l.creditMinor, 0) === 0 && e.totalMinor === 3000));
  assert.equal(entries.filter(e => e.lines[0].account === '1105-DEMO').length, 1, 'the cash pass');
});
await check('vehicle services: the daily capacity holds under concurrent bookings', async () => {
  const desk = await point('A', { code: 'VS-1', kind: 'vehicle', station: 'syn-parking-01' });
  const sv = (await ops.services.proposeService('officerA', { point: desk.id, requestKey: key('avc'), code: 'VP-1', name: 'Vahana pooja', description: 'Blessing', vehicleClasses: 'car', durationMinutes: 20, dailyCapacity: 2, reason: 'Synthetic' })).service;
  await refused(ops.services.decideService('officerA', { service: sv.id, decision: 'approve', note: 'Self approval' }), 'permission_denied');
  await ops.services.decideService('approverA', { service: sv.id, decision: 'approve', note: 'Synthetic approval' });
  const all = settle(await Promise.allSettled(Array.from({ length: 5 }, (_, i) => ops.services.book('parkingA', { service: sv.id, requestKey: key('avb'), day: today, vehicleClass: 'car', plate: 'KA03EF20' + i + i, devoteeName: 'Devotee ' + i }))));
  assert.equal(all.ok.length, 2, JSON.stringify(all.errors));
  assert.ok(all.errors.every(e => e === 'service_full'), JSON.stringify(all.errors));
});
await check('cancellation refunds (pre-GCP batch 2, M14-02): concurrent provider payouts pay once; a lost answer retries safely; journal reconciles', async () => {
  const desk = await point('A', { code: 'VS-R', kind: 'vehicle', station: 'syn-parking-01' });
  const sv = (await ops.services.proposeService('officerA', { point: desk.id, requestKey: key('avc'), code: 'VP-R', name: 'Vahana pooja', description: 'Blessing', vehicleClasses: 'car', durationMinutes: 20, dailyCapacity: 5, amount: '101', reason: 'Synthetic' })).service;
  await ops.services.decideService('approverA', { service: sv.id, decision: 'approve', note: 'Synthetic approval' });
  const b = (await ops.services.book('parkingA', { service: sv.id, requestKey: key('avb'), day: today, vehicleClass: 'car', plate: 'KA09RR0909', devoteeName: 'Devotee R', payment: { mode: 'upi', reference: 'SYNUPI9001' } })).booking;
  await ops.services.cancel('parkingA', { booking: b.id, reason: 'Devotee could not come' });
  refundProvider.script('timeout_after_payout');
  const lost = await ops.refunds.pay('accountantA', { booking: b.id, via: 'provider' });
  assert.equal(lost.booking.refund!.status, 'unknown');
  const race = settle(await Promise.allSettled(Array.from({ length: 4 }, () => ops.refunds.pay('accountantA', { booking: b.id, via: 'provider' }))));
  assert.equal(race.ok.filter(r => r.booking.refund!.status === 'paid').length, 1, JSON.stringify(race.errors));
  assert.ok(race.errors.every(e => e === 'refund_in_progress' || e === 'refund_already_paid'), JSON.stringify(race.errors));
  assert.equal(refundProvider.payouts.get('amenity-refund|' + b.id)!.amountMinor, 10100);
  const entries = await db.collection(C.amenityJournal).find({ 'refs.source': b.id }).toArray();
  assert.deepEqual(entries.map(e => e.kind).sort(), ['refund_due', 'refund_paid', 'vehicle_service_fee']);
  const l = await ops.refunds.ledger(A.institution);
  assert.equal(l.reconciled, true);
});
await check('devotee SMS (pre-GCP batch 2, SH-03): one consent per number under concurrent bookings; concurrent unsubscribes withdraw once, erase the number and stop delivery', async () => {
  const desk = await point('A', { code: 'VS-N', kind: 'vehicle', station: 'syn-parking-01' });
  const sv = (await ops.services.proposeService('officerA', { point: desk.id, requestKey: key('avc'), code: 'VP-N', name: 'Vahana pooja', description: 'Blessing', vehicleClasses: 'car', durationMinutes: 20, dailyCapacity: 10, amount: '101', reason: 'Synthetic' })).service;
  await ops.services.decideService('approverA', { service: sv.id, decision: 'approve', note: 'Synthetic approval' });
  const phone = '9988776655';
  const made = settle(await Promise.allSettled(Array.from({ length: 4 }, (_, i) => ops.services.book('parkingA', { service: sv.id, requestKey: key('avb'), day: today, vehicleClass: 'car', plate: 'KA07NN07' + i + i,
    devoteeName: 'Devotee N', payment: { mode: 'cash' }, phone, noticeConsent: true }))));
  assert.equal(made.ok.length, 4, JSON.stringify(made.errors));
  const consents = await db.collection(C.noticeConsents).find({ institution: A.institution, phone }).toArray();
  assert.equal(consents.length, 1);
  assert.ok(made.ok.every(r => r.booking.notice?.consentKey === consents[0].key));
  assert.ok((await db.collection(C.noticeConsents).indexes()).some(i => i.unique && Object.keys(i.key).join() === 'key'));
  for (const r of made.ok) await ops.services.cancel('parkingA', { booking: r.booking.id, reason: 'Devotee could not come' });
  const queued = await db.collection(C.ritualNotifications).find({ consentKey: consents[0].key }).toArray();
  assert.deepEqual([queued.length, queued.every(q => q.status === 'pending' && q.recipient === phone)], [4, true]);
  const token = decodeURIComponent(String(queued[0].body).split('/unsubscribe#')[1]);
  const runs = await Promise.all(Array.from({ length: 4 }, () => services.notices.unsubscribe(token)));
  assert.equal(runs.filter(r => r.withdrawn && !('replayed' in r && r.replayed)).length, 1, JSON.stringify(runs));
  assert.ok(runs.every(r => r.withdrawn), JSON.stringify(runs));
  const after = (await db.collection(C.noticeConsents).findOne({ key: consents[0].key }))!;
  assert.deepEqual([after.status, 'phone' in after], ['withdrawn', false]);
  assert.equal(await db.collection(C.ritualNotifications).countDocuments({ recipient: phone }), 0, 'the number is erased from every notice');
  const before = sms.calls;
  await services.rituals.deliver();
  assert.equal(sms.calls, before, 'nothing is sent after the withdrawal');
  assert.equal(await db.collection(C.ritualNotifications).countDocuments({ consentKey: consents[0].key, status: 'failed', lastError: 'unsubscribed' }), 4);
});
await check('journal reversals (pre-GCP batch 2, SH-02): concurrent reversals of one fee post one contra entry; the journal stays balanced', async () => {
  const [fee] = await db.collection(C.amenityJournal).find({ institution: A.institution, kind: 'vehicle_service_fee' }).limit(1).toArray();
  assert.ok(fee, 'a fee entry from the vehicle-service checks');
  const runs = settle(await Promise.allSettled(['financeA', 'finance2A', 'financeA', 'finance2A'].map(who => services.accounts.reverseEntry(who, { journal: 'amenity', entry: fee.id, reason: 'Keyed twice (synthetic)' }))));
  assert.equal(runs.ok.filter(r => !r.replayed).length, 1, JSON.stringify(runs.errors));
  assert.ok(runs.errors.length === 0, JSON.stringify(runs.errors));
  assert.equal(await db.collection(C.amenityJournal).countDocuments({ institution: A.institution, sourceKey: 'reversal|' + fee.sourceKey }), 1);
  const all = await db.collection(C.amenityJournal).find({ institution: A.institution }).toArray();
  const dr = all.flatMap(e => e.lines).reduce((t, l) => t + l.debitMinor, 0), cr = all.flatMap(e => e.lines).reduce((t, l) => t + l.creditMinor, 0);
  assert.equal(dr, cr);
  await refused(services.accounts.reverseEntry('parkingA', { journal: 'amenity', entry: fee.id, reason: 'Not mine to reverse' }), 'self_review_refused');
});
await check('routes: one current published revision per code under concurrent publication', async () => {
  const r1 = (await ops.routes.draft('officerA', { requestKey: key('art'), code: 'PADA-1', kind: 'walking', name: 'Padayatra', from: 'River', to: 'Gate' })).route;
  const pubs = settle(await Promise.allSettled([1, 2, 3].map(() => ops.routes.publish('approverA', { route: r1.id }))));
  assert.equal(pubs.ok.length, 1, JSON.stringify(pubs.errors));
  const r2 = (await ops.routes.draft('officerA', { requestKey: key('art'), code: 'PADA-1', kind: 'walking', name: 'Padayatra (revised)', from: 'River', to: 'Gate' })).route;
  await ops.routes.publish('approverA', { route: r2.id });
  assert.equal(await db.collection(C.amenityRoutes).countDocuments({ institution: A.institution, code: 'PADA-1', current: true }), 1);
  assert.equal((await db.collection(C.amenityRoutes).findOne({ id: r1.id }))!.status, 'superseded');
});
await check('unclaimed sweep: two sweeps at once mark each deposit once and free its rack', async () => {
  const cl = await point('A', { code: 'CL-1', kind: 'baggage', capacity: 5 });
  await am.takeCharge('attendantA', { point: cl.id });
  for (let i = 0; i < 3; i++) await am.deposit('attendantA', { point: cl.id, requestKey: key('adp'), items: 1, description: 'Bag ' + i });
  const later = new Date(Date.now() + offset + 25 * 3_600_000);
  const [s1, s2] = await Promise.all([am.sweepDeposits(later), am.sweepDeposits(later)]);
  const marked = await db.collection(C.amenityDeposits).countDocuments({ pointId: cl.id, status: 'unclaimed' });
  assert.equal(marked, 3);
  assert.ok(s1.unclaimed + s2.unclaimed >= 3);
  assert.equal((await db.collection(C.amenityPoints).findOne({ id: cl.id }))!.occupancy, 0);
  const events = (await evidence.all()).filter(e => e.action === 'amenity.deposit.unclaimed' && e.detail?.pointCode === 'CL-1');
  assert.equal(events.length, 3);
});
await check('workforce from staff_accounts: attendants by station, supervisors and barbers of the temple only', async () => {
  const c = await ops.choices('supervisorA');
  assert.deepEqual([...new Set(c.attendants.filter(a => a.station === 'syn-amenity-01').map(a => a.personId))].sort(), ['syn-attendant', 'syn-attendant-2', 'syn-attendant-3']);
  assert.deepEqual(c.attendants.filter(a => a.station === 'syn-parking-01').map(a => a.personId), ['syn-parking-attendant']);
  assert.deepEqual(c.performers, ['syn-barber', 'syn-barber-2']);
});
await check('isolation and Ministry: temple B sees and changes nothing of A; Ministry counts only, by district', async () => {
  const fwB = await point('B', { code: 'FW-B', kind: 'footwear', capacity: 5 });
  await am.takeCharge('attendantB', { point: fwB.id });
  const [d] = await db.collection(C.amenityDeposits).find({ pointId: fw.id }).limit(1).toArray();
  await refused(am.reclaim('attendantB', { token: d.token, checkCode: services.amenities.ctx.checkCode(d.id, 4) }), 'deposit_not_found');
  await refused(am.deposit('attendantB', { point: fw.id, requestKey: key('adp'), items: 1, description: 'Not mine' }), 'permission_denied');
  await refused(ops.point('officerB', fw.id), 'permission_denied');
  assert.deepEqual((await ops.overview('officerB')).points.map(p => p.id).sort(), (await db.collection(C.amenityPoints).find({ institution: B.institution, status: { $ne: 'retired' } }).toArray()).map(p => p.id).sort());
  const v1 = await ops.ministryView('dist1');
  assert.ok(v1.rows.some(r => r.temple.id === A.institution && r.held + r.unclaimed > 0 && r.points > 0));
  assert.ok(!(await ops.ministryView('dist2')).rows.some(r => r.temple.id === A.institution));
  await refused(ops.ministryTemple('dist2', A.institution), 'permission_denied');
  const t = JSON.stringify([v1, await ops.ministryTemple('dist1', A.institution)]);
  assert.ok(!t.includes(d.token) && !t.includes('KA01AB1234') && !t.includes('syn-attendant'));
});
await check('evidence chain verifies; every amenity write has its allowed event, linked by record', async () => {
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const count = (action: string) => events.filter(e => e.action === action && e.outcome === 'allowed' && !e.detail?.replayed).length;
  assert.equal(count('amenity.point.register'), await db.collection(C.amenityPoints).countDocuments({}));
  assert.equal(count('amenity.deposit.create'), await db.collection(C.amenityDeposits).countDocuments({}));
  assert.equal(count('amenity.parking.enter'), await db.collection(C.amenityVehicles).countDocuments({}));
  assert.equal(count('amenity.tonsure.book'), await db.collection(C.amenityAppointments).countDocuments({}));
  assert.ok(events.filter(e => e.action.startsWith('amenity.') && e.outcome === 'denied').length >= 10);
  // No check code, token key or registration number key in evidence.
  assert.ok(!JSON.stringify(events).toLowerCase().includes('checkcode'));
});

const chUrl = process.env.CLICKHOUSE_URL;
if (chUrl) await check('local ClickHouse mart: amenity events reconcile with MongoDB per temple, action and outcome', async () => {
  if (!['127.0.0.1', 'localhost'].includes(new URL(chUrl).hostname)) throw new Error('local ClickHouse only');
  const user = process.env.CLICKHOUSE_USER ?? 'default', password = process.env.CLICKHOUSE_PASSWORD ?? '';
  const chDb = 'myprayer_amenities_mart_' + Date.now();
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
    const groups = rowsOf(await sql("SELECT institution, action, outcome, count() AS n FROM myprayer_audit_events FINAL WHERE action LIKE 'amenity.%' GROUP BY institution, action, outcome FORMAT JSONEachRow", chDb));
    const mongoGroups = (await db.collection('staff_evidence').aggregate([{ $match: { action: { $regex: '^amenity\\.' } } },
      { $group: { _id: { i: '$institution', a: '$action', o: '$outcome' }, n: { $sum: 1 } } }]).toArray()).map(r => `${r._id.i ?? 'none'}|${r._id.a}|${r._id.o}|${r.n}`).sort();
    assert.deepEqual(groups.map(r => `${r.institution ?? 'none'}|${r.action}|${r.outcome}|${r.n}`).sort(), mongoGroups);
    assert.ok(groups.some(r => r.outcome === 'denied') && groups.some(r => r.action === 'amenity.deposit.unclaimed'));
    console.log(JSON.stringify({ clickhouse: (await sql('SELECT version()')).trim(), martEvents: final.length, amenityGroups: groups.length,
      denied: groups.filter(r => r.outcome === 'denied').reduce((s, r) => s + Number(r.n), 0), allowed: groups.filter(r => r.outcome === 'allowed').reduce((s, r) => s + Number(r.n), 0) }));
  } finally { await sql('DROP DATABASE IF EXISTS ' + chDb).catch(() => undefined); }
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

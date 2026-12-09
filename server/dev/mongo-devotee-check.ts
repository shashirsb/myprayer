// Local MongoDB replica-set validation for the pre-GCP batch 6 devotee services (development only, synthetic data, throwaway database
// dropped at the end). With MYPRAYER_OBJECT_STORE_* set (dev/local-s3.sh) guest document pictures go to the local private S3-compatible store.
//   MONGODB_URI='mongodb://127.0.0.1:27117/?replicaSet=rs0' node dev/mongo-devotee-check.ts
// Covers what the in-memory store cannot show: collections and unique indexes of the new kinds; real concurrent transactions on public
// room bookings (inventory fence and request keys), simulated payment replays, one guest document per booking (losing uploads leave no
// object; ciphertext only; private bucket; deleted at retention), one deposit per booking and one deduction decision, one dispatch
// acknowledgement, the tonsure slot fence for public pre-bookings, distinct queue token numbers, temple isolation and the evidence chain.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { addDays } from '../src/hospitality-core.ts';
import { hospitalityCollections, mongoHospitality, mongoWorkforce } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { localAccountsSandbox } from '../src/hospitality-accounts.ts';
import { memoryObjectStore, s3ConfigFromEnv, s3ObjectStore } from '../src/object-store.ts';
import { localRefundProvider } from '../src/refund-provider.ts';
import { localSmsProvider } from '../src/sanitation-simulators.ts';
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
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - started }); } catch (error) { results.push({ name, ok: false, ms: Date.now() - started, error: String((error as Error).stack ?? error).slice(0, 1200) }); }
};
const client = new MongoClient(uri, { maxPoolSize: 50 });
await client.connect();
const hello = await client.db('admin').command({ hello: 1 });
assert.ok(hello.setName, 'MONGODB_URI must point at a replica set');
const dbName = 'myprayer_devotee_check_' + Date.now();
const db = client.db(dbName);
const s3Config = s3ConfigFromEnv(process.env, true);
const objects = s3Config ? s3ObjectStore(s3Config) : memoryObjectStore();
if (s3Config) await (objects as ReturnType<typeof s3ObjectStore>).ensureBucket();
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName, objectStore: objects.kind }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const at = (role: string, place: typeof A, station?: string): Assignment => { const a = assignmentFor(role, place); return station ? { ...a, id: a.id + '@' + station, station } : a; };
const people: Record<string, { personId: string; assignment: Assignment }> = {
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator') },
  approver: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
  officerA: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', A) },
  adminA: { personId: 'syn-appointed-administrator', assignment: assignmentFor('appointed-administrator', A) },
  deskA: { personId: 'syn-accommodation-worker', assignment: assignmentFor('accommodation-worker', A) },
  deskB: { personId: 'syn-accommodation-worker-b', assignment: assignmentFor('accommodation-worker', B) },
  supervisorA: { personId: 'syn-accommodation-supervisor', assignment: assignmentFor('accommodation-supervisor', A) },
  supervisor2A: { personId: 'syn-accommodation-supervisor-2', assignment: assignmentFor('accommodation-supervisor', A) },
  kitchenA: { personId: 'syn-kitchen-lead', assignment: assignmentFor('kitchen-lead', A) },
  serverA: { personId: 'syn-meal-worker', assignment: assignmentFor('meal-worker', A) },
  server2A: { personId: 'syn-meal-worker-2', assignment: assignmentFor('meal-worker', A) },
  cashierA: { personId: 'syn-cashier', assignment: at('cashier', A, 'syn-counter-01') },
  amenitySupA: { personId: 'syn-amenity-supervisor', assignment: assignmentFor('module-supervisor', A) },
  barberA: { personId: 'syn-barber', assignment: assignmentFor('ritual-worker', A) },
  barber2A: { personId: 'syn-barber-2', assignment: assignmentFor('ritual-worker', A) },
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
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, onlinePayments: true, paymentSecret: randomBytes(32).toString('hex'), refunds: localRefundProvider(),
  simulator: true, destination: localAccountsSandbox(), guestIdKey: randomBytes(32), syntheticIdPolicy: true, ritualDelivery: localSmsProvider(clock), grievanceKey: Buffer.alloc(32, 9),
  guestDocs: objects, workforce: mongoWorkforce(db) });
const C = hospitalityCollections;
const acc = services.accommodation, core = acc.core;
const today = istDay(new Date()), day = (k: number) => addDays(today, k);
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
let n = 0;
const key = (p: string) => `${p}-dvt-${Date.now()}-${++n}`;
const code = (await registryStore.temple(A.institution))!.registryCode;
for (const [t, module] of [[A, 'accommodation'], [A, 'prasada'], [A, 'amenities'], [B, 'accommodation']] as const) {
  const change = await core.proposeModule('operator', { temple: t.institution, module, state: 'active', reason: 'Synthetic activation' });
  await core.decideModule('approver', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}
const facility = await acc.createFacility('officerA', { code: 'GH-D', name: 'Devotee check house', location: 'Synthetic street' });
const freeType = await acc.createRoomType('officerA', { facility: facility.id, code: 'DRM-D', name: 'Dormitory', units: 2, maxGuests: 4, charge: 'free' });
const paidType = await acc.createRoomType('officerA', { facility: facility.id, code: 'DBL-D', name: 'Double', units: 3, maxGuests: 2, charge: 'paid' });
const rate = await core.proposeRate('officerA', { module: 'accommodation', target: paidType.id, amount: '500', effectiveFrom: today, reason: 'Synthetic rate' });
await core.decideRate('adminA', { rate: rate.id, decision: 'approve', reason: 'Approved' });
const phone = (i: number) => '98765' + String(10000 + i).slice(-5);

await check('collections and unique indexes of the batch 6 kinds exist', async () => {
  for (const [kind, fields] of [['guestDocuments', ['bookingId']], ['roomDeposits', ['bookingId']], ['publicStays', ['targetId']], ['publicAmenityBookings', ['targetId']], ['mealDispatches', ['institution', 'requestKey']]] as const) {
    const indexes = await db.collection(C[kind]).indexes();
    assert.ok(indexes.some(i => i.unique && JSON.stringify(Object.keys(i.key)) === JSON.stringify(fields)), kind + ' unique ' + fields.join(','));
  }
});
await check('public room booking: concurrent devotees never exceed the free rooms; one booking per request key', async () => {
  const all = settle(await Promise.allSettled(Array.from({ length: 8 }, (_, i) => services.publicStays.bookRoom(code, { roomType: freeType.id, checkIn: day(5), checkOut: day(6), rooms: 1, guests: 1,
    name: 'Synthetic Pilgrim ' + i, phone: phone(i), requestKey: key('web') }))));
  assert.equal(all.ok.length, 2, JSON.stringify(all.errors));
  const same = key('web');
  const replay = settle(await Promise.allSettled(Array.from({ length: 4 }, () => services.publicStays.bookRoom(code, { roomType: paidType.id, checkIn: day(5), checkOut: day(6), rooms: 1, guests: 1,
    name: 'Synthetic Replay', phone: phone(50), requestKey: same }))));
  assert.equal(new Set(replay.ok.map(r => r.id)).size, 1, JSON.stringify(replay.errors));
  assert.equal(await db.collection(C.publicStays).countDocuments({ targetId: replay.ok[0].id }), 1);
});
await check('public payment: concurrent simulated captures confirm a paid booking once', async () => {
  const b = await services.publicStays.bookRoom(code, { roomType: paidType.id, checkIn: day(7), checkOut: day(8), rooms: 1, guests: 1, name: 'Synthetic Payer', phone: phone(60), consent: true, requestKey: key('web') });
  const all = settle(await Promise.allSettled(Array.from({ length: 3 }, () => services.publicStays.pay(code, { booking: b.id, phone: phone(60) }))));
  assert.ok(all.ok.some(r => r.status === 'confirmed'), JSON.stringify(all.errors));
  assert.equal(await db.collection(C.payments).countDocuments({ targetId: b.id, status: 'captured' }), 1);
  assert.equal((await db.collection(C.bookings).findOne({ id: b.id }))!.status, 'confirmed');
});
let docBooking = '';
await check('guest document: concurrent uploads keep one sealed object; private bucket; temple isolation', async () => {
  const b = (await acc.book('deskA', { requestKey: key('acm'), roomType: freeType.id, checkIn: today, checkOut: day(1), rooms: 1, guests: 1, guest: { name: 'Synthetic Doc Guest', phone: phone(70) } })).booking;
  docBooking = b.id;
  const png = readFileSync(new URL('./samples/guest-docs/synthetic-id-card-a.png', import.meta.url));
  const q = { booking: b.id, docType: 'synthetic-id-card', sample: 'synthetic' };
  await refused(services.guestDocuments.attach('deskB', q, 'image/png', png), 'permission_denied');
  const all = settle(await Promise.allSettled(Array.from({ length: 4 }, () => services.guestDocuments.attach('deskA', q, 'image/png', png))));
  assert.ok(all.ok.length >= 1, JSON.stringify(all.errors));
  const docs = await db.collection(C.guestDocuments).find({ bookingId: b.id }).toArray();
  assert.equal(docs.length, 1);
  const object = await objects.get(docs[0].objectKey);
  assert.ok(object && object.body[0] !== 0xff && object.body[0] !== 0x89, 'ciphertext only');
  if (s3Config) assert.equal(await (objects as ReturnType<typeof s3ObjectStore>).anonymousStatus(docs[0].objectKey), 403, 'bucket is private');
  // No picture bytes in MongoDB.
  assert.ok(!JSON.stringify(docs[0]).includes(png.subarray(0, 32).toString('base64')));
  const view = await services.guestDocuments.requestView('supervisorA', { document: docs[0].id, reason: 'Police verification request' });
  const read = await services.guestDocuments.image('supervisorA', docs[0].id, view.grant);
  assert.equal(read.body.subarray(0, 3).toString('hex'), 'ffd8ff');
  await refused(services.guestDocuments.image('supervisorA', docs[0].id, view.grant), 'permission_denied');   // one read per stated reason
});
await check('deposits: one deposit per booking under concurrency; one deduction decision', async () => {
  const b = (await acc.book('deskA', { requestKey: key('acm'), roomType: paidType.id, checkIn: today, checkOut: day(1), rooms: 1, guests: 1, guest: { name: 'Synthetic Deposit Guest', phone: phone(80) }, payment: { mode: 'cash' } })).booking;
  const all = settle(await Promise.allSettled(Array.from({ length: 5 }, () => services.stayOperations.collectDeposit('deskA', { booking: b.id, mode: 'cash', requestKey: key('dep') }))));
  assert.equal(all.ok.length, 1, JSON.stringify(all.errors));
  assert.ok(all.errors.every(e => e === 'deposit_already_taken'), JSON.stringify(all.errors));
  await services.stayOperations.checkoutDeposit('deskA', { booking: b.id, linenReturned: 1, damage: 0 });
  const dep = (await db.collection(C.roomDeposits).findOne({ bookingId: b.id }))!;
  const decide = settle(await Promise.allSettled(['supervisorA', 'supervisor2A'].map(s => services.stayOperations.decideDeduction(s, { deposit: dep.id, decision: 'approve', note: 'Linen set missing' }))));
  assert.equal(decide.ok.length, 1, JSON.stringify(decide.errors));
  const after = (await db.collection(C.roomDeposits).findOne({ id: dep.id }))!;
  assert.deepEqual([after.status, after.retainedMinor, after.refundMinor], ['settled', 20000, 30000]);
});
await check('dispatch: one acknowledgement under concurrency; a difference is flagged', async () => {
  const offering = await services.prasada.createOffering('officerA', { code: 'ANNA-D', name: 'Anna dana', kind: 'meal', unit: 'plate', charge: 'free', perReservationLimit: 5 });
  const slot = await services.prasada.createSlot('officerA', { offering: offering.id, date: today, start: '06:00', end: '22:00', capacity: 50 });
  const sent = await services.stayOperations.dispatch('kitchenA', { slot: slot.id, point: 'North gate counter', portions: 30, requestKey: key('mds') });
  const all = settle(await Promise.allSettled(['serverA', 'server2A'].map(s => services.stayOperations.acknowledge(s, { dispatch: sent.dispatch.id, received: 28, note: 'Two plates short on arrival' }))));
  assert.equal(all.ok.length, 1, JSON.stringify(all.errors));
  assert.equal((await db.collection(C.mealDispatches).findOne({ id: sent.dispatch.id }))!.status, 'discrepancy');
});
await check('public tonsure pre-booking: the slot fence holds; numbers only on the call-out display', async () => {
  const p0 = (await services.amenities.registerPoint('officerA', { requestKey: key('amp'), code: 'TN-D', kind: 'tonsure', name: 'Synthetic tonsure hall', location: 'East gate', station: 'syn-amenity-01', capacity: 4, opens: '06:00', closes: '20:00', reason: 'Synthetic registration' })).point;
  const hall = (await services.amenities.setStatus('amenitySupA', { point: p0.id, status: 'open', reason: 'Synthetic opening' })).point;
  await services.amenities.setBarbers('amenitySupA', { point: hall.id, day: day(1), barbers: 'syn-barber\nsyn-barber-2' });
  const all = settle(await Promise.allSettled(Array.from({ length: 6 }, (_, i) => services.amenityPrebooking.bookTonsure(code, { point: hall.id, day: day(1), start: '10:00', persons: 1, devoteeName: 'Synthetic Devotee ' + i, phone: phone(100 + i), requestKey: key('web') }))));
  assert.equal(all.ok.length, 1, JSON.stringify(all.errors));
  assert.ok(all.errors.every(e => e === 'slot_full'), JSON.stringify(all.errors));
  assert.equal((await db.collection(C.amenitySlots).findOne({ key: hall.id + '|' + day(1) + '|10:00' }))!.booked, 1);
});
await check('queue tokens: concurrent issues get distinct numbers', async () => {
  const all = settle(await Promise.allSettled(Array.from({ length: 12 }, () => services.queueTokens.issue('cashierA', { area: 'tickets', lane: 'general', requestKey: key('tok') }))));
  assert.equal(all.ok.length, 12, JSON.stringify(all.errors));
  assert.equal(new Set(all.ok.map(r => r.token.number)).size, 12);
});
await check('retention: the sweep deletes the guest document object and erases the record once', async () => {
  const [doc] = await db.collection(C.guestDocuments).find({ bookingId: docBooking }).toArray();
  offset = 40 * 86_400_000;
  const [one, two] = await Promise.all([services.guestDocuments.purgeDue(), services.guestDocuments.purgeDue()]);
  offset = 0;
  assert.equal(one.purged + two.purged, 1);
  assert.equal(await objects.exists(doc.objectKey), false);
  assert.equal((await db.collection(C.guestDocuments).findOne({ id: doc.id }))!.status, 'purged');
});
await check('evidence chain verifies', async () => {
  const all = await evidence.all();
  assert.equal(verifyChain(all).ok, true);
  assert.ok(all.some(e => e.action === 'accommodation.public.book' && e.actorType === 'anonymous'));
  assert.ok(!JSON.stringify(all).includes('Synthetic Doc Guest'));
});
await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

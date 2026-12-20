// The Pilgrim Amenities world shared by the role contract (test/amenities-ui-contract.test.ts) and the local screen preview
// (dev/browser/amenities-preview.ts): a test temple with a record in every state an amenities screen can show, and a signed-in session for
// every role that opens those pages. Synthetic data only. Clock: Sunday 2027-01-10 10:00 IST at the start (test/amenities-world.ts).
import { demoGrantApprover, demoModuleAdmin } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { addDays } from '../src/hospitality-core.ts';
import { amenitiesWorld } from './amenities-world.ts';
import type { Point } from './amenities-world.ts';

export type Names = Map<string, string>;
const HOUR = 3_600_000;

export async function amenitiesContractWorld() {
  const x = await amenitiesWorld();
  const { p, ok, req, h, w } = x;
  const names: Names = new Map();
  const n = (id: string, label: string) => { names.set(id, '{' + label + '}'); return id; };
  const mark = (pt: Point, label: string) => { n(pt.id, 'point ' + label); return pt; };

  // ---- Counters of every kind (temple A), one at temple B. ----
  const fw = mark(await x.point({ code: 'FW1', kind: 'footwear', name: 'North gate footwear', location: 'North gate', capacity: 6 }), 'footwear');
  const bag = mark(await x.point({ code: 'CR1', kind: 'baggage', name: 'Cloak room', location: 'Near the main hall', capacity: 5 }), 'cloak room');
  const ph = mark(await x.point({ code: 'PH1', kind: 'phone', name: 'Mobile phone deposit', location: 'Inner gate', station: 'syn-amenity-02', capacity: 5 }), 'phones');
  const ghat = mark(await x.point({ code: 'BG1', kind: 'bathing', name: 'River ghat', location: 'Below the temple', capacity: 20 }), 'bathing');
  const rest = mark(await x.point({ code: 'RH1', kind: 'rest', name: 'Rest hall', location: 'West wing', capacity: 30 }), 'rest hall');
  const hall = mark(await x.point({ code: 'TN1', kind: 'tonsure', name: 'Tonsure hall', location: 'Behind the kitchen', capacity: 6, opens: '06:00', closes: '18:00' }), 'tonsure');
  const lot = mark(await x.point({ code: 'PK1', kind: 'parking', name: 'Main car park', location: 'Temple road', station: 'syn-parking-01', classes: 'car:5,bus:2', capacity: undefined }), 'parking');
  const desk = mark(await x.point({ code: 'VS1', kind: 'vehicle', name: 'Vehicle services desk', location: 'Car park office', station: 'syn-parking-01', capacity: undefined }), 'vehicle desk');
  const shut = mark(await x.point({ code: 'FW2', kind: 'footwear', name: 'South gate footwear', location: 'South gate', capacity: 4 }, 'a', false), 'closed');
  const other = mark(await x.point({ code: 'FW1', kind: 'footwear', name: 'Other temple footwear', capacity: 3 }, 'b'), 'other temple');

  // ---- Prices: one approved, one waiting for approval. ----
  await x.fee(fw, 'token', '2');
  await ok(req('/v1/amenities/fees', p.officer.a, { point: bag.id, unit: 'item', amount: '10', reason: 'Cloak room price' }), 200);
  await ok(req('/v1/amenities/fees', p.officer.a, { point: ghat.id, unit: 'person', amount: '5', reason: 'Bathing price' }), 200);

  // ---- Deposits: not collected, then a disposal proposed after the keeping period. ----
  await ok(x.charge(bag, p.attendant.a), 200);
  const u1 = await x.deposited(bag, p.attendant.a, { items: 1, description: 'Trunk with brass lock' });
  const u2 = await x.deposited(bag, p.attendant.a, { items: 1, description: 'Rice sack' });
  h.advance(25 * HOUR);
  await h.hospitality.sweep();
  await x.jump(0);
  await x.jump(31 * 24 * HOUR);
  await ok(req('/v1/amenities/deposits/disposal', p.supervisor.a, { deposit: u2.deposit.id, method: 'police', reason: 'Not collected for a month' }), 200);
  n(u1.deposit.id, 'deposit not collected'); n(u2.deposit.id, 'deposit disposal');
  // ---- Footwear: held, returned, locked, a lost-token claim. ----
  await ok(x.charge(fw, p.attendant.a), 200);
  const held = await x.deposited(fw, p.attendant.a, { payment: { mode: 'cash' } }); n(held.deposit.id, 'deposit held');
  const back = await x.deposited(fw, p.attendant.a, { payment: { mode: 'cash' } }); await ok(x.reclaim(back.deposit.token, back.checkCode), 200); n(back.deposit.id, 'deposit returned');
  const locked = await x.deposited(fw, p.attendant.a, { items: 1, description: 'One blue suitcase', payment: { mode: 'cash' } }); n(locked.deposit.id, 'deposit locked');
  const wrong = locked.checkCode === '0000' ? '1111' : '0000';
  for (let i = 0; i < 3; i++) await x.reclaim(locked.deposit.token, wrong);
  const lost = await x.deposited(fw, p.attendant.a, { items: 1, description: 'Brown sandals', payment: { mode: 'cash' } }); n(lost.deposit.id, 'deposit lost token');
  await ok(req('/v1/amenities/deposits/lost', p.attendant.a, { deposit: lost.deposit.id, description: 'Brown sandals, size 8', idNote: 'Synthetic photo identity seen' }), 200);
  // ---- Custody: a handover waiting at the phone counter, counts that differ at the cloak room. ----
  await ok(x.charge(ph, p.attendantB2), 200);
  await x.deposited(ph, p.attendantB2, { items: 1, description: 'Black phone', seal: 'SEAL-0001' });
  const pending = (await ok(req('/v1/amenities/handovers', p.attendantB2, { point: ph.id, count: 1, requestKey: w.next('aho') }))).handover; n(pending.id, 'handover waiting');
  const hb = (await ok(req('/v1/amenities/handovers', p.attendant.a, { point: bag.id, count: 1, requestKey: w.next('aho') }))).handover; n(hb.id, 'handover disputed');
  await ok(req('/v1/amenities/handovers/accept', p.attendant2.a, { handover: hb.id, count: 2 }), 200);

  // ---- Bathing and rest, tonsure, parking (the clock has moved on: today is read again). ----
  const today = new Date(h.clock().getTime() + 5.5 * HOUR).toISOString().slice(0, 10);
  await ok(req('/v1/amenities/visits', p.attendant.a, { point: ghat.id, persons: 2, requestKey: w.next('avs') }));
  await ok(req('/v1/amenities/visits', p.attendant.a, { point: rest.id, persons: 3, requestKey: w.next('avs') }));
  await ok(req('/v1/amenities/barbers', p.supervisor.a, { point: hall.id, day: today, barbers: 'demo-barber\ndemo-second-barber' }), 200);
  await ok(req('/v1/amenities/barbers', p.supervisor.a, { point: hall.id, day: addDays(today, 1), barbers: 'demo-barber\ndemo-second-barber' }), 200);
  const book = (fields: Record<string, unknown>) => req('/v1/amenities/tonsure', p.attendant.a, { point: hall.id, requestKey: w.next('atn'), persons: 1, devoteeName: 'Synthetic Devotee', ...fields });
  const w1 = (await ok(book({ walkIn: 'true' }))).appointment; n(w1.id, 'tonsure in chair');
  await ok(req('/v1/amenities/tonsure/check-in', p.attendant.a, { appointment: w1.id, barber: 'demo-barber' }), 200);
  const w2 = (await ok(book({ day: today, start: '12:00' }))).appointment; n(w2.id, 'tonsure waiting');
  const later = (await ok(book({ day: today, start: '16:00' }))).appointment; n(later.id, 'tonsure booked');
  const gone = (await ok(book({ day: addDays(today, 1), start: '11:00' }))).appointment; n(gone.id, 'tonsure cancelled');
  await ok(req('/v1/amenities/tonsure/cancel', p.attendant.a, { appointment: gone.id, reason: 'Family postponed the visit' }), 200);
  const car = (await ok(req('/v1/amenities/parking', p.parking.a, { point: lot.id, vehicleClass: 'car', plate: 'KA01AB1234', requestKey: w.next('apk') }))).pass; n(car.id, 'pass parked');
  const lostCar = (await ok(req('/v1/amenities/parking', p.parking.a, { point: lot.id, vehicleClass: 'car', plate: 'KA02CD5678', requestKey: w.next('apk') }))).pass; n(lostCar.id, 'pass lost');
  await ok(req('/v1/amenities/parking/lost', p.parking.a, { point: lot.id, plate: 'KA02CD5678', note: 'Owner showed the vehicle papers' }), 200);

  // ---- Vehicle services (one waiting for approval, one offered with bookings), routes. ----
  const proposed = (await ok(req('/v1/amenities/services', p.officer.a, { point: desk.id, requestKey: w.next('avc'), code: 'VP1', name: 'Vahana pooja', description: 'Blessing of a new vehicle',
    vehicleClasses: 'car,two-wheeler', durationMinutes: 20, dailyCapacity: 2, amount: '101', reason: 'Requested by devotees' }))).service; n(proposed.id, 'service waiting');
  const offered = (await ok(req('/v1/amenities/services', p.officer.a, { point: desk.id, requestKey: w.next('avc'), code: 'VP2', name: 'Bus blessing', description: 'Blessing of a pilgrim bus',
    vehicleClasses: 'bus', durationMinutes: 30, dailyCapacity: 3, reason: 'Requested by tour operators' }))).service; n(offered.id, 'service offered');
  await ok(req('/v1/amenities/services/decide', p.approver.a, { service: offered.id, decision: 'approve', note: 'Synthetic approval' }), 200);
  const b1 = (await ok(req('/v1/amenities/services/bookings', p.parking.a, { service: offered.id, requestKey: w.next('avb'), day: today, vehicleClass: 'bus', plate: 'KA05BU0001', devoteeName: 'Synthetic Devotee' }))).booking; n(b1.id, 'booking booked');
  const b2 = (await ok(req('/v1/amenities/services/bookings', p.parking.a, { service: offered.id, requestKey: w.next('avb'), day: today, vehicleClass: 'bus', plate: 'KA05BU0002', devoteeName: 'Synthetic Devotee' }))).booking; n(b2.id, 'booking done');
  await ok(req('/v1/amenities/services/bookings/complete', p.barber.a, { booking: b2.id }), 200);
  const draft = (fields: Record<string, unknown>) => req('/v1/amenities/routes', p.officer.a, { requestKey: w.next('art'), code: 'PADA1', kind: 'walking', name: 'Padayatra route from the river',
    from: 'River ghat', to: 'East gate', waypoints: 'River ghat\nRest shelter\nEast gate', facilities: 'water,toilets,first-aid', distanceKm: '3.5', stepFree: 'true', notes: 'Shade every 500 m', ...fields });
  const published = (await ok(draft({}))).route; n(published.id, 'route published');
  await ok(req('/v1/amenities/routes/publish', p.approver.a, { route: published.id }), 200);
  const drafted = (await ok(draft({ code: 'SHUTTLE1', kind: 'shuttle', name: 'Car park shuttle', from: 'Car park', to: 'Main gate', departures: '06:00\n09:00\n12:00' }))).route; n(drafted.id, 'route draft');
  await x.jump(0);

  // ---- The roles a live temple runs on (EO-final, one line of review, like the laptop temple). ----
  w.minute();
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  const seat = (login: string, role: string) => { const a = { ...assignmentFor(role, place, h.clock().getTime(), true, true), id: role + '@final' }; h.accounts.get(login)!.assignments.push(a); return a.id; };
  const admin = await h.signIn(demoModuleAdmin, seat(demoModuleAdmin, 'amenities-administrator'));
  const finalOfficer = await h.signIn(demoGrantApprover, seat(demoGrantApprover, 'executive-officer'));
  w.minute();

  const sessions: Record<string, string> = {
    administrator: admin, 'executive officer with final decisions': finalOfficer, officer: p.officer.a, approver: p.approver.a, self: p.self, attendant: p.attendant.a, attendantDesk2: p.attendantB2,
    attendant2: p.attendant2.a, parking: p.parking.a, supervisor: p.supervisor.a, barber: p.barber.a, barber2: p.barber2.a, auditor: p.auditor, cashier: p.cashier,
    otherOfficer: p.officer.b, ministry1: p.ministry1, ministry2: p.ministry2, state: p.state, operator: p.operator, regApprover: p.regApprover, ruleDecider: p.ruleDecider,
  };
  const records = { fw, bag, ph, ghat, rest, hall, lot, desk, shut, other, held, back, locked, lost, u1, u2, pending, hb, w1, w2, later, gone, car, lostCar, proposed, offered, b1, b2, published, drafted };
  return { x, h, w, names, sessions, records, temple: w.temple('a'), code: w.code('a'), today };
}

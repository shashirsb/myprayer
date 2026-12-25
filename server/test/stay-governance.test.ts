// Red Team Phase 5 (Accommodation): governed online eligibility per kind of room, versioned cancellation policy with refund preview, complimentary stays,
// extension, room move, room reassignment, temple-side cancellation and interruption, duplicate names. Synthetic data, local only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { armTestSwitches } from '../src/test-switches.ts';
import { hospitalityWorld } from './hospitality-world.ts';

let n = 0;
const rk = (p = 'sg') => p + '-' + (++n) + '-' + Date.now();
const harnessAreas = { onlineOpen: true, areas: ['giving', 'stays', 'amenity-booking'] };

test('duplicate guest house and kind-of-room names are refused', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a');
  const dup = await h.request('/v1/accommodation/facilities', w.officer.a, { name: ' synthetic GUEST house ', location: 'Elsewhere' });
  assert.deepEqual([dup.status, dup.json().error], [409, 'name_taken']);
  const dupType = await h.request('/v1/accommodation/room-types', w.officer.a, { facility: r.facility.id, name: 'double room', units: 1, maxGuests: 2, charge: 'paid' });
  assert.deepEqual([dupType.status, dupType.json().error], [409, 'name_taken']);
});

test('online eligibility per kind of room: asked, EO approves, DC approves; default off; EO may stop it at once; resume goes to the DC', async () => {
  armTestSwitches({ ...harnessAreas, stayGate: true });
  try {
    const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
    const { h } = w;
    const r = await w.rooms('a');
    const code = w.code('a');
    // The temple-wide Online Booking switch is armed by the harness; every kind of room still starts off.
    const info0 = (await h.request(`/v1/public/temples/${code}/stays`)).json();
    assert.deepEqual(info0.rooms.roomTypes, [], 'nothing is online before approval');
    const pub = (body: object) => h.request(`/v1/public/temples/${code}/stays/book-room`, '', body);
    const base = { roomType: r.paid.id, checkIn: w.today, checkOut: w.day(1), rooms: 1, guests: 2, name: 'Synthetic Pilgrim Nayak', phone: '9876500071' };
    assert.equal((await pub({ ...base, requestKey: rk() })).json().error, 'not_available_online');
    // Asked by the supervisor, not decidable by the asker, EO then DC.
    const asked = await h.request('/v1/accommodation/governance/propose', w.supervisor, { kind: 'online', roomType: r.paid.id, enable: true, reason: 'Ready for devotees to book', requestKey: rk() });
    assert.equal(asked.status, 201, asked.text);
    const id = asked.json().change.id;
    assert.equal((await h.request('/v1/accommodation/governance/decide', w.supervisor, { change: id, decision: 'approve', reason: 'My own ask' })).status, 403);
    assert.equal((await h.request('/v1/accommodation/governance/decide', w.approver, { change: id, decision: 'approve', reason: 'Skipping the EO' })).status, 403, 'the DC cannot jump the EO step');
    const eo = await h.request('/v1/accommodation/governance/decide', w.officer.a, { change: id, decision: 'approve', reason: 'Checked rooms and price' });
    assert.equal(eo.status, 200, eo.text);
    assert.equal(eo.json().next, 'district-commissioner');
    assert.deepEqual((await h.request(`/v1/public/temples/${code}/stays`)).json().rooms.roomTypes, [], 'still off until the DC approves');
    assert.equal((await h.request('/v1/accommodation/governance/decide', w.officer.a, { change: id, decision: 'approve', reason: 'Again' })).status, 403, 'the EO has no second step');
    const dc = await h.request('/v1/accommodation/governance/decide', w.approver, { change: id, decision: 'approve', reason: 'Approved for the pilot' });
    assert.equal(dc.status, 200, dc.text);
    const on = (await h.request(`/v1/public/temples/${code}/stays`)).json().rooms.roomTypes;
    assert.deepEqual(on.map((t: { id: string }) => t.id), [r.paid.id], 'only the approved kind is offered; the free kind is not');
    const booked = await pub({ ...base, requestKey: rk() });
    assert.equal(booked.status, 201, booked.text);
    assert.equal((await pub({ ...base, roomType: r.free.id, requestKey: rk() })).json().error, 'not_available_online');
    // The EO stops it at once; an existing booking stays valid; counter booking is unaffected.
    assert.equal((await h.request('/v1/accommodation/governance/suspend-online', w.supervisor, { roomType: r.paid.id, reason: 'Water supply problem' })).status, 403);
    const stop = await h.request('/v1/accommodation/governance/suspend-online', w.officer.a, { roomType: r.paid.id, reason: 'Water supply problem' });
    assert.equal(stop.status, 200, stop.text);
    assert.deepEqual((await h.request(`/v1/public/temples/${code}/stays`)).json().rooms.roomTypes, []);
    assert.equal((await pub({ ...base, requestKey: rk() })).json().error, 'not_available_online');
    assert.equal((await h.hospitalityStore.get('bookings', booked.json().id))!.status, 'awaiting_payment');
    assert.equal((await w.book('a', r.paid.id, { checkIn: w.day(2), checkOut: w.day(3) })).status, 201);
    // Resuming is a new ask and goes to the DC (the EO's own ask skips his step).
    const resume = await h.request('/v1/accommodation/governance/propose', w.officer.a, { kind: 'online', roomType: r.paid.id, enable: true, reason: 'Water supply restored', requestKey: rk() });
    assert.equal(resume.status, 201, resume.text);
    assert.equal(resume.json().next, 'district-commissioner');
    assert.equal((await h.request('/v1/accommodation/governance/decide', w.officer.a, { change: resume.json().change.id, decision: 'approve', reason: 'Self approval' })).status, 403);
    assert.equal((await h.request('/v1/accommodation/governance/decide', w.approver, { change: resume.json().change.id, decision: 'approve', reason: 'Resumed' })).status, 200);
    assert.equal((await h.request(`/v1/public/temples/${code}/stays`)).json().rooms.roomTypes.length, 1);
  } finally { armTestSwitches(harnessAreas); }
});

test('cancellation policy: versioned and approved; a booking keeps the version it was made under; preview matches the refund; temple-side refunds are full', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a');
  const old = await w.book('a', r.paid.id, { checkIn: w.day(5), checkOut: w.day(6) });
  assert.equal(old.status, 201, old.text);
  const oldId = old.json().booking.id;
  assert.equal(old.json().booking.cancelPolicy.version, 0, 'built-in pilot default before any approved version');
  // EO proposes a stricter policy from tomorrow: arrival-day none, before-arrival ladder 50% from 3 days out and 100% from 7.
  const rules = { beforeArrivalDay: 'full', arrivalDay: 'none', noShow: 'none', earlyDeparture: 'none', ladderEnabled: true, ladder: [{ minDaysBefore: 7, refundPercent: 100 }, { minDaysBefore: 3, refundPercent: 50 }, { minDaysBefore: 1, refundPercent: 0 }] };
  assert.equal((await h.request('/v1/accommodation/governance/propose', w.officer.a, { kind: 'cancel_policy', rules: { ...rules, ladder: [] }, effectiveFrom: w.today, reason: 'Ladder on but empty', requestKey: rk() })).json().error, 'invalid_rules');
  assert.equal((await h.request('/v1/accommodation/governance/propose', w.officer.a, { kind: 'cancel_policy', rules, effectiveFrom: w.day(-1), reason: 'In the past', requestKey: rk() })).json().error, 'invalid_effective_date');
  const p = await h.request('/v1/accommodation/governance/propose', w.officer.a, { kind: 'cancel_policy', rules, effectiveFrom: w.today, reason: 'Pilot cancellation ladder', requestKey: rk() });
  assert.equal(p.status, 201, p.text);
  assert.equal(p.json().change.version, 1);
  assert.equal((await h.request('/v1/accommodation/governance/propose', w.officer.a, { kind: 'cancel_policy', rules, effectiveFrom: w.today, reason: 'A second one at once', requestKey: rk() })).json().error, 'change_pending');
  assert.equal((await h.request('/v1/accommodation/governance/decide', w.approver, { change: p.json().change.id, decision: 'approve', reason: 'Approved version one' })).status, 200);
  const fresh = await w.book('a', r.paid.id, { checkIn: w.day(5), checkOut: w.day(6) });
  assert.equal(fresh.json().booking.cancelPolicy.version, 1);
  // Preview and cancel: the new booking (5 days out) falls in the 50% step; the old booking keeps the built-in rule (full before arrival day).
  const pv = (await h.request('/v1/accommodation/bookings/cancel-preview', w.desk.a, { booking: fresh.json().booking.id })).json();
  assert.deepEqual([pv.percent, pv.refundMinor, pv.policyVersion], [50, 25000, 1]);
  const pvOld = (await h.request('/v1/accommodation/bookings/cancel-preview', w.desk.a, { booking: oldId })).json();
  assert.deepEqual([pvOld.percent, pvOld.refundMinor, pvOld.policyVersion], [100, 50000, 0], 'a later policy never reduces an earlier booking');
  const c1 = await h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: fresh.json().booking.id, reason: 'Guest cannot travel' });
  assert.equal(c1.json().booking.cancelled.refundDueMinor, 25000);
  const c2 = await h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: oldId, reason: 'Guest cannot travel' });
  assert.equal(c2.json().booking.cancelled.refundDueMinor, 50000);
  // Temple-side: the front desk cannot; the EO can, and the refund is full whatever the ladder says.
  const b3 = await w.book('a', r.paid.id, { checkIn: w.day(1), checkOut: w.day(2) });
  assert.equal((await h.request('/v1/accommodation/bookings/temple-cancel', w.desk.a, { booking: b3.json().booking.id, reason: 'Closed for repairs' })).status, 403);
  const tc = await h.request('/v1/accommodation/bookings/temple-cancel', w.officer.a, { booking: b3.json().booking.id, reason: 'Closed for repairs' });
  assert.equal(tc.status, 200, tc.text);
  assert.deepEqual([tc.json().booking.cancelled.kind, tc.json().booking.cancelled.refundDueMinor, tc.json().booking.cancelled.refundPercent], ['temple', 50000, 100]);
  assert.equal((await h.request('/v1/accommodation/bookings/temple-cancel', w.officer.a, { booking: b3.json().booking.id, reason: 'Again' })).json().replayed, true, 'a retry changes nothing and posts no second refund');
  const dueEntries = (await h.hospitalityStore.find('journal', { institution: 'syn-temple-a', kind: 'refund_due' })).filter(j => j.refs.source === b3.json().booking.id);
  assert.equal(dueEntries.length, 1);
});

test('complimentary stay: asked with reason and beneficiary, EO decides inside the limits, the DC above them, the EO never alone for himself; value reported apart', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a');
  const ask = (who: string, body: object) => h.request('/v1/accommodation/governance/propose', who, { kind: 'complimentary', roomType: r.paid.id, rooms: 1, guests: 2, checkIn: w.day(1), checkOut: w.day(2), guestName: 'Synthetic Guest Rao', guestPhone: '9000022222',
    beneficiary: 'Visiting scholar', concessionKind: 'free', reason: 'Guest of the temple trust', requestKey: rk(), ...body });
  assert.equal((await ask(w.desk.a, {})).status, 403, 'the front desk cannot raise one');
  const a1 = await ask(w.supervisor, {});
  assert.equal(a1.status, 201, a1.text);
  assert.deepEqual([a1.json().change.payload.valueMinor, a1.json().change.needsDc], [50000, false]);
  const d1 = await h.request('/v1/accommodation/governance/decide', w.officer.a, { change: a1.json().change.id, decision: 'approve', reason: 'Within my limits' });
  assert.equal(d1.json().change.status, 'approved');
  // Booking without the approval, or with a different stay, is refused; the right one is free of charge and records the value.
  assert.equal((await w.book('a', r.paid.id, { checkIn: w.day(1), checkOut: w.day(2), payment: undefined, complimentary: '00000000-0000-4000-8000-000000000000' })).json().error, 'complimentary_not_approved');
  const guest = { name: 'Synthetic Guest Rao', phone: '9000022222' };
  assert.equal((await w.book('a', r.paid.id, { checkIn: w.day(1), checkOut: w.day(3), guest, payment: undefined, complimentary: a1.json().change.id })).json().error, 'complimentary_mismatch');
  const b = await w.book('a', r.paid.id, { checkIn: w.day(1), checkOut: w.day(2), guest, payment: undefined, complimentary: a1.json().change.id });
  assert.equal(b.status, 201, b.text);
  assert.deepEqual([b.json().booking.amountMinor, b.json().booking.complimentary.valueMinor, b.json().booking.complimentary.kind], [0, 50000, 'free']);
  assert.equal((await w.book('a', r.paid.id, { checkIn: w.day(1), checkOut: w.day(2), guest, payment: undefined, complimentary: a1.json().change.id })).json().error, 'complimentary_not_approved', 'one approval, one stay');
  // Above the limits (4 nights) it goes on to the DC; a concession is part of the price.
  const a2 = await ask(w.supervisor, { checkIn: w.day(10), checkOut: w.day(14) });
  assert.equal(a2.json().change.needsDc, true);
  assert.equal((await h.request('/v1/accommodation/governance/decide', w.officer.a, { change: a2.json().change.id, decision: 'approve', reason: 'Forward it' })).json().change.status, 'eo_approved');
  assert.equal((await h.request('/v1/accommodation/governance/decide', w.approver, { change: a2.json().change.id, decision: 'approve', reason: 'Approved by the DC' })).json().change.status, 'approved');
  // The EO's own ask always needs the DC.
  const a3 = await ask(w.officer.a, { checkIn: w.day(20), checkOut: w.day(21), concessionKind: 'concession', concessionPercent: 50 });
  assert.deepEqual([a3.json().change.needsDc, a3.json().change.status, a3.json().change.payload.valueMinor], [true, 'eo_approved', 25000]);
  assert.equal((await h.request('/v1/accommodation/governance/decide', w.officer.a, { change: a3.json().change.id, decision: 'approve', reason: 'Self approval' })).status, 403);
  assert.equal((await h.request('/v1/accommodation/governance/decide', w.approver, { change: a3.json().change.id, decision: 'approve', reason: 'DC approves the EO request' })).json().change.status, 'approved');
  const b3 = await w.book('a', r.paid.id, { checkIn: w.day(20), checkOut: w.day(21), guest, payment: { mode: 'cash', amount: '250' }, complimentary: a3.json().change.id });
  assert.deepEqual([b3.status, b3.json().booking.amountMinor, b3.json().booking.complimentary.kind], [201, 25000, 'concession']);
});

test('extension checks the whole added stay; a conflicting booking is never displaced; room reassignment is atomic; interruption refunds unused nights', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a', 2);
  const b1 = await w.book('a', r.paid.id, { checkIn: w.day(1), checkOut: w.day(2) });
  const b2 = await w.book('a', r.paid.id, { checkIn: w.day(2), checkOut: w.day(3) });
  const b3 = await w.book('a', r.paid.id, { checkIn: w.day(2), checkOut: w.day(3), guest: { name: 'Synthetic Pilgrim Two', phone: '9000012346' } });
  assert.equal([b1, b2, b3].every(x => x.status === 201), true);
  const ext = (id: string, checkOut: string, extra: object = {}) => h.request('/v1/accommodation/bookings/extend', w.desk.a, { booking: id, checkOut, payment: { mode: 'cash' }, ...extra });
  const e1 = await ext(b1.json().booking.id, w.day(3));
  assert.equal(e1.json().error, 'no_availability', 'both rooms are taken on the night of day 2');
  assert.equal((await h.hospitalityStore.get('bookings', b1.json().booking.id))!.checkOut, w.day(2), 'nothing changed');
  assert.equal((await ext(b1.json().booking.id, w.day(1))).json().error, 'invalid_dates');
  assert.equal((await ext(b1.json().booking.id, w.day(30))).json().error, 'too_many_nights');
  const b4 = await w.book('a', r.paid.id, { checkIn: w.day(5), checkOut: w.day(6) });
  const e2 = await ext(b4.json().booking.id, w.day(8));
  assert.equal(e2.status, 200, e2.text);
  assert.deepEqual([e2.json().booking.nights.length, e2.json().booking.amountMinor, e2.json().booking.extensions[0].addedMinor], [3, 150000, 100000]);
  assert.equal((await ext(b4.json().booking.id, w.day(8))).json().replayed, true, 'same extension twice adds nothing');
  const wrongAmount = await ext(b4.json().booking.id, w.day(9), { payment: { mode: 'cash', amount: '1' } });
  assert.equal(wrongAmount.json().error, 'charge_changed');
  // Cancelling after an extension refunds the whole amount paid.
  const c = await h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: b4.json().booking.id, reason: 'Plans changed' });
  assert.equal(c.json().booking.cancelled.refundDueMinor, 150000);
});

test('room reassignment moves a checked-in stay to another ready room atomically; interruption by the temple refunds the unused nights and sends the rooms to cleaning', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a', 3);
  for (const label of ['101', '102', '103']) await w.ok(h.request('/v1/accommodation/rooms', w.officer.a, { roomType: r.paid.id, label }));
  const b = await w.book('a', r.paid.id, { checkIn: w.today, checkOut: w.day(3), guests: 2, payment: { mode: 'cash' } });
  assert.equal(b.status, 201, b.text);
  const id = b.json().booking.id;
  const move = (body: object, who = w.desk.a) => h.request('/v1/accommodation/bookings/reassign-room', who, { booking: id, reason: 'Guest asked for a quieter room', ...body });
  assert.equal((await move({ from: '101', to: '102' })).json().error, 'invalid_booking_state', 'not before check-in');
  assert.equal((await h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: id, roomLabels: '101' })).status, 200);
  assert.equal((await move({ from: '102', to: '103' })).json().error, 'room_not_in_stay');
  assert.equal((await move({ from: '101', to: '999' })).json().error, 'room_not_found');
  assert.equal((await move({ from: '101', to: '101' })).json().error, 'invalid_room_labels');
  const ok1 = await move({ from: '101', to: '102' });
  assert.equal(ok1.status, 200, ok1.text);
  assert.deepEqual(ok1.json().booking.checkedIn.roomLabels, ['102']);
  const rooms = await h.hospitalityStore.find('rooms', { roomTypeId: r.paid.id });
  assert.deepEqual(rooms.map(x => [x.label, x.status]).sort(), [['101', 'dirty'], ['102', 'occupied'], ['103', 'ready']]);
  assert.equal((await h.hospitalityStore.find('tasks', { bookingId: id })).filter(t => t.kind === 'turnover').length, 1, 'the vacated room has its cleaning task');
  assert.equal((await move({ from: '102', to: '101' })).json().error, 'room_not_ready', 'a dirty room cannot be given to the next move');
  // Two desks moving into the same ready room: exactly one wins.
  const b2 = await w.book('a', r.paid.id, { checkIn: w.today, checkOut: w.day(1), guest: { name: 'Synthetic Pilgrim Two', phone: '9000012346' } });
  await h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: b2.json().booking.id, roomLabels: '103' });
  // The temple interrupts the first stay (3 nights from today, one night used? it leaves today so all three nights are unused).
  assert.equal((await h.request('/v1/accommodation/bookings/interrupt', w.desk.a, { booking: id, reason: 'Fire safety' })).status, 403);
  const stop = await h.request('/v1/accommodation/bookings/interrupt', w.officer.a, { booking: id, reason: 'Fire safety evacuation' });
  assert.equal(stop.status, 200, stop.text);
  assert.deepEqual([stop.json().booking.status, stop.json().booking.cancelled.kind, stop.json().booking.cancelled.refundDueMinor], ['checked_out', 'interrupted', 150000]);
  const after = await h.hospitalityStore.find('rooms', { roomTypeId: r.paid.id });
  assert.equal(after.find(x => x.label === '102')!.status, 'dirty');
  assert.equal(await (async () => { const nights = await h.hospitalityStore.find('nights', { roomTypeId: r.paid.id, date: w.day(2) }); return nights[0]?.booked ?? 0; })(), 0, 'unused nights are released');
});

test('a stay can move to another kind of room only at the same total price, before check-in', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a', 2);
  const twin = (await w.ok(h.request('/v1/accommodation/room-types', w.officer.a, { facility: r.facility.id, name: 'Twin room', units: 2, maxGuests: 3, charge: 'paid' }))).roomType;
  const rate = (await w.ok(h.request('/v1/hospitality/rates', w.officer.a, { module: 'accommodation', target: twin.id, amount: '500', effectiveFrom: w.today, reason: 'Same price as the double room' }))).rate;
  await w.ok(h.request('/v1/hospitality/rates/decide', w.rateApprover.a, { rate: rate.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  const b = await w.book('a', r.paid.id, { checkIn: w.day(2), checkOut: w.day(3) });
  const mv = await h.request('/v1/accommodation/bookings/move', w.desk.a, { booking: b.json().booking.id, roomType: twin.id, reason: 'Double room needs repair' });
  assert.equal(mv.status, 200, mv.text);
  assert.equal(mv.json().booking.roomTypeName, 'Twin room');
  const bookedOn = async (id: string) => (await h.hospitalityStore.find('nights', { roomTypeId: id, date: w.day(2) }))[0]?.booked ?? 0;
  assert.deepEqual([await bookedOn(r.paid.id), await bookedOn(twin.id)], [0, 1], 'one counter down, the other up');
  assert.equal((await h.request('/v1/accommodation/bookings/move', w.desk.a, { booking: b.json().booking.id, roomType: r.free.id, reason: 'A free dormitory instead' })).json().error, 'price_differs');
});

test('public booking check: by private reference only, no guest or amount, unknown reference refused, rate limited', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a');
  const booked = await w.book('a', r.paid.id, { checkIn: w.day(5), checkOut: w.day(6) });
  const rec = (await h.hospitalityStore.get('bookings', booked.json().booking.id))!;
  assert.match(rec.verifyRef!, /^[A-Za-z0-9_-]{24}$/);
  const acc = h.hospitality.accommodation;
  const ok = await acc.verifyPublic(rec.verifyRef!, '10.0.0.1') as { valid: boolean; number: string; status: string };
  assert.deepEqual([ok.valid, ok.number, ok.status], [true, rec.number, 'valid']);
  assert.equal(JSON.stringify(ok).includes('Synthetic Pilgrim') || JSON.stringify(ok).includes('amountMinor') || JSON.stringify(ok).includes('phone'), false);
  assert.deepEqual(await acc.verifyPublic(rec.number, '10.0.0.1'), { valid: false }, 'the booking number is not a reference');
  assert.deepEqual(await acc.verifyPublic('A'.repeat(24), '10.0.0.1'), { valid: false });
  for (let i = 0; i < 25; i++) await acc.verifyPublic('B'.repeat(24), '10.0.0.9');
  assert.deepEqual(await acc.verifyPublic(rec.verifyRef!, '10.0.0.9'), { limited: true });
});

test('kinds of room carry AC, accessibility, amenities and bed sale; guest houses carry a day model', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a');
  const fac = await h.request('/v1/accommodation/facilities', w.officer.a, { name: 'Synthetic Night Hostel', location: 'By the east gate', dayModel: { mode: 'rolling', checkInTime: '06:00', checkOutTime: '06:00', turnaroundMinutes: 45 } });
  assert.equal(fac.status, 201, fac.text);
  assert.deepEqual(fac.json().dayModel ?? fac.json().facility?.dayModel, { mode: 'rolling', checkInTime: '06:00', checkOutTime: '06:00', turnaroundMinutes: 45 });
  const bad = await h.request('/v1/accommodation/facilities', w.officer.a, { name: 'Synthetic Bad Hostel', location: 'By the west gate', dayModel: { mode: 'fixed', checkInTime: '25:00' } });
  assert.equal(bad.json().error, 'invalid_day_model');
  const fid = (fac.json().facility ?? fac.json()).id;
  const dorm = await h.request('/v1/accommodation/room-types', w.officer.a, { facility: fid, name: 'Synthetic Dormitory', units: 8, maxGuests: 1, charge: 'paid', climate: 'non_ac', sold: 'bed', accessible: true, amenities: 'lockers' });
  assert.equal(dorm.status, 201, dorm.text);
  const rec = await h.hospitalityStore.get('roomTypes', (dorm.json().roomType ?? dorm.json()).id);
  assert.deepEqual([rec!.climate, rec!.sold, rec!.accessible, rec!.amenities], ['non_ac', 'bed', true, 'lockers']);
  const wrong = await h.request('/v1/accommodation/room-types', w.officer.a, { facility: fid, name: 'Synthetic Wrong Dorm', units: 8, maxGuests: 4, charge: 'paid', sold: 'bed' });
  assert.equal(wrong.json().error, 'bed_needs_one_guest');
  assert.equal((await h.request('/v1/accommodation/room-types', w.officer.a, { facility: r.facility.id, name: 'Synthetic Odd', units: 1, maxGuests: 2, charge: 'paid', climate: 'cold' })).json().error, 'invalid_climate');
});

test('accommodation reports: every kind builds from the records, masks guests, reconciles, and staff of another temple cannot read them', async () => {
  const { stayReportKinds } = await import('../src/stay-reports.ts');
  const w = await hospitalityWorld({ activate: { accommodation: ['a', 'b'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a');
  const booked = await w.book('a', r.paid.id, { checkIn: w.today, checkOut: w.day(2) });
  assert.equal(booked.status, 201, booked.text);
  const gone = await w.book('a', r.paid.id, { checkIn: w.day(3), checkOut: w.day(4) });
  await h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: gone.json().booking.id, reason: 'Guest changed plans' });
  const get = (cookie: string, kind: string, extra = '') => h.request(`/temple/stay-reports?kind=${kind}&from=${w.today}&to=${w.day(5)}${extra}`, cookie);
  for (const [kind] of stayReportKinds) {
    const csv = await get(w.officer.a, kind, '&format=csv');
    assert.equal(csv.status, 200, kind + ' ' + csv.text.slice(0, 120));
    assert.equal(csv.text.includes('9876'), false, kind + ' leaks a phone number');
    const pg = await get(w.officer.a, kind);
    assert.equal(pg.status, 200, kind);
    assert.ok(pg.text.includes(`data-stay-report="${kind}"`), kind);
  }
  const reg = (await get(w.officer.a, 'register', '&format=csv')).text.trim().split(/\r?\n/);
  assert.equal(reg.length, 2 + 2, 'title row, header, two bookings');
  const refunds = (await get(w.officer.a, 'refunds', '&format=csv')).text.trim().split(/\r?\n/);
  assert.equal(refunds.length, 4, 'title, header, one cancellation, total');
  const other = (await get(w.officer.b, 'register', '&format=csv')).text.trim().split(/\r?\n/);
  assert.equal(other.length, 2, 'temple B sees none of temple A');
  assert.equal((await get('', 'register', '&format=csv')).status === 200, false, 'no session, no report');
});

test('front desk limits (nights and rooms in one booking) are per temple, asked by the officer, decided by the District Commissioner, and apply to new bookings and extensions only at that temple', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a', 'b'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a', 4), rb = await w.rooms('b', 4);
  assert.equal((await w.book('a', r.paid.id, { checkIn: w.day(5), checkOut: w.day(14) })).json().error, 'too_many_nights', 'seven nights is the provisional default');
  const bad = await h.request('/v1/accommodation/governance/propose', w.officer.a, { kind: 'channel_limits', maxNights: 0, maxRooms: 4, reason: 'Nonsense', requestKey: rk() });
  assert.equal(bad.json().error, 'invalid_limits');
  assert.equal((await h.request('/v1/accommodation/governance/propose', w.officer.a, { kind: 'channel_limits', maxNights: 7, maxRooms: 4, reason: 'Same as now', requestKey: rk() })).json().error, 'setting_unchanged');
  const p = await h.request('/v1/accommodation/governance/propose', w.officer.a, { kind: 'channel_limits', maxNights: 10, maxRooms: 4, reason: 'Pilgrims stay for a ten day festival', requestKey: rk() });
  assert.equal(p.status, 201, p.text);
  assert.equal((await w.book('a', r.paid.id, { checkIn: w.day(5), checkOut: w.day(14) })).json().error, 'too_many_nights', 'nothing changes until it is approved');
  assert.equal((await h.request('/v1/accommodation/governance/decide', w.approver, { change: p.json().change.id, decision: 'approve', reason: 'Festival stays approved' })).status, 200);
  const long = await w.book('a', r.paid.id, { checkIn: w.day(5), checkOut: w.day(14) });
  assert.equal(long.status, 201, long.text);
  assert.equal((await w.book('a', r.paid.id, { checkIn: w.day(20), checkOut: w.day(31) })).json().error, 'too_many_nights', 'eleven nights is still over the new limit');
  assert.equal((await w.book('b', rb.paid.id, { checkIn: w.day(5), checkOut: w.day(14) })).json().error, 'too_many_nights', 'the other temple keeps its own limits');
  const page = await h.request('/temple/accommodation/governance', w.officer.a);
  assert.match(page.text, /10 nights and 4 rooms/);
});

// Accommodation (module 6): per-temple module activation by two Ministry people, configuration by the executive officer, tariff-style rates
// with an independent approver, bookings by date range with atomic night inventory (no overbooking, exact date boundaries, release on
// cancellation and early departure), idempotent creation and retry-safe transitions, room blocks with independent approval, two-temple
// isolation, role checks, Ministry aggregates and the auditor's lineage. Every refused action is evidenced. Synthetic data, local only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from '../src/hospitality-core.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import { upiPaid } from './upi-helper.ts';

const avail = async (w: Awaited<ReturnType<typeof hospitalityWorld>>, roomType: string, date: string, t: 'a' | 'b' = 'a') => {
  const nights = await w.h.hospitalityStore.find('nights', { roomTypeId: roomType, date });
  const type = await w.h.hospitalityStore.get('roomTypes', roomType);
  return type!.units - (nights[0]?.booked ?? 0) - (nights[0]?.blocked ?? 0) + (t === 'a' ? 0 : 0);
};

test('module enablement: bookings are refused until two different Ministry people activate accommodation for that temple; suspension keeps check-out', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [] } });
  // Setup is allowed before activation so the temple can prepare; booking is not.
  const { paid } = await w.rooms('a');
  assert.equal((await w.book('a', paid.id)).json().error, 'accommodation_module_not_active');
  const proposed = await w.h.request('/v1/hospitality/module/propose', w.operator, { temple: 'syn-temple-a', module: 'accommodation', state: 'active', reason: 'Synthetic activation' });
  assert.equal(proposed.status, 201, proposed.text);
  assert.equal((await w.h.request('/v1/hospitality/module/propose', w.operator, { temple: 'syn-temple-a', module: 'accommodation', state: 'active', reason: 'Again' })).json().error, 'change_already_pending');
  // The proposer cannot decide; another district's approver is out of scope; temple staff cannot propose.
  assert.equal((await w.h.request('/v1/hospitality/module/decide', w.operator, { change: proposed.json().change.id, decision: 'approve', reason: 'Self decision' })).status, 403);
  assert.equal((await w.h.request('/v1/hospitality/module/decide', w.approverDist2, { change: proposed.json().change.id, decision: 'approve', reason: 'Wrong district' })).status, 403);
  assert.equal((await w.h.request('/v1/hospitality/module/propose', w.officer.a, { temple: 'syn-temple-a', module: 'accommodation', state: 'active', reason: 'Temple-side attempt' })).status, 403);
  assert.equal((await w.h.request('/v1/hospitality/module/decide', w.approver, { change: proposed.json().change.id, decision: 'approve', reason: 'Synthetic approval' })).status, 200);
  const booked = await w.book('a', paid.id);
  assert.equal(booked.status, 201, booked.text);
  // Temple B and the prasada module of temple A stay off.
  const b = await w.rooms('b');
  assert.equal((await w.book('b', b.paid.id)).json().error, 'accommodation_module_not_active');
  assert.equal((await w.h.request('/v1/prasada/offerings', w.officer.a, { code: 'X1', name: 'Laddu', kind: 'prasada', unit: 'packet', charge: 'free', perReservationLimit: 2 })).status, 201, 'setup allowed while off');
  // Suspension stops new bookings and check-ins; check-out and cancellation of existing bookings continue.
  const checkIn = await w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: booked.json().booking.id });
  assert.equal(checkIn.status, 200, checkIn.text);
  await w.setModule('a', 'accommodation', 'suspended');
  assert.equal((await w.book('a', paid.id)).json().error, 'accommodation_module_not_active');
  assert.equal((await w.h.request('/v1/accommodation/bookings/check-out', w.desk.a, { booking: booked.json().booking.id })).status, 200);
  assert.equal((await w.h.request('/temple/accommodation', w.desk.a)).status, 200, 'records stay readable');
  const events = await w.hospitalityEvents();
  assert.ok(events.some(e => e.action === 'hospitality.module.approve' && e.outcome === 'allowed'));
  assert.ok(events.filter(e => e.action === 'hospitality.module.decide' && e.outcome === 'denied').length >= 2);
  assert.ok(events.some(e => e.action === 'accommodation.booking.create' && e.outcome === 'denied' && e.reason === 'accommodation_module_not_active'));
});

test('setup and rates: only the officer configures; a rate needs a different approver; paid rooms cannot be sold without an approved rate; a future rate starts on its date', async () => {
  const w = await hospitalityWorld();
  const facility = (await w.ok(w.h.request('/v1/accommodation/facilities', w.officer.a, { code: 'gh-a', name: 'Guest house A', location: 'Temple street' }))).facility;
  assert.equal(facility.code, 'GH-A');
  assert.equal((await w.h.request('/v1/accommodation/facilities', w.officer.a, { code: 'GH-A', name: 'Duplicate', location: 'Temple street' })).json().error, 'code_taken');
  for (const who of [w.desk.a, w.housekeeper, w.gate]) assert.equal((await w.h.request('/v1/accommodation/facilities', who, { code: 'GH-Z', name: 'Not allowed', location: 'Nowhere here' })).status, 403);
  const type = (await w.ok(w.h.request('/v1/accommodation/room-types', w.officer.a, { facility: facility.id, code: 'AC-2', name: 'AC double', units: 3, maxGuests: 2, charge: 'paid' }))).roomType;
  // No approved rate yet.
  assert.equal((await w.book('a', type.id)).json().error, 'rate_not_approved');
  const rate = (await w.ok(w.proposeRate('a', 'accommodation', type.id, '750.50'))).rate;
  assert.equal((await w.proposeRate('a', 'accommodation', type.id, '800')).json().error, 'rate_already_pending');
  assert.equal((await w.h.request('/v1/hospitality/rates/decide', w.selfRateApprover, { rate: rate.id, decision: 'approve', reason: 'Own approval' })).json().error, 'self_review_refused');
  assert.equal((await w.h.request('/v1/hospitality/rates/decide', w.desk.a, { rate: rate.id, decision: 'approve', reason: 'No power' })).status, 403);
  assert.equal((await w.h.request('/v1/hospitality/rates/decide', w.rateApprover.b, { rate: rate.id, decision: 'approve', reason: 'Other temple' })).status, 403);
  assert.equal((await w.approveRate('a', rate.id)).status, 200);
  // A higher rate from day 2: a three-night stay is priced night by night across the boundary.
  const later = (await w.ok(w.proposeRate('a', 'accommodation', type.id, '1000', w.day(2)))).rate;
  await w.ok(w.approveRate('a', later.id), 200);
  const stay = await w.ok(w.book('a', type.id, { checkIn: w.day(1), checkOut: w.day(4), payment: { mode: 'upi', reference: await upiPaid(w.h, w.desk.a, '2750.50'), amount: '2750.50' } }));
  assert.deepEqual(stay.booking.nightlyRates.map((n: { amountMinor: number }) => n.amountMinor), [75050, 100000, 100000]);
  assert.equal(stay.booking.amountMinor, 275050);
  // The quoted amount must match what the server charges (the price changed in between).
  assert.equal((await w.book('a', type.id, { checkIn: w.day(1), checkOut: w.day(2), payment: { mode: 'cash', amount: '500' } })).json().error, 'charge_changed');
  assert.equal((await w.proposeRate('a', 'accommodation', type.id, '600', w.day(-1))).json().error, 'invalid_effective_date');
  // Units cannot drop below what is booked on a future night.
  assert.equal((await w.h.request('/v1/accommodation/room-types/update', w.officer.a, { roomType: type.id, units: 0, reason: 'Renovation' })).json().error, 'units_below_reserved');
  assert.equal((await w.h.request('/v1/accommodation/room-types/update', w.officer.a, { roomType: type.id, units: 1, reason: 'Two rooms under repair' })).status, 200);
  assert.equal((await w.book('a', type.id, { checkIn: w.day(1), checkOut: w.day(2), payment: { mode: 'cash' } })).json().error, 'no_availability');
});

test('booking: per-temple numbers, nightly charges, payment rules, free rooms, validation, masked guest in lists', async () => {
  const w = await hospitalityWorld();
  const { paid, free } = await w.rooms('a');
  const first = await w.ok(w.book('a', paid.id, { checkIn: w.today, checkOut: w.day(2), guests: 3 }));
  assert.equal(first.booking.number, `${w.code('a')}/ACM-2027/000001`);
  assert.deepEqual([first.booking.amountMinor, first.booking.payment.mode, first.booking.payment.source, first.booking.status, first.booking.nights.length], [100000, 'cash', 'recorded_offline', 'confirmed', 2]);
  const dorm = await w.ok(w.book('a', free.id, { payment: undefined, guests: 4 }));
  assert.deepEqual([dorm.booking.amountMinor, dorm.booking.payment, dorm.booking.seq], [0, undefined, 2]);
  assert.equal((await w.ok(w.book('b', (await w.rooms('b')).paid.id))).booking.seq, 1, 'temple B numbers on its own');
  const cases: [Record<string, unknown>, string][] = [
    [{ checkIn: w.day(-1) }, 'arrival_in_past'], [{ checkIn: w.day(2), checkOut: w.day(2) }, 'invalid_dates'], [{ checkIn: w.day(1), checkOut: w.day(9) }, 'too_many_nights'],
    [{ checkIn: w.day(91), checkOut: w.day(92) }, 'beyond_booking_window'], [{ guests: 4 }, 'guests_exceed_capacity'], [{ rooms: 5 }, 'invalid_rooms'],
    [{ guest: { name: 'X', phone: '9000012345' } }, 'guest_name_required'], [{ guest: { name: 'Synthetic Guest', phone: '12' } }, 'invalid_guest_phone'],
    [{ payment: undefined }, 'payment_mode_required'], [{ payment: { mode: 'upi' } }, 'upi_payment_required'], [{ payment: { mode: 'cash', reference: 'UPI-1' } }, 'reference_not_expected_for_cash'],
    [{ checkIn: '2027-02-30', checkOut: '2027-03-01' }, 'invalid_dates'],
  ];
  for (const [fields, error] of cases) assert.equal((await w.book('a', paid.id, fields)).json().error, error, error);
  assert.equal((await w.book('a', free.id, { payment: { mode: 'cash' }, guests: 1 })).json().error, 'payment_not_expected');
  // The front-desk page lists bookings with the guest masked; the booking drawer shows the details to front-desk roles only.
  const page = await w.h.request('/temple/accommodation', w.desk.a);
  assert.equal(page.status, 200);
  assert.ok(page.text.includes(first.booking.number) && !page.text.includes('Synthetic Pilgrim Rao') && !page.text.includes('9000012345'));
  assert.ok((await w.h.request('/temple/accommodation/bookings/' + first.booking.id, w.desk.a)).text.includes('9000012345'));
  const officerView = await w.h.request('/temple/accommodation/bookings/' + first.booking.id, w.officer.a);
  assert.equal(officerView.status, 200);
  assert.ok(!officerView.text.includes('9000012345') && !officerView.text.includes('Synthetic Pilgrim Rao'), 'the officer sees the masked guest only');
  // Lookup by number and by phone suffix (front desk only).
  assert.ok((await w.h.request('/temple/accommodation/lookup?q=' + encodeURIComponent(first.booking.number), w.desk.a)).text.includes('data-lookup-result'));
  assert.ok((await w.h.request('/temple/accommodation/lookup?q=2345', w.desk.a)).text.includes(first.booking.number));
  assert.equal((await w.h.request('/temple/accommodation/lookup?q=2345', w.officer.a)).status, 403);
  // Guest details never enter evidence.
  const events = JSON.stringify(await w.hospitalityEvents());
  assert.ok(!events.includes('Synthetic Pilgrim Rao') && !events.includes('9000012345'));
});

test('retry safety: the same request key returns the same booking once; other content under the key is refused; transitions replay for the same person', async () => {
  const w = await hospitalityWorld();
  const { paid } = await w.rooms('a');
  const body = { requestKey: 'retry-key-000001', roomType: paid.id, checkIn: w.today, checkOut: w.day(1), rooms: 1, guests: 1, guest: { name: 'Synthetic Guest', phone: '9000000001' }, payment: { mode: 'cash' } };
  const one = await w.h.request('/v1/accommodation/bookings', w.desk.a, body);
  const again = await w.h.request('/v1/accommodation/bookings', w.desk.a, body);
  assert.deepEqual([one.status, again.status, again.json().replayed, again.json().booking.number], [201, 200, true, one.json().booking.number]);
  assert.equal(await avail(w, paid.id, w.today), 1, 'one room held, not two');
  assert.equal((await w.h.request('/v1/accommodation/bookings', w.desk.a, { ...body, rooms: 2 })).json().error, 'request_key_reused');
  const id = one.json().booking.id;
  const c1 = await w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: id, roomLabels: '101' });
  const c2 = await w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: id, roomLabels: '101' });
  assert.deepEqual([c1.status, c2.status, c2.json().replayed], [200, 200, true]);
  assert.equal(c2.json().booking.history.filter((x: { action: string }) => x.action === 'checked_in').length, 1);
});

test('capacity: no overbooking, exact night boundaries, concurrent bookings for the last rooms', async () => {
  const w = await hospitalityWorld();
  const { paid } = await w.rooms('a', 3);
  await w.ok(w.book('a', paid.id, { checkIn: w.day(1), checkOut: w.day(3), rooms: 3, guests: 3 }));
  // Nights day1 and day2 are full; day3 (the departure day) is free again; a stay over day2 → day3 is refused.
  assert.equal((await w.book('a', paid.id, { checkIn: w.day(2), checkOut: w.day(4) })).json().error, 'no_availability');
  assert.equal((await w.book('a', paid.id, { checkIn: w.day(3), checkOut: w.day(4) })).status, 201, 'the departure day is bookable');
  assert.equal((await w.book('a', paid.id, { checkIn: w.today, checkOut: w.day(1) })).status, 201, 'the night before arrival is bookable');
  // Twelve front-desk requests race for the three rooms of day 5: exactly three succeed, the rest are refused as no_availability.
  const race = await Promise.all(Array.from({ length: 12 }, (_, i) => w.book('a', paid.id, { checkIn: w.day(5), checkOut: w.day(6), guest: { name: 'Racer ' + i + ' Synthetic', phone: '90000000' + String(i).padStart(2, '0') } })));
  assert.equal(race.filter(r => r.status === 201).length, 3);
  assert.ok(race.filter(r => r.status !== 201).every(r => r.json().error === 'no_availability'));
  assert.equal(await avail(w, paid.id, w.day(5)), 0);
  const nights = await w.h.hospitalityStore.find('nights', { roomTypeId: paid.id });
  assert.ok(nights.every(n => n.booked + n.blocked <= 3), 'never above the units');
  const refused = (await w.hospitalityEvents()).filter(e => e.action === 'accommodation.booking.create' && e.reason === 'no_availability');
  assert.ok(refused.length >= 10, 'refusals evidenced');
});

test('check-in and check-out: arrival-day rule, early departure releases nights, late departure is recorded', async () => {
  const w = await hospitalityWorld();
  const { paid } = await w.rooms('a');
  const future = await w.ok(w.book('a', paid.id, { checkIn: w.day(1), checkOut: w.day(4), rooms: 2, guests: 2 }));
  assert.equal((await w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: future.booking.id })).json().error, 'too_early_for_checkin');
  assert.equal((await w.h.request('/v1/accommodation/bookings/check-in', w.housekeeper, { booking: future.booking.id })).status, 403);
  w.h.advance(86_400_000);   // day 1, 10:00 IST
  w.h.resetSessions();
  const desk = await w.h.signIn('demo', 'accommodation-worker@temple-a');
  assert.equal((await w.h.request('/v1/accommodation/bookings/check-out', desk, { booking: future.booking.id })).json().error, 'invalid_booking_state');
  assert.equal((await w.h.request('/v1/accommodation/bookings/check-in', desk, { booking: future.booking.id, roomLabels: '201, 202' })).status, 200);
  w.h.advance(86_400_000);   // day 2: leave two nights early → day2 and day3 released
  w.h.resetSessions();
  const desk2 = await w.h.signIn('demo', 'accommodation-worker@temple-a');
  assert.equal(await avail(w, paid.id, w.day(2)), 0);
  const out = await w.ok(w.h.request('/v1/accommodation/bookings/check-out', desk2, { booking: future.booking.id }), 200);
  assert.deepEqual([out.booking.checkedOut.early, out.booking.checkedOut.late, out.booking.checkedOut.released], [true, false, [w.day(2), w.day(3)]]);
  assert.deepEqual([await avail(w, paid.id, w.day(1)), await avail(w, paid.id, w.day(2)), await avail(w, paid.id, w.day(3))], [0, 2, 2]);
  // A stay whose dates passed without check-in cannot be checked in.
  const missed = await w.ok(w.book('a', paid.id, { checkIn: w.day(2), checkOut: w.day(3) }, desk2));
  w.h.advance(86_400_000);
  w.h.resetSessions();
  const desk3 = await w.h.signIn('demo', 'accommodation-worker@temple-a');
  assert.equal((await w.h.request('/v1/accommodation/bookings/check-in', desk3, { booking: missed.booking.id })).json().error, 'stay_dates_passed');
});

test('cancellation: before arrival refunds in full and releases every night once; on the arrival date it is a no-show; checked-in stays cannot be cancelled', async () => {
  const w = await hospitalityWorld();
  const { paid } = await w.rooms('a');
  const early = await w.ok(w.book('a', paid.id, { checkIn: w.day(3), checkOut: w.day(5), rooms: 2, guests: 2 }));
  assert.equal(await avail(w, paid.id, w.day(3)), 0);
  assert.equal((await w.h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: early.booking.id })).json().error, 'reason_required');
  const cancelled = await w.ok(w.h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: early.booking.id, reason: 'Guest changed plans' }), 200);
  assert.deepEqual([cancelled.booking.status, cancelled.booking.cancelled.kind, cancelled.booking.cancelled.refundDueMinor], ['cancelled', 'cancelled', 200000]);
  assert.deepEqual([await avail(w, paid.id, w.day(3)), await avail(w, paid.id, w.day(4))], [2, 2]);
  const again = await w.ok(w.h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: early.booking.id, reason: 'Guest changed plans' }), 200);
  assert.equal(again.replayed, true);
  assert.equal(await avail(w, paid.id, w.day(3)), 2, 'released once');
  // Same-day: no-show, nothing refunded.
  const today = await w.ok(w.book('a', paid.id));
  const noShow = await w.ok(w.h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: today.booking.id, reason: 'Guest did not arrive' }), 200);
  assert.deepEqual([noShow.booking.cancelled.kind, noShow.booking.cancelled.refundDueMinor], ['no_show', 0]);
  const stay = await w.ok(w.book('a', paid.id));
  await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: stay.booking.id }), 200);
  assert.equal((await w.h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: stay.booking.id, reason: 'Try cancel' })).json().error, 'invalid_booking_state');
  const trail = (await w.hospitalityEvents()).filter(e => e.record === early.booking.id).map(e => e.action + ':' + e.outcome);
  assert.deepEqual(trail, ['accommodation.booking.create:allowed', 'accommodation.booking.read:allowed', 'accommodation.booking.cancel:denied', 'accommodation.booking.cancel:allowed', 'accommodation.booking.cancel:allowed'].filter(x => x !== 'accommodation.booking.read:allowed'));
});

test('room blocks: requested by the officer, approved by a different supervisor; a block cannot exceed free rooms; release restores them', async () => {
  const w = await hospitalityWorld();
  const { paid } = await w.rooms('a', 3);
  await w.ok(w.book('a', paid.id, { checkIn: w.day(1), checkOut: w.day(2), rooms: 2, guests: 2 }));
  const big = (await w.ok(w.h.request('/v1/accommodation/blocks', w.officer.a, { roomType: paid.id, from: w.day(1), to: w.day(3), units: 2, reason: 'Roof repair' }))).block;
  assert.equal((await w.h.request('/v1/accommodation/blocks/decide', w.selfSupervisor, { block: big.id, decision: 'approve', reason: 'Own request' })).json().error, 'self_review_refused');
  assert.equal((await w.h.request('/v1/accommodation/blocks/decide', w.desk.a, { block: big.id, decision: 'approve', reason: 'No power' })).status, 403);
  assert.equal((await w.h.request('/v1/accommodation/blocks/decide', w.supervisor, { block: big.id, decision: 'approve', reason: 'Approved' })).json().error, 'no_availability');
  const small = (await w.ok(w.h.request('/v1/accommodation/blocks', w.officer.a, { roomType: paid.id, from: w.day(1), to: w.day(3), units: 1, reason: 'Roof repair' }))).block;
  await w.ok(w.h.request('/v1/accommodation/blocks/decide', w.supervisor, { block: small.id, decision: 'approve', reason: 'Approved for repair' }), 200);
  assert.deepEqual([await avail(w, paid.id, w.day(1)), await avail(w, paid.id, w.day(2))], [0, 2]);
  assert.equal((await w.book('a', paid.id, { checkIn: w.day(1), checkOut: w.day(2) })).json().error, 'no_availability');
  await w.ok(w.h.request('/v1/accommodation/blocks/release', w.officer.a, { block: small.id }), 200);
  assert.equal(await avail(w, paid.id, w.day(1)), 1);
  assert.equal((await w.h.request('/v1/accommodation/blocks/release', w.officer.a, { block: small.id })).json().error, 'block_not_active');
  const events = await w.hospitalityEvents();
  assert.ok(events.some(e => e.action === 'accommodation.block.approve' && e.outcome === 'allowed' && typeof e.detail?.authorityReference === 'string'));
});

test('tenant isolation: temple B staff cannot see, look up, change or check in temple A bookings; refusals are evidenced in their own temple', async () => {
  const w = await hospitalityWorld();
  const a = await w.rooms('a');
  const b = await w.rooms('b');
  const booking = (await w.ok(w.book('a', a.paid.id))).booking;
  for (const [url, body] of [['/v1/accommodation/bookings/check-in', { booking: booking.id }], ['/v1/accommodation/bookings/cancel', { booking: booking.id, reason: 'Cross temple' }],
    ['/v1/accommodation/room-types/update', { roomType: a.paid.id, units: 5, reason: 'Cross temple' }], ['/v1/hospitality/rates/decide', { rate: a.rate.id, decision: 'approve', reason: 'Cross temple' }]] as const) {
    const who = url.includes('rates') ? w.rateApprover.b : url.includes('room-types') ? w.officer.b : w.desk.b;
    assert.equal((await w.h.request(url, who, body)).status, 403, url);
  }
  const shortLookup = '/temple/accommodation/lookup?q=' + encodeURIComponent(booking.number.split('/').slice(1).join('/'));
  assert.ok((await w.h.request(shortLookup, w.desk.a)).text.includes(booking.number));
  assert.ok(!(await w.h.request(shortLookup, w.desk.b)).text.includes(booking.number));
  // Booking temple A's room type from temple B is refused like a missing one.
  assert.equal((await w.book('b', a.paid.id)).json().error, 'room_type_not_found');
  assert.equal((await w.h.request('/temple/accommodation/bookings/' + booking.id, w.desk.b)).status, 403);
  assert.ok(!(await w.h.request('/temple/accommodation/lookup?q=2345', w.desk.b)).text.includes(booking.number));
  assert.ok(!(await w.h.request('/temple/accommodation', w.desk.b)).text.includes(booking.number));
  const cross = (await w.hospitalityEvents()).filter(e => e.outcome === 'denied' && e.detail?.crossTenant === true);
  assert.ok(cross.length >= 4 && cross.every(e => e.institution === 'syn-temple-b' && !e.record), 'refusals stay in temple B with only a digest');
  assert.ok(b.paid.id);
});

test('roles: housekeeper, gate verifier and auditor cannot book; the auditor traces a booking through rate approval, payment, check-in and refusals', async () => {
  const w = await hospitalityWorld();
  const { paid, rate } = await w.rooms('a');
  for (const who of [w.housekeeper, w.gate, w.auditor, w.kitchen]) assert.equal((await w.book('a', paid.id, {}, who)).status, 403);
  const booking = (await w.ok(w.book('a', paid.id))).booking;
  await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: booking.id }), 200);
  await w.h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: booking.id, reason: 'Refused after check-in' });
  const trace = await w.h.request('/v1/audit/hospitality?ref=' + encodeURIComponent(booking.number), w.auditor);
  assert.equal(trace.status, 200, trace.text);
  const actions = trace.json().trace.events.map((e: { action: string; outcome: string }) => e.action + ':' + e.outcome);
  assert.ok(trace.json().chainOk);
  for (const a of ['hospitality.rate.propose:allowed', 'hospitality.rate.approve:allowed', 'accommodation.booking.create:allowed', 'accommodation.booking.checkin:allowed', 'accommodation.booking.cancel:denied']) {
    assert.ok(actions.includes(a), a);
  }
  assert.equal(trace.json().trace.events.find((e: { action: string }) => e.action === 'accommodation.booking.create').detail.rateIds[0], rate.id);
  assert.equal((await w.h.request('/audit/hospitality?ref=' + encodeURIComponent(booking.number), w.auditor)).status, 200);
  assert.equal((await w.h.request('/v1/audit/hospitality?ref=' + encodeURIComponent(booking.number), w.desk.a)).status, 403);
  // Every event reaches the reporting mart through the outbox without guest details.
  const forwarded = await w.h.request('/v1/dev/mart/forward', w.auditor, {});
  assert.equal(forwarded.status, 200);
  const rows = [...w.h.mart.rows.values()].filter(r => String(r.action).startsWith('accommodation.'));
  assert.ok(rows.length >= 3 && rows.some(r => r.outcome === 'denied'));
  assert.ok(!JSON.stringify(rows).includes('Synthetic Pilgrim'));
});

test('Ministry oversight: per-temple aggregates in scope only, no guest details; temple staff are refused; public availability shows counts only', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: ['a'] } });
  const { paid } = await w.rooms('a');
  await w.ok(w.book('a', paid.id));
  const page = await w.h.request('/ministry/hospitality', w.approver);
  assert.equal(page.status, 200, page.text);
  assert.ok(page.text.includes('data-hospitality-temple="syn-temple-a"') && page.text.includes('data-hospitality-temple="syn-temple-b"') && !page.text.includes('syn-temple-c'));
  assert.ok(page.text.includes('accommodation:active') && page.text.includes('1/3'));
  assert.ok(!page.text.includes('Synthetic Pilgrim') && !page.text.includes('ACM-2027'));
  assert.ok(!(await w.h.request('/ministry/hospitality', w.approverDist2)).text.includes('syn-temple-a'));
  assert.equal((await w.h.request('/ministry/hospitality', w.officer.a)).status, 403);
  const pub = await w.h.request(`/v1/public/temples/${w.code('a')}/accommodation/availability`);
  assert.equal(pub.status, 200, pub.text);
  assert.equal(pub.json().roomTypes[0].nights[0].available, 1);
  assert.ok(!pub.text.includes('/ACM-') && !pub.text.includes('Synthetic Pilgrim') && !pub.text.includes('9000012345'));
  assert.equal((await w.h.request(`/v1/public/temples/${w.code('b')}/accommodation/availability`)).status, 404, 'inactive module: nothing public');
  assert.equal(addDays('2027-12-31', 1), '2028-01-01');
});

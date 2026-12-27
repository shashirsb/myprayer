// M06-01 (pre-GCP batch 6): public room and prasada booking on the temple's public page: same inventory, approved rates and module gate as
// the front desk; a paid stay is held until a verified (simulated) capture; DS-8 limits; consented confirmation SMS once; own booking needs
// the id and the same mobile number; temple isolation, staff view and evidence under the anonymous public actor.
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyChain } from '../src/evidence.ts';
import { hospitalityWorld } from './hospitality-world.ts';

let n = 0;
const rk = () => 'stay-' + (++n) + '-' + Date.now();

test('public room booking: held until a simulated capture, limits, own-booking checks, consented notice once, temple isolation', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: ['a'] } });
  const { h } = w;
  const r = await w.rooms('a');
  const code = w.code('a');
  const pub = (verb: string, body: object, c = code) => h.request(`/v1/public/temples/${c}/stays/${verb}`, '', body);
  const info = (await h.request(`/v1/public/temples/${code}/stays`)).json();
  assert.ok(info.rooms.roomTypes.some((t: { id: string; rateMinor: number }) => t.id === r.paid.id && t.rateMinor === 50000));
  assert.equal(info.rules.maxNights, 3);
  assert.match((await h.request(`/temples/${code}/stays`)).text, /data-form="stays-room"/);
  // Temple B's module is not active: no rooms offered and a booking is refused.
  assert.equal((await h.request(`/v1/public/temples/${w.code('b')}/stays`)).json().rooms, null);
  const guest = { name: 'Synthetic Pilgrim Nayak', phone: '9876500071' };
  const base = { roomType: r.paid.id, checkIn: w.today, checkOut: w.day(1), rooms: 1, guests: 2, ...guest };
  assert.equal((await pub('book-room', { ...base, roomType: r.paid.id, requestKey: rk() }, w.code('b'))).status >= 400, true);
  assert.equal((await pub('book-room', { ...base, checkOut: w.day(5), requestKey: rk() })).json().error, 'too_many_nights');
  assert.equal((await pub('book-room', { ...base, rooms: 3, requestKey: rk() })).json().error, 'too_many_rooms');
  assert.equal((await pub('book-room', { ...base, phone: '12345', requestKey: rk() })).json().error, 'phone_required');
  const key = rk();
  const b = await pub('book-room', { ...base, consent: true, requestKey: key });
  assert.equal(b.status, 201, b.text);
  assert.deepEqual([b.json().status, b.json().amountMinor], ['awaiting_payment', 50000]);
  // Idempotent retry.
  const again = await pub('book-room', { ...base, consent: true, requestKey: key });
  assert.deepEqual([again.status, again.json().id], [200, b.json().id]);
  const booking = (await h.hospitalityStore.get('bookings', b.json().id))!;
  assert.equal(booking.payment?.mode, 'online');
  // Someone else's number or another temple cannot see or pay it.
  assert.equal((await pub('status', { booking: b.json().id, phone: '9876500099' })).json().error, 'booking_not_found');
  assert.equal((await pub('status', { booking: b.json().id, phone: guest.phone }, w.code('b'))).json().error, 'booking_not_found');
  const notices = () => h.hospitalityStore.find('ritualNotifications', { module: 'devotee' }, 100);
  assert.equal((await notices()).length, 0, 'no notice before confirmation');
  const paid = (await pub('pay', { booking: b.json().id, phone: guest.phone })).json();
  assert.deepEqual([paid.status, paid.paid], ['confirmed', true]);
  assert.equal((await pub('status', { booking: b.json().id, phone: guest.phone })).json().status, 'confirmed');
  await h.request('/v1/public/temples/' + code + '/stays/pay', '', { booking: b.json().id, phone: guest.phone });
  const sent = await notices();
  assert.equal(sent.length, 1, 'one confirmation notice');
  assert.match(sent[0].body, /Room booking|Double room/);
  // A failed simulated payment leaves it unpaid; the rooms are released by the payment path.
  const f = (await pub('book-room', { ...base, checkIn: w.day(1), checkOut: w.day(2), requestKey: rk() })).json();
  assert.equal((await pub('pay', { booking: f.id, phone: guest.phone, outcome: 'failed' })).json().paid, false);
  // Free dormitory: confirmed at once, no payment.
  const free = (await pub('book-room', { ...base, roomType: r.free.id, requestKey: rk() })).json();
  assert.equal(free.status, 'confirmed');
  // Same inventory as the front desk: the desk sees the public booking.
  const desk = await h.request('/temple/accommodation', w.desk.a);
  assert.equal(desk.status, 200);
  // Evidence: anonymous public actor, no guest name or phone; chain intact.
  const events = await h.events();
  const own = events.filter(e => e.action === 'accommodation.public.book' || (e.action.startsWith('accommodation.booking') && e.actor === 'public:online'));
  assert.ok(own.length >= 1);
  assert.ok(events.some(e => e.action === 'accommodation.public.book' && e.reason === 'too_many_nights'));
  assert.ok(!JSON.stringify(events).includes('9876500071'));
  assert.equal(verifyChain(events).ok, true);
});

test('public prasada coupon: paid held until capture, free at once, quantity limit, closed module refused', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: ['a'] } });
  const { h } = w;
  const k = await w.kitchenSetup('a');
  const code = w.code('a');
  assert.ok(!(await h.request(`/v1/public/temples/${code}/stays`)).json().meals.slots.some((s: { slot: string }) => s.slot === k.paidSlot.id), 'a paid item is not shown online before its approval');
  assert.equal((await h.request(`/v1/public/temples/${code}/stays/book-meal`, '', { slot: k.paidSlot.id, quantity: 1, phone: '9876500072', requestKey: rk() })).json().error, 'not_available_online');
  await w.onlineMeal(k.paidSlot.offeringId);
  const pub = (verb: string, body: object, c = code) => h.request(`/v1/public/temples/${c}/stays/${verb}`, '', body);
  const info = (await h.request(`/v1/public/temples/${code}/stays`)).json();
  assert.ok(info.meals.slots.some((s: { slot: string; priceMinor: number }) => s.slot === k.paidSlot.id && s.priceMinor === 2500));
  assert.match((await h.request(`/temples/${code}/stays`)).text, /data-form="stays-meal"/);
  const phone = '9876500072';
  assert.equal((await pub('book-meal', { slot: k.paidSlot.id, quantity: 11, phone, requestKey: rk() })).json().error, 'invalid_quantity');
  const c = await pub('book-meal', { slot: k.paidSlot.id, quantity: 4, phone, consent: true, requestKey: rk() });
  assert.equal(c.status, 201, c.text);
  assert.deepEqual([c.json().status, c.json().amountMinor], ['awaiting_payment', 10000]);
  assert.equal((await pub('status', { coupon: c.json().id, phone: '9876500000' })).json().error, 'booking_not_found');
  const paid = (await pub('pay', { coupon: c.json().id, phone })).json();
  assert.deepEqual([paid.status, paid.paid], ['reserved', true]);
  assert.equal((await h.hospitalityStore.find('ritualNotifications', { module: 'devotee' }, 10)).length, 1);
  const free = (await pub('book-meal', { slot: k.freeSlot.id, quantity: 2, phone, requestKey: rk() })).json();
  assert.equal(free.status, 'reserved');
  // Slot places are shared with the counter.
  const slot = (await h.hospitalityStore.get('slots', k.paidSlot.id))!;
  assert.equal(slot.allocated, 4);
  // Prasada module off at temple B: the meal booking is refused.
  assert.ok((await pub('book-meal', { slot: k.paidSlot.id, quantity: 1, phone, requestKey: rk() }, w.code('b'))).status >= 400);
  assert.equal(verifyChain(await h.events()).ok, true);
});

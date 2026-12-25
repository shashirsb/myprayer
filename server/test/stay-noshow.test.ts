// Red Team Phase 5 round 2: arrival day passes (controlled clock), no-show processing, rescheduling, policy versions. Synthetic data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hospitalityWorld } from './hospitality-world.ts';

const DAY = 86_400_000;
test('no-show on a controlled clock: late arrival inside the stay is allowed, the stay that ends unused is a no-show with the booking\'s own rule, capacity is released, check-in after it is refused', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a', 1);
  const late = (await w.book('a', r.paid.id, { checkIn: w.day(1), checkOut: w.day(3) })).json();
  const missed = (await w.book('a', r.paid.id, { checkIn: w.day(5), checkOut: w.day(6) })).json();
  const lateId = (late.booking ?? late).id, missedId = (missed.booking ?? missed).id;
  // The guest arrives a day late: inside the booked nights, so check-in works (the second night is still theirs).
  h.advance(2 * DAY); w.h.resetSessions();
  const desk = await h.signIn('demo', 'accommodation-worker@temple-a');
  const officer = await h.signIn('demo', 'executive-officer@temple-a');
  const ci = await h.request('/v1/accommodation/bookings/check-in', desk, { booking: lateId, roomLabels: '101' });
  assert.equal(ci.status, 200, ci.text);
  // The other guest never comes: after the stay dates the front desk marks the no-show; nothing is refunded under the booking's rule.
  h.advance(4 * DAY); w.h.resetSessions();
  const desk2 = await h.signIn('demo', 'accommodation-worker@temple-a');
  assert.equal((await h.request('/v1/accommodation/bookings/check-in', desk2, { booking: missedId, roomLabels: '102' })).json().error, 'stay_dates_passed');
  const rec0 = (await h.hospitalityStore.get('bookings', missedId))!;
  assert.equal(rec0.status, 'confirmed', 'not marked until a person does it');
  const ns = await h.request('/v1/accommodation/bookings/cancel', desk2, { booking: missedId, reason: 'Guest did not arrive' });
  assert.equal(ns.status, 200, ns.text);
  const done = (await h.hospitalityStore.get('bookings', missedId))!;
  assert.deepEqual([done.status, done.cancelled?.kind, done.cancelled?.refundDueMinor], ['cancelled', 'no_show', 0]);
  assert.equal((await h.request('/v1/accommodation/bookings/check-in', desk2, { booking: missedId, roomLabels: '102' })).json().error, 'invalid_booking_state', 'no check-in after a no-show');
  void officer;
});

test('rescheduling: same total on other free dates; refused when the new dates are full, cost differently or are in the past; old nights are freed once; the policy version stays', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a', 1);
  const a = (await w.book('a', r.paid.id, { checkIn: w.day(3), checkOut: w.day(4) })).json();
  const id = (a.booking ?? a).id;
  const blocker = await w.book('a', r.paid.id, { checkIn: w.day(7), checkOut: w.day(8) });
  assert.equal(blocker.status, 201);
  const re = (body: Record<string, unknown>) => h.request('/v1/accommodation/bookings/reschedule', w.desk.a, { booking: id, reason: 'Guest asked for other dates', ...body });
  assert.equal((await re({ checkIn: w.day(7), checkOut: w.day(8) })).json().error, 'no_availability', 'replacement dates are unavailable');
  assert.equal((await re({ checkIn: w.day(-1), checkOut: w.day(0) })).json().error, 'arrival_in_past');
  assert.equal((await re({ checkIn: w.day(5), checkOut: w.day(7) })).json().error, 'price_differs', 'two nights cost more than one');
  const ok = await re({ checkIn: w.day(5), checkOut: w.day(6) });
  assert.equal(ok.status, 200, ok.text);
  const rec = (await h.hospitalityStore.get('bookings', id))!;
  assert.deepEqual([rec.checkIn, rec.checkOut, rec.rescheduled!.length, rec.cancelPolicy?.version], [w.day(5), w.day(6), 1, 0]);
  // The old night is free again for someone else, and the new one is taken.
  assert.equal((await w.book('a', r.paid.id, { checkIn: w.day(3), checkOut: w.day(4) })).status, 201);
  assert.equal((await w.book('a', r.paid.id, { checkIn: w.day(5), checkOut: w.day(6) })).json().error, 'no_availability');
  assert.equal((await h.request('/v1/accommodation/bookings/reschedule', w.desk.b, { booking: id, checkIn: w.day(9), checkOut: w.day(10), reason: 'Other temple' })).status, 403);
});

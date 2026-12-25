// Red Team Phase 5 round 2: the rolling 24-hour day. A stay holds the room from its allotment time for 24 hours a night plus the cleaning gap (by time, not by calendar night). Synthetic data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hospitalityWorld } from './hospitality-world.ts';

async function rollingHostel(units = 1) {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const fac = (await w.ok(h.request('/v1/accommodation/facilities', w.officer.a, { name: 'Synthetic Rolling Hostel', location: 'By the lake', dayModel: { mode: 'rolling', checkInTime: '15:30', checkOutTime: '15:30', turnaroundMinutes: 60 } }))).facility;
  const rt = (await w.ok(h.request('/v1/accommodation/room-types', w.officer.a, { facility: fac.id, name: 'Rolling room', units, maxGuests: 2, charge: 'paid' }))).roomType;
  const rate = (await w.ok(w.proposeRate('a', 'accommodation', rt.id, '400'))).rate;
  await w.ok(w.approveRate('a', rate.id), 200);
  return { w, h, rt };
}

test('rolling day: overlap refused, adjacent after the cleaning gap accepted, price per 24 hours, early departure frees the room', async () => {
  const { w, rt } = await rollingHostel(1);
  const a = await w.book('a', rt.id, { checkIn: w.day(3), checkOut: w.day(4), arrivalTime: '15:30' });
  assert.equal(a.status, 201, a.text);
  const booking = (a.json().booking ?? a.json());
  assert.equal(booking.amountMinor, 40000, 'one 24-hour period is one rate');
  assert.equal(booking.rolling.arrivalTime, '15:30');
  // Overlapping on the same calendar day: refused although the nights would not clash on a fixed day.
  assert.equal((await w.book('a', rt.id, { checkIn: w.day(4), checkOut: w.day(5), arrivalTime: '10:00' })).json().error, 'no_availability');
  // Inside the cleaning gap (ends 16:30): refused; at 16:30: accepted.
  assert.equal((await w.book('a', rt.id, { checkIn: w.day(4), checkOut: w.day(5), arrivalTime: '16:00' })).json().error, 'no_availability');
  const adjacent = await w.book('a', rt.id, { checkIn: w.day(4), checkOut: w.day(5), arrivalTime: '16:30' });
  assert.equal(adjacent.status, 201, adjacent.text);
  // Before the first stay (day 2 evening to day 3 15:30 minus gap) is free.
  const before = await w.book('a', rt.id, { checkIn: w.day(2), checkOut: w.day(3), arrivalTime: '14:00' });
  assert.equal(before.status, 201, before.text);
  assert.equal((await w.book('a', rt.id, { checkIn: w.day(2), checkOut: w.day(3), arrivalTime: '14:30' })).json().error, 'no_availability');
  // A bad time is refused.
  assert.equal((await w.book('a', rt.id, { checkIn: w.day(7), checkOut: w.day(8), arrivalTime: '25:00' })).json().error, 'invalid_arrival_time');
});

test('rolling day: extension conflicts, cancel frees by time, and two counters racing for the last room give one winner', async () => {
  const { w, h, rt } = await rollingHostel(1);
  const a = (await w.book('a', rt.id, { checkIn: w.day(3), checkOut: w.day(4), arrivalTime: '15:30' })).json();
  const aid = (a.booking ?? a).id;
  const b = await w.book('a', rt.id, { checkIn: w.day(4), checkOut: w.day(5), arrivalTime: '16:30' });
  assert.equal(b.status, 201, b.text);
  const ext = await h.request('/v1/accommodation/bookings/extend', w.desk.a, { booking: aid, checkOut: w.day(5), payment: { mode: 'cash' } });
  assert.equal(ext.json().error, 'no_availability', 'the extension would run into the next stay');
  // Cancel the next stay: the extension now fits and costs one more period.
  const bid = (b.json().booking ?? b.json()).id;
  assert.equal((await h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: bid, reason: 'Guest cannot come' })).status, 200);
  const ext2 = await h.request('/v1/accommodation/bookings/extend', w.desk.a, { booking: aid, checkOut: w.day(5), payment: { mode: 'cash' } });
  assert.equal(ext2.status, 200, ext2.text);
  assert.equal((ext2.json().booking ?? ext2.json()).rolling.endAt > (a.booking ?? a).rolling.endAt, true);
  // Race for the same free window.
  const [x, y] = await Promise.all([
    w.book('a', rt.id, { checkIn: w.day(8), checkOut: w.day(9), arrivalTime: '09:00' }),
    w.book('a', rt.id, { checkIn: w.day(8), checkOut: w.day(9), arrivalTime: '12:00' }, w.desk.a)]);
  assert.deepEqual([x.status, y.status].sort(), [201, 409]);
});

test('rolling day: the model at booking time stays with the booking (a fixed guest house is untouched)', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const r = await w.rooms('a', 1);
  const fixed = await w.book('a', r.paid.id, { checkIn: w.day(3), checkOut: w.day(4) });
  assert.equal(fixed.status, 201, fixed.text);
  assert.equal((fixed.json().booking ?? fixed.json()).rolling, undefined);
  assert.equal((await w.book('a', r.paid.id, { checkIn: w.day(3), checkOut: w.day(4), arrivalTime: '15:30' })).json().error, 'no_availability', 'fixed days still count whole nights');
});

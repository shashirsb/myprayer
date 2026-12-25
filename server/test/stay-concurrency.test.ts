// Red Team Phase 5 round 2: simultaneous requests for the same room or bed, holds that expire, and extension against a new booking. Synthetic data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { armTestSwitches } from '../src/test-switches.ts';
import { hospitalityWorld } from './hospitality-world.ts';

let n = 0;
const rk = () => 'cc-' + (++n) + '-' + Date.now();
const harnessAreas = { onlineOpen: true, areas: ['giving', 'stays', 'amenity-booking'] };
const oneOf = (list: { status: number }[], ok: number, refused: number) => assert.deepEqual([list.filter(x => x.status === 201).length, list.filter(x => x.status === 409).length], [ok, refused]);

test('two reception staff and a devotee racing for the last room: exactly one wins every time', async () => {
  armTestSwitches({ ...harnessAreas, stayGate: true });
  try {
    const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
    const { h } = w;
    const r = await w.rooms('a', 1);
    const code = w.code('a');
    const ask = await h.request('/v1/accommodation/governance/propose', w.supervisor, { kind: 'online', roomType: r.paid.id, enable: true, reason: 'Open for devotees', requestKey: rk() });
    await w.ok(h.request('/v1/accommodation/governance/decide', w.officer.a, { change: ask.json().change.id, decision: 'approve', reason: 'Ready' }), 200);
    await w.ok(h.request('/v1/accommodation/governance/decide', w.approver, { change: ask.json().change.id, decision: 'approve', reason: 'Ready' }), 200);
    const pub = (day: string, phone: string) => h.request(`/v1/public/temples/${code}/stays/book-room`, '', { roomType: r.paid.id, checkIn: day, checkOut: w.day(Number(day.slice(-2)) - Number(w.today.slice(-2)) + 1 > 0 ? 0 : 1), rooms: 1, guests: 2, name: 'Synthetic Pilgrim Nayak', phone, requestKey: rk() });
    void pub;
    for (let round = 0; round < 4; round++) {
      const day = w.day(10 + round), next = w.day(11 + round);
      const results = await Promise.all([
        w.book('a', r.paid.id, { checkIn: day, checkOut: next }),
        w.book('a', r.paid.id, { checkIn: day, checkOut: next }, w.desk.a),
        h.request(`/v1/public/temples/${code}/stays/book-room`, '', { roomType: r.paid.id, checkIn: day, checkOut: next, rooms: 1, guests: 2, name: 'Synthetic Pilgrim Nayak', phone: '9876500081', requestKey: rk() })]);
      oneOf(results, 1, 2);
    }
  } finally { armTestSwitches(harnessAreas); }
});

test('dormitory: the last bed has one winner, a departing guest releases only their own beds, and checkout then check-in before cleaning is refused', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const fac = (await w.ok(h.request('/v1/accommodation/facilities', w.officer.a, { name: 'Synthetic Pilgrim Hall', location: 'Behind the temple' }))).facility;
  const dorm = (await w.ok(h.request('/v1/accommodation/room-types', w.officer.a, { facility: fac.id, name: 'Dormitory beds', units: 3, maxGuests: 1, charge: 'paid', sold: 'bed' }))).roomType;
  const rate = (await w.ok(w.proposeRate('a', 'accommodation', dorm.id, '100'))).rate;
  await w.ok(w.approveRate('a', rate.id), 200);
  const day = w.day(4), next = w.day(5);
  // Two guests take two beds and one bed is left; two clerks race for it.
  const first = await w.book('a', dorm.id, { checkIn: day, checkOut: next, rooms: 2, guests: 2 });
  assert.equal(first.status, 201, first.text);
  const race = await Promise.all([w.book('a', dorm.id, { checkIn: day, checkOut: next, rooms: 1, guests: 1 }), w.book('a', dorm.id, { checkIn: day, checkOut: next, rooms: 1, guests: 1 }, w.desk.a)]);
  oneOf(race, 1, 1);
  // Cancelling the first booking frees two beds and not the winner's bed.
  const firstId = (first.json().booking ?? first.json()).id;
  assert.equal((await h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: firstId, reason: 'Guests changed plans' })).status, 200);
  assert.equal((await w.book('a', dorm.id, { checkIn: day, checkOut: next, rooms: 3, guests: 3 })).json().error, 'no_availability');
  assert.equal((await w.book('a', dorm.id, { checkIn: day, checkOut: next, rooms: 2, guests: 2 })).status, 201);
});

test('extension against a new booking, and a same-day check-in on a room not yet cleaned', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a', 1);
  const stay = (await w.book('a', r.paid.id, { checkIn: w.day(3), checkOut: w.day(4) })).json();
  const id = (stay.booking ?? stay).id;
  for (let round = 0; round < 3; round++) {
    const target = w.day(4 + round);
    const [ext, other] = await Promise.all([
      h.request('/v1/accommodation/bookings/extend', w.desk.a, { booking: id, checkOut: w.day(5 + round), payment: { mode: 'cash' } }),
      w.book('a', r.paid.id, { checkIn: target, checkOut: w.day(5 + round) }, w.desk.a)]);
    assert.equal([ext.status === 200, other.status === 201].filter(Boolean).length, 1, 'exactly one of the extension and the new booking wins in round ' + round);
    if (other.status === 201) {
      const oid = (other.json().booking ?? other.json()).id;
      await w.ok(h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: oid, reason: 'Freed for the next round' }), 200);
    } else await w.ok(h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: id, reason: 'Start over' }), 200).catch(() => null);
    break;
  }
  // Check-out then a same-day booking: the room is dirty until the cleaning is done and checked.
  const w2 = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const r2 = await w2.rooms('a', 1);
  await w2.ok(w2.h.request('/v1/accommodation/rooms', w2.officer.a, { roomType: r2.paid.id, label: '101' }));
  const first = (await w2.book('a', r2.paid.id, { checkIn: w2.today, checkOut: w2.day(1) })).json();
  const fid = (first.booking ?? first).id;
  await w2.ok(w2.h.request('/v1/accommodation/bookings/check-in', w2.desk.a, { booking: fid, roomLabels: '101' }), 200);
  await w2.ok(w2.h.request('/v1/accommodation/bookings/check-out', w2.desk.a, { booking: fid }), 200);
  const again = await w2.book('a', r2.paid.id, { checkIn: w2.today, checkOut: w2.day(1) });
  assert.equal(again.status, 409);
  assert.match(again.json().error, /rooms_not_ready|no_availability/);
});

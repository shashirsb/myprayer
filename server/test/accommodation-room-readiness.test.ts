// Acceptance regression (2026-12-07): a room type with a registered room roster must not sell tonight against a room that cannot be checked
// into today. Reported sequence on one temple-scoped, individually registered room: book (201) → second booking while booked (409
// no_availability) → check-in → check-out → the dirty room wrongly accepted a same-day booking (201) whose check-in then failed
// (409 room_not_ready). Fixed: same-day availability and booking count only ready rooms (housekeeping.ts unreadyTonight); a booking that
// only readiness prevents is refused 409 rooms_not_ready, a full night stays 409 no_availability. Synthetic only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hospitalityWorld } from './hospitality-world.ts';
import { addDays } from '../src/hospitality-core.ts';

type World = Awaited<ReturnType<typeof hospitalityWorld>>;
type T = 'a' | 'b';

// One room type with ONE unit and ONE registered room ('101') in the temple.
async function oneRoom(w: World, t: T, label = '101') {
  const r = await w.rooms(t, 1);
  const room = (await w.ok(w.h.request('/v1/accommodation/rooms', w.officer[t], { roomType: r.paid.id, label }))).room;
  return { roomType: r.paid, legacy: r.free, room };
}
// Availability as the guest (public JSON) and the front desk (staff page) see it, for one room type and date.
async function available(w: World, t: T, roomType: { id: string; code: string; name: string }, date: string) {
  const pub = await w.h.request(`/v1/public/temples/${w.code(t)}/accommodation/availability?from=${date}`);
  assert.equal(pub.status, 200, pub.text);
  const types = pub.json().roomTypes as { name: string; nights: { date: string; available: number }[] }[];
  const publicCount = types.find(x => x.name === roomType.name && x.nights.length)!.nights.find(n => n.date === date)!.available;
  const page = await w.h.request('/temple/accommodation?day=' + date, w.desk[t]);
  assert.equal(page.status, 200, page.text);
  const staff = Number(new RegExp(`data-night="${roomType.code}\\|${date}" data-available="(\\d+)"`).exec(page.text)![1]);
  return { publicCount, staff };
}
const guest = { name: 'Synthetic Pilgrim Readiness', phone: '9000055501' };

test('one registered room: same-day booking is refused while the room is dirty, cleaning, cleaned or inspected, and accepted once it is released Ready', async () => {
  const w = await hospitalityWorld();
  const { roomType, room } = await oneRoom(w, 'a');
  const avail = (date = w.today) => available(w, 'a', roomType, date);
  const book = (requestKey: string, fields: Record<string, unknown> = {}) => w.book('a', roomType.id, { requestKey, guests: 1, guest, ...fields });
  const accept = async (key: string) => { const res = await book(key); assert.equal(res.status, 201, res.text); return res.json().booking; };
  // 'no_availability': the night counters are full; 'rooms_not_ready': the counters would allow it but no room can be checked into today.
  const refused = async (key: string, stage: string, error = 'rooms_not_ready') => {
    const res = await book(key);
    assert.deepEqual([res.status, res.json().error], [409, error], stage + ': ' + res.text);
    assert.deepEqual(await avail(), { publicCount: 0, staff: 0 }, stage + ': tonight shows no availability');
  };
  assert.deepEqual(await avail(), { publicCount: 1, staff: 1 });

  // 1. First reservation (201); 2. second reservation while booked (409 no_availability).
  const first = await accept('readiness-first');
  await refused('readiness-second', 'while booked', 'no_availability');

  // 3. Guest check-in and check-out (same day: an early departure that releases tonight from the counters).
  const inFirst = await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: first.id }), 200);
  assert.deepEqual(inFirst.booking.checkedIn.roomLabels, ['101']);
  await refused('readiness-second', 'while occupied', 'no_availability');
  const out = await w.ok(w.h.request('/v1/accommodation/bookings/check-out', w.desk.a, { booking: first.id }), 200);
  assert.deepEqual([out.booking.status, out.booking.checkedOut.early, out.booking.checkedOut.released], ['checked_out', true, [w.today]]);
  const night = (await w.h.hospitalityStore.find('nights', { roomTypeId: roomType.id })).find(n => n.date === w.today)!;
  assert.deepEqual([night.booked, night.blocked], [0, 0], 'check-out released the night exactly once (normal accounting unchanged)');
  assert.equal((await w.h.hospitalityStore.get('rooms', room.id))!.status, 'dirty');

  // 4. The reported defect: the dirty room accepted another same-day reservation. Now refused, and the same request (same key) stays
  //    refused at every housekeeping stage until the room is released Ready. Future nights keep their availability.
  await refused('readiness-same-request', 'dirty');
  assert.deepEqual(await avail(w.day(1)), { publicCount: 1, staff: 1 }, 'tomorrow is still for sale');
  const [task] = await w.h.hospitalityStore.find('tasks', { roomId: room.id });
  assert.equal(task.kind, 'turnover');
  await w.ok(w.h.request('/v1/housekeeping/tasks/assign', w.housekeeper, { task: task.id }), 200);
  await w.ok(w.h.request('/v1/housekeeping/tasks/start', w.housekeeper, { task: task.id }), 200);
  assert.equal((await w.h.hospitalityStore.get('rooms', room.id))!.status, 'cleaning');
  await refused('readiness-same-request', 'cleaning');
  await w.ok(w.h.request('/v1/housekeeping/tasks/complete', w.housekeeper, { task: task.id, note: 'Linen changed' }), 200);
  assert.equal((await w.h.hospitalityStore.get('rooms', room.id))!.status, 'inspection');
  await refused('readiness-same-request', 'cleaned, awaiting inspection');
  await w.ok(w.h.request('/v1/housekeeping/tasks/inspect', w.supervisor, { task: task.id, result: 'pass', note: 'Clean' }), 200);
  assert.equal((await w.h.hospitalityStore.get('rooms', room.id))!.status, 'inspection', 'inspection passed, not yet released');
  await refused('readiness-same-request', 'inspected, before Ready release');
  // No booking, hold or journal entry was made by any refused attempt.
  assert.equal((await w.h.hospitalityStore.find('bookings', { institution: w.temple('a') })).length, 1);
  assert.equal((await w.h.hospitalityStore.find('journal', { institution: w.temple('a') })).filter(j => j.kind === 'payment').length, 1);

  // 5. Authorized Ready release → exactly one new booking for the same request, a retry replays it, and check-in succeeds.
  assert.equal((await w.h.request('/v1/housekeeping/rooms/release', w.housekeeper, { room: room.id })).status, 403, 'the housekeeper cannot release');
  await w.ok(w.h.request('/v1/housekeeping/rooms/release', w.supervisor, { room: room.id }), 200);
  assert.deepEqual(await avail(), { publicCount: 1, staff: 1 });
  const second = await accept('readiness-same-request');
  const retry = await book('readiness-same-request');
  assert.deepEqual([retry.status, retry.json().replayed, retry.json().booking.id], [200, true, second.id]);
  await refused('readiness-other', 'after the new booking', 'no_availability');
  const inSecond = await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: second.id }), 200);
  assert.deepEqual([inSecond.booking.status, inSecond.booking.checkedIn.roomLabels], ['checked_in', ['101']]);

  // Audit: each refused attempt is evidenced (3 full counters, 4 rooms not ready); check-out and release are evidenced once each.
  const events = await w.h.events();
  const denied = events.filter(e => e.action === 'accommodation.booking.create' && e.outcome === 'denied');
  assert.deepEqual([denied.filter(e => e.reason === 'no_availability').length, denied.filter(e => e.reason === 'rooms_not_ready').length], [3, 4]);
  assert.equal(events.filter(e => e.action === 'accommodation.booking.checkout' && e.outcome === 'allowed').length, 1);
  assert.equal(events.filter(e => e.action === 'housekeeping.room.release' && e.outcome === 'allowed').length, 1);
  assert.ok(!JSON.stringify(denied).includes(guest.phone), 'no guest phone in evidence');
});

test('room readiness: concurrent same-day requests after release take the one room once; retries of one request create one booking', async () => {
  const w = await hospitalityWorld();
  const { roomType, room } = await oneRoom(w, 'a');
  const first = (await w.ok(w.book('a', roomType.id, { guests: 1 }))).booking;
  await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: first.id }), 200);
  await w.ok(w.h.request('/v1/accommodation/bookings/check-out', w.desk.a, { booking: first.id }), 200);
  // Concurrent attempts while dirty: all refused.
  const whileDirty = await Promise.all(Array.from({ length: 6 }, (_, i) => w.book('a', roomType.id, { guests: 1, requestKey: 'readiness-dirty-' + i })));
  assert.deepEqual([...new Set(whileDirty.map(r => r.json().error))], ['rooms_not_ready']);
  const [task] = await w.h.hospitalityStore.find('tasks', { roomId: room.id });
  for (const step of ['assign', 'start', 'complete']) await w.ok(w.h.request('/v1/housekeeping/tasks/' + step, w.housekeeper, { task: task.id }), 200);
  await w.ok(w.h.request('/v1/housekeeping/tasks/inspect', w.supervisor, { task: task.id, result: 'pass', note: 'Clean' }), 200);
  await w.ok(w.h.request('/v1/housekeeping/rooms/release', w.supervisor, { room: room.id }), 200);
  // Concurrent: 6 distinct requests and 4 retries of one request → exactly one booking.
  const race = await Promise.all([
    ...Array.from({ length: 6 }, (_, i) => w.book('a', roomType.id, { guests: 1, requestKey: 'readiness-race-' + i })),
    ...Array.from({ length: 4 }, () => w.book('a', roomType.id, { guests: 1, requestKey: 'readiness-race-retry', guest })),
  ]);
  const made = new Set(race.filter(r => r.status === 201 || r.status === 200).map(r => r.json().booking.id));
  assert.equal(made.size, 1, race.map(r => r.status + ':' + (r.json().error ?? '')).join(' '));
  assert.ok(race.every(r => [200, 201].includes(r.status) || r.json().error === 'no_availability'), 'losers see a full night');
  const night = (await w.h.hospitalityStore.find('nights', { roomTypeId: roomType.id })).find(n => n.date === w.today)!;
  assert.equal(night.booked, 1, 'never above the one unit');
  const live = (await w.h.hospitalityStore.find('bookings', { roomTypeId: roomType.id })).filter(b => b.status === 'confirmed');
  assert.equal(live.length, 1);
  await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: live[0].id }), 200);
});

test('room readiness: a fault racing with same-day bookings never sells more ready rooms than exist', async () => {
  const w = await hospitalityWorld();
  const r = await w.rooms('a', 2);
  const r101 = (await w.ok(w.h.request('/v1/accommodation/rooms', w.officer.a, { roomType: r.paid.id, label: '101' }))).room;
  await w.ok(w.h.request('/v1/accommodation/rooms', w.officer.a, { roomType: r.paid.id, label: '102' }));
  const [fault, ...books] = await Promise.all([
    w.h.request('/v1/housekeeping/rooms/fault', w.housekeeper, { room: r101.id, note: 'Leaking tap in bathroom' }),
    ...Array.from({ length: 4 }, (_, i) => w.book('a', r.paid.id, { guests: 1, requestKey: 'readiness-fault-race-' + i })),
  ]);
  const made = books.filter(b => b.status === 201).length;
  assert.ok(books.every(b => b.status === 201 || ['no_availability', 'rooms_not_ready'].includes(b.json().error)));
  assert.equal(fault.status, 201, fault.text);
  assert.equal(made, 1, 'two rooms, one faulted: exactly one same-day booking (' + books.map(b => b.status).join(',') + ')');
});

test('room readiness: occupied and out-of-service rooms are not deducted twice; future dates and legacy room types without a roster are unchanged', async () => {
  const w = await hospitalityWorld();
  const r = await w.rooms('a', 3);
  const ids: Record<string, string> = {};
  for (const label of ['101', '102', '103']) ids[label] = (await w.ok(w.h.request('/v1/accommodation/rooms', w.officer.a, { roomType: r.paid.id, label }))).room.id;
  const avail = (date = w.today) => available(w, 'a', r.paid, date);
  assert.deepEqual(await avail(), { publicCount: 3, staff: 3 });
  // A guest in house for two nights holds tonight on the counter: one deduction, not two.
  const stay = (await w.ok(w.book('a', r.paid.id, { guests: 1, checkOut: w.day(2) }))).booking;
  await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: stay.id, roomLabels: '101' }), 200);
  assert.deepEqual(await avail(), { publicCount: 2, staff: 2 }, 'occupied room deducted once');
  // Out of service from tonight: one deduction (the counter's block), not two.
  await w.ok(w.h.request('/v1/housekeeping/rooms/out-of-service', w.supervisor, { room: ids['102'], from: w.today, to: w.day(1), reason: 'Repainting walls' }), 200);
  assert.deepEqual(await avail(), { publicCount: 1, staff: 1 }, 'out-of-service room deducted once');
  // A faulted room (maintenance, no counter hold) cannot be checked into today either.
  await w.ok(w.h.request('/v1/housekeeping/rooms/fault', w.housekeeper, { room: ids['103'], note: 'Broken window latch' }), 201);
  assert.deepEqual(await avail(), { publicCount: 0, staff: 0 }, 'the faulted room is not sellable tonight');
  assert.equal((await w.book('a', r.paid.id, { guests: 1 })).json().error, 'rooms_not_ready');
  // Tomorrow: the stay still holds a unit, the out-of-service period has ended and the fault is not gated on future nights → 2 of 3.
  assert.deepEqual(await avail(w.day(1)), { publicCount: 2, staff: 2 });
  await w.ok(w.book('a', r.paid.id, { guests: 1, checkIn: w.day(1), checkOut: w.day(2) }));
  // Legacy room type (no registered rooms): unchanged, immediate availability after an early check-out.
  const legacy = (await w.ok(w.book('a', r.free.id, { guests: 1, payment: undefined }))).booking;
  await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: legacy.id, roomLabels: 'D1' }), 200);
  await w.ok(w.h.request('/v1/accommodation/bookings/check-out', w.desk.a, { booking: legacy.id }), 200);
  assert.deepEqual(await available(w, 'a', r.free, w.today), { publicCount: 1, staff: 1 });
  await w.ok(w.book('a', r.free.id, { guests: 1, payment: undefined }));
});

test('room readiness: Temple B is isolated; its dirty room does not affect Temple A and Temple A staff cannot release it', async () => {
  const w = await hospitalityWorld();
  const a = await oneRoom(w, 'a');
  const b = await oneRoom(w, 'b');
  const bBooking = (await w.ok(w.book('b', b.roomType.id, { guests: 1 }))).booking;
  await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.b, { booking: bBooking.id }), 200);
  await w.ok(w.h.request('/v1/accommodation/bookings/check-out', w.desk.b, { booking: bBooking.id }), 200);
  assert.equal((await w.book('b', b.roomType.id, { guests: 1 })).json().error, 'rooms_not_ready', 'Temple B dirty room refused');
  assert.deepEqual(await available(w, 'a', a.roomType, w.today), { publicCount: 1, staff: 1 }, 'Temple A unaffected');
  assert.equal((await w.book('a', b.roomType.id, { guests: 1 })).status, 404, 'Temple A cannot book Temple B room type');
  assert.equal((await w.h.request('/v1/housekeeping/rooms/release', w.supervisor, { room: b.room.id })).status, 403, 'Temple A supervisor cannot release Temple B room');
  assert.equal((await w.h.hospitalityStore.get('rooms', b.room.id))!.status, 'dirty');
  await w.ok(w.book('a', a.roomType.id, { guests: 1 }));
  assert.equal((await w.book('a', a.roomType.id, { guests: 1 })).json().error, 'no_availability');
});

// M06-04 (Pre-GCP batch 1, 2026-12-09): the readiness gate under concurrency at every housekeeping stage, across IST midnight, at fixed
// instants. Check-out (early, releasing tonight) races same-day bookings and availability reads; inspection-pass races bookings; the Ready
// release races bookings. No same-day booking is ever accepted before the authorized release, and exactly one after it.
test('M06-04 fixed instants: check-out, inspection and release each race same-day bookings across IST midnight; nothing sells before release', async () => {
  const ist = (local: string) => Date.parse(local + '+05:30');
  const w = await hospitalityWorld({ startAt: ist('2027-01-10T23:40:00') });
  const { h } = w;
  assert.equal(w.today, '2027-01-10');
  const { roomType, room } = await oneRoom(w, 'a');
  // A two-night stay from tonight, checked in at 23:45 IST.
  const stay = (await w.ok(w.book('a', roomType.id, { guests: 1, checkOut: w.day(2), requestKey: 'm0604-stay' }))).booking;
  h.freeze(ist('2027-01-10T23:45:00'));
  await w.ok(h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: stay.id }), 200);
  const sameDay = (date: string, key: string) => w.book('a', roomType.id, { guests: 1, checkIn: date, checkOut: addDays(date, 1), requestKey: key, guest });
  const tonight = async (date: string) => (await available(w, 'a', roomType, date));

  // 23:55 IST: an early check-out (releasing 10 and 11 January) races six same-day bookings and two availability reads.
  h.freeze(ist('2027-01-10T23:55:00'));
  const [out, ...rest] = await Promise.all([
    h.request('/v1/accommodation/bookings/check-out', w.desk.a, { booking: stay.id }),
    ...Array.from({ length: 6 }, (_, i) => sameDay('2027-01-10', 'm0604-co-' + i)),
  ]);
  assert.equal(out.status, 200, out.text);
  assert.ok(rest.every(r => r.status === 409 && ['no_availability', 'rooms_not_ready'].includes(r.json().error)),
    'each racing booking is refused as full (before check-out) or not ready (after): ' + rest.map(r => r.status + ':' + r.json().error).join(' '));
  assert.equal((await h.hospitalityStore.get('rooms', room.id))!.status, 'dirty');
  assert.deepEqual(await tonight('2027-01-10'), { publicCount: 0, staff: 0 });

  // 00:00:00 IST, 11 January: a new IST day. The released night counts are free, but the room is still dirty: same-day sales stay refused.
  h.freeze(ist('2027-01-11T00:00:00'));
  const night11 = (await h.hospitalityStore.find('nights', { roomTypeId: roomType.id })).find(n => n.date === '2027-01-11')!;
  assert.deepEqual([night11.booked, night11.blocked], [0, 0], 'check-out released 11 January from the counters');
  const afterMidnight = await Promise.all(Array.from({ length: 4 }, (_, i) => sameDay('2027-01-11', 'm0604-mid-' + i)));
  assert.deepEqual([...new Set(afterMidnight.map(r => r.json().error))], ['rooms_not_ready']);
  assert.deepEqual(await tonight('2027-01-11'), { publicCount: 0, staff: 0 });
  assert.deepEqual(await tonight('2027-01-12'), { publicCount: 1, staff: 1 }, 'future nights keep counter availability');

  // Housekeeping: cleaning and completion; inspection pass races four bookings (none may succeed: passed is not Ready).
  const [task] = await h.hospitalityStore.find('tasks', { roomId: room.id });
  for (const step of ['assign', 'start', 'complete']) await w.ok(h.request('/v1/housekeeping/tasks/' + step, w.housekeeper, { task: task.id }), 200);
  const [inspected, ...duringInspection] = await Promise.all([
    h.request('/v1/housekeeping/tasks/inspect', w.supervisor, { task: task.id, result: 'pass', note: 'Clean' }),
    ...Array.from({ length: 4 }, (_, i) => sameDay('2027-01-11', 'm0604-insp-' + i)),
  ]);
  assert.equal(inspected.status, 200, inspected.text);
  assert.deepEqual([...new Set(duringInspection.map(r => r.json().error))], ['rooms_not_ready']);
  assert.equal((await h.hospitalityStore.get('rooms', room.id))!.status, 'inspection');

  // 00:20 IST: the authorized Ready release races six bookings: exactly one booking overall, never two, and only once the room is Ready.
  h.freeze(ist('2027-01-11T00:20:00'));
  const [released, ...duringRelease] = await Promise.all([
    h.request('/v1/housekeeping/rooms/release', w.supervisor, { room: room.id }),
    ...Array.from({ length: 6 }, (_, i) => sameDay('2027-01-11', 'm0604-rel-' + i)),
  ]);
  assert.equal(released.status, 200, released.text);
  const won = duringRelease.filter(r => r.status === 201);
  assert.ok(won.length <= 1, duringRelease.map(r => r.status + ':' + (r.json().error ?? '')).join(' '));
  assert.ok(duringRelease.every(r => r.status === 201 || ['rooms_not_ready', 'no_availability'].includes(r.json().error)));
  const after = won.length ? won[0].json().booking : (await w.ok(sameDay('2027-01-11', 'm0604-after-release'))).booking;
  assert.equal((await sameDay('2027-01-11', 'm0604-late')).json().error, 'no_availability');
  const live = (await h.hospitalityStore.find('bookings', { roomTypeId: roomType.id })).filter(b => b.status === 'confirmed' && b.checkIn === '2027-01-11');
  assert.deepEqual(live.map(b => b.id), [after.id]);
  const checked = await w.ok(h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: after.id }), 200);
  assert.deepEqual(checked.booking.checkedIn.roomLabels, ['101']);
  const events = await w.h.events();
  assert.equal(events.filter(e => e.action === 'housekeeping.room.release' && e.outcome === 'allowed').length, 1);
  assert.ok(events.filter(e => e.action === 'accommodation.booking.create' && e.outcome === 'denied').length >= 14, 'every refusal is evidenced');
});

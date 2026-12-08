// Kalyana mantapa and programmes (IN-1, IN-2): independent hall approval, booking rules, double-booking, refunds, payments, tenancy.
import assert from 'node:assert/strict';
import test from 'node:test';
import { festivalWorld } from './festival-world.ts';
import { institutionalWorld } from './institutional-world.ts';

test('a hall is approved by a different person and a tariff change is independent too', async () => {
  const { ok, req, p, hall, key } = await institutionalWorld();
  const proposed = (await ok(req('/v1/institutional/halls', p.officer.a, { requestKey: key('hal'), code: 'GRAND', name: 'Grand hall', capacity: 500, tariff: 25000 }))).hall;
  assert.equal(proposed.status, 'proposed');
  // The proposer cannot approve; a supervisor has no approval power; the approver can.
  assert.equal((await req('/v1/institutional/halls/decide', p.officer.a, { hall: proposed.id, decision: 'approve', reason: 'Self approval' })).status, 403);
  assert.equal((await req('/v1/institutional/halls/decide', p.supervisor.a, { hall: proposed.id, decision: 'approve', reason: 'No power' })).status, 403);
  const active = (await ok(req('/v1/institutional/halls/decide', p.approver.a, { hall: proposed.id, decision: 'approve', reason: 'Synthetic approval' }), 200)).hall;
  assert.equal(active.status, 'active');
  assert.equal(active.tariffMinor, 2_500_000);
  // The same code cannot be proposed twice.
  assert.equal((await req('/v1/institutional/halls', p.officer.a, { requestKey: key('hal'), code: 'GRAND', name: 'Another', capacity: 100, tariff: 1000 })).status, 409);
  // A tariff change is pending until a different person approves it; the live tariff stays until then.
  const pending = (await ok(req('/v1/institutional/halls/tariff', p.officer.a, { hall: active.id, tariff: 30000, reason: 'Synthetic revision' }), 200)).hall;
  assert.equal(pending.tariffMinor, 2_500_000);
  assert.equal(pending.pendingTariff.amountMinor, 3_000_000);
  assert.equal((await req('/v1/institutional/halls/decide', p.officer.a, { hall: active.id, decision: 'approve', reason: 'Self' })).status, 403);
  const changed = (await ok(req('/v1/institutional/halls/decide', p.approver.a, { hall: active.id, decision: 'approve', reason: 'Synthetic approval' }), 200)).hall;
  assert.equal(changed.tariffMinor, 3_000_000);
  void hall;
});

test('bookings obey lead time, curfew, capacity, overlap with the buffer, and are idempotent', async () => {
  const { ok, req, p, hall, book, booked, day, key } = await institutionalWorld();
  const g = await hall({ capacity: 200 });
  const first = await booked(g);
  assert.equal(first.status, 'requested');
  // The same request key replays; a changed body under the key is refused.
  const body = { hall: g.id, requestKey: key('dup'), kind: 'cultural', day: day(12), start: '10:00', end: '12:00', title: 'Synthetic concert', organiserName: 'Synthetic Troupe', organiserPhone: '9000012346', guests: 50 };
  const one = await ok(req('/v1/institutional/programmes', p.officer.a, body));
  const again = await ok(req('/v1/institutional/programmes', p.officer.a, body), 200);
  assert.equal(again.programme.id, one.programme.id);
  assert.equal((await req('/v1/institutional/programmes', p.officer.a, { ...body, guests: 60 })).status, 409);
  // Rules.
  for (const [fields, reason] of [[{ day: day(0) }, 'too_late_to_book'], [{ end: '23:30' }, 'ends_after_curfew'], [{ guests: 500 }, 'invalid_guest_count'], [{ day: day(10), start: '12:00', end: '14:00' }, 'hall_not_available'],
    [{ day: day(10), start: '13:10', end: '15:00' }, 'hall_not_available'], [{ kind: 'carnival' }, 'invalid_programme_kind'], [{ organiserPhone: '12' }, 'invalid_phone']] as [Record<string, unknown>, string][]) {
    const r = await book(g, fields);
    assert.ok(r.status === 400 || r.status === 409, r.text);
    assert.equal(r.json().error, reason, r.text);
  }
  // After the buffer the same day is free again; another hall is independent.
  await ok(book(g, { start: '14:00', end: '17:00' }));
  const other = await hall({ capacity: 100 });
  await ok(book(other, { guests: 40 }));
  // A person without a booking role cannot book.
  assert.equal((await book(g, {}, p.teacher.a)).status, 403);
});

test('payments, cancellation refund by rule, reschedule and completion', async () => {
  const { ok, req, p, hall, booked, day } = await institutionalWorld();
  const g = await hall({ tariff: 10000 });
  const prg = await booked(g, { day: day(45) });
  const paid = await ok(req('/v1/institutional/programmes/payments', p.accountant.a, { programme: prg.id, kind: 'advance', amount: 3000, mode: 'cash' }), 200);
  assert.equal(paid.programme.receivedMinor, 300_000);
  assert.equal(paid.programme.status, 'confirmed');
  // Only the accountant records money.
  assert.equal((await req('/v1/institutional/programmes/payments', p.supervisor.a, { programme: prg.id, kind: 'balance', amount: 100, mode: 'cash' })).status, 403);
  // Reschedule keeps the booking and refuses a taken slot.
  const other = await booked(g, { day: day(46) });
  assert.equal((await req('/v1/institutional/programmes/reschedule', p.officer.a, { programme: prg.id, day: day(46), start: '09:00', end: '12:00', reason: 'Clash' })).status, 409);
  const moved = await ok(req('/v1/institutional/programmes/reschedule', p.officer.a, { programme: prg.id, day: day(47), start: '09:00', end: '12:00', reason: 'Date change' }), 200);
  assert.equal(moved.programme.day, day(47));
  // Cancelling well ahead is a full refund due; the refund is recorded by the accountant for no more than is due.
  const cancelled = await ok(req('/v1/institutional/programmes/cancel', p.officer.a, { programme: prg.id, reason: 'Family request' }), 200);
  assert.equal(cancelled.refundDueMinor, 300_000);
  assert.equal((await req('/v1/institutional/programmes/refunds', p.accountant.a, { programme: prg.id, amount: 5000, mode: 'cash' })).status, 409);
  const refunded = await ok(req('/v1/institutional/programmes/refunds', p.accountant.a, { programme: prg.id, amount: 3000, mode: 'cash' }), 200);
  assert.equal(refunded.programme.status, 'cancelled');
  // Inside the full-refund window only the partial share is due (IN-1).
  const near = await booked(g, { day: day(10), start: '15:00', end: '18:00' });
  await ok(req('/v1/institutional/programmes/payments', p.accountant.a, { programme: near.id, kind: 'advance', amount: 2500, mode: 'cash' }), 200);
  assert.equal((await ok(req('/v1/institutional/programmes/cancel', p.officer.a, { programme: near.id, reason: 'Late cancel' }), 200)).refundDueMinor, 125_000);
  // Completing needs the day to have come.
  assert.equal((await req('/v1/institutional/programmes/complete', p.supervisor.a, { programme: other.id, note: 'Too early' })).status, 409);
});

test('tenant isolation: temple B cannot see, book into, or approve temple A halls', async () => {
  const w = await institutionalWorld({ activate: { mantapa: ['a', 'b'] } });
  const { ok, req, p, hall, book, day, h } = w;
  const a = await hall({}, 'a'), b = await hall({}, 'b');
  await ok(book(a));
  // Temple B's people cannot read, book into or approve temple A's records.
  assert.equal((await req('/v1/institutional/mantapa', p.officer.b)).status, 200);
  const view = (await ok(req('/v1/institutional/mantapa', p.officer.b), 200));
  assert.ok(!JSON.stringify(view).includes(a.id));
  assert.ok(JSON.stringify(view).includes(b.id));
  assert.equal((await book(a, {}, p.officer.b)).status, 403);
  assert.equal((await req('/v1/institutional/halls?id=' + a.id, p.officer.b)).status === 200, false);
  assert.equal((await req('/v1/institutional/halls/decide', p.approver.b, { hall: a.id, decision: 'approve', reason: 'Cross temple' })).status, 403);
  void day; void h;
});

test('a disabled temple can prepare setup but records and publishes nothing, and refusals are audited', async () => {
  const { req, p, hall, book, day, events } = await institutionalWorld({ activate: { mantapa: ['a'] } });
  await hall({});
  // Temple B has the capability off: setup can be prepared and approved, but nothing can be booked, paid or published.
  const proposed = await req('/v1/institutional/halls', p.officer.b, { requestKey: 'x-key-000001', code: 'OFFB', name: 'Off hall', capacity: 100, tariff: 100 });
  assert.equal(proposed.status, 201, proposed.text);
  const hallB = proposed.json().hall;
  assert.equal((await req('/v1/institutional/halls/decide', p.approver.b, { hall: hallB.id, decision: 'approve', reason: 'Setup only' })).status, 200);
  const booking = await book({ id: hallB.id }, { day: day(10), guests: 40 }, p.officer.b);
  assert.equal(booking.status, 409, booking.text);
  assert.match(booking.json().error, /module_not_active/);
  const refused = (await events()).filter(e => e.outcome !== 'allowed' && e.action === 'institutional.programme.book');
  assert.ok(refused.length > 0);
  // Nothing is public at B, and no public card can be authored for a hall.
});

test('a temple blackout day and an approved festival block bookings (scheduling reuse of module 11 and module 13), with the hall free on other days', async () => {
  const f = await festivalWorld();
  await f.w.setModule('a', 'rituals', 'active');
  await f.w.setModule('a', 'mantapa', 'active');
  const { ok, req, p } = f;
  const proposed = (await ok(req('/v1/institutional/halls', p.officer.a, { requestKey: f.w.next('hal'), code: 'FEST', name: 'Festival hall', capacity: 300, tariff: 10000 }))).hall;
  await ok(req('/v1/institutional/halls/decide', p.approver.a, { hall: proposed.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  const body = (day: string, extra: Record<string, unknown> = {}) => ({ hall: proposed.id, requestKey: f.w.next('prg'), kind: 'cultural', day, start: '10:00', end: '12:00', title: 'Synthetic programme', organiserName: 'Synthetic Organiser', organiserPhone: '9000012345', guests: 50, ...extra });
  // A blackout declared by the executive officer (module 11) blocks the day.
  await ok(req('/v1/rituals/blackouts', p.officer.a, { requestKey: f.w.next('blk'), day: f.day(9), category: 'shuddhi', reason: 'Shuddhi closure (synthetic)' }));
  const black = await req('/v1/institutional/programmes', p.officer.a, body(f.day(9)));
  assert.equal(black.status, 409, black.text); assert.equal(black.json().error, 'blackout_day');
  // An approved festival plan (module 13) covers days 4 and 5: both are blocked, the day after is free.
  await f.approved();
  for (const n of [4, 5]) { const r = await req('/v1/institutional/programmes', p.officer.a, body(f.day(n))); assert.equal(r.status, 409, r.text); assert.equal(r.json().error, 'festival_day'); }
  await ok(req('/v1/institutional/programmes', p.officer.a, body(f.day(6))));
  const refused = (await f.h.events()).filter(e => e.action === 'institutional.programme.book' && e.outcome !== 'allowed').map(e => e.reason);
  assert.ok(refused.includes('blackout_day') && refused.includes('festival_day'), 'both refusals are on the audit trail');
});

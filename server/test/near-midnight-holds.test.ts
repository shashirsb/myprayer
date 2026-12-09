// M03-06: slot holds that cross IST midnight (and the IST new year) at fixed instants. Synthetic data, in-memory demo stores.
// IST is UTC+05:30, so 00:00 IST on 1 January 2027 is 2026-12-31T18:30:00Z: the UTC date does not change at IST midnight.
// Every check runs on a frozen clock; no wall-clock time is read.
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyChain } from '../src/evidence.ts';
import { localDay } from '../src/ticketing.ts';
import { bookingWorld } from './booking-world.ts';

const ist = (local: string) => Date.parse(local + '+05:30');
const BEFORE_MIDNIGHT = ist('2026-12-31T23:55:00');   // = 2026-12-31T18:25:00Z
const MIDNIGHT = ist('2027-01-01T00:00:00');          // = 2026-12-31T18:30:00Z
// The counter board as the cashier's /counter page reads it (same service call, same session).
const board_ = (w: Awaited<ReturnType<typeof bookingWorld>>) => w.h.slots.counterBoard(w.cashier.a.slice(w.cashier.a.indexOf('=') + 1)) as Promise<any>;

test('M03-06 fixed instants: a hold made at 23:55 IST lives until 00:05 IST next day; payment before expiry books into the new IST year, at expiry it never does', async () => {
  const w = await bookingWorld({ startAt: BEFORE_MIDNIGHT, capacity: 3 });
  const { h } = w;
  assert.equal(localDay(h.clock()), '2026-12-31');
  assert.equal(w.day(1), '2027-01-01');
  const slotA = w.slot.a;   // 2027-01-01 06:00–07:00 IST
  assert.equal(w.slotOf(slotA).date, '2027-01-01');

  const first = await w.hold('a', 1);
  const second = await w.hold('a', 1);
  const unordered = await w.hold('a', 1);
  assert.equal(first.expiresAt, '2026-12-31T18:35:00.000Z', 'expiry is 600 s after the hold: 00:05 IST on 1 January');
  assert.equal(w.slotOf(slotA).held, 3);

  // 23:59:59.999 IST: board (today = 31 Dec) lists tomorrow's slot as full; both holds active and not expired.
  h.freeze(MIDNIGHT - 1);
  let board = await board_(w);
  assert.equal(board.slots.find((s: { slot: string }) => s.slot === slotA)?.remaining, 0);
  assert.ok(board.holds.every((x: { expired: boolean }) => !x.expired));
  // 00:00:00 IST: the IST day turns; the slot (now today) stays on the board and holds stay active.
  h.freeze(MIDNIGHT);
  assert.equal(localDay(h.clock()), '2027-01-01');
  board = await board_(w);
  assert.equal(board.slots.find((s: { slot: string }) => s.slot === slotA)?.remaining, 0, 'slot still listed after IST midnight');
  assert.equal(board.holds.length, 3);
  assert.equal(await h.slots.expireDue(), 0, 'nothing expires at IST midnight itself');

  // 00:04:59.999 IST: the first hold is ordered and captured; receipt numbering follows the IST year (2027), not the UTC date (still 2026).
  h.freeze(ist('2027-01-01T00:04:59.999'));
  const cashier = w.cashier.a;
  const order1 = await w.order('a', first.id);
  const captured = await w.capture('a', order1);
  assert.equal(captured.status, 200, captured.raw);
  const receipt = w.receipts('a').at(-1)!;
  assert.equal(receipt.series, 'TKT-2027');
  // An order for the second hold is opened in time but paid only at the expiry instant.
  const order2 = await w.order('a', second.id);

  // 00:05:00.000 IST exactly: the second and third holds have expired. A new order is refused, the late capture never books, the sweep returns the place once.
  h.freeze(ist('2027-01-01T00:05:00'));
  board = await board_(w);
  const row = board.holds.find((x: { id: string }) => x.id === second.id);
  assert.equal(row?.expired, true, 'board flags the lapsed hold');
  assert.equal(board.slots.find((s: { slot: string }) => s.slot === slotA)?.remaining, 2, 'counter board counts the lapsed places as available, like public availability');
  assert.equal((await w.h.request(`/v1/public/temples/${w.code('a')}/availability?date=2027-01-01`)).json().slots[0].remaining, 2);
  assert.equal((await h.request('/v1/ticketing/orders', cashier, { hold: unordered.id })).json().error, 'hold_not_active', 'no new order on an expired hold');
  const late = await w.capture('a', order2);
  assert.ok(late.status >= 200, late.raw);
  assert.equal(w.slotOf(slotA).booked, 1);
  assert.equal(await h.slots.expireDue(), 2);
  assert.equal(await h.slots.expireDue(), 0, 'expires once');
  assert.deepEqual([w.slotOf(slotA).held, w.slotOf(slotA).booked], [0, 1]);
  assert.equal(h.slotStore.holdsById.get(second.id)!.status, 'expired');
  assert.equal(h.slotStore.holdsById.get(unordered.id)!.status, 'expired');
  // The freed places can be held again after midnight without overselling.
  const again = await w.hold('a', 2);
  assert.equal(again.expiresAt, '2026-12-31T18:45:00.000Z');
  assert.equal((await h.request('/v1/ticketing/holds', cashier, { slot: slotA, quantity: 1, requestKey: 'midnight-over-1' })).json().error, 'slot_sold_out');
  const events = await h.events();
  assert.equal(events.filter(e => e.action === 'ticketing.hold.expire' && e.record === second.id).length, 1);
  assert.equal(verifyChain(events).ok, true);
});

test('M03-06 fixed instants: a slot starting at 00:00 IST caps hold expiry at its start; at midnight it closes to holds and the sweep releases the place once', async () => {
  const w = await bookingWorld({ startAt: ist('2026-12-31T23:50:00'), capacity: 3 });
  const { h } = w;
  const midnightSlot = await w.slotFor('a', 3, '00:00');   // 2027-01-01 00:00–07:00 IST
  assert.equal(w.slotOf(midnightSlot).startsAt, new Date(MIDNIGHT).toISOString());
  h.freeze(ist('2026-12-31T23:58:00'));
  const held = await w.hold('a', 2, midnightSlot);
  assert.equal(held.expiresAt, new Date(MIDNIGHT).toISOString(), 'a hold never outlives the slot start');
  // Released at 23:59 IST: one place back, exactly once.
  const extra = await w.hold('a', 1, midnightSlot);
  h.freeze(ist('2026-12-31T23:59:00'));
  const rel = await h.request('/v1/ticketing/holds/release', w.cashier.a, { hold: extra.id, reason: 'Devotee left before midnight' });
  assert.equal(rel.status, 200, rel.text);
  assert.equal((await h.request('/v1/ticketing/holds/release', w.cashier.a, { hold: extra.id, reason: 'Twice' })).json().error, 'hold_not_active');
  assert.equal(w.slotOf(midnightSlot).held, 2);
  // 23:59:59.999: still offered on the public page and on the board.
  h.freeze(MIDNIGHT - 1);
  assert.equal((await h.request(`/v1/public/temples/${w.code('a')}/availability?date=2027-01-01`)).json().slots.length, 2);
  assert.ok((await board_(w)).slots.some((s: { slot: string }) => s.slot === midnightSlot));
  // 00:00:00: started. No hold, no order, gone from public and board; the sweep returns the two held places once.
  h.freeze(MIDNIGHT);
  assert.equal((await h.request('/v1/ticketing/holds', w.cashier.a, { slot: midnightSlot, quantity: 1, requestKey: 'midnight-start-1' })).json().error, 'slot_started');
  assert.equal((await h.request('/v1/ticketing/orders', w.cashier.a, { hold: held.id })).json().error, 'hold_not_active');
  assert.ok(!(await board_(w)).slots.some((s: { slot: string }) => s.slot === midnightSlot));
  assert.equal((await h.request(`/v1/public/temples/${w.code('a')}/availability?date=2027-01-01`)).json().slots.length, 1, 'only the 06:00 slot remains');
  assert.equal(await h.slots.expireDue(), 1);
  assert.equal(w.slotOf(midnightSlot).held, 0);
  // A slot for 31 December can no longer be created at 00:00:30 on 1 January (past IST day).
  h.freeze(MIDNIGHT + 30_000);
  assert.equal((await h.request('/v1/ticketing/slots', w.officer.a, { item: w.item.a, date: '2026-12-31', start: '23:00', end: '23:30', capacity: '1' })).status, 400);
  assert.equal(verifyChain(await h.events()).ok, true);
});

// Shared setup for booking tests: two active temples, an approved local darshan in each with its own price, a slot, counter sessions.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { demoApprover, demoCatalogueReviewer, demoLogin } from '../dev/demo.ts';
import { signCallback } from '../src/bookings.ts';
import { currentSubmission } from '../src/offerings.ts';
import { localDay } from '../src/ticketing.ts';
import { harness } from './demo-harness.ts';

export type T = 'a' | 'b';
// `gate: true` lays the world out for admission tests: the clock starts frozen at 04:00 IST on the next IST day and the slots are that same
// day 06:00–07:00, so the 4-hour sessions are still valid when the admission window opens; `toWindow()` then moves the clock into it.
export async function bookingWorld(options: { capacity?: number; startAt?: number; gate?: boolean; agentTimings?: object } = {}) {
  if (options.gate) options = { ...options, startAt: Date.parse(localDay(new Date(Date.now() + 86400_000)) + 'T04:00:00+05:30') };
  const h = await harness(options);
  await h.enable('syn-temple-a', 'active', ['darshan', 'seva']);
  await h.enable('syn-temple-b', 'configuring', ['darshan', 'seva']);
  await h.enable('syn-temple-b', 'active', ['darshan', 'seva']);
  const day = (n: number) => localDay(new Date(h.clock().getTime() + n * 86400_000));
  const officer = { a: await h.signIn(demoLogin, 'executive-officer@temple-a'), b: await h.signIn(demoLogin, 'executive-officer@temple-b') };
  const admin = { a: await h.signIn(demoApprover, 'appointed-administrator@temple-a'), b: await h.signIn(demoApprover, 'appointed-administrator@temple-b') };
  const cashier = { a: await h.signIn(demoLogin, 'cashier@temple-a'), b: await h.signIn(demoLogin, 'cashier@temple-b') };
  const reviewer = await h.signIn(demoCatalogueReviewer, 'catalogue-reviewer@syn-state@syn-dist-1');
  const code = (t: T) => h.registryStore.temples.get('syn-temple-' + t)!.registryCode;
  const price = async (t: T, item: string, amount: string, effectiveOn = day(0)) => {
    const proposed = await h.request('/v1/ticketing/tariffs', officer[t], { item, amount, effectiveOn, reason: 'Synthetic rate' });
    assert.equal(proposed.status, 201, proposed.text);
    assert.equal((await h.request('/v1/ticketing/tariffs/approve', admin[t], { tariff: proposed.json().tariff.id, reason: 'Synthetic decision' })).status, 200);
  };
  const offering = async (t: T, name: string, amount: string) => {
    const item = (await h.request('/v1/ticketing/items', officer[t], { name, kind: 'darshan' })).json().item.id as string;
    await price(t, item, amount);
    await h.request('/v1/catalogue/offerings/submit', officer[t], { item, reason: 'Synthetic submission' });
    const decided = await h.request('/v1/catalogue/offerings/review', reviewer, { item, decision: 'approve', reason: 'Synthetic review', submission: currentSubmission(h.ticketingStore.items.get(item)!) });
    assert.equal(decided.status, 200, decided.text);
    return item;
  };
  const item = { a: await offering('a', 'Morning Darshan', '30'), b: await offering('b', 'Morning Darshan', '60') };
  const slotFor = async (t: T, capacity = options.capacity ?? 5, start = '06:00') => {
    const created = await h.request('/v1/ticketing/slots', officer[t], { item: item[t], date: day(options.gate ? 0 : 1), start, end: '07:00', capacity: String(capacity) });
    assert.equal(created.status, 201, created.text);
    return created.json().slot.id as string;
  };
  const slot = { a: await slotFor('a'), b: await slotFor('b') };
  let n = 0;
  const hold = async (t: T, quantity = 1, slotId = slot[t]) => {
    const r = await h.request('/v1/ticketing/holds', cashier[t], { slot: slotId, quantity, requestKey: 'bk-' + (++n) + '-' + t + '-key' });
    assert.equal(r.status, 201, r.text);
    return r.json().hold as { id: string; totalMinor: number; unitAmountMinor: number; expiresAt: string };
  };
  const order = async (t: T, holdId: string) => {
    const r = await h.request('/v1/ticketing/orders', cashier[t], { hold: holdId });
    assert.equal(r.status, 201, r.text);
    return r.json().order as { id: string; amountMinor: number; status: string; holdId: string };
  };
  // A signed callback exactly as the simulator would post it, delivered over HTTP (no session, no browser origin).
  const callback = (fields: Record<string, unknown>, options: { secret?: string; signature?: string } = {}) => {
    const raw = JSON.stringify({ eventId: 'evt_' + randomUUID().replaceAll('-', ''), currency: 'INR', status: 'captured', occurredAt: h.clock().toISOString(), ...fields });
    return h.post('/v1/payments/simulator/callback', raw, { 'x-myprayer-signature': options.signature ?? signCallback(options.secret ?? h.bookingSecrets.paymentSecret, raw) })
      .then(r => ({ ...r, raw }));
  };
  const capture = (t: T, o: { id: string; amountMinor: number }, extra: Record<string, unknown> = {}) => callback({ orderId: o.id, temple: code(t), amountMinor: o.amountMinor, ...extra });
  const slotOf = (id: string) => h.slotStore.slotsById.get(id)!;
  const receipts = (t: T) => [...h.bookingStore.receiptsById.values()].filter(r => r.institution === 'syn-temple-' + t).sort((x, y) => x.seq - y.seq);
  // Admission tests (`gate: true`): move the clock to `offsetMs` after the booked slot's start; the window opens at the start (IST).
  const toWindow = (offsetMs = 60_000, slotId = slot.a) => h.freeze(Date.parse(slotOf(slotId).startsAt) + offsetMs);
  return { h, day, officer, admin, cashier, reviewer, code, price, item, slot, slotFor, hold, order, callback, capture, slotOf, receipts, toWindow };
}

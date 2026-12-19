// Temple-owned IST slots, capacity and expiring holds (synthetic data, in-memory demo stores).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoCatalogueReviewer, demoLogin } from '../dev/demo.ts';
import { verifyChain } from '../src/evidence.ts';
import { currentSubmission } from '../src/offerings.ts';
import { localDay } from '../src/ticketing.ts';
import { NO_LIMIT, startInstant } from '../src/slots.ts';
import { harness } from './demo-harness.ts';

type T = 'a' | 'b';
async function world(options: { startAt?: number } = {}) {
  const h = await harness(options);
  await h.enable('syn-temple-a', 'active', ['darshan', 'seva']);
  await h.enable('syn-temple-b', 'configuring', ['darshan', 'seva']);
  await h.enable('syn-temple-b', 'active', ['darshan', 'seva']);
  // Days count from when the world was made, so a test that advances the clock near midnight IST keeps the same dates.
  const startedAt = h.clock().getTime();
  const day = (offset: number) => localDay(new Date(startedAt + offset * 86400_000));
  const officer = { a: await h.signIn(demoLogin, 'executive-officer@temple-a'), b: await h.signIn(demoLogin, 'executive-officer@temple-b') };
  const admin = { a: await h.signIn(demoApprover, 'appointed-administrator@temple-a'), b: await h.signIn(demoApprover, 'appointed-administrator@temple-b') };
  const cashier = { a: await h.signIn(demoLogin, 'cashier@temple-a'), b: await h.signIn(demoLogin, 'cashier@temple-b') };
  const reviewer = await h.signIn(demoCatalogueReviewer, 'catalogue-reviewer@syn-state@syn-dist-1');
  const code = (t: T) => h.registryStore.temples.get('syn-temple-' + t)!.registryCode;
  const price = async (t: T, item: string, amount: string, effectiveOn = day(0)) => {
    const proposed = await h.request('/v1/ticketing/tariffs', officer[t], { item, amount, effectiveOn, reason: 'Synthetic rate' });
    assert.equal(proposed.status, 201, proposed.text);
    assert.equal((await h.request('/v1/ticketing/tariffs/approve', admin[t], { tariff: proposed.json().tariff.id, reason: 'Synthetic decision' })).status, 200);
    return proposed.json().tariff.id as string;
  };
  // An approved local offering with an effective price.
  const offering = async (t: T, name: string, amount: string, kind = 'darshan', approve = true) => {
    const item = (await h.request('/v1/ticketing/items', officer[t], { name, kind })).json().item.id as string;
    await price(t, item, amount);
    await h.request('/v1/catalogue/offerings/submit', officer[t], { item, reason: 'Synthetic submission' });
    if (approve) {
      const decided = await h.request('/v1/catalogue/offerings/review', reviewer, { item, decision: 'approve', reason: 'Synthetic review',
        submission: currentSubmission(h.ticketingStore.items.get(item)!) });
      assert.equal(decided.status, 200, decided.text);
    }
    return item;
  };
  const slot = async (t: T, item: string, capacity: number, date = day(1), start = '06:00', end = '07:00') => {
    const created = await h.request('/v1/ticketing/slots', officer[t], { item, date, start, end, capacity: String(capacity) });
    assert.equal(created.status, 201, created.text);
    return created.json().slot.id as string;
  };
  let n = 0;
  const hold = (t: T, slotId: string, quantity = 1, requestKey = 'req-' + (++n) + '-' + t + '-key') =>
    h.request('/v1/ticketing/holds', cashier[t], { slot: slotId, quantity, requestKey });
  const held = (slotId: string) => h.slotStore.slotsById.get(slotId)!.held;
  const availability = async (t: T, date = day(1)) => (await h.request(`/v1/public/temples/${code(t)}/availability?date=${date}`)).json();
  return { h, day, officer, admin, cashier, reviewer, code, price, offering, slot, hold, held, availability };
}

test('slots: the EO configures slots for its own temple in IST; invalid, duplicate, cross-temple and unauthorized requests are refused and audited', async () => {
  const w = await world();
  const { h } = w;
  const a = await w.offering('a', 'Morning Darshan', '30'), b = await w.offering('b', 'Morning Darshan', '60');
  const slotA = await w.slot('a', a, 2);
  assert.equal(h.slotStore.slotsById.get(slotA)!.institution, 'syn-temple-a');
  assert.equal(h.slotStore.slotsById.get(slotA)!.itemId, a);
  const bad = async (body: object) => (await h.request('/v1/ticketing/slots', w.officer.a, { item: a, date: w.day(1), start: '08:00', end: '09:00', capacity: '5', ...body })).status;
  assert.equal(await bad({ date: w.day(-1) }), 400, 'past date');
  assert.equal(await bad({ end: '07:30' }), 400, 'end before start');
  assert.equal(await bad({ capacity: '0' }), 400);
  assert.equal(await bad({ start: '25:00' }), 400);
  assert.equal(await bad({ start: '06:00', end: '07:00' }), 409, 'duplicate start for the same offering');
  const foreign = await h.request('/v1/ticketing/slots', w.officer.a, { item: b, date: w.day(1), start: '06:00', end: '07:00', capacity: '5' });
  const missing = await h.request('/v1/ticketing/slots', w.officer.a, { item: '00000000-0000-4000-8000-000000000000', date: w.day(1), start: '06:00', end: '07:00', capacity: '5' });
  assert.deepEqual([foreign.status, foreign.text], [missing.status, missing.text]);
  assert.equal((await h.request('/v1/ticketing/slots', w.cashier.a, { item: a, date: w.day(1), start: '10:00', end: '11:00', capacity: '5' })).status, 403, 'a cashier cannot configure slots');
  assert.equal((await h.request('/temple?area=tariff&view=slot&slot=' + slotA, w.officer.b)).status, 403, 'another temple cannot read the slot');
  // Capacity cannot drop below what is held.
  assert.equal((await w.hold('a', slotA, 2)).status, 201);
  const shrink = await h.request('/v1/ticketing/slots/update', w.officer.a, { slot: slotA, capacity: '1', reason: 'Shrink' });
  assert.deepEqual([shrink.status, shrink.json().error], [409, 'capacity_below_held']);
  assert.equal((await h.request('/v1/ticketing/slots/update', w.officer.a, { slot: slotA, capacity: '4', reason: 'Grow' })).status, 200);
  const all = await h.events();
  assert.ok(all.some(e => e.action === 'ticketing.slot.create' && e.outcome === 'allowed' && e.detail?.capacity === 2 && e.institution === 'syn-temple-a'));
  assert.ok(all.some(e => e.action === 'ticketing.slot.update' && e.reason === 'capacity_below_held'));
  assert.ok(all.some(e => e.action === 'ticketing.slot.create' && e.detail?.crossTenant === true && e.institution === 'syn-temple-a' && !e.record));
});

test('two temples, identical item name and time: independent prices and inventory; public availability shows only approved public fields', async () => {
  const w = await world();
  const a = await w.offering('a', 'Morning Darshan', '30'), b = await w.offering('b', 'Morning Darshan', '60');
  const slotA = await w.slot('a', a, 2), slotB = await w.slot('b', b, 5);
  const first = await w.hold('a', slotA, 1);
  assert.equal(first.status, 201);
  assert.deepEqual([first.json().hold.unitAmountMinor, first.json().hold.totalMinor], [3000, 3000]);
  const pa = await w.availability('a'), pb = await w.availability('b');
  assert.deepEqual(pa.slots, [{ name: 'Morning Darshan', kind: 'darshan', date: w.day(1), start: '06:00', end: '07:00', remaining: 1, amountMinor: 3000 }]);
  assert.deepEqual(pb.slots, [{ name: 'Morning Darshan', kind: 'darshan', date: w.day(1), start: '06:00', end: '07:00', remaining: 5, amountMinor: 6000 }]);
  assert.ok(!JSON.stringify(pa).includes(slotA) && !JSON.stringify(pa).includes(a), 'no internal IDs in public availability');
  // Cross-tenant hold by reference answers like a missing slot and changes nothing.
  const foreign = await w.hold('a', slotB, 1);
  const missing = await w.hold('a', '00000000-0000-4000-8000-000000000000', 1);
  assert.deepEqual([foreign.status, foreign.text], [missing.status, missing.text]);
  assert.equal(w.held(slotB), 0);
  const auditorA = await w.h.signIn(demoLogin, 'auditor@temple-a');
  const pack = (await w.h.request('/v1/audit/pack', auditorA)).text;
  for (const secret of [slotB, b, 'syn-temple-b', '"amountMinor":6000', '"unitAmountMinor":6000']) assert.ok(!pack.includes(secret), secret);
});

test('last-place contention: concurrent holds never oversell; exactly the remaining places are granted and every refusal is audited', async () => {
  const w = await world();
  const a = await w.offering('a', 'Last place darshan', '30');
  const slotA = await w.slot('a', a, 3);
  assert.equal((await w.hold('a', slotA, 2)).status, 201);
  const results = await Promise.all(Array.from({ length: 8 }, () => w.hold('a', slotA, 1)));
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409, 409, 409, 409, 409, 409, 409]);
  assert.ok(results.filter(r => r.status === 409).every(r => r.json().error === 'slot_sold_out'));
  assert.equal(w.held(slotA), 3);
  assert.equal([...w.h.slotStore.holdsById.values()].filter(x => x.slotId === slotA && x.status === 'active').reduce((s, x) => s + x.quantity, 0), 3);
  assert.equal((await w.h.events()).filter(e => e.action === 'ticketing.hold.create' && e.reason === 'slot_sold_out').length, 7);
  assert.equal((await w.availability('a')).slots[0].remaining, 0);
});

test('idempotent retries: same key and payload returns the same hold once; a changed payload with the same key is refused; concurrent duplicates count once', async () => {
  const w = await world();
  const a = await w.offering('a', 'Retry darshan', '30');
  const slotA = await w.slot('a', a, 10);
  const first = await w.hold('a', slotA, 2, 'retry-key-0001');
  const again = await w.hold('a', slotA, 2, 'retry-key-0001');
  assert.deepEqual([first.status, again.status, again.json().replayed], [201, 200, true]);
  assert.equal(again.json().hold.id, first.json().hold.id);
  const changed = await w.hold('a', slotA, 3, 'retry-key-0001');
  assert.deepEqual([changed.status, changed.json().error], [409, 'request_key_reused']);
  assert.equal(w.held(slotA), 2);
  const burst = await Promise.all(Array.from({ length: 5 }, () => w.hold('a', slotA, 1, 'retry-key-0002')));
  assert.equal(new Set(burst.map(r => r.json().hold.id)).size, 1);
  assert.deepEqual(burst.map(r => r.status).sort(), [200, 200, 200, 200, 201]);
  assert.equal(w.held(slotA), 3);
  // The same key in another temple is a different request (keys are scoped per temple).
  const b = await w.offering('b', 'Retry darshan', '60');
  const slotB = await w.slot('b', b, 10);
  assert.equal((await w.hold('b', slotB, 1, 'retry-key-0001')).status, 201);
  const events = await w.h.events();
  assert.equal(events.filter(e => e.action === 'ticketing.hold.create' && e.outcome === 'allowed' && e.detail?.replay === true).length, 5);
  assert.equal(events.filter(e => e.action === 'ticketing.hold.create' && e.reason === 'request_key_reused').length, 1);
});

test('expiry and release: each hold closes once and returns its places once; expiry races with release; expired places can be held again without overselling', async () => {
  const w = await world();
  const a = await w.offering('a', 'Expiring darshan', '30');
  const slotA = await w.slot('a', a, 2);
  const one = (await w.hold('a', slotA, 1)).json().hold, two = (await w.hold('a', slotA, 1)).json().hold;
  assert.equal(w.held(slotA), 2);
  assert.equal((await w.hold('a', slotA, 1)).json().error, 'slot_sold_out');
  w.h.advance(601_000);   // past the 600 s hold
  assert.equal((await w.availability('a')).slots[0].remaining, 2, 'lapsed holds already count as available');
  // Expiry sweep and a release race on the same hold: exactly one closes it.
  const [swept, released] = await Promise.all([w.h.slots.expireDue(), w.h.request('/v1/ticketing/holds/release', w.cashier.a, { hold: one.id, reason: 'Devotee left' })]);
  assert.equal(swept + (released.status === 200 ? 1 : 0), 2, 'two holds closed in total');
  assert.equal(w.held(slotA), 0, 'each place returned once');
  assert.equal(await w.h.slots.expireDue(), 0, 'a second sweep does nothing');
  assert.equal((await w.h.request('/v1/ticketing/holds/release', w.cashier.a, { hold: two.id, reason: 'Too late' })).json().error, 'hold_not_active');
  // Refill to capacity; let it lapse; a new hold sweeps first, then takes the place. No oversell.
  await w.hold('a', slotA, 2);
  w.h.advance(601_000);
  assert.equal((await w.hold('a', slotA, 2)).status, 201);
  assert.equal(w.held(slotA), 2);
  const closed = [...w.h.slotStore.holdsById.values()].filter(x => x.slotId === slotA && x.status !== 'active');
  assert.equal(closed.length, 3);
  const events = await w.h.events();
  const expiries = events.filter(e => e.action === 'ticketing.hold.expire');
  assert.ok(expiries.every(e => e.actor === 'system:hold-expiry' && e.institution === 'syn-temple-a'));
  assert.equal(new Set(expiries.map(e => e.record)).size, expiries.length, 'no hold expired twice');
  assert.equal(verifyChain(events).ok, true);
});

test('price snapshot: a hold keeps the tariff it was created with; the slot-date rule picks the tariff; later approvals never reprice existing holds', async () => {
  const w = await world();
  const a = await w.offering('a', 'Priced darshan', '30');
  const slotD1 = await w.slot('a', a, 10, w.day(1)), slotD3 = await w.slot('a', a, 10, w.day(3));
  const early = (await w.hold('a', slotD1, 2)).json().hold;
  assert.deepEqual([early.unitAmountMinor, early.totalMinor, early.effectiveOn], [3000, 6000, w.day(0)]);
  // A tariff effective from the slot date applies to new holds for that slot; one effective after it does not.
  await w.price('a', a, '35', w.day(1));
  await w.price('a', a, '40', w.day(2));
  const onD1 = (await w.hold('a', slotD1, 1)).json().hold, onD3 = (await w.hold('a', slotD3, 1)).json().hold;
  assert.deepEqual([onD1.unitAmountMinor, onD1.effectiveOn], [3500, w.day(1)]);
  assert.deepEqual([onD3.unitAmountMinor, onD3.effectiveOn], [4000, w.day(2)]);
  const stored = w.h.slotStore.holdsById.get(early.id)!;
  assert.deepEqual([stored.unit.amountMinor, stored.totalMinor, stored.unit.rule], [3000, 6000, 'approved_at_hold_effective_on_or_before_slot_date']);
  assert.equal((await w.availability('a', w.day(1))).slots[0].amountMinor, 3500);
});

test('pending, suspended or kind-removed offerings take no new commitments; existing holds and slots are kept and can be released', async () => {
  const w = await world();
  const pending = await w.offering('a', 'Pending darshan', '30', 'darshan', false);
  const slotP = await w.slot('a', pending, 5);
  const refused = await w.hold('a', slotP, 1);
  assert.deepEqual([refused.status, refused.json().error], [409, 'offering_not_eligible']);
  assert.deepEqual((await w.availability('a')).slots, [], 'pending offerings have no public availability');
  assert.deepEqual((await w.h.events()).filter(e => e.reason === 'offering_not_eligible').at(-1)?.detail?.reasons, ['offering_not_approved']);

  const live = await w.offering('a', 'Live darshan', '30');
  const slotL = await w.slot('a', live, 5);
  const kept = (await w.hold('a', slotL, 2)).json().hold;
  await w.h.enable('syn-temple-a', 'active', ['seva']);   // darshan removed
  assert.equal((await w.hold('a', slotL, 1)).json().error, 'offering_not_eligible');
  assert.equal((await w.h.request('/v1/ticketing/slots', w.officer.a, { item: live, date: w.day(1), start: '09:00', end: '10:00', capacity: '5' })).json().error, 'service_kind_not_enabled');
  await w.h.enable('syn-temple-a', 'active', ['darshan', 'seva']);
  await w.h.enable('syn-temple-a', 'suspended', ['darshan', 'seva']);
  assert.equal((await w.hold('a', slotL, 1)).json().error, 'offering_not_eligible');
  assert.deepEqual((await w.availability('a')).slots, []);
  // Records are preserved for recovery: the slot and the hold still exist and the hold can be released.
  assert.equal(w.h.slotStore.holdsById.get(kept.id)!.status, 'active');
  assert.equal(w.held(slotL), 2);
  assert.equal((await w.h.request('/v1/ticketing/holds/release', w.cashier.a, { hold: kept.id, reason: 'Suspension recovery' })).status, 200);
  assert.equal(w.held(slotL), 0);
  assert.match((await w.h.request('/temple?area=tariff&view=slot&slot=' + slotL, w.officer.a)).text, /data-hold-status="released"/);
});

test('public booking closes at the IST start, counter holds close at the end and retries never renew', async () => {
  // The whole demo runs on a frozen clock: two hours before tomorrow's 06:00 IST slot.
  const tomorrow = localDay(new Date(Date.now() + 86400_000));
  const start = startInstant(tomorrow, '06:00').getTime();
  const w = await world({ startAt: start - 2 * 3600_000 });
  const { h } = w;
  assert.equal(w.day(1), localDay(new Date(start + 86400_000)), 'the world clock is the frozen one');
  const item = await w.offering('a', 'Boundary darshan', '30');
  const slotId = await w.slot('a', item, 5, tomorrow, '06:00', '07:00');
  assert.equal(h.slotStore.slotsById.get(slotId)!.startsAt, new Date(start).toISOString());
  const visible = async () => (await w.availability('a', tomorrow)).slots.length;

  const end = start + 3600_000;
  h.freeze(start - 1);
  assert.equal(await visible(), 1);
  h.freeze(start);
  assert.equal(await visible(), 0);
  assert.equal((await w.hold('a', slotId, 1, 'boundary-start-0001')).status, 201);
  h.freeze(end - 1);
  assert.equal(await visible(), 0);
  const before = await w.hold('a', slotId, 1, 'boundary-key-0001');
  assert.equal(before.status, 201, before.text);
  assert.equal(before.json().hold.expiresAt, new Date(end).toISOString());
  h.freeze(end);
  const at = await w.hold('a', slotId, 1, 'boundary-key-0002');
  assert.deepEqual([at.status, at.json().error], [409, 'slot_ended']);
  h.freeze(end + 1);
  assert.equal((await w.hold('a', slotId, 1, 'boundary-key-0003')).json().error, 'slot_ended');
  // Creating a slot that has already started (same date, earlier time) is refused too.
  assert.equal((await h.request('/v1/ticketing/slots', w.officer.a, { item, date: tomorrow, start: '05:00', end: '05:30', capacity: '5' })).status, 400);

  // A retry of the earlier request returns the same hold with the same expiry: no renewal, no new commitment.
  const retry = await w.hold('a', slotId, 1, 'boundary-key-0001');
  assert.deepEqual([retry.status, retry.json().replayed, retry.json().hold.id, retry.json().hold.expiresAt], [200, true, before.json().hold.id, new Date(end).toISOString()]);
  assert.equal(w.held(slotId), 1);
  // Recoverable: the hold is still on record and visible to staff; the sweep closes it once (its expiry was the end) and returns the place once.
  assert.match((await h.request('/temple?area=tariff&view=slot&slot=' + slotId, w.officer.a)).text, /data-hold-status="active"/);
  assert.equal(await h.slots.expireDue(), 1);
  assert.equal(await h.slots.expireDue(), 0);
  assert.equal(w.held(slotId), 0);
  const events = await h.events();
  assert.equal(events.filter(e => e.action === 'ticketing.hold.create' && e.reason === 'slot_ended').length, 2);
  assert.ok(events.some(e => e.action === 'ticketing.hold.expire' && e.record === before.json().hold.id));
});

test('whole-day slots: date only means 00:00–24:00 IST, blank limit means no limit, today is allowed during the day, and a limit can be set or cleared', async () => {
  const w = await world();
  const { h } = w;
  const a = await w.offering('a', 'Day Darshan', '20');
  const create = (body: object) => h.request('/v1/ticketing/slots', w.officer.a, { item: a, ...body });
  // Today: a timed slot that has already started is refused, the whole day is not.
  const today = await create({ date: w.day(0), capacity: '' });
  assert.equal(today.status, 201, today.text);
  const slot = h.slotStore.slotsById.get(today.json().slot.id)!;
  assert.deepEqual([slot.start, slot.end, slot.capacity, slot.status], ['00:00', '24:00', NO_LIMIT, 'open']);
  assert.equal(slot.endsAt, startInstant(w.day(1), '00:00').toISOString(), 'the whole day closes at the next midnight IST');
  assert.equal((await create({ date: w.day(0) })).status, 409, 'one whole day per date');
  assert.equal((await create({ date: w.day(1), start: '06:00' })).status, 400, 'a start without an end is refused');
  // An optional limit.
  const capped = await create({ date: w.day(2), capacity: '3' });
  assert.equal(capped.status, 201, capped.text);
  const cappedId = capped.json().slot.id;
  assert.equal((await w.hold('a', cappedId, 3)).status, 201);
  assert.equal((await w.hold('a', cappedId, 1)).status, 409, 'the limit is enforced');
  // Clearing the limit from the limit form (limit=set, blank) means no limit; a status change keeps the limit.
  assert.equal((await h.request('/v1/ticketing/slots/update', w.officer.a, { slot: cappedId, limit: 'set', capacity: '', reason: 'No cap needed' })).status, 200);
  assert.equal(h.slotStore.slotsById.get(cappedId)!.capacity, NO_LIMIT);
  assert.equal((await w.hold('a', cappedId, 10)).status, 201, 'no limit after clearing');
  assert.equal((await h.request('/v1/ticketing/slots/update', w.officer.a, { slot: cappedId, status: 'closed', reason: 'Closed for a festival' })).status, 200);
  assert.equal(h.slotStore.slotsById.get(cappedId)!.capacity, NO_LIMIT);
  // The page shows the date and "No limit", and the add form asks for the date only.
  const page = await h.request('/temple/catalogue/items/' + a + '/slots', w.officer.a);
  assert.equal(page.status, 200);
  assert.match(page.text, /Whole day/);
  assert.match(page.text, /No limit/);
  assert.match(page.text, /<details class="slot-times"><summary>Set times \(optional\)<\/summary>/);
  assert.match(page.text, /<input name="start" type="time"><\/label><label>End <input name="end" type="time"><\/label>/, 'times are optional, not required');
  // Optional times still make a timed slot.
  const timed = await create({ date: w.day(3), start: '06:00', end: '08:00', capacity: '' });
  assert.equal(timed.status, 201, timed.text);
  assert.deepEqual([h.slotStore.slotsById.get(timed.json().slot.id)!.start, h.slotStore.slotsById.get(timed.json().slot.id)!.end], ['06:00', '08:00']);
  assert.match(page.text, /name="capacity" inputmode="numeric" pattern="\[0-9\]\{1,5\}" placeholder="No limit">/);
  // The counter sees today's whole day with no limit.
  const counter = await h.request('/temple/counter', w.cashier.a);
  assert.match(counter.text, /Whole day/);
  assert.match(counter.text, /data-no-limit="true"/);
});

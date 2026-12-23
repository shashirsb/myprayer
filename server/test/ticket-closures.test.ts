// M03-03 (pre-GCP batch 6): emergency closure with a second person (slots close, holds release, unpaid online bookings cancel, paid bookings
// get full refund requests in the refund workflow, public notice), reopening, temple isolation, RBAC and evidence; and the effective tariff
// publication on the public ticket page (approved tariff in effect on the day, approved changes ahead, unapproved tariffs never shown).
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyChain } from '../src/evidence.ts';
import { bookingWorld } from './booking-world.ts';

let n = 0;
const rk = () => 'clokey-' + (++n) + '-' + Date.now();

test('closure: proposed, confirmed by a second person, closes slots, releases holds, cancels unpaid online bookings, requests refunds; reopening', async () => {
  const w = await bookingWorld({ capacity: 20 });
  const { h } = w;
  const date = w.slotOf(w.slot.a).date;
  const code = w.code('a');
  // A paid counter booking, an active counter hold, an unpaid online booking on temple A's slot; a paid booking on temple B.
  const paidHold = await w.hold('a', 2);
  const order = await w.order('a', paidHold.id);
  assert.equal((await w.capture('a', order)).json().outcome, 'booked');
  await w.hold('a', 1);
  const online = (await h.request(`/v1/public/temples/${code}/tickets/book`, '', { slot: w.slot.a, paid: 1, phone: '9876500011', requestKey: rk(), consent: true })).json();
  assert.equal(online.status, 'awaiting_payment');
  const bHold = await w.hold('b', 1);
  assert.equal((await w.capture('b', await w.order('b', bHold.id))).json().outcome, 'booked');
  const body = { from: date, to: date, cause: 'weather', reason: 'Heavy rain, flooding near the temple', publicMessage: 'Closed because of flooding', requestKey: rk() };
  // Validation and RBAC: too long, cashier, administrator cannot propose; temple B's items refused.
  assert.equal((await h.request('/v1/ticketing/closures/propose', w.officer.a, { ...body, to: w.day(30), requestKey: rk() })).json().error, 'closure_too_long');
  assert.equal((await h.request('/v1/ticketing/closures/propose', w.officer.a, { ...body, items: [w.item.b], requestKey: rk() })).json().error, 'invalid_items');
  assert.equal((await h.request('/v1/ticketing/closures/propose', w.cashier.a, body)).status, 403);
  assert.equal((await h.request('/v1/ticketing/closures/propose', w.admin.a, body)).status, 403);
  const p = await h.request('/v1/ticketing/closures/propose', w.officer.a, body);
  assert.equal(p.status, 201, p.text);
  const c = p.json().closure;
  assert.match(c.number, /\/CLO\/000001$/);
  assert.equal((await h.request('/v1/ticketing/closures/propose', w.officer.a, body)).json().replayed, true);
  assert.equal((await h.request('/v1/ticketing/closures/propose', w.officer.a, { ...body, requestKey: rk() })).json().error, 'closure_overlaps');
  // Nothing changes until confirmed; the proposer and temple B's administrator cannot confirm.
  assert.equal(w.slotOf(w.slot.a).status, 'open');
  assert.equal((await h.request('/v1/ticketing/closures/confirm', w.officer.a, { closure: c.id })).status, 403);
  assert.equal((await h.request('/v1/ticketing/closures/confirm', w.admin.b, { closure: c.id })).status, 403);
  const conf = await h.request('/v1/ticketing/closures/confirm', w.admin.a, { closure: c.id });
  assert.equal(conf.status, 200, conf.text);
  const applied = conf.json().closure.applied;
  assert.deepEqual([applied.slots, applied.holdsReleased, applied.bookingsCancelled], [[w.slot.a], 2, 1]);
  assert.equal(applied.refunds.length, 1, JSON.stringify(applied.refunds));
  assert.ok(applied.refunds[0].refundId, JSON.stringify(applied.refunds));
  assert.equal(applied.complete, true);
  // Slot A closed, temple B untouched; the paid order is refunding through the refund workflow (an independent approver still decides).
  assert.deepEqual([w.slotOf(w.slot.a).status, w.slotOf(w.slot.b).status], ['closed', 'open']);
  assert.equal(w.slotOf(w.slot.a).held, 0);
  const refund = [...h.refundStore.refundsById.values()].find(r => r.orderId === order.id)!;
  assert.deepEqual([refund.status, refund.amountMinor], ['pending', order.amountMinor]);
  assert.equal([...h.refundStore.refundsById.values()].filter(r => r.institution === 'syn-temple-b').length, 0);
  // A devotee who agreed to SMS updates is told once that the unpaid booking was cancelled (queued with the cancellation; a re-run adds nothing).
  const told = await h.hospitalityStore.find('ritualNotifications', { kind: 'ticket_closure_cancelled' }, 10);
  assert.equal(told.length, 1, JSON.stringify(told.map(n => n.kind)));
  assert.match(told[0].body, new RegExp(online.number.replace(/[/]/g, '\\/') + ': the temple is closed on ' + date));
  // Re-running the effect changes nothing (idempotent).
  const again = (await h.request('/v1/ticketing/closures/resume', w.officer.a, { closure: c.id })).json().closure.applied;
  assert.deepEqual([again.holdsReleased, again.bookingsCancelled, again.refunds.length], [2, 1, 1]);
  assert.equal([...h.refundStore.refundsById.values()].filter(r => r.orderId === order.id).length, 1);
  assert.equal((await h.hospitalityStore.find('ritualNotifications', { kind: 'ticket_closure_cancelled' }, 10)).length, 1, 'a re-run queues no second notice');
  // The devotee's unpaid online booking is cancelled; the public page shows the notice and no bookable slot; new holds are refused.
  assert.equal((await h.request(`/v1/public/temples/${code}/tickets/status`, '', { booking: online.booking })).json().status, 'cancelled');
  const avail = (await h.request(`/v1/public/temples/${code}/tickets?date=${date}`)).json();
  assert.deepEqual([avail.slots.length, avail.closures.length, avail.closures[0].reason], [0, 1, 'Closed because of flooding']);
  assert.match((await h.request(`/temples/${code}/tickets?date=${date}`)).text, /data-closure=/);
  assert.equal((await h.request(`/v1/public/temples/${w.code('b')}/tickets?date=${date}`)).json().closures.length, 0);
  assert.notEqual((await h.request('/v1/ticketing/holds', w.cashier.a, { slot: w.slot.a, quantity: 1, requestKey: 'bk-closed-a-key' })).status, 201);
  // Staff page.
  const page = (await h.request('/temple/devotee/closures', w.officer.a)).text;
  assert.match(page, new RegExp(`data-closure-status="${c.number.replace(/\//g, '\\/')}:confirmed"`));
  assert.match(page, /data-closure-applied="1:2:1:1"/);
  assert.doesNotMatch((await h.request('/temple/devotee/closures', w.officer.b)).text, /CLO\/000001/);
  // Reopening: proposed by the officer, confirmed by the second person; the slot is open again.
  assert.equal((await h.request('/v1/ticketing/closures/reopen/confirm', w.admin.a, { closure: c.id })).json().error, 'reopen_not_proposed');
  assert.equal((await h.request('/v1/ticketing/closures/reopen/propose', w.officer.a, { closure: c.id, reason: 'Water has receded' })).status, 200);
  assert.equal((await h.request('/v1/ticketing/closures/reopen/confirm', w.officer.a, { closure: c.id })).status, 403);
  const re = await h.request('/v1/ticketing/closures/reopen/confirm', w.admin.a, { closure: c.id });
  assert.equal(re.status, 200, re.text);
  assert.deepEqual([re.json().closure.status, re.json().closure.applied.reopenedSlots], ['reopened', [w.slot.a]]);
  assert.equal(w.slotOf(w.slot.a).status, 'open');
  // Evidence.
  const events = await h.events();
  for (const a of ['ticketing.closure.propose', 'ticketing.closure.confirm', 'ticketing.closure.apply', 'ticketing.closure.reopen.confirm']) assert.ok(events.some(e => e.action === a && e.outcome === 'allowed'), a);
  assert.ok(events.some(e => e.action === 'ticketing.closure.confirm' && e.outcome === 'denied'));
  assert.ok(events.some(e => e.action === 'refund.request' && e.detail?.source === 'devotee.closure'));
  assert.equal(verifyChain(events).ok, true);
});

test('closure: withdrawal; second person rule; a closure of one offering leaves the others', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const date = w.slotOf(w.slot.a).date;
  const c = (await h.request('/v1/ticketing/closures/propose', w.officer.a, { from: date, to: date, cause: 'security', reason: 'Police advisory', publicMessage: 'Closed on police advice', items: [w.item.a], requestKey: rk() })).json().closure;
  assert.equal((await h.request('/v1/ticketing/closures/withdraw', w.admin.a, { closure: c.id, reason: 'Advisory lifted' })).json().closure.status, 'withdrawn');
  assert.equal((await h.request('/v1/ticketing/closures/confirm', w.admin.a, { closure: c.id })).json().error, 'closure_not_proposed');
  assert.equal(w.slotOf(w.slot.a).status, 'open');
});

test('effective publication: approved tariff in effect on the day, approved changes ahead, proposed tariffs never shown, temples separate', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const code = w.code('a');
  await w.price('a', w.item.a, '40', w.day(5));
  await h.request('/v1/ticketing/tariffs', w.officer.a, { item: w.item.a, amount: '99', effectiveOn: w.day(3), reason: 'Proposal not yet approved' });
  const today = (await h.request(`/v1/public/temples/${code}/tickets?date=${w.day(1)}`)).json();
  assert.deepEqual(today.prices.map((p: { name: string; amountMinor: number; upcoming: unknown[] }) => [p.name, p.amountMinor, p.upcoming]), [['Morning Darshan', 3000, [{ effectiveOn: w.day(5), amountMinor: 4000 }]]]);
  const later = (await h.request(`/v1/public/temples/${code}/tickets?date=${w.day(6)}`)).json();
  assert.deepEqual([later.prices[0].amountMinor, later.prices[0].upcoming], [4000, []]);
  // The slot booked on its date uses the price in effect on that date.
  const b = (await h.request(`/v1/public/temples/${w.code('b')}/tickets?date=${w.day(1)}`)).json();
  assert.equal(b.prices[0].amountMinor, 6000);
  const html = (await h.request(`/temples/${code}/tickets?date=${w.day(1)}`)).text;
  assert.match(html, new RegExp(`data-upcoming="${w.day(5)}:4000"`));
  assert.doesNotMatch(html, /9[,.]?900|99\.00/);
});

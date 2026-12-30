// Calendar and ritual fulfilment (module 11): a temple cancellation reaches the devotees who booked the seva. Cancelling a ritual closes the
// matching seva booking slot and opens a refund request for each paid booking through the existing refund workflow (independent approver,
// the local synthetic refund provider only), idempotently and with evidence; the refund approvers are notified; reconciliation shows every
// booking until it is refunded. Rescheduling a ritual with paid bookings is refused (CR-8). Clock: 2027-01-10 10:00 IST. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFinanceApprover, demoLogin, demoPriest, demoRegistryApprover, demoRegistryOperator } from '../dev/demo.ts';
import { fixtureSevas } from '../dev/rituals-demo.ts';
import { bookingWorld } from './booking-world.ts';
import { startAt } from './hospitality-world.ts';
import { checkTicketRefund } from './refund-steps.ts';

async function world() {
  const w = await bookingWorld({ capacity: 10, startAt });
  const { h } = w;
  h.advance(61_000);
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  for (const t of ['a', 'b']) {
    const p = await h.request('/v1/hospitality/module/propose', operator, { temple: 'syn-temple-' + t, module: 'rituals', state: 'active', reason: 'Synthetic module change' });
    assert.equal(p.status, 201, p.text);
    assert.equal((await h.request('/v1/hospitality/module/decide', approver, { change: p.json().change.id, decision: 'approve', reason: 'Synthetic approval' })).status, 200);
  }
  h.advance(61_000);
  const lead = { a: await h.signIn(demoLogin, 'ritual-lead@temple-a'), b: await h.signIn(demoLogin, 'ritual-lead@temple-b') };
  const priest = await h.signIn(demoPriest, 'ritual-worker@temple-a');
  const finance = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  const temples = ['a', 'b'].map(t => h.registryStore.temples.get('syn-temple-' + t)!).map(t => ({ id: t.id, stateScope: t.stateScope, jurisdiction: t.jurisdiction }));
  const fx = fixtureSevas(h.ticketingStore.items, temples, h.clock().toISOString());
  const rudra = fx['syn-temple-a']['Rudrabhisheka (synthetic)'];
  await w.price('a', rudra.id, '150');
  const slotAt = async (start: string, end: string) => {
    const r = await h.request('/v1/ticketing/slots', w.officer.a, { item: rudra.id, date: w.day(1), start, end, capacity: '10' });
    assert.equal(r.status, 201, r.text);
    return r.json().slot.id as string;
  };
  let k = 0;
  const paid = async (slot: string, quantity = 1) => {
    const held = await h.request('/v1/ticketing/holds', w.cashier.a, { slot, quantity, requestKey: 'rb-' + (++k) + '-hold-key' });
    assert.equal(held.status, 201, held.text);
    const order = (await h.request('/v1/ticketing/orders', w.cashier.a, { hold: held.json().hold.id })).json().order;
    assert.equal((await w.capture('a', order)).json().outcome, 'booked');
    return order as { id: string; amountMinor: number };
  };
  const schedule = async (start: string, durationMinutes: string) => {
    const r = await h.request('/v1/rituals/occurrences', lead.a, { requestKey: 'rit-' + (++k) + '-key-x', seva: rudra.id, date: w.day(1), start, durationMinutes });
    assert.equal(r.status, 201, r.text);
    return r.json().occurrences[0] as { id: string; number: string };
  };
  const refundsOf = (orderId: string) => [...h.refundStore.refundsById.values()].filter(r => r.orderId === orderId);
  return { ...w, lead, priest, finance, rudra, slotAt, paid, schedule, refundsOf, operator, approver };
}

test('cancellation → seva slot closed → refund requests for paid bookings → independent approval → refunded → reconciled, idempotent and audited', async () => {
  const w = await world();
  const { h } = w;
  const slot = await w.slotAt('07:00', '08:00');
  const other = await w.slotAt('09:00', '10:00');
  const one = await w.paid(slot, 1), two = await w.paid(slot, 2), early = await w.paid(slot, 1), untouched = await w.paid(other, 1);
  // One devotee had already asked the counter for a refund: it is recognized, not duplicated.
  const pre = await h.request('/v1/refunds/request', w.cashier.a, { order: early.id, reason: 'Devotee cannot attend (synthetic)' });
  assert.equal(pre.status, 201, pre.text);
  const o = await w.schedule('07:00', '60');
  assert.equal((await h.request('/v1/rituals/assign', w.lead.a, { occurrence: o.id, priest: demoPriest, requestKey: 'asg-bookings-01' })).status, 200);
  // The drawer shows the bookings attached; moving the ritual is refused while they are (CR-8).
  const before = await h.request('/v1/rituals/occurrence?id=' + o.id, w.lead.a);
  assert.deepEqual([before.json().bookings.slots, before.json().bookings.paidOrders], [1, 3]);
  const moved = await h.request('/v1/rituals/reschedule', w.lead.a, { occurrence: o.id, requestKey: 'rsc-bookings-01', date: w.day(2), start: '07:00', reason: 'Move attempt (synthetic)' });
  assert.equal(moved.json().error, 'devotee_bookings_attached');
  // Cancel: settled inline.
  const cancelled = await h.request('/v1/rituals/cancel', w.lead.a, { occurrence: o.id, requestKey: 'cnl-bookings-01', category: 'temple-closure', reason: 'Temple closed for repairs (synthetic)' });
  assert.equal(cancelled.status, 200, cancelled.text);
  const impact = cancelled.json().occurrence.impact;
  assert.equal(impact.state, 'complete');
  assert.deepEqual(impact.slots.map((s: { id: string; outcome: string }) => s.id + ':' + s.outcome), [slot + ':closed']);
  const byOrder = Object.fromEntries(impact.orders.map((x: { orderId: string; outcome: string }) => [x.orderId, x.outcome]));
  assert.deepEqual(byOrder, { [one.id]: 'refund_requested', [two.id]: 'refund_requested', [early.id]: 'refund_exists' });
  assert.equal(w.slotOf(slot).status, 'closed'); assert.equal(w.slotOf(other).status, 'open', 'other seva times untouched');
  assert.equal((await h.request('/v1/ticketing/holds', w.cashier.a, { slot, quantity: 1, requestKey: 'rb-after-cancel-key' })).json().error, 'slot_closed');
  for (const x of [one, two, early]) assert.equal(w.refundsOf(x.id).length, 1, 'one refund per order');
  assert.equal(w.refundsOf(untouched.id).length, 0);
  const requested = w.refundsOf(one.id)[0];
  assert.equal(requested.status, 'pending'); assert.equal(requested.amountMinor, one.amountMinor);
  // The refund approver is told; the priest is told about the cancellation.
  const inbox = (await h.request('/v1/rituals/notifications', w.finance)).json();
  assert.deepEqual(inbox.notifications.map((n: { kind: string }) => n.kind), ['refund_review']);
  assert.match(inbox.notifications[0].body, /2 booking refund\(s\)|3 booking refund\(s\)/);
  const financePage = await h.request('/temple/rituals/notifications', w.finance);
  assert.equal(financePage.status, 200); assert.match(financePage.text, /data-notification="refund_review:/);
  assert.equal((await h.request('/temple/rituals', w.finance)).status, 404, 'the calendar itself stays closed to refund approvers');
  // The reports agree with the refund workflow while the refunds still wait: the three asked bookings are not counted as paid and the refunds report lists each (found by the report reconciliation journey).
  const eoSession = await h.signIn(demoLogin, 'executive-officer@temple-a');
  const reportRows = async (kind: string) => (await h.request(`/temple/ritual-reports?kind=${kind}&from=${w.day(0)}&to=${w.day(10)}&format=csv`, eoSession)).text.replace(/^\ufeff/, '').trim().split(/\r\n/).slice(2);
  const refundRows = (await reportRows('refunds')).filter(r => !r.startsWith('"Total"'));
  assert.equal(refundRows.length, 3, refundRows.join('\n'));
  assert.ok((await reportRows('refunds')).some(r => r.startsWith('"Total"') && r.includes(((one.amountMinor + two.amountMinor + early.amountMinor) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 }))));
  const calendarRow = (await reportRows('calendar')).find(r => r.includes(o.number))!;
  assert.match(calendarRow, /"0"$/, 'asked refunds are not counted as paid bookings: ' + calendarRow);
  // Reconciliation before approval: everything accounted for, waiting for refunds.
  let rec = (await h.request('/v1/rituals/reconciliation', w.lead.a)).json();
  assert.equal(rec.rows.length, 1); assert.equal(rec.rows[0].reconciled, false); assert.deepEqual(rec.rows[0].exceptions, []);
  assert.equal(rec.totals.orders, 3); assert.equal(rec.totals.pending, 3); assert.equal(rec.totals.amountMinor, one.amountMinor + two.amountMinor + early.amountMinor);
  // Replays and concurrent retries: no second refund, no second slot change (a crash after the refund requests is simulated by marking
  // the impact pending again).
  assert.equal((await h.request('/v1/rituals/cancel', w.lead.a, { occurrence: o.id, requestKey: 'cnl-bookings-01', category: 'temple-closure', reason: 'Temple closed for repairs (synthetic)' })).json().replayed, true);
  await h.hospitalityStore.transact(tx => tx.update('ritualOccurrences', o.id, { status: 'cancelled' }, { impactPending: true }));
  const rituals = h.hospitality.rituals;
  await Promise.all([rituals.settle(o.id), rituals.settle(o.id), rituals.sweep()]);
  for (const x of [one, two, early]) assert.equal(w.refundsOf(x.id).length, 1, 'still one refund per order');
  const again = (await h.hospitalityStore.get('ritualOccurrences', o.id))!;
  assert.equal(again.impactPending, undefined); assert.ok(again.impact!.orders.every(x => x.outcome === 'refund_exists'));
  // The independent approver approves each refund in the existing refund workflow (synthetic provider); the ritual lead cannot.
  assert.equal((await h.request('/v1/refunds/decide', w.lead.a, { refund: requested.id, decision: 'approve', note: '' })).status, 403);
  for (const x of [one, two, early]) {
    const eo = await checkTicketRefund(h, w.refundsOf(x.id)[0].id);   // the finance approver checks; the EO decides
    const r = await h.request('/v1/refunds/decide', eo, { refund: w.refundsOf(x.id)[0].id, decision: 'approve', note: 'Temple cancellation (synthetic)' });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json().refund.status, 'refunded');
  }
  rec = (await h.request('/v1/rituals/reconciliation', w.lead.a)).json();
  assert.equal(rec.rows[0].reconciled, true); assert.equal(rec.totals.refunded, 3); assert.equal(rec.totals.refundedMinor, rec.totals.amountMinor); assert.equal(rec.totals.exceptions, 0);
  // Temple B sees nothing of A's reconciliation.
  assert.equal((await h.request('/v1/rituals/reconciliation', w.lead.b)).json().rows.length, 0);
  // Evidence: the slot change and refund requests are attributed to the cancellation.
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'ticketing.slot.update' && e.record === slot && e.detail?.source === 'ritual.cancellation'));
  assert.equal(events.filter(e => e.action === 'refund.request' && e.outcome === 'allowed' && e.detail?.source === 'ritual.cancellation').length, 2);
  assert.ok(events.filter(e => e.action === 'ritual.cancellation.settle').length >= 2);
  // The reconciliation page renders.
  const page = await h.request('/temple/rituals/reconciliation', w.lead.a);
  assert.equal(page.status, 200); assert.match(page.text, /data-reconciled="[^"]*:yes:"/);
});

test('cancellation without bookings: nothing to close or refund, settled at once', async () => {
  const w = await world();
  const { h } = w;
  const o = await w.schedule('11:00', '30');
  const r = await h.request('/v1/rituals/cancel', w.lead.a, { occurrence: o.id, requestKey: 'cnl-nobook-01', category: 'scheduled-in-error', reason: 'Scheduled by mistake (synthetic)' });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual([r.json().occurrence.impact.state, r.json().occurrence.impact.orders.length], ['complete', 0]);
});

test('CR-8 as configured: with refunds on cancellation turned off, paid bookings are left for attention and reconciliation flags them', async () => {
  const w = await world();
  const { h } = w;
  h.advance(61_000);
  const decider = await h.signIn(demoLogin, 'registry-approver@state');
  const v = (await h.request('/v1/hospitality/rules/propose', w.operator, { rule: 'CR-8', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for CR-8 (refunds off).', parameters: { refundOnCancel: false }, reason: 'Synthetic fixture' })).json().version;
  assert.equal((await h.request('/v1/hospitality/rules/review', w.approver, { version: v.id, recommendation: 'approve', note: 'Synthetic review' })).status, 200);
  const d = await h.request('/v1/hospitality/rules/decide', decider, { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/CR-8', orderDate: w.day(0), authority: 'Synthetic fixture authority', note: 'Synthetic fixture decision' });
  assert.equal(d.status, 200, d.text);
  const slot = await w.slotAt('07:00', '08:00');
  const order = await w.paid(slot, 1);
  const o = await w.schedule('07:00', '60');
  const r = await h.request('/v1/rituals/cancel', w.lead.a, { occurrence: o.id, requestKey: 'cnl-norefund-01', category: 'temple-closure', reason: 'Temple closed (synthetic)' });
  assert.equal(r.status, 200, r.text);
  const impact = r.json().occurrence.impact;
  assert.equal(impact.state, 'attention'); assert.deepEqual(impact.orders.map((x: { outcome: string; reason: string }) => x.outcome + ':' + x.reason), ['not_refundable:refunds_disabled_by_policy']);
  assert.equal(w.refundsOf(order.id).length, 0);
  const rec = (await h.request('/v1/rituals/reconciliation', w.lead.a)).json();
  assert.equal(rec.rows[0].reconciled, false); assert.ok(rec.rows[0].exceptions.some((x: string) => x.startsWith('paid_without_refund:')));
  void w.priest;
});

// Phase 8 (Red Team): the structured prasada entitlement of a seva booking (src/ritual-prasada.ts). Synthetic data only. (World copied from ritual-lifecycle.test.ts.)
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFinanceApprover, demoLogin, demoPriest, demoRegistryApprover, demoRegistryOperator } from '../dev/demo.ts';
import { fixtureSevas } from '../dev/rituals-demo.ts';
import { bookingWorld } from './booking-world.ts';
import { startAt } from './hospitality-world.ts';

async function world() {
  const w = await bookingWorld({ capacity: 10, startAt });
  const { h } = w;
  h.advance(61_000);
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  for (const [t, m] of [['a', 'rituals'], ['b', 'rituals'], ['a', 'prasada']]) {
    const p = await h.request('/v1/hospitality/module/propose', operator, { temple: 'syn-temple-' + t, module: m, state: 'active', reason: 'Synthetic module change' });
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



test('prasada entitlement: one per booking, released after performance, quantity counted, no double collection, cancel and give-back', async () => {
  const w = await world();
  const { h } = w;
  const o = await w.schedule('07:00', '60');
  assert.equal((await h.request('/v1/rituals/assign', w.lead.a, { occurrence: o.id, priest: demoPriest, requestKey: 'asg-pe-00001' })).status, 200);
  const slotId = (await h.request('/v1/rituals/bookings/open', w.lead.a, { occurrence: o.id, capacity: '5', requestKey: 'opn-pe-00001' })).json().slotId as string;
  await w.paid(slotId, 2); await w.paid(slotId, 1);
  const list = (await h.request('/v1/rituals/occurrence/bookings?id=' + o.id, w.lead.a)).json();
  const [b1, b2] = list.bookings.map((b: { bookingId: string }) => b.bookingId);
  // A seva-linked prasada offering and a day slot for it.
  const off = await h.request('/v1/prasada/offerings', w.officer.a, { code: 'SEVA-1', name: 'Seva prasada (synthetic)', kind: 'prasada', unit: 'packet', charge: 'free', serviceClass: 'seva_linked', perReservationLimit: 3 });
  assert.equal(off.status, 201, off.text);
  const slot = await h.request('/v1/prasada/slots', w.officer.a, { offering: off.json().offering.id, date: w.day(1), start: '06:00', end: '23:00', capacity: 20 });
  assert.equal(slot.status, 201, slot.text);
  const grant = (booking: string, quantity: number, key: string, who = w.lead.a) => h.request('/v1/rituals/prasada/grant', who, { occurrence: o.id, booking, offering: off.json().offering.id, quantity, requestKey: key });
  assert.equal((await grant(b1, 4, 'gr-pe-000001')).json().error, 'quantity_limit_exceeded');
  assert.equal((await grant('11111111-1111-4111-8111-111111111111', 1, 'gr-pe-000002')).json().error, 'booking_not_on_occurrence');
  assert.equal((await grant(b1, 2, 'gr-pe-000003', w.priest)).status, 403);
  const g1 = await grant(b1, 2, 'gr-pe-000004');
  assert.equal(g1.status, 201, g1.text);
  assert.equal(g1.json().entitlement.displayState, 'pending');
  assert.equal((await grant(b1, 2, 'gr-pe-000004')).status, 200);                       // same retry replays
  assert.equal((await grant(b1, 1, 'gr-pe-000005')).json().error, 'entitlement_already_granted');   // one per booking
  const number = g1.json().entitlement.number as string;
  const issue = (reference: string, quantity: number, key: string) => h.request('/v1/prasada/orders', w.cashier.a, { requestKey: key, lines: [{ slot: slot.json().slot.id, quantity, entitlement: reference }] });
  // Before the ritual is performed the prasada cannot be collected.
  const early = await issue(number, 1, 'cp-pe-000001');
  assert.equal(early.json().error, 'entitlement_not_released', early.text);
  // Release needs the booking to have been performed; nothing is released for a booking with no outcome.
  assert.equal((await h.request('/v1/rituals/prasada/release', w.lead.a, { booking: b1, requestKey: 'rl-pe-000001' })).json().error, 'ritual_not_performed_for_booking');
  { const r = await h.request('/v1/rituals/prasada/release', w.lead.a, { booking: b1, basis: 'exception', reason: 'Devotee leaves early', requestKey: 'rl-pe-000002' }); assert.equal(r.json().error, 'executive_officer_only', r.text); }
  // Perform the ritual: second booking absent, first performed.
  h.advance(21 * 3600_000 + 60_000); h.resetSessions(); h.advance(61_000);
  w.lead.a = await h.signIn(demoLogin, 'ritual-lead@temple-a'); h.advance(61_000);
  w.priest = await h.signIn(demoPriest, 'ritual-worker@temple-a'); h.advance(61_000);
  w.cashier.a = await h.signIn(demoLogin, 'cashier@temple-a'); h.advance(61_000);
  w.officer.a = await h.signIn(demoLogin, 'executive-officer@temple-a');
  assert.equal((await h.request('/v1/rituals/stage', w.priest, { occurrence: o.id, to: 'in_progress', requestKey: 'stg-pe-00001' })).status, 200);
  const rec = (booking: string, outcome: string, extra: Record<string, unknown> = {}) => h.request('/v1/rituals/outcomes', w.priest, { occurrence: o.id, booking, outcome, requestKey: 'out-pe-' + booking.slice(0, 6) + outcome.slice(0, 4), ...extra });
  assert.equal((await rec(b1, 'fulfilled_in_person')).status, 201);
  assert.equal((await rec(b2, 'absent', { note: 'Devotee did not come' })).status, 201);
  assert.equal((await h.request('/v1/rituals/prasada/release', w.lead.a, { booking: b1, requestKey: 'rl-pe-000003' })).status, 200);
  assert.equal((await h.request('/v1/rituals/prasada/release', w.lead.a, { booking: b1, requestKey: 'rl-pe-000003' })).status, 200);   // replay
  assert.equal((await h.request('/v1/rituals/prasada/release', w.lead.a, { booking: b1, requestKey: 'rl-pe-000004' })).json().error, 'entitlement_already_released');
  // The absent devotee gets none: an entitlement cannot be granted-then-released for a booking that was not performed.
  assert.equal((await grant(b2, 1, 'gr-pe-000006')).status, 201);
  assert.equal((await h.request('/v1/rituals/prasada/release', w.lead.a, { booking: b2, requestKey: 'rl-pe-000005' })).json().error, 'booking_not_performed');
  assert.equal((await h.request('/v1/rituals/prasada/release', w.officer.a, { booking: b2, basis: 'exception', reason: 'Devotee absent', requestKey: 'rl-pe-000006' })).json().error, 'booking_not_performed');
  assert.equal((await h.request('/v1/rituals/prasada/cancel', w.lead.a, { booking: b2, cause: 'absent', reason: 'Devotee did not come', requestKey: 'cn-pe-000001' })).status, 200);
  // Collecting: quantity is counted (2), a second collection is refused, a cancelled coupon gives its quantity back.
  const c1 = await issue(number, 1, 'cp-pe-000002');
  assert.equal(c1.status, 201, c1.text);
  assert.equal(c1.json().coupons[0].charge, 'free');
  assert.equal(c1.json().coupons[0].amountMinor, 0);                                   // no income for prasada included in the seva price
  const view = async () => (await h.request('/v1/rituals/prasada?occurrence=' + o.id, w.lead.a)).json();
  assert.equal((await view()).entitlements.find((e: { id: string }) => e.id === b1).displayState, 'partially_collected');
  assert.equal((await issue(number, 2, 'cp-pe-000003')).json().error, 'entitlement_quantity_exceeded');   // only 1 left
  const c2 = await issue(number, 1, 'cp-pe-000004');
  assert.equal(c2.status, 201, c2.text);
  assert.equal((await issue(number, 1, 'cp-pe-000005')).json().error, 'entitlement_quantity_exceeded');
  // A coupon cancelled (for example a suspect batch) gives its quantity back; serving the rest completes it.
  assert.equal((await h.request('/v1/prasada/coupons/cancel', w.cashier.a, { coupon: c2.json().coupons[0].id, reason: 'Batch withdrawn', cause: 'suspect_batch' })).status, 200);
  const again = await issue(number, 1, 'cp-pe-000006');
  assert.equal(again.status, 201, again.text);
  h.advance(61_000); const server = await h.signIn(demoLogin, 'meal-worker@temple-a');
  for (const c of [c1, again]) { const r = await h.request('/v1/prasada/fulfil', server, { coupon: c.json().coupons[0].id, requestKey: 'fl-pe-0000' + c.json().coupons[0].seq }); assert.equal(r.status, 200, r.text); }
  const done = (await view()).entitlements.find((e: { id: string }) => e.id === b1);
  assert.deepEqual([done.displayState, done.claimedQty, done.servedQty], ['collected', 2, 2]);
  assert.equal((await issue(number, 1, 'cp-pe-000007')).json().error, 'entitlement_already_collected');
  assert.equal((await h.request('/v1/rituals/prasada/cancel', w.lead.a, { booking: b1, cause: 'refunded', reason: 'Refund', requestKey: 'cn-pe-000002' })).json().error, 'entitlement_already_collected');
  // The counts; another temple's lead sees nothing.
  assert.deepEqual((await view()).counts, { pending: 0, available: 0, partially_collected: 0, collected: 1, cancelled: 1 });
  h.advance(61_000); w.lead.b = await h.signIn(demoLogin, 'ritual-lead@temple-b');
  assert.equal((await h.request('/v1/rituals/prasada?occurrence=' + o.id, w.lead.b)).status, 403);
});

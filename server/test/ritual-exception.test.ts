// Phase 8 (Red Team): settling each booking of a disrupted occurrence (src/ritual-lifecycle.ts resolveBooking). Synthetic data only. (World copied from ritual-series.test.ts.)
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFinanceApprover, demoLogin, demoPriest, demoRegistryApprover, demoSecondPriest, demoRegistryOperator } from '../dev/demo.ts';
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



test('disrupted occurrence: every booking settled by itself; refund through the refund workflow or an agreed alternative; no silent moves', async () => {
  const w = await world();
  const { h } = w;
  const o = await w.schedule('07:00', '60');
  const alt = await h.request('/v1/rituals/occurrences', w.lead.a, { requestKey: 'alt-ex-000001', seva: w.rudra.id, date: w.day(2), start: '07:00', durationMinutes: '60' });
  const a2 = alt.json().occurrences[0] as { id: string; number: string };
  assert.equal((await h.request('/v1/rituals/assign', w.lead.a, { occurrence: o.id, priest: demoPriest, requestKey: 'asg-ex-00001' })).status, 200);
  const slotId = (await h.request('/v1/rituals/bookings/open', w.lead.a, { occurrence: o.id, capacity: '5', requestKey: 'opn-ex-00001' })).json().slotId as string;
  const altSlot = (await h.request('/v1/rituals/bookings/open', w.lead.a, { occurrence: a2.id, capacity: '4', requestKey: 'opn-ex-00002' })).json().slotId as string;
  await w.paid(slotId, 2); await w.paid(slotId, 1);
  const [b1, b2] = (await h.request('/v1/rituals/occurrence/bookings?id=' + o.id, w.lead.a)).json().bookings.map((b: { bookingId: string }) => b.bookingId);
  const resolve = (booking: string, key: string, extra: Record<string, unknown>) => h.request('/v1/rituals/bookings/resolve', w.lead.a, { occurrence: o.id, booking, requestKey: key, reason: 'Shrine door stuck, ritual interrupted', ...extra });
  // Only while the occurrence is in an open exception.
  assert.equal((await resolve(b1, 'rs-key-000001', { resolution: 'refund' })).json().error, 'occurrence_not_in_exception');
  assert.equal((await h.request('/v1/rituals/stage', w.lead.a, { occurrence: o.id, to: 'exception', note: 'Shrine door stuck', requestKey: 'stg-ex-00001' })).status, 200);
  // An alternative needs how the devotee agreed and what was agreed; a different seva or a past occurrence is not suitable.
  assert.equal((await resolve(b1, 'rs-key-000002', { resolution: 'alternative', alternative: a2.id })).json().error, 'agreement_how_required');
  assert.equal((await resolve(b1, 'rs-key-000003', { resolution: 'alternative', alternative: a2.id, how: 'phone' })).json().error, 'agreement_note_required');
  assert.equal((await resolve(b1, 'rs-key-000004', { resolution: 'alternative', alternative: o.id, how: 'phone', agreement: 'Devotee agreed' })).json().error, 'alternative_not_suitable');
  const moved = await resolve(b1, 'rs-key-000005', { resolution: 'alternative', alternative: a2.id, how: 'phone', agreement: 'Devotee agreed on the phone to the next day, 7 am' });
  assert.equal(moved.status, 201, moved.text);
  assert.equal(h.slotStore.slotsById.get(altSlot)!.capacity, 2);                               // 4 − 2 places set aside at the alternative
  assert.equal((await resolve(b1, 'rs-key-000005', { resolution: 'alternative', alternative: a2.id, how: 'phone', agreement: 'Devotee agreed on the phone to the next day, 7 am' })).status, 200);   // replay
  assert.equal((await resolve(b1, 'rs-key-000006', { resolution: 'refund' })).json().error, 'booking_already_resolved');
  // The other booking is refunded in full through the existing workflow (an independent approver decides it).
  const refunded = await resolve(b2, 'rs-key-000007', { resolution: 'refund' });
  assert.equal(refunded.status, 201, refunded.text);
  assert.equal(h.refundStore.refundsById.size, 1);
  const list = (await h.request('/v1/rituals/occurrence/bookings?id=' + o.id, w.lead.a)).json();
  assert.deepEqual([list.summary.unresolved, list.summary.unfulfilled], [0, 3]);
  const there = (await h.request('/v1/rituals/occurrence/bookings?id=' + a2.id, w.lead.a)).json();
  assert.deepEqual([there.movedIn.length, there.movedIn[0].quantity, there.movedIn[0].agreedBy], [1, 2, 'phone']);
  assert.equal((await h.request('/v1/rituals/bookings/resolve', w.priest, { occurrence: o.id, booking: b1, requestKey: 'rs-key-000008', resolution: 'refund', reason: 'Priest tries' })).status, 403);
});

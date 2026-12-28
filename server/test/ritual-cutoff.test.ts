// Phase 8 (Red Team): the advance-booking cutoff of an occurrence (src/ritual-lifecycle.ts, src/slots.ts). Synthetic data only. (World copied from ritual-concessions.test.ts.)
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



test('advance-booking cutoff: online and public booking stops before the start; counters keep selling; an invalid cutoff is refused', async () => {
  const w = await world();
  const { h } = w;
  const code = w.code('a');
  const o = await w.schedule('07:00', '60');
  assert.equal((await h.request('/v1/rituals/bookings/open', w.lead.a, { occurrence: o.id, capacity: '6', cutoffMinutes: '-5', requestKey: 'opn-co-00001' })).json().error, 'invalid_cutoff');
  const open = await h.request('/v1/rituals/bookings/open', w.lead.a, { occurrence: o.id, capacity: '6', cutoffMinutes: '120', requestKey: 'opn-co-00002' });
  assert.equal(open.status, 201, open.text);
  const slotId = open.json().slotId as string;
  assert.equal(open.json().occurrence.bookingCutoffMinutes, 120);
  const closesAt = h.slotStore.slotsById.get(slotId)!.onlineClosesAt!;
  assert.equal(Date.parse(closesAt), Date.parse(h.slotStore.slotsById.get(slotId)!.startsAt) - 120 * 60_000);
  const book = (key: string) => h.request(`/v1/public/temples/${code}/tickets/book`, '', { slot: slotId, paid: 1, phone: '9876500002', requestKey: key });
  const before = await book('pubkey-co-000001');
  assert.equal(before.status, 201, before.text);                                           // well before the cutoff
  // 05:30 on the day: after the cutoff, before the start.
  h.advance(19 * 3600_000 + 30 * 60_000); h.resetSessions(); h.advance(61_000);
  w.cashier.a = await h.signIn(demoLogin, 'cashier@temple-a');
  const late = await book('pubkey-co-000002');
  assert.equal(late.status, 409, late.text);
  assert.equal(late.json().error, 'booking_cutoff_passed');
  const counter = await h.request('/v1/ticketing/holds', w.cashier.a, { slot: slotId, quantity: 1, requestKey: 'co-counter-hold-key' });
  assert.equal(counter.status, 201, counter.text);                                         // the counter still sells
  const listed = (await h.request(`/v1/public/temples/${code}/tickets?date=${w.day(1)}`)).json();
  assert.ok(!listed.slots.some((s: { id: string }) => s.id === slotId), 'the slot is no longer offered online');
});

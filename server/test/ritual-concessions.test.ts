// Phase 8 (Red Team): complimentary and sponsored seva places (src/ritual-concessions.ts). Synthetic data only. (World copied from ritual-leave.test.ts.)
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



test('complimentary seva: only the Executive Officer authorises; places leave sale capacity; no income; a sponsor donation backs one place only', async () => {
  const w = await world();
  const { h } = w;
  const o = await w.schedule('07:00', '60');
  assert.equal((await h.request('/v1/rituals/assign', w.lead.a, { occurrence: o.id, priest: demoPriest, requestKey: 'asg-cn-00001' })).status, 200);
  const slotId = (await h.request('/v1/rituals/bookings/open', w.lead.a, { occurrence: o.id, capacity: '4', requestKey: 'opn-cn-00001' })).json().slotId as string;
  const propose = (who: string, key: string, extra: Record<string, unknown> = {}) => h.request('/v1/rituals/concession', who, { occurrence: o.id, kind: 'complimentary', quantity: 2, valueMinor: 15000, beneficiary: 'Devotee Anand (synthetic)', reason: 'Temple guest, Executive Officer order', requestKey: key, ...extra });
  // Anyone else is refused; the lead may only ask.
  assert.equal((await propose(w.priest, 'cn-key-000001')).status, 403);
  assert.equal((await propose(w.lead.a, 'cn-key-000002', { beneficiary: '' })).json().error, 'beneficiary_required');
  assert.equal((await propose(w.lead.a, 'cn-key-000003', { quantity: 11 })).json().error, 'invalid_quantity');
  const asked = await propose(w.lead.a, 'cn-key-000004');
  assert.equal(asked.status, 201, asked.text);
  assert.equal(asked.json().concession.status, 'awaiting_approval');
  assert.equal(asked.json().concession.beneficiary, undefined);                           // the response carries no beneficiary
  assert.equal((await propose(w.lead.a, 'cn-key-000004')).status, 200);                  // retry replays
  const cid = asked.json().concession.id as string;
  // Nothing is set aside before approval: all 4 places can still be held.
  assert.equal((await h.request('/v1/rituals/concession/decide', w.lead.a, { concession: cid, decision: 'approve', reason: 'Lead tries', requestKey: 'cd-key-000001' })).json().error, 'executive_officer_only');
  const ok = await h.request('/v1/rituals/concession/decide', w.officer.a, { concession: cid, decision: 'approve', reason: 'Within the temple guest policy', requestKey: 'cd-key-000002' });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json().concession.reserved, true);
  assert.equal(h.slotStore.slotsById.get(slotId)!.capacity, 2);                           // 4 − 2 complimentary places
  await w.paid(slotId, 2);                                                                 // paid sale can use only the rest
  const over = await h.request('/v1/ticketing/holds', w.cashier.a, { slot: slotId, quantity: 1, requestKey: 'cn-over-hold-key' });
  assert.notEqual(over.status, 201);
  // An Executive Officer's own proposal is approved at once and marked; more places than the slot has left are refused.
  assert.equal((await propose(w.officer.a, 'cn-key-000005', { quantity: 3 })).json().error, 'no_capacity_for_places');
  // Cancelling returns the places.
  assert.equal((await h.request('/v1/rituals/concession/cancel', w.lead.a, { concession: cid, reason: 'Guest cannot come', requestKey: 'cx-key-000001' })).status, 200);
  assert.equal(h.slotStore.slotsById.get(slotId)!.capacity, 4);
  // Sponsored: needs an issued donation receipt, large enough, linked to one place only; the donation stays in Fund Collection.
  const donations = h.fundStore.data.donations as Map<string, Record<string, unknown>>;
  donations.set('d-1', { id: 'd-1', institution: 'syn-temple-a', number: 'SYN/DON/000001', status: 'issued', amountMinor: 20000, returnedMinor: 0, fund: { id: 'seva', name: 'Seva fund' }, donorKind: 'anonymous' });
  const sp = (key: string, extra: Record<string, unknown> = {}) => propose(w.officer.a, key, { kind: 'sponsored', quantity: 1, valueMinor: 15000, receipt: 'SYN/DON/000001', ...extra });
  assert.equal((await sp('sp-key-000001', { receipt: '' })).json().error, 'receipt_required');
  assert.equal((await sp('sp-key-000002', { receipt: 'SYN/DON/999999' })).json().error, 'receipt_not_found');
  assert.equal((await sp('sp-key-000003', { quantity: 2 })).json().error, 'receipt_too_small');
  const first = await sp('sp-key-000004');
  assert.equal(first.status, 201, first.text);
  assert.equal(first.json().concession.status, 'approved');                              // the Executive Officer's own proposal
  assert.equal(first.json().concession.approval.auto, true);
  assert.equal((await sp('sp-key-000005')).json().error, 'receipt_already_linked');        // the donation is not counted twice
  // Before the ritual is performed a place cannot be completed; the register shows no income.
  assert.equal((await h.request('/v1/rituals/concession/complete', w.lead.a, { concession: first.json().concession.id, requestKey: 'cc-key-000001' })).json().error, 'ritual_not_performed');
  const register = (await h.request('/v1/rituals/concessions?occurrence=' + o.id, w.lead.a)).json();
  assert.deepEqual([register.totals.sponsored.places, register.totals.sponsored.valueMinor, register.totals.complimentary.places, register.totals.incomeMinor], [1, 15000, 0, 0]);
  assert.equal((await h.request('/v1/rituals/concessions', w.lead.b)).json().concessions.length, 0);
});

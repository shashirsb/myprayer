// Phase 8 (Red Team): series approval by the Executive Officer (src/rituals.ts, src/ritual-lifecycle.ts). Synthetic data only. (World copied from ritual-cutoff.test.ts.)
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



test('series approval: a recurring series made by the lead waits for the Executive Officer before it takes bookings; a single date does not wait; history is kept', async () => {
  const w = await world();
  const { h } = w;
  const daily = await h.request('/v1/rituals/occurrences', w.lead.a, { requestKey: 'ser-key-000001', seva: w.rudra.id, date: w.day(1), start: '07:00', durationMinutes: '60', repeat: 'daily', until: w.day(3) });
  assert.equal(daily.status, 201, daily.text);
  assert.equal(daily.json().series.approval.status, 'awaiting_eo');
  const first = daily.json().occurrences[0] as { id: string };
  const open = (key: string) => h.request('/v1/rituals/bookings/open', w.lead.a, { occurrence: first.id, capacity: '5', requestKey: key });
  assert.equal((await open('opn-sr-00001')).json().error, 'series_awaiting_approval');
  const sid = daily.json().series.id as string;
  assert.equal((await h.request('/v1/rituals/series/decide', w.lead.a, { series: sid, decision: 'approve', reason: 'Lead tries', requestKey: 'sd-sr-000001' })).json().error, 'executive_officer_only');
  const pend = (await h.request('/v1/rituals/series/pending', w.officer.a)).json();
  assert.deepEqual([pend.awaiting, pend.canDecide, pend.series[0].versions.length], [1, true, 1]);
  const ok = await h.request('/v1/rituals/series/decide', w.officer.a, { series: sid, decision: 'approve', reason: 'Daily puja agreed with the priests', requestKey: 'sd-sr-000002' });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json().series.versions.length, 2);
  assert.equal((await h.request('/v1/rituals/series/decide', w.officer.a, { series: sid, decision: 'reject', reason: 'Changed my mind', requestKey: 'sd-sr-000003' })).json().error, 'series_already_decided');
  assert.equal((await open('opn-sr-00002')).status, 201);
  // A rejected series never takes bookings; a single date needs no approval.
  const weekly = await h.request('/v1/rituals/occurrences', w.lead.a, { requestKey: 'ser-key-000002', seva: w.rudra.id, date: w.day(2), start: '09:00', durationMinutes: '60', repeat: 'daily', until: w.day(3) });
  assert.equal((await h.request('/v1/rituals/series/decide', w.officer.a, { series: weekly.json().series.id, decision: 'reject', reason: 'Not now', requestKey: 'sd-sr-000004' })).status, 200);
  assert.equal((await h.request('/v1/rituals/bookings/open', w.lead.a, { occurrence: weekly.json().occurrences[0].id, capacity: '5', requestKey: 'opn-sr-00003' })).json().error, 'series_rejected');
  // Rejecting a series cancels its rituals: nothing of it stays on the calendar.
  for (const o of weekly.json().occurrences) assert.equal((await h.request('/v1/rituals/occurrence?id=' + o.id, w.lead.a)).json().occurrence.status, 'cancelled');
  const once = await h.request('/v1/rituals/occurrences', w.lead.a, { requestKey: 'ser-key-000004', seva: w.rudra.id, date: w.day(2), start: '13:00', durationMinutes: '60' });
  assert.equal(once.json().series.approval, undefined);
  assert.equal((await h.request('/v1/rituals/series/pending', w.lead.b)).json().series.length, 0);
});

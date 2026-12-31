// Phase 8 (Red Team): the Ritual day page and drawer (src/ritual-day-pages.ts). Synthetic data only. (World copied from ritual-exception.test.ts.)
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



test('ritual day page: the lead sees decisions, rituals, leave and forms; a priest sees only their own rituals; the drawer shows bookings and the forms that fit the stage', async () => {
  const w = await world();
  const { h } = w;
  const mine = await w.schedule('07:00', '60'), other = await w.schedule('10:00', '60');
  assert.equal((await h.request('/v1/rituals/assign', w.lead.a, { occurrence: mine.id, priest: demoPriest, requestKey: 'asg-pg-00001' })).status, 200);
  const slotId = (await h.request('/v1/rituals/bookings/open', w.lead.a, { occurrence: mine.id, capacity: '5', requestKey: 'opn-pg-00001' })).json().slotId as string;
  await w.paid(slotId, 2);
  await h.request('/v1/rituals/occurrences', w.lead.a, { requestKey: 'ser-pg-000001', seva: w.rudra.id, date: w.day(2), start: '07:00', durationMinutes: '60', repeat: 'daily', until: w.day(3) });
  const page = await h.request('/temple/ritual-day', w.lead.a);
  assert.equal(page.status, 200);
  for (const marker of ['data-day-rituals', 'data-waiting', 'data-form="leave-record"']) assert.ok(page.text.includes(marker), marker);
  assert.ok(page.text.includes(mine.number) && page.text.includes(other.number));
  const eoPage = await h.request('/temple/ritual-day', w.officer.a);
  assert.equal(eoPage.status, 200);
  assert.ok(eoPage.text.includes('data-waiting') && eoPage.text.includes('data-form="series-decide"'));
  // The priest sees only the ritual assigned to them, and no decisions.
  const mineOnly = await h.request('/temple/ritual-day', w.priest);
  assert.equal(mineOnly.status, 200);
  assert.ok(mineOnly.text.includes(mine.number) && !mineOnly.text.includes(other.number));
  assert.ok(!mineOnly.text.includes('data-form="leave-record"'));
  // The drawer: bookings, the stage form, the booking-day forms; a priest cannot open someone else's ritual.
  const d = await h.request('/temple/ritual-day/' + mine.id, w.lead.a);
  assert.equal(d.status, 200);
  for (const marker of ['data-bookings', 'data-form="stage-change"', 'data-form="concession-propose"', 'data-form="prasada-grant"']) assert.ok(d.text.includes(marker), marker);
  assert.notEqual((await h.request('/temple/ritual-day/' + other.id, w.priest)).status, 200);
  // Another temple's lead sees none of it.
  assert.ok(!(await h.request('/temple/ritual-day', w.lead.b)).text.includes(mine.number));
  // The Ministry-free rule: only the shared stylesheet palette; no inline colours on this page.
  assert.ok(!/style="[^"]*(green|blue|purple|#0[0-9a-f]{2}[0-9a-f]{3})/i.test(page.text + d.text));
});

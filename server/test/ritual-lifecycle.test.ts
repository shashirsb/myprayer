// Phase 8 (Red Team): ritual occurrence stages, the explicit booking slot and per-booking outcomes (src/ritual-lifecycle.ts). Synthetic data only.
// (World copied from rituals-bookings.test.ts.) Earlier header: a temple cancellation reaches the devotees who booked the seva. Cancelling a ritual closes the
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


test('open bookings → one explicit slot shared by counter sales; stages; per-booking outcomes; nothing marked automatically', async () => {
  const w = await world();
  const { h } = w;
  const o = await w.schedule('07:00', '60');
  assert.equal((await h.request('/v1/rituals/assign', w.lead.a, { occurrence: o.id, priest: demoPriest, requestKey: 'asg-life-0001' })).status, 200);
  // Bookings open once: the occurrence owns one slot; a retry returns the same slot.
  const open = await h.request('/v1/rituals/bookings/open', w.lead.a, { occurrence: o.id, capacity: '3', requestKey: 'opn-life-0001' });
  assert.equal(open.status, 201, open.text);
  const slotId = open.json().slotId as string;
  const again = await h.request('/v1/rituals/bookings/open', w.lead.a, { occurrence: o.id, capacity: '3', requestKey: 'opn-life-0002' });
  assert.equal(again.status, 200);
  assert.equal(again.json().slotId, slotId);
  assert.equal(h.slotStore.slotsById.get(slotId)!.occurrenceId, o.id);
  // The priest cannot open bookings; another temple's lead cannot see the occurrence.
  assert.equal((await h.request('/v1/rituals/bookings/open', w.priest, { occurrence: o.id, capacity: '3', requestKey: 'opn-life-0003' })).status, 403);
  assert.equal((await h.request('/v1/rituals/stage', w.lead.b, { occurrence: o.id, to: 'ready', requestKey: 'stg-life-other' })).status, 403);
  // Counter sales share the slot capacity: 3 places, a fourth is sold out.
  const one = await w.paid(slotId, 2), two = await w.paid(slotId, 1);
  const over = await h.request('/v1/ticketing/holds', w.cashier.a, { slot: slotId, quantity: 1, requestKey: 'life-over-hold-key' });
  assert.notEqual(over.status, 201);
  // Stages: preparation, then ready; an occurrence in preparation cannot be performed; illegal moves are refused.
  const prep = await h.request('/v1/rituals/stage', w.lead.a, { occurrence: o.id, to: 'preparation_required', note: 'Flowers and ghee to arrive', requestKey: 'stg-life-0001' });
  assert.equal(prep.status, 200, prep.text);
  assert.equal(prep.json().occurrence.stage, 'preparation_required');
  assert.equal((await h.request('/v1/rituals/stage', w.lead.a, { occurrence: o.id, to: 'in_progress', requestKey: 'stg-life-0002' })).json().error, 'stage_change_not_allowed');
  assert.equal((await h.request('/v1/rituals/stage', w.lead.a, { occurrence: o.id, to: 'ready', requestKey: 'stg-life-0003' })).status, 200);
  // Not ready merely because time passes; a priest cannot start before the start time.
  assert.equal((await h.request('/v1/rituals/stage', w.priest, { occurrence: o.id, to: 'in_progress', requestKey: 'stg-life-0004' })).json().error, 'not_started');
  h.advance(21 * 3600_000 + 60_000);   // 2027-01-11 07:01 IST (sessions end after idle time, so sign in again)
  h.resetSessions(); h.advance(61_000);
  w.lead.a = await h.signIn(demoLogin, 'ritual-lead@temple-a');
  h.advance(61_000);
  w.priest = await h.signIn(demoPriest, 'ritual-worker@temple-a');
  // An open exception blocks performance and is resolved back to the stage it left.
  { const r = await h.request('/v1/rituals/stage', w.lead.a, { occurrence: o.id, to: 'exception', note: 'Shrine door stuck', requestKey: 'stg-life-0005' }); assert.equal(r.status, 200, r.text); }
  assert.equal((await h.request('/v1/rituals/fulfil', w.priest, { occurrence: o.id, requestKey: 'ful-life-0001' })).json().error, 'exception_open');
  assert.equal((await h.request('/v1/rituals/exception/resolve', w.lead.a, { occurrence: o.id, note: 'Door repaired', requestKey: 'exc-life-0001' })).json().occurrence.stage, 'ready');
  const started = await h.request('/v1/rituals/stage', w.priest, { occurrence: o.id, to: 'in_progress', requestKey: 'stg-life-0006' });
  assert.equal(started.status, 200, started.text);
  // Outcomes are per booking, once, and nothing is marked for the devotees when the ritual is performed.
  const list = (await h.request('/v1/rituals/occurrence/bookings?id=' + o.id, w.priest)).json();
  assert.equal(list.summary.confirmed, 3);
  assert.equal(list.summary.unresolved, 3);
  const [b1, b2] = list.bookings.map((b: { bookingId: string }) => b.bookingId);
  const rec = (booking: string, outcome: string, extra: Record<string, unknown> = {}, who = w.priest) => h.request('/v1/rituals/outcomes', who, { occurrence: o.id, booking, outcome, requestKey: 'out-' + booking.slice(0, 8) + outcome.slice(0, 4), ...extra });
  assert.equal((await rec(b1, 'fulfilled_in_person')).status, 201);
  assert.equal((await rec(b1, 'fulfilled_in_person')).status, 200);           // same retry replays
  assert.equal((await rec(b1, 'absent', { note: 'Devotee did not come' })).json().error, 'outcome_already_recorded');
  assert.equal((await rec(b2, 'fulfilled_proxy')).json().error, 'proxy_not_allowed_for_booking');   // the offering does not allow booking on behalf
  assert.equal((await rec(b2, 'absent')).json().error, 'note_required');
  assert.equal((await rec(b2, 'absent', { note: 'Devotee did not come' })).status, 201);
  const done = await h.request('/v1/rituals/fulfil', w.priest, { occurrence: o.id, requestKey: 'ful-life-0002' });
  assert.equal(done.status, 200, done.text);
  const after = (await h.request('/v1/rituals/occurrence/bookings?id=' + o.id, w.lead.a)).json();
  assert.deepEqual([after.occurrence.status, after.summary.fulfilledInPerson, after.summary.absent, after.summary.unresolved], ['fulfilled', 2, 1, 0]);
  void one; void two;
});

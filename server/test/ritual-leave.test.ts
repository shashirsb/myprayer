// Phase 8 (Red Team): priest leave and substitution (src/ritual-leave.ts). Synthetic data only. (World copied from ritual-prasada.test.ts.)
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



test('priest leave blocks the days, lists affected rituals; substitution needs the Executive Officer only with confirmed bookings; the original assignment is kept', async () => {
  const w = await world();
  const { h } = w;
  const store = h.hospitalityStore;
  const o1 = await w.schedule('07:00', '60');
  const o2 = await w.schedule('09:30', '60');
  for (const [o, k] of [[o1, 'a1'], [o2, 'a2']] as const) assert.equal((await h.request('/v1/rituals/assign', w.lead.a, { occurrence: o.id, priest: demoPriest, requestKey: 'asg-lv-000' + k })).status, 200);
  const slotId = (await h.request('/v1/rituals/bookings/open', w.lead.a, { occurrence: o1.id, capacity: '5', requestKey: 'opn-lv-00001' })).json().slotId as string;
  await w.paid(slotId, 1);
  const rec = (who: string, key: string, extra: Record<string, unknown> = {}) => h.request('/v1/rituals/leave', who, { priest: demoPriest, from: w.day(1), to: w.day(1), reason: 'Fever, doctor advice', requestKey: key, ...extra });
  assert.equal((await rec(w.priest, 'lv-lead-00001')).status, 403);                               // a priest does not record leave
  assert.equal((await rec(w.lead.a, 'lv-lead-00002', { to: w.day(60) })).json().error, 'leave_too_long');
  const leave = await rec(w.lead.a, 'lv-lead-00003');
  assert.equal(leave.status, 201, leave.text);
  assert.equal((await rec(w.lead.a, 'lv-lead-00003')).status, 200);                                // retry replays
  assert.equal((await rec(w.lead.a, 'lv-lead-00004')).json().error, 'leave_overlaps');
  const leaveId = leave.json().leave.id as string;
  // The leave lists both rituals; only the first has a confirmed devotee booking.
  const aff = (await h.request('/v1/rituals/leave/affected?id=' + leaveId, w.lead.a)).json();
  assert.deepEqual([aff.summary.occurrences, aff.summary.withBookings, aff.summary.withoutReplacement], [2, 1, 2]);
  assert.deepEqual(aff.occurrences.map((x: { confirmedBookings: number }) => x.confirmedBookings), [1, 0]);
  // Nothing is silently reassigned. The priest on leave cannot be given another ritual that day.
  const o3 = await w.schedule('12:00', '60');
  assert.equal((await h.request('/v1/rituals/assign', w.lead.a, { occurrence: o3.id, priest: demoPriest, requestKey: 'asg-lv-00003' })).json().error, 'priest_unavailable');
  // Replacing the priest of a booked ritual straight through assign is refused without the Executive Officer's approval.
  assert.equal((await h.request('/v1/rituals/assign', w.lead.a, { occurrence: o1.id, priest: demoSecondPriest, reason: 'Priest on leave', requestKey: 'asg-lv-00004' })).json().error, 'eo_approval_required');
  // No confirmed bookings: the substitution is approved at once and applied through the normal assignment.
  const p2 = await h.request('/v1/rituals/substitution', w.lead.a, { occurrence: o2.id, replacement: demoSecondPriest, leave: leaveId, reason: 'Priest on leave', requestKey: 'sb-lv-000002' });
  assert.equal(p2.status, 201, p2.text);
  assert.equal(p2.json().substitution.status, 'approved');
  assert.equal((await h.request('/v1/rituals/assign', w.lead.a, { occurrence: o2.id, priest: demoSecondPriest, reason: 'Priest on leave', requestKey: 'asg-lv-00005' })).status, 200);
  const after2 = (await store.get('ritualOccurrences', o2.id))!;
  assert.deepEqual([after2.priestId, after2.assignmentHistory?.length, after2.assignmentHistory?.[0]?.priestId], [demoSecondPriest, 1, demoPriest]);
  // With a confirmed booking: awaiting the Executive Officer; the lead cannot decide it, the Executive Officer can; then the lead applies it.
  const p1 = await h.request('/v1/rituals/substitution', w.lead.a, { occurrence: o1.id, replacement: demoSecondPriest, leave: leaveId, reason: 'Priest on leave', requestKey: 'sb-lv-000001' });
  assert.equal(p1.status, 201, p1.text);
  assert.equal(p1.json().substitution.status, 'awaiting_approval');
  const sid = p1.json().substitution.id as string;
  assert.equal((await h.request('/v1/rituals/substitution', w.lead.a, { occurrence: o1.id, replacement: demoSecondPriest, reason: 'Again', requestKey: 'sb-lv-000003' })).json().error, 'substitution_already_open');
  assert.equal((await h.request('/v1/rituals/substitution/decide', w.lead.a, { substitution: sid, decision: 'approve', reason: 'Lead tries', requestKey: 'sd-lv-000001' })).json().error, 'executive_officer_only');
  assert.equal((await h.request('/v1/rituals/assign', w.lead.a, { occurrence: o1.id, priest: demoSecondPriest, reason: 'Priest on leave', requestKey: 'asg-lv-00006' })).json().error, 'eo_approval_required');
  const decided = await h.request('/v1/rituals/substitution/decide', w.officer.a, { substitution: sid, decision: 'approve', reason: 'Qualified replacement, devotees kept', requestKey: 'sd-lv-000002' });
  assert.equal(decided.status, 200, decided.text);
  assert.equal((await h.request('/v1/rituals/assign', w.lead.a, { occurrence: o1.id, priest: demoSecondPriest, reason: 'Priest on leave', requestKey: 'asg-lv-00007' })).status, 200);
  const after1 = (await store.get('ritualOccurrences', o1.id))!;
  assert.deepEqual([after1.priestId, after1.assignmentHistory?.[0]?.priestId, after1.assignmentHistory?.[0]?.substitutionId], [demoSecondPriest, demoPriest, sid]);
  assert.equal((await store.get('ritualSubstitutions', sid))!.status, 'applied');
  // Another temple sees none of it; ending the leave frees the days.
  assert.equal((await h.request('/v1/rituals/leaves', w.lead.b)).json().leaves.length, 0);
  assert.equal((await h.request('/v1/rituals/leaves', w.lead.a)).json().leaves.length, 1);
  assert.equal((await h.request('/v1/rituals/leave/cancel', w.lead.a, { leave: leaveId, reason: 'Recovered early', requestKey: 'lc-lv-000001' })).status, 200);
  assert.equal((await h.request('/v1/rituals/assign', w.lead.a, { occurrence: o3.id, priest: demoPriest, requestKey: 'asg-lv-00008' })).status, 200);
});

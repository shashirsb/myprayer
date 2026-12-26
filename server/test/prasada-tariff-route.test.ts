// Phase 6 round 2 (ChatGPT ruling): a prasada price can go the governed way: administrator asks, Executive Officer reviews, District Commissioner approves with a reference.
// The temple is on the shorter existing route until the District Commissioner approves the change of route; both routes keep one rate history.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hospitalityWorld } from './hospitality-world.ts';

let n = 0;
const rk = (p: string) => p + '-' + (++n) + '-' + Date.now();

test('governed price route: three steps with a reference; the short route is refused while it is on; going back needs the District Commissioner', async () => {
  const w = await hospitalityWorld({ activate: { prasada: ['a'] } });
  const k = await w.kitchenSetup('a');
  const admin = await w.verifier();
  const rates = async () => (await w.h.hospitalityStore.find('rates', { institution: k.paid.institution, target: k.paid.id }, 100)) as { status: string; amountMinor: number; via?: string; authorityReference?: string; decidedBy?: string }[];
  // 1. The temple starts on the short route: an administrator's price goes to the Executive Officer, who decides it.
  const short = await (await w.proposeRate('a', 'prasada', k.paid.id, '40')).json();
  const shortId = short.rate?.id ?? short.id;
  await w.ok(w.h.request('/v1/hospitality/rates/decide', w.rateApprover.a, { rate: shortId, decision: 'reject', reason: 'Not this price' }), 200);
  // 2. The Executive Officer asks for the governed route; nothing changes until the District Commissioner approves.
  const ask = await w.ok(w.h.request('/v1/accommodation/governance/propose', w.officer.a, { kind: 'tariff_route', route: 'eo_then_dc', reason: 'Pilot: prices need the District Commissioner', requestKey: rk('route') }), 201);
  assert.equal((await w.proposeRate('a', 'prasada', k.paid.id, '41')).status, 201, 'unchanged until approved');
  await w.ok(w.h.request('/v1/accommodation/governance/decide', w.approver, { change: ask.change.id, decision: 'approve', reason: 'Approved for the pilot' }), 200);
  // 3. On the governed route a price cannot go straight to the Executive Officer; the pending short-route price from before is still decided as it was.
  const direct = await w.proposeRate('a', 'prasada', k.paid.id, '42');
  assert.equal(direct.status, 409); assert.equal(direct.json().error, 'tariff_route_requires_dc');
  // 4. Administrator asks (reference required), Executive Officer reviews, the District Commissioner approves with a reference.
  const noRef = await w.h.request('/v1/accommodation/governance/propose', admin, { kind: 'meal_tariff', offering: k.paid.id, amount: '45', effectiveFrom: w.day(1), reason: 'Festival price', requestKey: rk('t0') });
  assert.equal(noRef.status, 400); assert.equal(noRef.json().error, 'reference_required');
  const t = await w.ok(w.h.request('/v1/accommodation/governance/propose', admin, { kind: 'meal_tariff', offering: k.paid.id, amount: '45', effectiveFrom: w.day(1), reference: 'ORD/2026/118', reason: 'Festival price', requestKey: rk('t1') }), 201);
  assert.equal(t.change.status, 'proposed');
  assert.equal((await w.h.request('/v1/accommodation/governance/decide', w.approver, { change: t.change.id, decision: 'approve', reason: 'Skipping the Executive Officer', reference: 'DC/1' })).status, 403, 'the District Commissioner cannot skip the Executive Officer');
  assert.equal((await w.h.request('/v1/accommodation/governance/decide', admin, { change: t.change.id, decision: 'approve', reason: 'Self review' })).status, 403, 'the administrator cannot review their own ask');
  const eo = await w.ok(w.h.request('/v1/accommodation/governance/decide', w.officer.a, { change: t.change.id, decision: 'approve', reason: 'Reviewed against the festival costs' }), 200);
  assert.equal(eo.change.status, 'eo_approved'); assert.equal(eo.final, false);
  assert.ok(!(await rates()).some(r => r.amountMinor === 4500), 'no price yet');
  const noDcRef = await w.h.request('/v1/accommodation/governance/decide', w.approver, { change: t.change.id, decision: 'approve', reason: 'Approved' });
  assert.equal(noDcRef.status, 400); assert.equal(noDcRef.json().error, 'reference_required');
  const dc = await w.ok(w.h.request('/v1/accommodation/governance/decide', w.approver, { change: t.change.id, decision: 'approve', reason: 'Approved for the festival', reference: 'DC/ORD/2026/118' }), 200);
  assert.equal(dc.final, true);
  const made = (await rates()).find(r => r.amountMinor === 4500)!;
  assert.equal(made.status, 'approved'); assert.equal(made.via, 'governance'); assert.equal(made.authorityReference, 'DC/ORD/2026/118');
  // 5. A turned-down price leaves no rate; going back to the short route also needs the District Commissioner.
  const t2 = await w.ok(w.h.request('/v1/accommodation/governance/propose', admin, { kind: 'meal_tariff', offering: k.paid.id, amount: '60', effectiveFrom: w.day(2), reference: 'ORD/2026/119', reason: 'Higher price', requestKey: rk('t2') }), 201);
  await w.ok(w.h.request('/v1/accommodation/governance/decide', w.officer.a, { change: t2.change.id, decision: 'reject', reason: 'Too high for the cost' }), 200);
  assert.ok(!(await rates()).some(r => r.amountMinor === 6000));
  const back = await w.ok(w.h.request('/v1/accommodation/governance/propose', w.officer.a, { kind: 'tariff_route', route: 'eo_final', reason: 'Pilot over', requestKey: rk('back') }), 201);
  await w.ok(w.h.request('/v1/accommodation/governance/decide', w.approver, { change: back.change.id, decision: 'approve', reason: 'Pilot over' }), 200);
  assert.equal((await w.h.request('/v1/accommodation/governance/propose', admin, { kind: 'meal_tariff', offering: k.paid.id, amount: '50', effectiveFrom: w.day(3), reference: 'X1X', reason: 'Governed route is off', requestKey: rk('t3') })).json().error, 'tariff_route_is_eo_final');
});

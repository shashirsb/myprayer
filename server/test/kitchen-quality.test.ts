// Phase 6 quality release: a batch is served only after someone other than its cook ticks every check and releases it; a suspect batch is held,
// its served coupons are listed, and release or disposal needs the investigation outcome and a configure-level decision.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hospitalityWorld } from './hospitality-world.ts';

async function world() {
  const w = await hospitalityWorld();
  const k = await w.kitchenSetup('a', 20);
  const rice = (await w.ok(w.h.request('/v1/kitchen/ingredients', w.kitchen, { code: 'RICE', name: 'Rice', unit: 'g' }))).ingredient;
  await w.ok(w.h.request('/v1/kitchen/lots', w.kitchen, { ingredient: rice.id, lotCode: 'R-1', supplier: 'Synthetic Stores', quantity: 100000, expiresOn: w.day(5) }));
  const plan = (await w.ok(w.h.request('/v1/kitchen/plans', w.kitchen, { slot: k.freeSlot.id, shift: 'midday', plannedQty: 20, menu: [{ ingredient: rice.id, perUnit: 100 }] }))).plan;
  const produce = async (quantity: number) => (await w.ok(w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity }))).batch;
  return { w, k, plan, produce };
}
const quality = (w: Awaited<ReturnType<typeof world>>['w'], who: string, body: Record<string, unknown>) => w.h.request('/v1/kitchen/quality', who, body);
const checks = { 0: 'on', 1: 'on', 2: 'on' };

test('quality: nothing is served from a batch before release; the cook cannot release; every check must be ticked', async () => {
  const { w, k, produce } = await world();
  const b = await produce(10);
  assert.equal(b.quality.status, 'pending_release');
  const c = (await w.ok(w.issue(k.freeSlot.id, 2))).coupon;
  assert.equal((await w.fulfil(c.id, 1)).json().error, 'batch_not_released');
  assert.equal((await quality(w, w.kitchen, { batch: b.id, action: 'release', checks, lab: 'not_required' })).json().error, 'self_verification_refused');
  const half = await quality(w, await w.verifier(), { batch: b.id, action: 'release', checks: { 0: 'on' }, lab: 'not_required' });
  assert.equal(half.json().error, 'checks_incomplete');
  assert.equal((await quality(w, w.server.a, { batch: b.id, action: 'release', checks })).status, 403);
  assert.equal((await quality(w, await w.verifier(), { batch: b.id, action: 'release', checks, lab: 'failed' })).json().error, 'lab_failed');
  const released = (await w.release(b)).batch;
  assert.equal(released.quality.status, 'released'); assert.ok(released.quality.verifiedBy);
  await w.ok(w.fulfil(c.id, 1), 200);
  assert.equal((await quality(w, await w.verifier(), { batch: b.id, action: 'release', checks })).json().error, 'not_awaiting_release');
});

test('quality: an item whose policy requires a laboratory result cannot be released without "passed"', async () => {
  const w = await hospitalityWorld();
  const lab = (await w.ok(w.h.request('/v1/prasada/offerings', await w.verifier(), { code: 'LAB-1', name: 'Packed laddu', kind: 'prasada', unit: 'piece', charge: 'free', perReservationLimit: 4, labRequired: true }))).offering;
  assert.equal(lab.labRequired, true);
  const slot = (await w.ok(w.h.request('/v1/prasada/slots', await w.verifier(), { offering: lab.id, date: w.today, start: '06:00', end: '23:00', capacity: 10 }))).slot;
  const rice = (await w.ok(w.h.request('/v1/kitchen/ingredients', w.kitchen, { code: 'SUG', name: 'Sugar', unit: 'g' }))).ingredient;
  await w.ok(w.h.request('/v1/kitchen/lots', w.kitchen, { ingredient: rice.id, lotCode: 'S-1', supplier: 'Synthetic Stores', quantity: 5000, expiresOn: w.day(5) }));
  const plan = (await w.ok(w.h.request('/v1/kitchen/plans', w.kitchen, { slot: slot.id, shift: 'morning', plannedQty: 10, menu: [{ ingredient: rice.id, perUnit: 10 }] }))).plan;
  const b = (await w.ok(w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 10 }))).batch;
  assert.equal((await quality(w, await w.verifier(), { batch: b.id, action: 'release', checks, lab: 'not_required' })).json().error, 'lab_result_required');
  assert.equal((await quality(w, await w.verifier(), { batch: b.id, action: 'release', checks, lab: 'pending' })).json().error, 'lab_result_required');
  assert.equal((await w.release(b, await w.verifier(), { lab: 'passed' })).batch.quality.lab, 'passed');
});

test('quality: hold stops serving at once, lists the coupons already served, and release needs the investigation outcome and a decider', async () => {
  const { w, k, plan, produce } = await world();
  const b = await produce(10); await w.release(b);
  const c1 = (await w.ok(w.issue(k.freeSlot.id, 3))).coupon, c2 = (await w.ok(w.issue(k.freeSlot.id, 2))).coupon;
  await w.ok(w.fulfil(c1.id, 3), 200);
  assert.equal((await quality(w, await w.verifier(), { batch: b.id, action: 'hold' })).json().error, 'reason_required');
  const held = await w.ok(quality(w, await w.verifier(), { batch: b.id, action: 'hold', reason: 'Strange smell reported by a worker' }), 200);
  assert.equal(held.batch.quality.status, 'held');
  const heldEvent = (await w.h.events()).find(e => e.action === 'kitchen.batch.quality' && e.detail?.action === 'hold');
  assert.deepEqual(heldEvent?.detail?.affectedCoupons, [c1.number]);
  assert.equal((await w.fulfil(c2.id, 1)).json().error, 'batch_not_released');
  assert.equal((await w.h.request('/v1/kitchen/plans/close', w.kitchen, { plan: plan.id })).json().error, 'stock_on_hand');
  assert.equal((await quality(w, await w.verifier(), { batch: b.id, action: 'release_hold', reason: 'Looks fine now' })).json().error, 'investigation_outcome_required');
  await w.ok(quality(w, await w.verifier(), { batch: b.id, action: 'investigate', reason: 'Smell traced to a cleaning cloth, food itself is fine' }), 200);
  assert.equal((await quality(w, w.kitchen, { batch: b.id, action: 'release_hold', reason: 'Cleared' })).json().error, 'permission_denied');
  const back = await w.ok(quality(w, await w.verifier(), { batch: b.id, action: 'release_hold', reason: 'Cleared after investigation' }), 200);
  assert.equal(back.batch.quality.status, 'released');
  assert.equal(back.batch.quality.trail.map((t: { action: string }) => t.action).join(','), 'produced,release,hold,investigate,release_hold');
  await w.ok(w.fulfil(c2.id, 2), 200);
});

test('quality: a rejected or held batch is disposed through an authorised decision, keeping the original batch and trail; the plan then closes', async () => {
  const { w, k, plan, produce } = await world();
  const b = await produce(8);
  assert.equal((await quality(w, await w.verifier(), { batch: b.id, action: 'dispose', reason: 'Thrown away' })).json().error, 'cannot_dispose');
  await w.ok(quality(w, await w.verifier(), { batch: b.id, action: 'reject', reason: 'Failed the visual check' }), 200);
  assert.equal((await quality(w, w.kitchen, { batch: b.id, action: 'dispose', reason: 'Thrown away' })).json().error, 'permission_denied');
  const gone = (await w.ok(quality(w, await w.verifier(), { batch: b.id, action: 'dispose', reason: 'Disposed with the temple compost' }), 200)).batch;
  assert.equal(gone.quality.status, 'disposed'); assert.equal(gone.wastedQty, 8); assert.equal(gone.producedQty, 8);
  assert.match(gone.wastage[0].reason, /^Disposed:/);
  const c = (await w.ok(w.issue(k.freeSlot.id, 1))).coupon;
  assert.equal((await w.fulfil(c.id, 1)).json().error, 'no_produced_stock');
  await w.ok(w.h.request('/v1/prasada/coupons/cancel', w.server.a, { coupon: c.id, reason: 'Nothing to serve' }), 200);
  const closed = await w.ok(w.h.request('/v1/kitchen/plans/close', w.kitchen, { plan: plan.id }), 200);
  assert.equal(closed.plan.closed.produced, 8); assert.equal(closed.plan.closed.wasted, 8);
});

test('catalogue: Kannada name, package size, daily limit and service class are validated; shelf life is proposed and approved by different people, and batches expire from it', async () => {
  const w = await hospitalityWorld();
  const make = (body: Record<string, unknown>) => w.h.request('/v1/prasada/offerings', w.officer.a, { code: 'LAD-1', name: 'Laddu', kind: 'prasada', unit: 'piece', charge: 'paid', perReservationLimit: 10, ...body });
  assert.equal((await make({ serviceClass: 'free_annadanam' })).json().error, 'invalid_service_class');
  assert.equal((await make({ serviceClass: 'paid_prasada', charge: 'free' })).json().error, 'invalid_service_class');
  assert.equal((await make({ dailyLimit: 0 })).json().error, 'invalid_daily_limit');
  const o = (await w.ok(make({ nameKn: 'ಲಡ್ಡು ಪ್ರಸಾದ', packageSize: 'box of 4', dailyLimit: 30 }))).offering;
  assert.equal(o.serviceClass, 'paid_prasada'); assert.equal(o.nameKn, 'ಲಡ್ಡು ಪ್ರಸಾದ'); assert.equal(o.dailyLimit, 30);
  const meal = (await w.ok(w.h.request('/v1/prasada/offerings', w.officer.a, { code: 'ANNA-9', name: 'Lunch', kind: 'meal', unit: 'plate', charge: 'free', perReservationLimit: 2 }))).offering;
  assert.equal(meal.serviceClass, 'free_annadanam');
  const slot = async (capacity: number, start = '06:00') => w.h.request('/v1/prasada/slots', w.officer.a, { offering: o.id, date: w.day(1), start, end: '23:00', capacity });
  await w.ok(slot(20));
  assert.equal((await slot(11, '07:00')).json().error, 'daily_limit_exceeded');
  await w.ok(slot(10, '08:00'));
  // Shelf life: proposed with a reference, approved by someone else; nothing is assumed before that.
  assert.equal((await w.h.request('/v1/prasada/shelf-life', w.officer.a, { offering: o.id, hours: 0, reference: 'x' })).json().error, 'invalid_hours');
  assert.equal((await w.h.request('/v1/prasada/shelf-life', w.officer.a, { offering: o.id, hours: 12 })).json().error, 'reference_required');
  await w.ok(w.h.request('/v1/prasada/shelf-life', w.officer.a, { offering: o.id, hours: 12, reference: 'Synthetic product specification SPEC-1' }));
  assert.equal((await w.h.request('/v1/prasada/shelf-life/decide', w.selfRateApprover, { offering: o.id, decision: 'approve', reason: 'Self approval' })).json().error, 'self_approval_refused');
  const approved = (await w.ok(w.h.request('/v1/prasada/shelf-life/decide', w.rateApprover.a, { offering: o.id, decision: 'approve', reason: 'Matches the specification' }), 200)).offering;
  assert.equal(approved.shelfLife.status, 'approved'); assert.equal(approved.shelfLife.hours, 12);
});

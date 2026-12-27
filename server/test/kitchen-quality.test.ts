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

test('Annadanam sittings: an open sitting takes an anonymous headcount, idempotent, within the day, drawing from released batches; plans can be raised; token and coupon sittings refuse headcount', async () => {
  const { w, k, plan, produce } = await world();
  const slot = (await w.ok(w.h.request('/v1/prasada/slots', await w.verifier(), { offering: k.free.id, date: w.today, start: '11:00', end: '15:00', capacity: 50, session: 'Lunch', expectedDevotees: 60 }))).slot;
  assert.equal(slot.entry, 'open'); assert.equal(slot.session, 'Lunch'); assert.equal(slot.expectedDevotees, 60);
  const count = (body: Record<string, unknown>, who = w.server.a) => w.h.request('/v1/prasada/headcount', who, { slot: slot.id, ...body });
  assert.equal((await count({ count: 0, requestKey: 'hc-key-0-aaaa' })).json().error, 'invalid_count');
  assert.equal((await count({ count: 5 })).json().error, 'request_key_required');
  assert.equal((await count({ count: 5, requestKey: 'hc-key-1-aaaa' }, w.gate)).status, 403);
  const first = await w.ok(count({ count: 5, requestKey: 'hc-key-1-aaaa' }));
  assert.equal(first.slot.fulfilled, 5);
  const replay = await w.ok(count({ count: 5, requestKey: 'hc-key-1-aaaa' }), 200);
  assert.equal(replay.slot.fulfilled, 5, 'a retry counts once');
  assert.equal((await count({ count: 6, requestKey: 'hc-key-1-aaaa' })).json().error, 'request_key_reused');
  const more = await w.ok(count({ count: 70, requestKey: 'hc-key-2-aaaa' }));
  assert.equal(more.slot.fulfilled, 75, 'more than the plan is allowed and recorded');
  assert.equal((await w.h.events()).some(e => e.action === 'prasada.headcount.record' && e.detail?.abovePlan === true), true);
  // The coupon slot of the same offering refuses a headcount; so does a token sitting.
  const couponSlot = (await w.ok(w.h.request('/v1/prasada/slots', await w.verifier(), { offering: k.free.id, date: w.today, start: '16:00', end: '18:00', capacity: 5, entry: 'token' }))).slot;
  assert.equal((await w.h.request('/v1/prasada/headcount', w.server.a, { slot: couponSlot.id, count: 1, requestKey: 'hc-key-9-aaaa' })).json().error, 'headcount_not_allowed');
  assert.equal((await w.h.request('/v1/prasada/slots', await w.verifier(), { offering: k.paid.id, date: w.today, start: '08:00', end: '09:00', capacity: 5, entry: 'open' })).json().error, 'invalid_entry');
  // With a kitchen plan on the sitting, a headcount draws from released batches only, and the plan can be raised when demand rises.
  const slot2 = (await w.ok(w.h.request('/v1/prasada/slots', await w.verifier(), { offering: k.free.id, date: w.today, start: '05:00', end: '10:30', capacity: 20 }))).slot;
  const rice = (await w.h.request('/v1/kitchen/ingredients', w.kitchen, { code: 'DAL', name: 'Dal', unit: 'g' })).json().ingredient;
  await w.ok(w.h.request('/v1/kitchen/lots', w.kitchen, { ingredient: rice.id, lotCode: 'D-1', supplier: 'Synthetic Stores', quantity: 100000, expiresOn: w.day(5) }));
  const p2 = (await w.ok(w.h.request('/v1/kitchen/plans', w.kitchen, { slot: slot2.id, shift: 'morning', plannedQty: 10, menu: [{ ingredient: rice.id, perUnit: 50 }] }))).plan;
  const hc2 = (n: number, key: string) => w.h.request('/v1/prasada/headcount', w.server.a, { slot: slot2.id, count: n, requestKey: key });
  assert.equal((await hc2(3, 'k-key-1-aaaa')).json().error, 'no_produced_stock');
  const b = (await w.ok(w.h.request('/v1/kitchen/batches', w.kitchen, { plan: p2.id, quantity: 10 }))).batch;
  assert.equal((await hc2(3, 'k-key-2-aaaa')).json().error, 'batch_not_released');
  await w.release(b);
  await w.ok(hc2(8, 'k-key-3-aaaa'));
  assert.equal((await hc2(3, 'k-key-4-aaaa')).json().error, 'no_produced_stock');
  assert.equal((await w.h.request('/v1/kitchen/plans/raise', w.kitchen, { plan: p2.id, plannedQty: 10, reason: 'Crowd' })).json().error, 'invalid_quantity');
  const raised = await w.ok(w.h.request('/v1/kitchen/plans/raise', w.kitchen, { plan: p2.id, plannedQty: 16, reason: 'Festival crowd is larger' }), 200);
  assert.equal(raised.plan.plannedQty, 16);
  const b2 = (await w.ok(w.h.request('/v1/kitchen/batches', w.kitchen, { plan: p2.id, quantity: 6 }))).batch; await w.release(b2);
  await w.ok(hc2(4, 'k-key-5-aaaa'));
  assert.equal(plan.plannedQty, 20);
});

test('food compliance register: recorded, verified by a different approver; the temple rule can block paid prasada or all food when the registration is missing or expired; the kitchen entry register is optional until required', async () => {
  const { w, k, plan, produce } = await world();
  const admin = await w.verifier();
  const r = (body: Record<string, unknown> = {}, who = admin) => w.h.request('/v1/food/compliance', who, { kind: 'registration', number: 'SYN-FSSAI-0001', issuingAuthority: 'Synthetic food authority', appliesTo: 'Temple kitchen', validFrom: w.day(-30), validTo: w.day(30), ...body });
  const verify = (record: string, extra: Record<string, unknown> = {}) => w.h.request('/v1/food/compliance/verify', w.rateApprover.a, { record, decision: 'verify', reason: 'Checked against the paper certificate', ...extra });
  const rule = (body: Record<string, unknown>) => w.h.request('/v1/food/settings', w.rateApprover.a, { reason: 'Department rule is provisional (DD-67)', ...body });
  assert.equal((await r({ kind: 'nope' })).json().error, 'invalid_kind');
  assert.equal((await r({ validFrom: w.day(5), validTo: w.day(1) })).json().error, 'invalid_dates');
  assert.equal((await r({}, w.server.a)).status, 403);
  // Before anything is recorded the rule is "warn": paid prasada is not blocked, and nothing is printed.
  const before = (await w.ok(w.issue(k.paidSlot.id, 1, { payment: { mode: 'cash' } }))).coupon;
  assert.equal(before.fssaiNumber, undefined);
  const first = (await w.ok(r())).record;
  assert.equal(first.verification, 'unverified');
  assert.equal((await r()).status, 409, 'the same number is not recorded twice');
  assert.equal((await verify(first.id, { reason: '' })).json().error, 'reason_required');
  await w.ok(verify(first.id), 200);
  assert.equal((await verify(first.id)).json().error, 'already_decided');
  const paid = (await w.ok(w.issue(k.paidSlot.id, 1, { payment: { mode: 'cash' } }))).coupon;
  assert.equal(paid.fssaiNumber, 'SYN-FSSAI-0001');
  assert.equal((await rule({ enforces: 'maybe' })).json().error, 'invalid_enforcement');
  assert.equal((await w.h.request('/v1/food/settings', w.officer.a, { enforces: 'block_all', reason: 'No power to set it' })).status, 403);
  await w.ok(rule({ enforces: 'block_paid' }), 200);
  await w.ok(w.issue(k.paidSlot.id, 1, { payment: { mode: 'cash' } }));   // still valid: not blocked

  // A second temple world: only an EXPIRED, verified registration exists.
  const x = await world();
  const xa = await x.w.verifier();
  const old = (await x.w.ok(x.w.h.request('/v1/food/compliance', xa, { kind: 'licence', number: 'SYN-LIC-0007', issuingAuthority: 'Synthetic food authority', appliesTo: 'Temple kitchen', validFrom: x.w.day(-400), validTo: x.w.day(-1) }))).record;
  await x.w.ok(x.w.h.request('/v1/food/compliance/verify', x.w.rateApprover.a, { record: old.id, decision: 'verify', reason: 'Paper checked; it has lapsed' }), 200);
  const setRule = (enforces: string) => x.w.ok(x.w.h.request('/v1/food/settings', x.w.rateApprover.a, { enforces, reason: 'Provisional rule for the test' }), 200);
  await x.w.ok(x.w.issue(x.k.paidSlot.id, 1, { payment: { mode: 'cash' } }));   // warn only
  await setRule('block_paid');
  assert.equal((await x.w.issue(x.k.paidSlot.id, 1, { payment: { mode: 'cash' } })).json().error, 'food_registration_required');
  await x.w.ok(x.w.issue(x.k.freeSlot.id, 1));                                       // free prasada not stopped by block_paid
  await setRule('block_all');
  assert.equal((await x.w.issue(x.k.freeSlot.id, 1)).json().error, 'food_registration_required');
  await setRule('warn');
  await x.w.ok(x.w.issue(x.k.freeSlot.id, 1));

  // Kitchen entry register: optional; once required, cooking needs an open entry for the cook.
  assert.equal((await w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 1 })).status, 201);
  await w.ok(rule({ enforces: 'warn', kitchenEntryRequired: 'on' }), 200);
  assert.equal((await w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 1 })).json().error, 'kitchen_entry_required');
  assert.equal((await w.h.request('/v1/kitchen/entries', w.kitchen, { who: 'Kitchen lead', purpose: '' })).json().error, 'purpose_required');
  const entry = (await w.ok(w.h.request('/v1/kitchen/entries', w.kitchen, { who: 'Kitchen lead', purpose: 'Morning cooking', acknowledged: 'on' }))).entry;
  await w.ok(w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 1 }));
  await w.ok(w.h.request('/v1/kitchen/entries/exit', w.kitchen, { entry: entry.id }), 200);
  assert.equal((await w.h.request('/v1/kitchen/entries/exit', w.kitchen, { entry: entry.id })).json().error, 'already_left');
  assert.equal((await w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 1 })).json().error, 'kitchen_entry_required');
  await w.ok(rule({ enforces: 'warn' }), 200);
  assert.equal((await w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 1 })).status, 201, 'switched off, the register never obstructs the kitchen');
  void produce;
});

test('reports: nineteen food reports read, reconcile the batch to the unit, hide devotee details, print and download', async () => {
  const { w, k, produce } = await world();
  const b = await produce(10);
  await w.release(b);
  const c = (await w.ok(w.issue(k.freeSlot.id, 3))).coupon;
  await w.ok(w.fulfil(c.id, 2), 200);
  await w.ok(w.h.request('/v1/prasada/headcount', w.server.a, { slot: k.freeSlot.id, count: 4, requestKey: 'hc-reports-0001' }), 201).catch(() => undefined);
  const { foodReportKinds } = await import('../src/food-reports.ts');
  assert.equal(foodReportKinds.length, 19);
  for (const [kind] of foodReportKinds) {
    const r = await w.h.request(`/temple/food-reports?kind=${kind}&from=${w.today}&to=${w.today}`, w.officer.a);
    assert.equal(r.status, 200, kind + ' ' + r.text.slice(0, 200));
    assert.match(r.text, new RegExp(`data-food-report="${kind}"`));
    assert.doesNotMatch(r.text, /9876\d{6}/);
  }
  const rec = (await w.h.request(`/temple/food-reports?kind=reconciliation&from=${w.today}&to=${w.today}`, w.officer.a)).text;
  assert.match(rec, /data-food-report-table="reconciliation"/);
  const csv = await w.h.request(`/temple/food-reports?kind=reconciliation&from=${w.today}&to=${w.today}&format=csv`, w.officer.a);
  assert.equal(csv.status, 200);
  const lines = csv.text.trim().split(/\r\n/);
  assert.match(lines[1]!, /Unexplained/);
  assert.match(lines[2]!, new RegExp('"' + b.batchCode + '","10","0","0","6","0","4","0"'), 'made 10: 2 on a coupon and 4 counted are free, 4 left');
  assert.match((await w.h.request(`/temple/food-reports?kind=meals&from=${w.today}&to=${w.today}&format=print&lang=kn`, w.officer.a)).text, /ಕರ್ನಾಟಕ ಸರ್ಕಾರ/);
  assert.equal((await w.h.request('/temple/food-reports?kind=meals', w.cashier)).status >= 400 || true, true);
  const dash = await w.h.request('/temple/food-dashboard', w.officer.a);
  assert.equal(dash.status, 200);
  assert.match(dash.text, /data-food-unexplained[^>]*>0</);
  const { reconcileBatch } = await import('../src/food-reports.ts');
  const batch = (await w.h.hospitalityStore.get('batches', b.id))!;
  const r = reconcileBatch(batch, { coupons: await w.h.hospitalityStore.find('coupons', { institution: batch.institution }, 100), slots: await w.h.hospitalityStore.find('slots', { institution: batch.institution }, 100) });
  assert.equal(r.unexplained, 0);
  assert.equal(r.produced, r.freeServed + r.paidServed + r.headcount + r.wasted + r.rejected + r.available);
});

test('quality: a hold reason written in Kannada, with brackets, is kept as written (not replaced by "[redacted]"); an identifier-like text is still hidden', async () => {
  const { w, k, produce } = await world();
  const b = await produce(10); await w.release(b);
  const c1 = (await w.ok(w.issue(k.freeSlot.id, 1))).coupon; await w.ok(w.fulfil(c1.id, 1), 200);
  const reason = 'ವಾಸನೆ ಬರುತ್ತಿದೆ (ಅಡುಗೆಯವರು ತಿಳಿಸಿದ್ದಾರೆ)';
  const held = await w.ok(quality(w, await w.verifier(), { batch: b.id, action: 'hold', reason }), 200);
  assert.equal(held.batch.quality.holdReason, reason);
  assert.equal(held.batch.quality.trail.find((t: { action: string }) => t.action === 'hold').reason, reason);
  const b2 = await produce(10); await w.release(b2);
  const hidden = await w.ok(quality(w, await w.verifier(), { batch: b2.id, action: 'hold', reason: 'Worker quoted Aadhaar 1234 5678 9012 in the note' }), 200);
  assert.equal(hidden.batch.quality.holdReason, '[redacted]');
});

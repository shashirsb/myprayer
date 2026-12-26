// Phase 6 multi-item orders: one order, one payment, a coupon per line; online sale only for paid items that were approved for it (EO then DC) and not suspended.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoLogin } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';

let n = 0;
const rk = () => 'order-' + (++n) + '-' + Date.now();

test('counter order: two items, one order number, one cash payment, idempotent replay, limits refused as a whole', async () => {
  const w = await hospitalityWorld({ activate: { prasada: ['a'] } });
  const k = await w.kitchenSetup('a');
  const key = rk();
  const body = { lines: [{ slot: k.freeSlot.id, quantity: 2 }, { slot: k.paidSlot.id, quantity: 3 }], payment: { mode: 'cash' }, requestKey: key };
  const r = await w.ok(w.h.request('/v1/prasada/orders', w.cashier, body));
  assert.equal(r.coupons.length, 2);
  assert.equal(r.order.totalMinor, 7500);
  assert.equal(new Set(r.coupons.map((c: { basket: { orderNumber: string } }) => c.basket.orderNumber)).size, 1);
  assert.deepEqual(r.coupons.map((c: { amountMinor: number }) => c.amountMinor), [0, 7500]);
  const again = await w.ok(w.h.request('/v1/prasada/orders', w.cashier, body), 200);
  assert.equal(again.replayed, true);
  assert.deepEqual(again.coupons.map((c: { id: string }) => c.id), r.coupons.map((c: { id: string }) => c.id));
  assert.equal((await w.h.hospitalityStore.get('slots', k.paidSlot.id))!.allocated, 3, 'places taken once');
  // The same key with other lines is refused; a line over its limit refuses the whole order and takes nothing.
  assert.equal((await w.h.request('/v1/prasada/orders', w.cashier, { ...body, lines: [{ slot: k.freeSlot.id, quantity: 1 }] })).json().error, 'request_key_reused');
  const before = (await w.h.hospitalityStore.get('slots', k.freeSlot.id))!.allocated;
  const bad = await w.h.request('/v1/prasada/orders', w.cashier, { lines: [{ slot: k.freeSlot.id, quantity: 1 }, { slot: k.paidSlot.id, quantity: 99 }], payment: { mode: 'cash' }, requestKey: rk() });
  assert.ok(bad.status >= 400);
  assert.equal((await w.h.hospitalityStore.get('slots', k.freeSlot.id))!.allocated, before);
});

test('online order: a paid item is sold online only after approval; a basket is one payment and confirms or expires together; suspension stops it at once', async () => {
  const w = await hospitalityWorld({ activate: { prasada: ['a'] } });
  const k = await w.kitchenSetup('a');
  const code = w.code('a'), phone = '9876500073';
  const pub = (verb: string, body: object) => w.h.request(`/v1/public/temples/${code}/stays/${verb}`, '', body);
  const lines = [{ slot: k.freeSlot.id, quantity: 1 }, { slot: k.paidSlot.id, quantity: 2 }];
  assert.equal((await pub('book-meal', { lines, phone, requestKey: rk() })).json().error, 'not_available_online');
  await w.onlineMeal(k.paidSlot.offeringId);
  const order = await pub('book-meal', { lines, phone, consent: true, requestKey: rk() });
  assert.equal(order.status, 201, order.text);
  assert.equal(order.json().order.totalMinor, 5000);
  const coupons = order.json().coupons as { id: string; status: string }[];
  assert.deepEqual(coupons.map(c => c.status), ['awaiting_payment', 'awaiting_payment']);
  const paid = await pub('pay', { coupon: coupons[0]!.id, phone });
  assert.equal(paid.json().paid, true, paid.text);
  for (const c of coupons) assert.equal((await w.h.hospitalityStore.get('coupons', c.id))!.status, 'reserved');
  // Suspended by the EO: new online sales stop, the paid coupons stay valid.
  await w.ok(w.h.request('/v1/prasada/online/suspend', w.officer.a, { offering: k.paidSlot.offeringId, reason: 'Kitchen closed for cleaning' }), 200);
  assert.equal((await pub('book-meal', { lines, phone, requestKey: rk() })).json().error, 'not_available_online');
  assert.equal((await pub('book-meal', { slot: k.paidSlot.id, quantity: 1, phone, requestKey: rk() })).json().error, 'not_available_online');
  assert.equal((await w.h.hospitalityStore.get('coupons', coupons[1]!.id))!.status, 'reserved');
  // Free items are not online-booking items.
  assert.equal((await w.h.request('/v1/accommodation/governance/propose', w.officer.a, { kind: 'online_meal', offering: k.freeSlot.offeringId, enable: true, reason: 'Try free item', requestKey: rk() })).json().error, 'only_paid_items_online');
});

test('cancellation policy v1: devotee refund only before production; temple causes always refund; closing a service refunds paid and cancels free without money', async () => {
  const w = await hospitalityWorld({ activate: { prasada: ['a'] } });
  const k = await w.kitchenSetup('a');
  const buy = async (qty: number) => (await w.ok(w.issue(k.paidSlot.id, qty, { payment: { mode: 'cash' } }, w.cashier))).coupon;
  const cancel = (c: { id: string }, body: Record<string, unknown> = {}) => w.h.request('/v1/prasada/coupons/cancel', w.cashier, { coupon: c.id, reason: 'Asked at the counter', ...body });
  const first = await buy(2);
  assert.equal((await w.ok(cancel(first), 200)).coupon.cancelled.refundDueMinor, 5000, 'before production: full refund');
  // Production committed: a devotee's own cancellation is not refunded, a temple cause is.
  const rice = (await w.ok(w.h.request('/v1/kitchen/ingredients', w.kitchen, { code: 'RICE', name: 'Rice', unit: 'g' }))).ingredient;
  await w.ok(w.h.request('/v1/kitchen/lots', w.kitchen, { ingredient: rice.id, lotCode: 'R-1', supplier: 'Synthetic Stores', quantity: 100000, expiresOn: w.day(5) }));
  const plan = (await w.ok(w.h.request('/v1/kitchen/plans', w.kitchen, { slot: k.paidSlot.id, shift: 'midday', plannedQty: 10, menu: [{ ingredient: rice.id, perUnit: 100 }] }))).plan;
  await w.ok(w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 5 }));
  const second = await buy(2), third = await buy(1);
  const own = (await w.ok(cancel(second), 200)).coupon.cancelled;
  assert.deepEqual([own.refundDueMinor, own.cause, own.policy], [0, 'devotee', 'food-cancel-v1']);
  const temple = (await w.ok(cancel(third, { cause: 'suspect_batch' }), 200)).coupon.cancelled;
  assert.deepEqual([temple.refundDueMinor, temple.cause], [2500, 'suspect_batch']);
  // Closing the service cancels what is left; free coupons carry no money.
  const open1 = await buy(3), freeC = (await w.ok(w.issue(k.freeSlot.id, 2))).coupon;
  const closed = await w.ok(w.h.request('/v1/prasada/slots/close', w.officer.a, { slot: k.paidSlot.id, reason: 'Kitchen fire, no food can be served' }), 200);
  assert.equal(closed.refundDueMinor, 7500);
  assert.equal((await w.h.hospitalityStore.get('coupons', open1.id))!.cancelled!.refundDueMinor, 7500);
  assert.equal((await w.h.request('/v1/prasada/slots/close', w.officer.a, { slot: k.freeSlot.id })).json().error, 'reason_required');
  const f = await w.ok(w.h.request('/v1/prasada/slots/close', w.officer.a, { slot: k.freeSlot.id, reason: 'No volunteers today' }), 200);
  assert.deepEqual([f.free, f.refundDueMinor], [1, 0]);
  assert.equal((await w.h.hospitalityStore.get('coupons', freeC.id))!.status, 'cancelled');
  assert.equal((await w.issue(k.paidSlot.id, 1, { payment: { mode: 'cash' } }, w.cashier)).json().error, 'slot_closed');
});

test('uncollected: marked only after the service ends, no refund, the EO re-issues once with no new revenue', async () => {
  const w = await hospitalityWorld({ activate: { prasada: ['a'] } });
  const k = await w.kitchenSetup('a');
  const c = (await w.ok(w.issue(k.paidSlot.id, 2, { payment: { mode: 'cash' } }, w.cashier))).coupon;
  const next = (await w.ok(w.h.request('/v1/prasada/slots', w.officer.a, { offering: k.paid.id, date: w.day(1), start: '06:00', end: '22:00', capacity: 20 }))).slot;
  assert.equal((await w.h.request('/v1/prasada/coupons/uncollected', w.cashier, { coupon: c.id })).json().error, 'service_not_ended');
  w.h.advance(20 * 3_600_000);
  w.h.resetSessions();
  const cashier = await w.h.signIn(demoLogin, 'cashier@temple-a'), officer = await w.h.signIn(demoLogin, 'executive-officer@temple-a'), eo = await w.h.signIn(demoApprover, 'appointed-administrator@temple-a');
  const marked = await w.ok(w.h.request('/v1/prasada/coupons/uncollected', cashier, { coupon: c.id }), 200);
  assert.equal(marked.coupon.uncollected.quantity, 2);
  assert.equal(marked.coupon.status, 'reserved', 'no automatic refund or cancellation');
  assert.equal((await w.h.request('/v1/prasada/coupons/reissue', cashier, { coupon: c.id, slot: next.id, reason: 'Devotee was ill' })).status, 403);
  const again = await w.ok(w.h.request('/v1/prasada/coupons/reissue', officer, { coupon: c.id, slot: next.id, reason: 'Devotee was ill' }), 201);
  assert.equal(again.coupon.amountMinor, 0);
  assert.equal(again.coupon.reissueOf.number, c.number);
  const old = (await w.h.hospitalityStore.get('coupons', c.id))!;
  assert.deepEqual([old.status, old.cancelled!.refundDueMinor, old.uncollected!.reissued!.number], ['cancelled', 0, again.coupon.number]);
  assert.equal((await w.h.request('/v1/prasada/coupons/reissue', officer, { coupon: c.id, slot: next.id, reason: 'Second try' })).json().error, 'already_reissued');
});

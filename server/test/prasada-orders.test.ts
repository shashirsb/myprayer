// Phase 6 multi-item orders: one order, one payment, a coupon per line; online sale only for paid items that were approved for it (EO then DC) and not suspended.
import assert from 'node:assert/strict';
import test from 'node:test';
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

// Food / prasada service (module 6): per-temple module activation, offerings and service slots by the officer, stock by the kitchen lead,
// free and paid coupons (tariff-style prices, recorded-offline payment at the counter), quantity limits and capacity under concurrency,
// counter fulfilment with duplicate-fulfilment protection and retry safety, cancellations with an audit trail, two-temple isolation and the
// auditor's lineage. Every refused action is evidenced. Synthetic data, local only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hospitalityWorld } from './hospitality-world.ts';
import { upiPaid } from './upi-helper.ts';

test('module enablement is per temple and per module: prasada stays off while accommodation is active', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const k = await w.kitchenSetup('a');
  assert.equal((await w.issue(k.freeSlot.id, 1)).json().error, 'prasada_module_not_active');
  await w.setModule('a', 'prasada', 'active');
  assert.equal((await w.issue(k.freeSlot.id, 1)).status, 201);
  await w.setModule('a', 'prasada', 'suspended');
  const c = await w.issue(k.freeSlot.id, 1);
  assert.equal(c.json().error, 'prasada_module_not_active');
  assert.equal((await w.h.request('/temple/prasada', w.server.a)).status, 200, 'records stay readable');
});

test('setup: the officer adds offerings and slots; the kitchen lead records stock but never below what is issued; others are refused', async () => {
  const w = await hospitalityWorld();
  const k = await w.kitchenSetup('a', 5);
  for (const who of [w.server.a, w.cashier, w.desk.a]) {
    assert.equal((await w.h.request('/v1/prasada/offerings', who, { code: 'NOPE', name: 'Not allowed', kind: 'prasada', unit: 'packet', charge: 'free', perReservationLimit: 1 })).status, 403);
  }
  assert.equal((await w.h.request('/v1/prasada/offerings', w.officer.a, { code: 'BIG', name: 'Too many', kind: 'prasada', unit: 'packet', charge: 'free', perReservationLimit: 50 })).json().error, 'invalid_limit');
  assert.equal((await w.h.request('/v1/prasada/slots', w.officer.a, { offering: k.free.id, date: w.today, start: '06:00', end: '22:00', capacity: 3 })).json().error, 'slot_exists');
  assert.equal((await w.h.request('/v1/prasada/slots', w.officer.a, { offering: k.free.id, date: w.day(-1), start: '06:00', end: '22:00', capacity: 3 })).json().error, 'invalid_date');
  assert.equal((await w.h.request('/v1/prasada/slots', w.officer.a, { offering: k.free.id, date: w.today, start: '12:00', end: '11:00', capacity: 3 })).json().error, 'invalid_window');
  const evening = await w.ok(w.h.request('/v1/prasada/slots', w.kitchen, { offering: k.free.id, date: w.day(1), start: '18:00', end: '20:00', capacity: 40 }));
  assert.equal(evening.slot.capacity, 40, 'the kitchen lead can add a slot');
  await w.ok(w.issue(k.freeSlot.id, 4));
  assert.equal((await w.h.request('/v1/prasada/stock', w.kitchen, { slot: k.freeSlot.id, capacity: 3, reason: 'Fewer plates' })).json().error, 'capacity_below_allocated');
  const stock = await w.ok(w.h.request('/v1/prasada/stock', w.kitchen, { slot: k.freeSlot.id, capacity: 8, reason: 'Extra rice cooked' }), 200);
  assert.equal(stock.slot.capacity, 8);
  assert.equal((await w.h.request('/v1/prasada/stock', w.server.a, { slot: k.freeSlot.id, capacity: 9, reason: 'Not allowed' })).status, 403);
  await w.ok(w.h.request('/v1/prasada/stock', w.kitchen, { slot: k.freeSlot.id, status: 'closed', reason: 'Lunch over' }), 200);
  assert.equal((await w.issue(k.freeSlot.id, 1)).json().error, 'slot_closed');
});

test('coupons: free and paid states, approved prices, payment rules, quantity limits and capacity', async () => {
  const w = await hospitalityWorld();
  const k = await w.kitchenSetup('a');
  const free = await w.ok(w.issue(k.freeSlot.id, 2));
  assert.equal(free.coupon.number, `${w.code('a')}/PRS-2027/000001`);
  assert.deepEqual([free.coupon.amountMinor, free.coupon.charge, free.coupon.payment, free.coupon.status], [0, 'free', undefined, 'reserved']);
  assert.equal((await w.issue(k.freeSlot.id, 1, { payment: { mode: 'cash' } })).json().error, 'payment_not_expected');
  // Paid: a cashier at a counter takes the payment (recorded offline).
  assert.equal((await w.issue(k.paidSlot.id, 4, {}, w.cashier)).json().error, 'payment_mode_required');
  assert.equal((await w.issue(k.paidSlot.id, 4, { payment: { mode: 'card' } }, w.cashier)).json().error, 'payment_reference_required');
  const paid = await w.ok(w.issue(k.paidSlot.id, 4, { payment: { mode: 'upi', reference: await upiPaid(w.h, w.cashier, '100'), amount: '100' } }, w.cashier));
  assert.deepEqual([paid.coupon.unitAmountMinor, paid.coupon.amountMinor, paid.coupon.payment.mode, paid.coupon.counter], [2500, 10000, 'upi', 'syn-counter-01']);
  assert.equal((await w.issue(k.paidSlot.id, 1, { payment: { mode: 'cash', amount: '20' } }, w.cashier)).json().error, 'charge_changed');
  // Limits: per coupon (offering limit 5 for the free meal) and slot capacity (10).
  assert.equal((await w.issue(k.freeSlot.id, 6)).json().error, 'quantity_limit_exceeded');
  await w.ok(w.issue(k.freeSlot.id, 5));
  assert.equal((await w.issue(k.freeSlot.id, 4)).json().error, 'no_availability');
  await w.ok(w.issue(k.freeSlot.id, 3));
  assert.equal((await w.h.hospitalityStore.get('slots', k.freeSlot.id))!.allocated, 10);
  // A paid offering without an approved price cannot be issued.
  const unpriced = await w.ok(w.h.request('/v1/prasada/offerings', w.officer.a, { code: 'PULI', name: 'Puliyogare', kind: 'prasada', unit: 'packet', charge: 'paid', perReservationLimit: 3 }));
  const slot = await w.ok(w.h.request('/v1/prasada/slots', w.officer.a, { offering: unpriced.offering.id, date: w.today, start: '07:00', end: '21:00', capacity: 5 }));
  assert.equal((await w.issue(slot.slot.id, 1, { payment: { mode: 'cash' } }, w.cashier)).json().error, 'rate_not_approved');
  // Roles: front desk and housekeeper cannot issue.
  assert.equal((await w.issue(k.freeSlot.id, 1, {}, w.desk.a)).status, 403);
  assert.equal((await w.issue(k.freeSlot.id, 1, {}, w.housekeeper)).status, 403);
  // The meal worker's home for the module is the counter screen (the Today board is for setup, decisions and oversight); the Coupons screen lists today's coupons.
  const page = await w.h.request('/temple/prasada/coupons', w.server.a);
  assert.ok(page.text.includes(free.coupon.number));
  // The officer's Today board still lists the slots with what is left.
  assert.ok((await w.h.request('/temple/prasada', w.officer.a)).text.includes('data-remaining="0"'));
});

test('concurrency: coupons racing for the last places never exceed the slot capacity', async () => {
  const w = await hospitalityWorld();
  const k = await w.kitchenSetup('a', 7);
  const race = await Promise.all(Array.from({ length: 10 }, () => w.issue(k.freeSlot.id, 2)));
  const ok = race.filter(r => r.status === 201);
  assert.equal(ok.length, 3);
  assert.ok(race.filter(r => r.status !== 201).every(r => r.json().error === 'no_availability'));
  assert.equal((await w.h.hospitalityStore.get('slots', k.freeSlot.id))!.allocated, 6);
  assert.equal((await w.issue(k.freeSlot.id, 1)).status, 201, 'the last place is still available');
  assert.equal((await w.issue(k.freeSlot.id, 1)).json().error, 'no_availability');
});

test('fulfilment: partial then full; a served coupon is refused; never more than remaining; a retry does not serve twice; only on the service date', async () => {
  const w = await hospitalityWorld();
  const k = await w.kitchenSetup('a', 20);
  const c = (await w.ok(w.issue(k.freeSlot.id, 5))).coupon;
  assert.equal((await w.fulfil(c.number, 6)).json().error, 'quantity_exceeds_remaining');
  const part = await w.ok(w.fulfil(c.number, 2), 200);
  assert.deepEqual([part.coupon.status, part.coupon.fulfilledQuantity], ['partially_fulfilled', 2]);
  // The same request (lost response, retried) is answered from the record without serving again.
  const retry = { coupon: c.id, requestKey: 'serve-retry-000001', quantity: 3 };
  const first = await w.ok(w.h.request('/v1/prasada/fulfil', w.server.a, retry), 200);
  const again = await w.ok(w.h.request('/v1/prasada/fulfil', w.server.a, retry), 200);
  assert.deepEqual([first.coupon.status, again.replayed, again.coupon.fulfilledQuantity], ['fulfilled', true, 5]);
  assert.equal((await w.h.request('/v1/prasada/fulfil', w.server.a, { ...retry, quantity: 1 })).json().error, 'request_key_reused');
  assert.equal((await w.fulfil(c.id, 1)).json().error, 'already_fulfilled');
  assert.equal((await w.h.hospitalityStore.get('slots', k.freeSlot.id))!.fulfilled, 5);
  // Concurrent servers on one coupon: the total served never exceeds its quantity.
  const d = (await w.ok(w.issue(k.freeSlot.id, 4))).coupon;
  const race = await Promise.all(Array.from({ length: 6 }, () => w.fulfil(d.id, 1)));
  assert.equal(race.filter(r => r.status === 200).length, 4);
  assert.ok(race.filter(r => r.status !== 200).every(r => r.json().error === 'already_fulfilled'));
  // Counter form with an empty quantity: serves everything still unserved; the same empty request again is refused as fully served.
  const f = (await w.ok(w.issue(k.freeSlot.id, 3))).coupon;
  await w.ok(w.h.request('/v1/prasada/fulfil', w.server.a, { coupon: f.number, requestKey: 'serve-empty-000001', quantity: 1 }), 200);
  const rest = await w.ok(w.h.request('/v1/prasada/fulfil', w.server.a, { coupon: f.number, requestKey: 'serve-empty-000002', quantity: '' }), 200);
  assert.deepEqual([rest.coupon.status, rest.coupon.fulfilledQuantity], ['fulfilled', 3]);
  const replay = await w.ok(w.h.request('/v1/prasada/fulfil', w.server.a, { coupon: f.number, requestKey: 'serve-empty-000002', quantity: '' }), 200);
  assert.deepEqual([replay.replayed, replay.coupon.fulfilledQuantity], [true, 3]);
  assert.equal((await w.h.request('/v1/prasada/fulfil', w.server.a, { coupon: f.number, requestKey: 'serve-empty-000003', quantity: '' })).json().error, 'already_fulfilled');
  // Roles: the cashier issues but does not serve.
  const e = (await w.ok(w.issue(k.freeSlot.id, 1))).coupon;
  assert.equal((await w.fulfil(e.id, 1, {}, w.cashier)).status, 403);
  // Next day: an unserved coupon of yesterday is refused at the counter.
  w.h.advance(86_400_000);
  w.h.resetSessions();
  const server = await w.h.signIn('demo', 'meal-worker@temple-a');
  assert.equal((await w.fulfil(e.id, 1, {}, server)).json().error, 'outside_service_date');
  const refused = (await w.hospitalityEvents()).filter(x => x.action === 'prasada.coupon.fulfil' && x.outcome === 'denied').map(x => x.reason);
  for (const r of ['quantity_exceeds_remaining', 'already_fulfilled', 'request_key_reused', 'outside_service_date']) assert.ok(refused.includes(r), r);
});

test('cancellation: releases the unserved quantity once, records the refund due on paid coupons, and keeps the trail', async () => {
  const w = await hospitalityWorld();
  const k = await w.kitchenSetup('a');
  const paid = (await w.ok(w.issue(k.paidSlot.id, 6, { payment: { mode: 'cash' } }, w.cashier))).coupon;
  await w.ok(w.fulfil(paid.id, 2), 200);
  assert.equal((await w.h.request('/v1/prasada/coupons/cancel', w.cashier, { coupon: paid.id })).json().error, 'reason_required');
  const cancelled = await w.ok(w.h.request('/v1/prasada/coupons/cancel', w.cashier, { coupon: paid.id, reason: 'Devotee left early' }), 200);
  assert.deepEqual([cancelled.coupon.status, cancelled.coupon.cancelled.releasedQuantity, cancelled.coupon.cancelled.refundDueMinor], ['cancelled', 4, 10000]);
  assert.equal((await w.h.hospitalityStore.get('slots', k.paidSlot.id))!.allocated, 2);
  assert.equal((await w.ok(w.h.request('/v1/prasada/coupons/cancel', w.cashier, { coupon: paid.id, reason: 'Devotee left early' }), 200)).replayed, true);
  assert.equal((await w.h.hospitalityStore.get('slots', k.paidSlot.id))!.allocated, 2, 'released once');
  assert.equal((await w.fulfil(paid.id, 1)).json().error, 'coupon_cancelled');
  const served = (await w.ok(w.issue(k.freeSlot.id, 1))).coupon;
  await w.ok(w.fulfil(served.id), 200);
  assert.equal((await w.h.request('/v1/prasada/coupons/cancel', w.server.a, { coupon: served.id, reason: 'Too late' })).json().error, 'already_fulfilled');
  const drawer = await w.h.request('/temple/prasada/coupons/' + paid.id, w.server.a);
  assert.equal(drawer.status, 200);
  assert.ok(drawer.text.includes('data-history') && drawer.text.includes('cancelled') && drawer.text.includes('data-fulfilments'));
  const trace = await w.h.request('/v1/audit/hospitality?ref=' + encodeURIComponent(paid.number), w.auditor);
  const actions = trace.json().trace.events.map((x: { action: string; outcome: string }) => x.action + ':' + x.outcome);
  for (const a of ['hospitality.rate.approve:allowed', 'prasada.coupon.issue:allowed', 'prasada.coupon.fulfil:allowed', 'prasada.coupon.cancel:denied', 'prasada.coupon.cancel:allowed', 'prasada.coupon.fulfil:denied']) {
    assert.ok(actions.includes(a), a);
  }
});

test('tenant isolation: temple B staff cannot serve, cancel, read or restock temple A coupons and slots, by number or by ID', async () => {
  const w = await hospitalityWorld();
  const a = await w.kitchenSetup('a');
  await w.kitchenSetup('b');
  const c = (await w.ok(w.issue(a.freeSlot.id, 2))).coupon;
  assert.equal((await w.fulfil(c.number, 1, {}, w.server.b)).status, 403);
  assert.equal((await w.fulfil(c.id, 1, {}, w.server.b)).status, 403);
  assert.equal((await w.h.request('/v1/prasada/coupons/cancel', w.server.b, { coupon: c.id, reason: 'Cross temple' })).status, 403);
  assert.equal((await w.h.request('/temple/prasada/coupons/' + c.id, w.server.b)).status, 403);
  assert.equal((await w.issue(a.freeSlot.id, 1, {}, w.server.b)).json().error, 'slot_not_found');
  assert.equal((await w.h.request('/v1/prasada/stock', w.officer.b, { slot: a.freeSlot.id, capacity: 99, reason: 'Cross temple' })).status, 403);
  assert.ok(!(await w.h.request('/temple/prasada', w.server.b)).text.includes(c.number));
  assert.equal((await w.h.hospitalityStore.get('coupons', c.id))!.fulfilledQuantity, 0);
  const cross = (await w.hospitalityEvents()).filter(e => e.outcome === 'denied' && e.detail?.crossTenant === true);
  assert.ok(cross.length >= 4 && cross.every(e => e.institution === 'syn-temple-b'));
  // Public availability: per temple, remaining places only.
  const pub = await w.h.request(`/v1/public/temples/${w.code('a')}/prasada/availability`);
  assert.equal(pub.status, 200, pub.text);
  assert.ok(pub.json().slots.some((s: { remaining: number }) => s.remaining === 8) && !pub.text.includes('/PRS-'));
});

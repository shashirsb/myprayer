// Booking confirmation, synthetic payment callbacks and ticket/receipt issuance (synthetic data, in-memory demo stores).
import { qrSvg } from '../src/qr-image.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin } from '../dev/demo.ts';
import { verifyChain } from '../src/evidence.ts';
import { bookingWorld } from './booking-world.ts';

test('confirmation: a captured callback converts the hold once, moves its places from held to booked, freezes the tariff and issues one receipt', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const held = await w.hold('a', 2);
  const order = await w.order('a', held.id);
  assert.deepEqual([order.amountMinor, order.status], [6000, 'pending']);
  assert.equal((await w.order('a', held.id)).id, order.id, 'one order per hold (idempotent)');
  // A newer tariff approved before payment does not change what is charged or booked.
  await w.price('a', w.item.a, '45', w.day(1));
  // A failed attempt first: the order records the failure, and a later capture still books.
  assert.equal((await w.capture('a', order, { status: 'failed' })).json().outcome, 'failed_recorded');
  assert.deepEqual([h.bookingStore.orders.get(order.id)!.status, h.bookingStore.orders.get(order.id)!.reason], ['failed', 'payment_failed']);
  const paid = await w.capture('a', order);
  assert.deepEqual([paid.status, paid.json().outcome], [200, 'booked']);
  const slot = w.slotOf(w.slot.a);
  assert.deepEqual([slot.held, slot.booked, slot.capacity], [0, 2, 5]);
  assert.equal(h.slotStore.holdsById.get(held.id)!.status, 'converted');
  const [receipt] = w.receipts('a');
  assert.deepEqual([receipt.quantity, receipt.unitAmountMinor, receipt.totalMinor], [2, 3000, 6000]);
  assert.equal(h.bookingStore.orders.get(order.id)!.status, 'paid');
  assert.equal('reason' in h.bookingStore.orders.get(order.id)!, false, 'a paid order keeps no stale failure reason');
  // Places are consumed once: the converted hold can neither be released nor expire; capacity cannot drop below booked.
  assert.equal((await h.request('/v1/ticketing/holds/release', w.cashier.a, { hold: held.id, reason: 'After booking' })).json().error, 'hold_not_active');
  h.advance(3600_000);
  assert.equal(await h.slots.expireDue(), 0);
  assert.equal((await h.request('/v1/ticketing/slots/update', w.officer.a, { slot: w.slot.a, capacity: '1', reason: 'Too low' })).json().error, 'capacity_below_held');
  // The slot's own date: an hour later "tomorrow" can already be another day (between 23:00 and 24:00 IST).
  assert.equal((await h.request(`/v1/public/temples/${w.code('a')}/availability?date=${w.slotOf(w.slot.a).date}`)).json().slots[0].remaining, 3);
  // The counter drawer shows the receipt and its verification code.
  const drawer = await h.request('/temple?area=ticket&view=hold&hold=' + held.id, w.cashier.a);
  assert.match(drawer.text, /data-receipt-number>TR-SYN-STATE-\d{6}\/TKT-\d{4}\/000001</);
  assert.match(drawer.text, /data-order-status="paid">paid<\/dd>/);
  // The receipt's QR is rendered as an inline SVG image of the signed token (no script, no link, no token text in the image markup).
  const issued = [...h.bookingStore.receiptsById.values()].find(r => r.orderId === order.id)!;
  assert.ok(drawer.text.includes('<figure class="qr-image" data-qr-image>' + qrSvg(issued.qr, 'QR code for ticket ' + issued.number)));
  assert.doesNotMatch(drawer.text.match(/<svg[\s\S]*?<\/svg>/)![0], /<script|href=|MPQ1\./);
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'ticketing.receipt.issue' && e.institution === 'syn-temple-a' && e.detail?.number === receipt.number));
  assert.ok(events.some(e => e.action === 'payment.callback' && e.outcome === 'allowed' && e.detail?.outcome === 'booked'));
  assert.equal(verifyChain(events).ok, true);
});

test('callback authentication and binding: bad signature, malformed payload, unknown order, amount and tenant mismatch are refused, retained and audited; the order stays payable', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const order = await w.order('a', (await w.hold('a', 1)).id);
  const forged = await w.capture('a', order, {}).then(() => w.callback({ orderId: order.id, temple: w.code('a'), amountMinor: order.amountMinor }, { secret: 'f'.repeat(64) }));
  assert.equal(forged.status, 401);
  assert.equal(h.bookingStore.orders.get(order.id)!.status, 'paid', 'the genuine capture before it was applied');
  const second = await w.order('a', (await w.hold('a', 1)).id);
  const outcomes = [
    await w.callback({ orderId: second.id, temple: w.code('a'), amountMinor: second.amountMinor }, { signature: '0'.repeat(64) }),
    await w.callback({ orderId: second.id, temple: w.code('a'), amountMinor: 'lots' }),
    await w.callback({ orderId: '00000000-0000-4000-8000-000000000000', temple: w.code('a'), amountMinor: 3000 }),
    await w.capture('a', second, { amountMinor: second.amountMinor - 1 }),
    await w.capture('a', second, { currency: 'USD' }),
    await w.capture('b', second),
  ];
  assert.deepEqual(outcomes.map(o => [o.status, o.json().outcome ?? o.json().error, o.json().reason ?? null]), [
    [401, 'signature_invalid', null], [400, 'invalid_callback', null], [200, 'rejected', 'order_not_found'],
    [200, 'rejected', 'amount_mismatch'], [200, 'rejected', 'amount_mismatch'], [200, 'rejected', 'tenant_mismatch'],
  ]);
  assert.equal(h.bookingStore.orders.get(second.id)!.status, 'pending');
  assert.equal(w.receipts('a').length, 1);
  assert.equal((await w.capture('a', second)).json().outcome, 'booked', 'a correct callback still succeeds afterwards');
  const reasons = (await h.events()).filter(e => e.action === 'payment.callback' && e.outcome === 'denied').map(e => e.reason);
  for (const reason of ['signature_invalid', 'invalid_callback', 'order_not_found', 'amount_mismatch', 'tenant_mismatch']) assert.ok(reasons.includes(reason), reason);
  // Retained: every authenticated callback is stored with its outcome.
  assert.equal([...h.bookingStore.events.values()].filter(e => e.orderId === second.id).length, 4);
});

test('expiry racing confirmation: exactly one of expiry and conversion wins; a late capture never resurrects places', async () => {
  for (let round = 0; round < 6; round++) {
    const w = await bookingWorld();
    const { h } = w;
    const held = await w.hold('a', 2);
    const order = await w.order('a', held.id);
    h.freeze(Date.parse(held.expiresAt) - 1);   // the last millisecond of the hold
    const [swept, paid] = await Promise.all([round % 2 ? h.slots.expireDue() : Promise.resolve(0).then(() => h.slots.expireDue()), w.capture('a', order)]);
    const slot = w.slotOf(w.slot.a);
    const outcome = paid.json().outcome;
    assert.equal(swept, 0, 'not yet due');
    assert.equal(outcome, 'booked');
    assert.deepEqual([slot.held, slot.booked], [0, 2]);
    // Now past expiry: a second hold expires first, then its payment arrives late.
    const late = await w.hold('a', 1);
    const lateOrder = await w.order('a', late.id);
    h.freeze(Date.parse(late.expiresAt));
    const [expired, latePaid] = await Promise.all([h.slots.expireDue(), w.capture('a', lateOrder)]);
    assert.equal(expired + (latePaid.json().outcome === 'booked' ? 1 : 0), 1, 'exactly one of them took the hold');
    assert.equal(latePaid.json().outcome, 'late_unfulfilled', 'at its expiry instant the hold can no longer be converted');
    assert.deepEqual([w.slotOf(w.slot.a).held, w.slotOf(w.slot.a).booked], [0, 2], 'no resurrected places');
    assert.equal(h.bookingStore.orders.get(lateOrder.id)!.status, 'captured_unfulfilled');
    assert.equal(w.receipts('a').length, 1);
  }
});

test('two-temple isolation: identical offering name and slot time; tenant-scoped orders, callbacks, receipts, numbering and audit', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const a = await w.hold('a', 1), b = await w.hold('b', 1);
  const orderA = await w.order('a', a.id), orderB = await w.order('b', b.id);
  assert.deepEqual([orderA.amountMinor, orderB.amountMinor], [3000, 6000]);
  const foreign = await h.request('/v1/ticketing/orders', w.cashier.a, { hold: b.id });
  const missing = await h.request('/v1/ticketing/orders', w.cashier.a, { hold: '00000000-0000-4000-8000-000000000000' });
  assert.deepEqual([foreign.status, foreign.text], [missing.status, missing.text]);
  assert.equal((await h.request('/v1/dev/payment-simulator', w.cashier.a, { order: orderB.id, outcome: 'captured' })).status, 403);
  assert.equal((await h.request('/temple?area=ticket&view=hold&hold=' + b.id, w.cashier.a)).status, 403);
  assert.equal((await w.capture('a', orderA)).json().outcome, 'booked');
  assert.equal((await w.capture('b', orderB)).json().outcome, 'booked');
  const [ra] = w.receipts('a'), [rb] = w.receipts('b');
  assert.ok(ra.number.endsWith('/000001') && rb.number.endsWith('/000001'), 'each temple numbers its own series');
  assert.ok(ra.number.startsWith(w.code('a')) && rb.number.startsWith(w.code('b')));
  h.advance(61_000);   // past the one-minute sign-in throttle window for the shared synthetic login
  for (const [mine, theirs] of [['a', rb], ['b', ra]] as const) {
    const auditor = await h.signIn(demoLogin, 'auditor@temple-' + mine);
    const pack = (await h.request('/v1/audit/pack', auditor)).text;
    for (const secret of [theirs.number, theirs.id, theirs.bookingId, theirs.orderId]) assert.ok(!pack.includes(secret), `temple ${mine} sees ${secret}`);
  }
});

// Cash: the cashier presses Received. Same conversion as a captured payment, once per order, only for a cash order of the cashier's own temple.
test('cash Received: books a cash order once, refuses other tenders and other temples, shows Received instead of the simulator', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const cashHold = await w.hold('a', 1);
  const cash = await h.request('/v1/ticketing/orders', w.cashier.a, { hold: cashHold.id, tender: 'cash' });
  assert.equal(cash.status, 201, cash.text);
  const cashOrder = cash.json().order as { id: string; amountMinor: number };
  const page = (await h.request('/temple/counter/holds/' + cashHold.id, w.cashier.a)).text;
  assert.match(page, /data-form="cash-received"/);
  assert.match(page, />Received · /);
  assert.doesNotMatch(page, /simulate-captured|simulate-failed|Simulate/);
  assert.equal((await h.request('/v1/ticketing/orders/cash-received', w.cashier.b, { order: cashOrder.id })).status, 403, 'another temple');
  const first = await h.request('/v1/ticketing/orders/cash-received', w.cashier.a, { order: cashOrder.id });
  assert.equal(first.status, 200, first.text);
  assert.equal(first.json().outcome, 'booked');
  const again = await h.request('/v1/ticketing/orders/cash-received', w.cashier.a, { order: cashOrder.id });
  assert.equal(again.status, 200, again.text); assert.equal(again.json().replayed, true, again.text);
  assert.equal(w.receipts('a').length, 1, 'one receipt');
  // A UPI order is not cash: Received is refused and the simulator stays on its page.
  const upiHold = await w.hold('a', 1);
  const upi = await h.request('/v1/ticketing/orders', w.cashier.a, { hold: upiHold.id, tender: 'upi' });
  assert.equal(upi.status, 201, upi.text);
  const refused = await h.request('/v1/ticketing/orders/cash-received', w.cashier.a, { order: upi.json().order.id });
  assert.equal(refused.status, 409, refused.text);
  const upiPage = (await h.request('/temple/counter/holds/' + upiHold.id, w.cashier.a)).text;
  assert.doesNotMatch(upiPage, /data-form="cash-received"/);
  assert.match(upiPage, /simulate-captured/);
});

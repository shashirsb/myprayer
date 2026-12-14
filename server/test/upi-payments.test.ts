// Shared UPI layer, step 1 (src/upi-payments.ts, src/upi-gateway.ts) against the local fake Razorpay (dev/fake-razorpay.ts): per-temple merchant QR,
// signed webhooks routed into the existing ticketing and accommodation/prasada cores, missed-webhook poll, gateway refunds with idempotency.
// No network, no live keys, no money.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoFinanceApprover } from '../dev/demo.ts';
import { razorpayGateway, receiptFor, signRazorpayWebhook } from '../src/upi-gateway.ts';
import type { UpiMerchant } from '../src/upi-gateway.ts';
import { makeUpiPayments, memoryUpiLinks, staticMerchants } from '../src/upi-payments.ts';
import { bookingWorld } from './booking-world.ts';
import { hospitalityWorld } from './hospitality-world.ts';

type H = Awaited<ReturnType<typeof bookingWorld>>['h'];
const merchantA = (h: H) => h.upiMerchants.byCode(h.registryStore.temples.get('syn-temple-a')!.registryCode)!;
const hook = (h: H, code: string, w: { raw: string; headers: Record<string, string> }) => h.post('/v1/upi/razorpay/webhook/' + code, w.raw, w.headers);

async function ticketWorld() {
  const w = await bookingWorld();
  const counterOrder = async (t: 'a' | 'b' = 'a', quantity = 2) => {
    const hold = await w.hold(t, quantity);
    const r = await w.h.request('/v1/ticketing/orders', w.cashier[t], { hold: hold.id, tender: 'upi' });
    assert.equal(r.status, 201, r.text);
    return r.json().order as { id: string; amountMinor: number };
  };
  const qr = (session: string, order: string, kind = 'ticketing') => w.h.request('/v1/upi/qr', session, { kind, order });
  return { ...w, counterOrder, qr };
}

test('counter UPI QR: the temple\'s own merchant issues a single-use QR; a signed webhook books the order once; retries, forgeries and other temples change nothing', async () => {
  const w = await ticketWorld();
  const { h } = w;
  const order = await w.counterOrder('a', 2);
  const started = await w.qr(w.cashier.a, order.id);
  assert.equal(started.status, 200, started.text);
  const qr = started.json().qr;
  assert.equal(qr.amountMinor, order.amountMinor);
  assert.equal((await w.qr(w.cashier.a, order.id)).json().qr.id, qr.id, 'shown again, not a second QR');
  assert.equal(h.fakeGateway.qrs.size, 1);
  const fq = h.fakeGateway.qrs.get(qr.id)!;
  assert.deepEqual(fq.notes, { mp_order: order.id, mp_kind: 'ticketing', mp_temple: w.code('a') });
  // Another temple's cashier cannot start a QR for this order; temple B has no merchant of its own.
  assert.equal((await w.qr(w.cashier.b, order.id)).status, 403);
  const orderB = await w.counterOrder('b', 1);
  assert.equal((await w.qr(w.cashier.b, orderB.id)).json().error, 'upi_merchant_not_configured');

  const paid = h.fakeGateway.pay(merchantA(h), qr.id);
  // Forged signature, wrong temple path: refused, nothing applied.
  assert.equal((await hook(h, w.code('a'), { raw: paid.raw, headers: { ...paid.headers, 'x-razorpay-signature': 'ab'.repeat(32) } })).status, 401);
  assert.equal((await hook(h, w.code('b'), paid)).status, 404, 'temple B has no merchant: no secret to verify with');
  assert.equal(h.bookingStore.orders.get(order.id)!.status, 'pending');

  const done = await hook(h, w.code('a'), paid);
  assert.deepEqual([done.status, done.json().outcome, done.json().replayed], [200, 'booked', false]);
  const retry = h.fakeGateway.webhook(merchantA(h), JSON.parse(paid.raw));   // the gateway delivers again under a new event id
  assert.deepEqual([(await hook(h, w.code('a'), retry)).json().outcome, (await hook(h, w.code('a'), retry)).json().replayed], ['booked', true]);
  assert.equal(w.receipts('a').length, 1, 'one receipt');
  const ledger = [...h.bookingStore.ledger.values()].filter(e => e.orderId === order.id);
  assert.equal(ledger.length, 1);
  assert.deepEqual([ledger[0].amountMinor, ledger[0].tender, ledger[0].source], [order.amountMinor, 'upi', 'payment:razorpay']);
  const link = (await h.upi.link(order.id))!;
  assert.deepEqual([link.status, link.paymentId], ['paid', paid.payment.id]);
  const evidence = (await h.events()).filter(e => e.action.startsWith('upi.'));
  assert.ok(evidence.some(e => e.action === 'upi.webhook' && e.reason === 'signature_invalid'));
  assert.ok(evidence.some(e => e.action === 'upi.payment.apply' && e.institution === 'syn-temple-a'));
});

test('webhook content must match the temple and the QR it was issued for; a failed attempt leaves the order open', async () => {
  const w = await ticketWorld();
  const { h } = w;
  const order = await w.counterOrder('a', 1);
  const qr = (await w.qr(w.cashier.a, order.id)).json().qr;
  const m = merchantA(h);
  const failed = h.fakeGateway.pay(m, qr.id, { outcome: 'failed' });
  assert.equal((await hook(h, w.code('a'), failed)).json().outcome, 'failure_recorded');
  assert.equal(h.bookingStore.orders.get(order.id)!.status, 'pending', 'the devotee can try again');
  // Signed by temple A's secret but naming temple B, or a different QR: rejected.
  const p = h.fakeGateway.pay(m, qr.id);
  const body = JSON.parse(p.raw);
  body.payload.qr_code.entity.notes.mp_temple = w.code('b');
  assert.equal((await hook(h, w.code('a'), h.fakeGateway.webhook(m, body))).json().reason, 'temple_mismatch');
  body.payload.qr_code.entity.notes.mp_temple = w.code('a');
  body.payload.qr_code.entity.id = 'qr_someoneelse01';
  assert.equal((await hook(h, w.code('a'), h.fakeGateway.webhook(m, body))).json().reason, 'link_mismatch');
  assert.equal(h.bookingStore.orders.get(order.id)!.status, 'pending');
  // Unknown events are acknowledged and ignored.
  assert.equal((await hook(h, w.code('a'), h.fakeGateway.webhook(m, { event: 'payment.dispute.created', payload: {} }))).json().outcome, 'ignored');
  // Too little time left on the hold for a QR.
  const short = await w.counterOrder('a', 1);
  h.advance(Date.parse(h.bookingStore.orders.get(short.id)!.expiresAt) - h.clock().getTime() - 60_000);
  assert.equal((await w.qr(w.cashier.a, short.id)).json().error, 'order_expiring');
});

test('a webhook that never arrives: the poll finds the captured payment and books it; the late webhook is a replay', async () => {
  const w = await ticketWorld();
  const { h } = w;
  const order = await w.counterOrder('a', 1);
  const qr = (await w.qr(w.cashier.a, order.id)).json().qr;
  const paid = h.fakeGateway.pay(merchantA(h), qr.id);   // webhook lost
  const [p1, p2] = await Promise.all([h.upi.pollOpen(), h.upi.pollOpen()]);
  assert.equal(p1.applied + p2.applied >= 1, true);
  assert.equal(h.bookingStore.orders.get(order.id)!.status, 'paid');
  assert.equal((await hook(h, w.code('a'), paid)).json().replayed, true);
  assert.equal(w.receipts('a').length, 1);
  assert.equal((await h.upi.pollOpen()).checked, 0, 'nothing open');
});

test('ticketing refund of a UPI-paid order goes back through the temple\'s gateway, once, with our refund id as the gateway receipt', async () => {
  const w = await ticketWorld();
  const { h } = w;
  const approver = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  const order = await w.counterOrder('a', 2);
  const qr = (await w.qr(w.cashier.a, order.id)).json().qr;
  const paid = h.fakeGateway.pay(merchantA(h), qr.id);
  await hook(h, w.code('a'), paid);
  const refund = (await h.request('/v1/refunds/request', w.cashier.a, { order: order.id, reason: 'Devotee cannot attend' })).json().refund;
  h.fakeGateway.fault('refund_lost');   // the gateway refunds but the answer is lost
  const first = await h.request('/v1/refunds/decide', approver, { refund: refund.id, decision: 'approve', note: 'Synthetic approval' });
  assert.equal(first.status, 200, first.text);
  assert.notEqual(first.json().refund.status, 'refunded');
  assert.equal(h.fakeGateway.refunds.size, 1, 'the gateway did refund');
  const again = await h.request('/v1/refunds/retry', approver, { refund: refund.id });
  assert.equal(again.json().refund.status, 'refunded', again.text);
  assert.equal(h.fakeGateway.refunds.size, 1, 'not refunded twice');
  const [r] = [...h.fakeGateway.refunds.values()];
  assert.deepEqual([r.payment_id, r.amount, r.receipt], [paid.payment.id, order.amountMinor, receiptFor(refund.id)]);
  assert.equal(again.json().refund.providerRef, r.id);
  assert.equal(h.refundProvider.payouts.size, 0, 'the local provider was not used');
});

test('accommodation online booking paid by UPI QR; cancellation refunds through the gateway', async () => {
  const w = await hospitalityWorld();
  const h = w.h as unknown as H;
  const r = await w.rooms('a', 2);
  const b = (await w.ok(w.book('a', r.paid.id, { checkIn: w.day(1), checkOut: w.day(2), payment: { mode: 'online' } }))).booking;
  const started = await w.h.request('/v1/upi/qr', w.desk.a, { kind: 'hospitality', order: b.payment.orderId });
  assert.equal(started.status, 200, started.text);
  const qr = started.json().qr;
  const m = merchantA(h);
  const paid = h.fakeGateway.pay(m, qr.id);
  const done = await hook(h, h.registryStore.temples.get('syn-temple-a')!.registryCode, paid);
  assert.equal(done.json().outcome, 'applied', JSON.stringify(done.json()));
  const order = (await w.h.hospitalityStore.get('payments', b.payment.orderId))!;
  assert.deepEqual([order.status, order.providerRef], ['captured', paid.payment.id]);
  assert.equal((await w.h.hospitalityStore.get('bookings', b.id))!.status, 'confirmed');
  await w.ok(w.h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: b.id, reason: 'Guest changed plans' }), 200);
  const after = (await w.h.hospitalityStore.get('payments', b.payment.orderId))!;
  assert.deepEqual([after.status, after.refund?.status], ['refunded', 'refunded']);
  assert.equal(h.fakeGateway.refunds.size, 1);
  assert.equal(after.refund?.providerRef, [...h.fakeGateway.refunds.values()][0].id);
  assert.equal(w.h.hospitalityRefunds.payouts.size, 0);
});

test('Razorpay adapter: webhook signature is HMAC-SHA256 hex of the raw body; production refuses UPI', async () => {
  const m: UpiMerchant = { institution: 'x', registryCode: 'TR-X-000001', provider: 'razorpay', keyId: 'rzp_test_X', keySecret: 's', webhookSecret: 'whsec' };
  const g = razorpayGateway();
  const raw = JSON.stringify({ event: 'refund.processed', payload: { refund: { entity: { id: 'rfnd_1', amount: 100, status: 'processed', payment_id: 'pay_1' } } } });
  const ok = g.verifyWebhook(m, raw, { 'x-razorpay-signature': signRazorpayWebhook('whsec', raw), 'x-razorpay-event-id': 'Evt123456' });
  assert.deepEqual(ok, { kind: 'refund', eventId: 'rzp_Evt123456', refundId: 'rfnd_1', paymentId: 'pay_1', amountMinor: 100, status: 'processed' });
  assert.deepEqual(g.verifyWebhook(m, raw + ' ', { 'x-razorpay-signature': signRazorpayWebhook('whsec', raw), 'x-razorpay-event-id': 'Evt123456' }), { invalid: 'signature_invalid' });
  assert.deepEqual(g.verifyWebhook(m, raw, { 'x-razorpay-signature': signRazorpayWebhook('whsec', raw) }), { invalid: 'invalid_webhook' });
  assert.throws(() => staticMerchants([m, { ...m, registryCode: 'TR-Y-000002' }]), /One merchant per temple/);
  const records: unknown[] = [];
  const prod = makeUpiPayments({ gateway: g, merchants: staticMerchants([m]), links: memoryUpiLinks(), targets: {}, record: async e => { records.push(e); }, production: true });
  await assert.rejects(prod.startQr({ kind: 'ticketing', orderId: 'o', by: 'p' }), /upi_not_activated/);
  assert.equal((await prod.webhook('TR-X-000001', raw, {})).status, 404);
  assert.equal(receiptFor('short-key'), 'short-key');
  assert.equal(receiptFor('refund|' + 'f'.repeat(36)).length, 40);
});

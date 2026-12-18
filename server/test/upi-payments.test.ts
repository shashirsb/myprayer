// Shared UPI layer, step 1 (src/upi-payments.ts, src/upi-gateway.ts) against the local fake Razorpay (dev/fake-razorpay.ts): per-temple merchant QR,
// signed webhooks routed into the existing ticketing and accommodation/prasada cores, missed-webhook poll, gateway refunds with idempotency.
// No network, no live keys, no money.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoApprover, demoFinanceApprover, demoGovSecretariat, demoLogin } from '../dev/demo.ts';
import { razorpayGateway, receiptFor, signRazorpayWebhook } from '../src/upi-gateway.ts';
import type { UpiMerchant } from '../src/upi-gateway.ts';
import { makeUpiPayments, memoryUpiLinks, staticMerchants } from '../src/upi-payments.ts';
import { bookingWorld } from './booking-world.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import { approveRefunds, checkTicketRefund } from './refund-steps.ts';

type H = Awaited<ReturnType<typeof bookingWorld>>['h'];
const merchantA = async (h: H) => (await h.upiMerchants.byCode(h.registryStore.temples.get('syn-temple-a')!.registryCode))!;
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

  const paid = h.fakeGateway.pay(await merchantA(h), qr.id);
  // Forged signature, wrong temple path: refused, nothing applied.
  assert.equal((await hook(h, w.code('a'), { raw: paid.raw, headers: { ...paid.headers, 'x-razorpay-signature': 'ab'.repeat(32) } })).status, 401);
  assert.equal((await hook(h, w.code('b'), paid)).status, 404, 'temple B has no merchant: no secret to verify with');
  assert.equal(h.bookingStore.orders.get(order.id)!.status, 'pending');

  const done = await hook(h, w.code('a'), paid);
  assert.deepEqual([done.status, done.json().outcome, done.json().replayed], [200, 'booked', false]);
  const retry = h.fakeGateway.webhook(await merchantA(h), JSON.parse(paid.raw));   // the gateway delivers again under a new event id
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
  const m = await merchantA(h);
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
  const paid = h.fakeGateway.pay(await merchantA(h), qr.id);   // webhook lost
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
  const order = await w.counterOrder('a', 2);
  const qr = (await w.qr(w.cashier.a, order.id)).json().qr;
  const paid = h.fakeGateway.pay(await merchantA(h), qr.id);
  await hook(h, w.code('a'), paid);
  const refund = (await h.request('/v1/refunds/request', w.cashier.a, { order: order.id, reason: 'Devotee cannot attend' })).json().refund;
  const approver = await checkTicketRefund(h, refund.id);   // the finance approver checks; the EO decides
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
  const m = await merchantA(h);
  const paid = h.fakeGateway.pay(m, qr.id);
  const done = await hook(h, h.registryStore.temples.get('syn-temple-a')!.registryCode, paid);
  assert.equal(done.json().outcome, 'applied', JSON.stringify(done.json()));
  const order = (await w.h.hospitalityStore.get('payments', b.payment.orderId))!;
  assert.deepEqual([order.status, order.providerRef], ['captured', paid.payment.id]);
  assert.equal((await w.h.hospitalityStore.get('bookings', b.id))!.status, 'confirmed');
  await w.ok(w.h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: b.id, reason: 'Guest changed plans' }), 200);
  assert.equal(h.fakeGateway.refunds.size, 0, 'held until the finance approver checks and the EO approves');
  assert.equal(await approveRefunds(w.h, 'syn-temple-a'), 1);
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

test('UPI set-up: temple B\'s Executive Officer enters its own Razorpay test keys, another person approves, the connection test passes, then its counter takes UPI on that account', async () => {
  const w = await ticketWorld();
  const { h } = w;
  const eoB = await h.signIn(demoLogin, 'executive-officer@temple-b');
  const adminB = await h.signIn(demoApprover, 'appointed-administrator@temple-b');
  const page = await h.request('/temple/upi-setup', eoB);
  assert.equal(page.status, 200);
  assert.match(page.text, /data-upi-active="none"/);
  assert.match(page.text, /href="\/temple\/upi-setup"/, 'in the temple menu');
  assert.match(page.text, new RegExp('/v1/upi/razorpay/webhook/' + w.code('b')));
  assert.equal((await h.request('/temple/upi-setup', w.cashier.b)).status, 403, 'a cashier has no say in the temple account');
  const keys = { keyId: 'rzp_test_TEMPLEB0001', keySecret: 'templeBKeySecret01', webhookSecret: 'temple-b-webhook-secret' };
  assert.equal((await h.request('/v1/upi/setup/propose', eoB, { ...keys, keyId: 'rzp_live_TEMPLEB0001' })).json().error, 'live_keys_not_allowed');
  assert.equal((await h.request('/v1/upi/setup/propose', eoB, { ...keys, keySecret: 'short' })).json().error, 'invalid_key_secret');
  assert.equal((await h.request('/v1/upi/setup/propose', w.cashier.b, keys)).status, 403);
  const proposed = await h.request('/v1/upi/setup/propose', eoB, keys);
  assert.equal(proposed.status, 201, proposed.text);
  const id = proposed.json().setting.id as string;
  assert.equal((await h.request('/v1/upi/setup/propose', eoB, keys)).json().error, 'setup_pending');
  // Secrets are only in the vault: not in the stored record, the page, the API reply or the evidence.
  const stored = JSON.stringify([...h.upiSettings.all.values()]);
  for (const secret of [keys.keySecret, keys.webhookSecret]) {
    assert.ok(!stored.includes(secret));
    assert.ok(!(await h.request('/temple/upi-setup', eoB)).text.includes(secret));
    assert.ok(!JSON.stringify(await h.events()).includes(secret));
  }
  assert.ok(!(await h.request('/temple/upi-setup', eoB)).text.includes(keys.keyId), 'key ID shown masked');
  // Not yet active: the counter still cannot take UPI.
  const order = await w.counterOrder('b', 1);
  assert.equal((await w.qr(w.cashier.b, order.id)).json().error, 'upi_merchant_not_configured');
  // The proposer cannot approve; temple A's administrator cannot either.
  assert.equal((await h.request('/v1/upi/setup/decide', eoB, { setting: id, decision: 'approve', reason: 'Looks right' })).status, 403);
  assert.equal((await h.request('/v1/upi/setup/decide', await h.signIn(demoApprover, 'appointed-administrator@temple-a'), { setting: id, decision: 'approve', reason: 'Looks right' })).status, 403);
  // Test before approving, then approve.
  const tested = await h.request('/v1/upi/setup/test', eoB, { setting: id });
  assert.equal(tested.json().test.ok, true, tested.text);
  assert.ok([...h.fakeGateway.qrs.values()].some(q => q.key === keys.keyId && q.status === 'closed'), 'test QR created and closed on temple B\'s account');
  assert.ok((await h.bell(adminB)).some(i => i.href === '/temple/upi-setup'), 'the bell tells the approver');
  assert.ok(!(await h.bell(eoB)).some(i => i.href === '/temple/upi-setup'), 'never the person who proposed it');
  assert.match((await h.request('/temple/upi-setup', adminB)).text, /name="decision"/);
  const approved = await h.request('/v1/upi/setup/decide', adminB, { setting: id, decision: 'approve', reason: 'Temple B account verified' });
  assert.equal(approved.json().setting.status, 'active', approved.text);
  // Temple B's counter now draws QR codes on temple B's account, and its webhook is verified with temple B's secret.
  const qr = (await w.qr(w.cashier.b, order.id)).json().qr;
  assert.equal(h.fakeGateway.qrs.get(qr.id)!.key, keys.keyId);
  const mB = (await h.upiMerchants.byCode(w.code('b')))!;
  assert.deepEqual([mB.keyId, mB.webhookSecret], [keys.keyId, keys.webhookSecret]);
  const paid = h.fakeGateway.pay(mB, qr.id);
  assert.equal((await hook(h, w.code('a'), paid)).status, 401, 'temple A\'s secret does not verify temple B\'s notification');
  assert.equal((await hook(h, w.code('b'), paid)).json().outcome, 'booked');
  // Replacing keys: the earlier set-up is kept as history.
  const next = (await h.request('/v1/upi/setup/propose', eoB, { ...keys, keyId: 'rzp_test_TEMPLEB0002' })).json().setting.id;
  assert.equal((await h.request('/v1/upi/setup/decide', adminB, { setting: next, decision: 'reject', reason: 'Wrong account' })).json().setting.status, 'rejected');
  const again = (await h.request('/v1/upi/setup/propose', eoB, { ...keys, keyId: 'rzp_test_TEMPLEB0003' })).json().setting.id;
  await h.request('/v1/upi/setup/decide', adminB, { setting: again, decision: 'approve', reason: 'New key after rotation' });
  assert.deepEqual([...h.upiSettings.all.values()].filter(s => s.institution === 'syn-temple-b').map(s => s.status).sort(), ['active', 'rejected', 'replaced']);
  assert.equal((await h.upiMerchants.forTemple('syn-temple-b'))!.keyId, 'rzp_test_TEMPLEB0003');
  // A failing connection test is shown with the gateway's reason.
  h.fakeGateway.fault('down');
  assert.equal((await h.request('/v1/upi/setup/test', adminB, { setting: again })).json().test.ok, false);
  assert.match((await h.request('/temple/upi-setup', eoB)).text, /data-upi-test="failed"/);
});

test('Ministry UPI readiness lists temples in scope by state, never keys', async () => {
  const w = await ticketWorld();
  const { h } = w;
  const secretariat = await h.signIn(demoGovSecretariat, 'department-secretariat@syn-state');
  const page = await h.request('/ministry/upi-readiness', secretariat);
  assert.equal(page.status, 200, page.text.slice(0, 300));
  assert.match(page.text, new RegExp(`data-upi-state="${w.code('a')}:approved_not_tested"`));
  assert.match(page.text, new RegExp(`data-upi-state="${w.code('b')}:not_set_up"`));
  assert.ok(!page.text.includes('rzp_test_'));
  assert.match(page.text, /href="\/ministry\/upi-readiness"/);
  assert.equal((await h.request('/ministry/upi-readiness', w.cashier.a)).status >= 300, true);
});

test('counter screen: a UPI order shows the temple\'s QR picture; Check payment confirms it without a webhook and the receipt follows', async () => {
  const w = await ticketWorld();
  const { h } = w;
  const order = await w.counterOrder('a', 1);
  const holdId = h.bookingStore.orders.get(order.id)!.holdId;
  const before = await h.request('/temple/counter/holds/' + holdId, w.cashier.a);
  assert.match(before.text, /data-upi-pay="start"/);
  assert.match(before.text, /Show UPI QR code/);
  const started = await w.qr(w.cashier.a, order.id);
  assert.equal(started.json().drawerUrl, '/temple/counter/holds/' + holdId);
  const shown = await h.request('/temple/counter/holds/' + holdId, w.cashier.a);
  assert.match(shown.text, /data-upi-pay="open"/);
  assert.match(shown.text, new RegExp('src="/temple/counter/upi-qr/' + order.id + '"'));
  const image = await h.request('/temple/counter/upi-qr/' + order.id, w.cashier.a);
  assert.equal(image.status, 200);
  assert.match(image.text, /^<svg /);
  assert.equal((await h.request('/temple/counter/upi-qr/' + order.id, w.cashier.b)).status, 404, 'another temple cannot see the QR');
  assert.equal((await h.request('/v1/upi/check', w.cashier.a, { kind: 'ticketing', order: order.id })).json().status, 'open');
  h.fakeGateway.pay(await merchantA(h), started.json().qr.id);   // paid; the webhook is lost
  const checked = await h.request('/v1/upi/check', w.cashier.a, { kind: 'ticketing', order: order.id });
  assert.deepEqual([checked.json().status, checked.json().drawerUrl], ['paid', '/temple/counter/holds/' + holdId]);
  assert.equal(h.bookingStore.orders.get(order.id)!.status, 'paid');
  const after = await h.request('/temple/counter/holds/' + holdId, w.cashier.a);
  assert.doesNotMatch(after.text, /data-upi-pay=/);
  assert.match(after.text, /data-receipt-number/);
  // Temple B has no approved set-up: its counter says so instead of offering a QR.
  const orderB = await w.counterOrder('b', 1);
  assert.match((await h.request('/temple/counter/holds/' + h.bookingStore.orders.get(orderB.id)!.holdId, w.cashier.b)).text, /data-upi-pay="not_set_up"/);
});

test('devotee page: Pay by UPI shows the temple\'s QR; Refresh status asks the gateway and confirms the booking; temple B offers no UPI', async () => {
  const w = await bookingWorld({ capacity: 20 });
  const { h } = w;
  const code = w.code('a');
  const date = w.slotOf(w.slot.a).date;
  const page = await h.request(`/temples/${encodeURIComponent(code)}/tickets?date=${date}`, '');
  assert.match(page.text, /data-form="pay-upi"/);
  assert.doesNotMatch((await h.request(`/temples/${encodeURIComponent(w.code('b'))}/tickets?date=${date}`, '')).text, /data-form="pay-upi"/);
  const booked = (await h.request(`/v1/public/temples/${code}/tickets/book`, '', { slot: w.slot.a, paid: 1, phone: '9876500012', requestKey: 'upi-dev-' + Date.now() })).json();
  assert.equal(booked.status, 'awaiting_payment');
  const shown = await h.request(`/v1/public/temples/${code}/tickets/upi`, '', { booking: booked.booking });
  assert.equal(shown.status, 200, shown.text);
  assert.match(shown.json().qrSvg, new RegExp(`src="/public/temples/${code}/tickets/upi-qr/${booked.booking}"`));
  const image = await h.request(`/public/temples/${code}/tickets/upi-qr/${booked.booking}`, '');
  assert.equal(image.status, 200);
  assert.match(image.text, /^<svg /);
  assert.equal((await h.request(`/public/temples/${w.code('b')}/tickets/upi-qr/${booked.booking}`, '')).status, 404, 'not under another temple');
  const orderId = h.fakeGateway.qrs.size ? [...h.fakeGateway.qrs.values()][0]!.notes.mp_order : '';
  const link = (await h.upi.link(orderId))!;
  assert.equal((await h.request(`/v1/public/temples/${code}/tickets/status`, '', { booking: booked.booking })).json().status, 'awaiting_payment');
  h.fakeGateway.pay(await merchantA(h), link.qrId);   // paid; webhook not delivered
  const after = (await h.request(`/v1/public/temples/${code}/tickets/status`, '', { booking: booked.booking })).json();
  assert.equal(after.status, 'confirmed');
  assert.equal((await h.request(`/public/temples/${code}/tickets/upi-qr/${booked.booking}`, '')).status, 404, 'no QR once paid');
});

test('development only: the counter can simulate the devotee paying the test QR; the payment arrives through the signed webhook', async () => {
  const w = await ticketWorld();
  const { h } = w;
  const order = await w.counterOrder('a', 1);
  const holdId = h.bookingStore.orders.get(order.id)!.holdId;
  await w.qr(w.cashier.a, order.id);
  assert.match((await h.request('/temple/counter/holds/' + holdId, w.cashier.a)).text, /data-form="upi-simulate"/);
  assert.equal((await h.request('/v1/upi/simulate', w.cashier.b, { kind: 'ticketing', order: order.id })).status, 403);
  const r = await h.request('/v1/upi/simulate', w.cashier.a, { kind: 'ticketing', order: order.id });
  assert.equal(r.json().status, 'paid');
  assert.equal(h.bookingStore.orders.get(order.id)!.status, 'paid');
  assert.ok((await h.events()).some(e => e.action === 'upi.webhook' || e.action === 'upi.payment.apply'));
});

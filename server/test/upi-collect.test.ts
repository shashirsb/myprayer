// UPI at every other counter (src/upi-collect.ts): a QR for an amount on the temple's own merchant, the paid QR's reference is the only UPI
// reference a counter can record once the temple's UPI set-up is active; used once, for the exact amount, at that temple only.
// Local fake Razorpay only: no network, no live keys, no money.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fundWorld } from './fund-world.ts';

test('donation counter: UPI needs a payment the gateway confirmed; the reference is used once, for the exact amount, at this temple only', async () => {
  const w = await fundWorld();
  const { h } = w;
  const ready = await h.request('/v1/upi/collect/ready', w.counter.a, {});
  assert.deepEqual([ready.json().available, ready.json().simulator, ready.json().forms.includes('/v1/funds/donations')], [true, true, true]);
  assert.equal((await h.request('/v1/upi/collect/ready', w.counter.b, {})).json().available, false, 'temple B has no UPI set-up');

  // A typed reference is no longer enough at temple A.
  const typed = await w.donate('a', { mode: 'upi', reference: 'UTR123456789' });
  assert.equal(typed.json().error, 'upi_payment_not_found', typed.text);
  assert.equal((await w.donate('a', { mode: 'upi' })).json().error, 'upi_payment_required');

  // Take Rs 501 by UPI: QR, the devotee pays (test gateway), the reference comes back.
  const started = await h.request('/v1/upi/collect', w.counter.a, { amount: '501', for: '/v1/funds/donations' });
  assert.equal(started.status, 201, started.text);
  const c = started.json().collection;
  assert.deepEqual([c.purpose, c.amountMinor, c.status], ['donation', 50100, 'open']);
  const qr = [...h.fakeGateway.qrs.values()].at(-1)!;
  assert.deepEqual([qr.notes.mp_kind, qr.notes.mp_order], ['collect', c.id]);
  const img = await h.request('/temple/upi-collect/' + c.id + '/qr', w.counter.a);
  assert.equal(img.status, 200);
  assert.equal((await h.request('/temple/upi-collect/' + c.id + '/qr', w.counter.b)).status, 404, 'another temple cannot see it');
  assert.equal((await h.request('/v1/upi/collect/check', w.counter.a, { collection: c.id })).json().collection.status, 'open');
  assert.equal((await h.request('/v1/upi/collect/check', w.counter.b, { collection: c.id })).status, 404);
  const paid = (await h.request('/v1/upi/collect/simulate', w.counter.a, { collection: c.id })).json().collection;
  assert.equal(paid.status, 'paid');
  assert.match(paid.reference, /^UPI-[A-Za-z0-9]+$/);

  // Wrong amount: refused, and the payment stays available.
  const wrong = await w.donate('a', { mode: 'upi', reference: paid.reference, amount: '500' });
  assert.equal(wrong.json().error, 'upi_amount_mismatch', wrong.text);
  const ok = await w.donate('a', { mode: 'upi', reference: paid.reference });
  assert.equal(ok.status, 201, ok.text);
  assert.deepEqual([ok.json().receipt.mode, ok.json().receipt.paymentReference, ok.json().receipt.amountMinor], ['upi', paid.reference, 50100]);
  // Used once only.
  const again = await w.donate('a', { mode: 'upi', reference: paid.reference });
  assert.equal(again.json().error, 'upi_payment_already_used');
  assert.equal(h.upiCollections.items.get(c.id)!.status, 'claimed');

  // Temple B (no UPI set-up) keeps the typed reference as before; cash is untouched everywhere.
  assert.equal((await w.donate('b', { mode: 'upi', reference: 'UTR987654321' })).status, 201);
  assert.equal((await w.donate('a')).status, 201);
  // Limits.
  assert.equal((await h.request('/v1/upi/collect', w.counter.a, { amount: '0.5' })).json().error, 'invalid_amount');
  assert.equal((await h.request('/v1/upi/collect', w.counter.b, { amount: '10' })).json().error, 'upi_merchant_not_configured');
  const events = (await h.events()).filter(e => e.action.startsWith('upi.collect.'));
  assert.ok(events.some(e => e.action === 'upi.collect.paid' && e.outcome === 'allowed'));
  assert.ok(events.some(e => e.action === 'upi.collect.claim' && e.outcome === 'denied' && e.reason === 'upi_payment_already_used'));
});

test('a refused save releases the UPI payment for the corrected form', async () => {
  const w = await fundWorld();
  const { h } = w;
  const c = (await h.request('/v1/upi/collect', w.counter.a, { amount: '251', for: '/v1/funds/donations' })).json().collection;
  const paid = (await h.request('/v1/upi/collect/simulate', w.counter.a, { collection: c.id })).json().collection;
  // The module refuses (anonymous with donor details) after the guard claimed the payment: the claim is released.
  const bad = await w.donate('a', { mode: 'upi', reference: paid.reference, amount: '251', donorKind: 'anonymous' });
  assert.equal(bad.status, 400, bad.text);
  await new Promise(r => setImmediate(r));
  assert.equal(h.upiCollections.items.get(c.id)!.status, 'paid');
  assert.equal((await w.donate('a', { mode: 'upi', reference: paid.reference, amount: '251' })).status, 201);
});

test('devotee pages: rooms and meals pay their order by the temple\'s UPI QR; online giving pays its request and the receipt carries the gateway reference', async () => {
  const { hospitalityWorld } = await import('./hospitality-world.ts');
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: ['a'] } });
  const { h } = w;
  const r = await w.rooms('a');
  const code = w.code('a');
  const pub = (verb: string, body: object) => h.request(`/v1/public/temples/${code}/stays/${verb}`, '', body);
  assert.equal((await h.request(`/v1/public/temples/${code}/stays`)).json().upiPay, true);
  assert.match((await h.request(`/temples/${code}/stays`)).text, /data-form="stays-upi-booking"/);
  const guest = { name: 'Synthetic Pilgrim Rao', phone: '9876500081' };
  const b = (await pub('book-room', { roomType: r.paid.id, checkIn: w.today, checkOut: w.day(1), rooms: 1, guests: 2, ...guest, requestKey: 'stay-upi-0001' })).json();
  assert.equal(b.status, 'awaiting_payment');
  assert.equal((await pub('upi', { booking: b.id, phone: '9876500099' })).json().error, 'booking_not_found', 'only with the same mobile number');
  const shown = (await pub('upi', { booking: b.id, phone: guest.phone })).json();
  assert.match(shown.qrSvg, /stays\/upi-qr\//);
  assert.equal((await h.request(`/public/temples/${code}/stays/upi-qr/${b.id}`)).status, 200);
  assert.equal((await h.request(`/public/temples/${w.code('b')}/stays/upi-qr/${b.id}`)).status, 404, 'another temple\'s path shows nothing');
  const order = (await h.hospitalityStore.get('bookings', b.id))!.payment as { orderId: string };
  assert.equal((await h.upi.link(order.orderId))?.kind, 'hospitality');
  assert.equal((await pub('status', { booking: b.id, phone: guest.phone })).json().status, 'awaiting_payment');
  await h.upi.simulate(order.orderId);   // the devotee pays on the test gateway; the signed webhook confirms the booking
  const after = (await pub('status', { booking: b.id, phone: guest.phone })).json();
  assert.equal(after.status, 'confirmed');
  assert.equal('qrSvg' in after, false);
});

test('online giving by UPI: the paid QR settles the request once, the receipt carries the gateway reference, and the payment cannot be reused at a counter', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const { h } = w;
  const code = w.code('a');
  const pub = (verb: string, body: object) => h.request(`/v1/public/temples/${code}/giving/${verb}`, '', body);
  assert.equal((await h.request(`/v1/public/temples/${code}/giving`)).json().upiPay, true);
  assert.match((await h.request(`/temples/${code}/giving`)).text, /data-form="giving-upi"/);
  const g = (await pub('give', { fund: 'annadana', amount: 1001, name: 'Ravi Kumar Shetty', requestKey: 'giv-upi-0001' })).json();
  const shown = (await pub('upi', { intent: g.intent })).json();
  assert.match(shown.qrSvg, /giving\/upi-qr\//);
  assert.equal((await pub('upi', { intent: g.intent })).json().qrSvg, shown.qrSvg, 'shown again, one QR');
  assert.equal((await h.request(`/public/temples/${code}/giving/upi-qr/${g.intent}`)).status, 200);
  const c = (await h.upiCollections.byTarget(g.intent))!;
  assert.deepEqual([c.purpose, c.amountMinor, c.status], ['online-donation', 100100, 'open']);
  assert.equal((await pub('status', { intent: g.intent })).json().status, 'awaiting_payment');
  await h.upi.simulate(c.id);
  const paid = (await pub('status', { intent: g.intent })).json();
  assert.equal(paid.status, 'paid');
  const receipt = [...h.fundStore.data.donations.values()].find(r => r.number === paid.receipt)!;
  const ref = h.upiCollections.items.get(c.id)!.reference!;
  assert.deepEqual([receipt.mode, receipt.paymentSource, receipt.paymentReference, receipt.amountMinor], ['upi', 'gateway', ref, 100100]);
  assert.equal(h.upiCollections.items.get(c.id)!.status, 'claimed');
  assert.equal((await w.donate('a', { mode: 'upi', reference: ref, amount: '1001' })).json().error, 'upi_payment_already_used');
});

// Module 6 money: online payments through the provider seam (local test provider only: initiation, signed callbacks, idempotency,
// failure, expiry with inventory release, late capture, cancellation refunds, declined refunds and retry) and the accounting journal
// (balanced entries per source, deposits, settlements with mismatch exceptions, independent resolution, versioned account map, export to
// the local sandbox with failure handling). No real charge, no real payment data, nothing posted to a live ledger.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoFinanceApprover, demoLogin } from '../dev/demo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { signHospitalityCallback } from '../src/hospitality-payments.ts';
import { trialBalance } from '../src/hospitality-accounts.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import { approveRefunds } from './refund-steps.ts';

const tokenOf = (cookie: string) => cookie.split('=')[1];
async function moneyWorld() {
  const w = await hospitalityWorld();
  const r = await w.rooms('a', 2);
  const accountant = await w.h.signIn(demoLogin, 'accountant@temple-a');
  const approver = await w.h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  const selfApprover = await w.h.signIn(demoLogin, 'finance-approver@temple-a');
  const callback = (body: Record<string, unknown>, signature?: string) => {
    const raw = JSON.stringify({ currency: 'INR', ...body });
    return w.h.post('/v1/hospitality/payments/callback', raw, { 'x-myprayer-signature': signature ?? signHospitalityCallback(w.h.hospitalityPaymentSecret, raw) });
  };
  const journal = () => w.h.hospitalityStore.find('journal', { institution: w.temple('a') }, 10000);
  return { w, r, accountant, approver, selfApprover, callback, journal };
}

test('online booking: rooms are held while the provider collects; only a verified capture with the exact amount confirms; replays and forgeries change nothing', async () => {
  const { w, r, callback, journal } = await moneyWorld();
  const held = (await w.ok(w.book('a', r.paid.id, { rooms: 2, payment: { mode: 'online' } }))).booking;
  assert.equal(held.status, 'awaiting_payment');
  assert.equal(held.payment.mode, 'online');
  assert.equal((await w.book('a', r.paid.id)).json().error, 'no_availability', 'both rooms are held');
  assert.equal((await w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: held.id })).json().error, 'payment_pending');
  const order = (await w.h.hospitalityStore.get('payments', held.payment.orderId))!;
  assert.deepEqual([order.status, order.amountMinor, order.target], ['pending', 100000, 'booking']);
  assert.equal((await callback({ eventId: 'evt-forged-0001', orderId: order.id, amountMinor: 100000, status: 'captured' }, 'ab'.repeat(32))).status, 401);
  assert.equal((await callback({ eventId: 'evt-short-0001', orderId: order.id, amountMinor: 99900, status: 'captured' })).json().reason, 'amount_mismatch');
  assert.equal((await w.h.hospitalityStore.get('payments', order.id))!.status, 'pending');
  const paid = await callback({ eventId: 'evt-capture-0001', orderId: order.id, amountMinor: 100000, status: 'captured', providerRef: 'synpay_0001' });
  assert.deepEqual([paid.status, paid.json().outcome], [200, 'applied']);
  const replay = await callback({ eventId: 'evt-capture-0001', orderId: order.id, amountMinor: 100000, status: 'captured', providerRef: 'synpay_0001' });
  assert.deepEqual([replay.json().outcome, replay.json().replayed], ['applied', true]);
  assert.equal((await callback({ eventId: 'evt-capture-0001', orderId: order.id, amountMinor: 100000, status: 'failed' })).status, 409, 'an event ID reused with other content');
  assert.equal((await callback({ eventId: 'evt-capture-0002', orderId: order.id, amountMinor: 100000, status: 'captured' })).json().outcome, 'duplicate');
  const booking = (await w.h.hospitalityStore.get('bookings', held.id))!;
  assert.deepEqual([booking.status, booking.payment?.mode, booking.paymentExpiresAt], ['confirmed', 'online', undefined]);
  const entries = (await journal()).filter(e => e.refs.source === held.id);
  assert.equal(entries.length, 1, 'one payment entry, however many callbacks');
  assert.deepEqual(entries[0].lines.map(l => [l.account, l.debitMinor, l.creditMinor]), [['HSP-1300', 100000, 0], ['HSP-4100', 0, 100000]]);
  await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: held.id }), 200);
  // Drawer: online payment section without card data.
  const drawer = await w.h.request('/temple/accommodation/bookings/' + held.id, w.desk.a);
  assert.match(drawer.text, /data-payment-order="captured"/);
});

test('online payment failure and expiry release the held rooms or places exactly once; a capture after expiry is refunded, never income', async () => {
  const { w, r, callback, journal } = await moneyWorld();
  const k = await w.kitchenSetup('a', 10);
  const failed = (await w.ok(w.book('a', r.paid.id, { payment: { mode: 'online' } }))).booking;
  const sim = await w.ok(w.h.request('/v1/hospitality/payments/simulate', w.desk.a, { order: failed.payment.orderId, outcome: 'failed' }), 200);
  assert.equal(sim.outcome, 'failed_recorded');
  assert.equal((await w.h.hospitalityStore.get('bookings', failed.id))!.status, 'expired');
  assert.equal((await w.h.hospitalityStore.find('nights', { roomTypeId: r.paid.id })).reduce((s, n) => s + n.booked, 0), 0, 'nights released');
  // Coupon held online, then the order expires (sweep) and its places return to the slot.
  const coupon = (await w.ok(w.issue(k.paidSlot.id, 4, { payment: { mode: 'online' } }, w.cashier))).coupon;
  assert.equal(coupon.status, 'awaiting_payment');
  assert.equal((await w.fulfil(coupon.id, 1)).json().error, 'payment_pending');
  assert.equal((await w.h.hospitalityStore.get('slots', k.paidSlot.id))!.allocated, 4);
  w.h.advance(16 * 60_000);
  const sweeps = await Promise.all([w.h.hospitality.sweep(), w.h.hospitality.sweep()]);
  assert.equal(sweeps.reduce((s, x) => s + (x.expired?.expired ?? 0), 0), 1, 'concurrent sweeps expire it once');
  assert.equal((await w.h.hospitalityStore.get('slots', k.paidSlot.id))!.allocated, 0);
  assert.equal((await w.h.hospitalityStore.get('coupons', coupon.id))!.status, 'expired');
  // The guest's bank captures anyway: recorded as late capture, refunded automatically through the provider.
  const late = await callback({ eventId: 'evt-late-0001', orderId: coupon.payment.orderId, amountMinor: 10000, status: 'captured' });
  assert.equal(late.json().outcome, 'late_capture');
  // Every refund ends with the EO: held until the finance approver checks and the EO approves, then sent.
  assert.equal(await approveRefunds(w.h, w.temple('a')), 1);
  const order = (await w.h.hospitalityStore.get('payments', coupon.payment.orderId))!;
  assert.deepEqual([order.status, order.refund?.status], ['refunded', 'refunded']);
  assert.equal(w.h.hospitalityRefunds.payouts.size, 1);
  const lines = (await journal()).filter(e => e.refs.source === coupon.id).flatMap(e => e.lines);
  assert.ok(!lines.some(l => l.account === 'HSP-4200'), 'no prasada income from a late capture');
  assert.equal(trialBalance(await journal()).rows.find(x => x.account === 'HSP-2100')?.balanceMinor ?? 0, 0, 'refunds payable cleared');
});

test('cancellation of online-paid items refunds through the provider; a declined refund raises an exception that finance retries without paying twice', async () => {
  const { w, r, accountant, journal } = await moneyWorld();
  const k = await w.kitchenSetup('a', 10);
  const b = (await w.ok(w.book('a', r.paid.id, { checkIn: w.day(1), checkOut: w.day(2), payment: { mode: 'online' } }))).booking;
  await w.ok(w.h.request('/v1/hospitality/payments/simulate', w.desk.a, { order: b.payment.orderId, outcome: 'captured' }), 200);
  w.h.hospitalityRefunds.script('decline');
  const cancelled = await w.ok(w.h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: b.id, reason: 'Guest changed plans' }), 200);
  assert.equal(cancelled.booking.cancelled.refundDueMinor, 50000);
  assert.equal(await approveRefunds(w.h, w.temple('a')), 1);
  let order = (await w.h.hospitalityStore.get('payments', b.payment.orderId))!;
  assert.deepEqual([order.status, order.refund?.status], ['refund_failed', 'failed']);
  const [ex] = await w.h.hospitalityStore.find('exceptions', { sourceId: order.id });
  assert.equal(ex.kind, 'refund_failed');
  assert.equal((await w.h.request('/v1/hospitality/payments/refund-retry', w.desk.a, { order: order.id })).status, 403);
  await w.ok(w.h.request('/v1/hospitality/payments/refund-retry', accountant, { order: order.id }), 200);
  order = (await w.h.hospitalityStore.get('payments', b.payment.orderId))!;
  assert.deepEqual([order.status, order.refund?.status], ['refunded', 'refunded']);
  assert.equal((await w.h.request('/v1/hospitality/payments/refund-retry', accountant, { order: order.id })).json().error, 'refund_not_retryable');
  assert.equal((await w.h.hospitalityStore.get('exceptions', ex.id))!.status, 'resolved');
  assert.equal(w.h.hospitalityRefunds.payouts.size, 1, 'paid out once');
  // Coupon: partial cancellation after one is served refunds only the unserved places.
  const c = (await w.ok(w.issue(k.paidSlot.id, 3, { payment: { mode: 'online' } }, w.cashier))).coupon;
  await w.ok(w.h.request('/v1/hospitality/payments/simulate', w.cashier, { order: c.payment.orderId, outcome: 'captured' }), 200);
  await w.ok(w.fulfil(c.id, 1), 200);
  const cc = await w.ok(w.h.request('/v1/prasada/coupons/cancel', w.cashier, { coupon: c.id, reason: 'Guest left early' }), 200);
  assert.equal(cc.coupon.cancelled.refundDueMinor, 5000);
  assert.equal(await approveRefunds(w.h, w.temple('a')), 1);
  assert.equal((await w.h.hospitalityStore.get('payments', c.payment.orderId))!.refund?.amountMinor, 5000);
  const tb = trialBalance(await journal());
  assert.equal(tb.balanced, true);
  assert.equal(tb.rows.find(x => x.account === 'HSP-2100')?.balanceMinor ?? 0, 0);
});

test('online payment is off when no provider is configured (the payment option is refused), and the simulator exists only in development', async () => {
  const { w, r } = await moneyWorld();
  const offline = makeHospitalityServices(w.h.hospitalityStore, w.h.access, { clock: w.h.clock, registry: w.h.registryStore });
  assert.equal(offline.payments, undefined);
  await assert.rejects(offline.accommodation.book(tokenOf(w.desk.a), { requestKey: w.next('acm'), roomType: r.paid.id, checkIn: w.today, checkOut: w.day(1), rooms: 1, guests: 1,
    guest: { name: 'Synthetic Guest', phone: '9000012345' }, payment: { mode: 'online' } }), (e: Error) => e.message === 'online_payment_not_enabled');
  const production = makeHospitalityServices(w.h.hospitalityStore, w.h.access, { clock: w.h.clock, registry: w.h.registryStore, production: true, onlinePayments: true,
    paymentSecret: 'x'.repeat(64), refunds: w.h.hospitalityRefunds, simulator: true });
  assert.equal(production.payments?.simulatorEnabled, false, 'never a simulator in production');
  const page = await w.h.request('/temple/accommodation/bookings/new', w.desk.a);
  assert.match(page.text, /Online \(guest pays through the test payment provider\)/);
});

test('accounts: balanced entries per source; deposits within holdings; settlements match or raise an exception resolved by a different approver', async () => {
  const { w, r, accountant, approver, journal } = await moneyWorld();
  const cash = (await w.ok(w.book('a', r.paid.id, { payment: { mode: 'cash' } }))).booking;
  const online = (await w.ok(w.book('a', r.paid.id, { payment: { mode: 'online' } }))).booking;
  await w.ok(w.h.request('/v1/hospitality/payments/simulate', w.desk.a, { order: online.payment.orderId, outcome: 'captured' }), 200);
  let tb = trialBalance(await journal());
  assert.equal(tb.balanced, true);
  assert.equal(tb.rows.find(x => x.account === 'HSP-1100')!.balanceMinor, 50000);
  assert.equal(tb.rows.find(x => x.account === 'HSP-1300')!.balanceMinor, 50000);
  // Deposit: never more than the counter holds; references are unique.
  assert.equal((await w.h.request('/v1/hospitality/accounts/deposits', w.desk.a, { reference: 'DEP-SYN-1', amount: '100', depositedOn: w.today })).status, 403);
  assert.equal((await w.h.request('/v1/hospitality/accounts/deposits', accountant, { reference: 'DEP-SYN-1', amount: '600', depositedOn: w.today })).json().error, 'deposit_exceeds_holding');
  await w.ok(w.h.request('/v1/hospitality/accounts/deposits', accountant, { reference: 'DEP-SYN-1', amount: '500', depositedOn: w.today }));
  assert.equal((await w.h.request('/v1/hospitality/accounts/deposits', accountant, { reference: 'DEP-SYN-1', amount: '1', depositedOn: w.today, holding: 'settlementReceivable' })).json().error, 'reference_already_used');
  // Settlement short by ₹10 with ₹5 fees: the difference goes to suspense as an exception.
  const settled = await w.ok(w.h.request('/v1/hospitality/accounts/settlements', accountant, { reference: 'STL-SYN-1', orders: [online.payment.orderId], gross: '490', fees: '5', settledOn: w.today }));
  assert.equal(settled.settlement.status, 'exception');
  assert.equal((await w.h.request('/v1/hospitality/accounts/settlements', accountant, { reference: 'STL-SYN-2', orders: [online.payment.orderId], gross: '500', settledOn: w.today })).json().error, 'order_already_settled');
  const [ex] = await w.h.hospitalityStore.find('exceptions', { institution: w.temple('a'), kind: 'settlement_mismatch' });
  assert.equal(ex.amountMinor, -1000, 'short by ₹10');
  assert.equal((await w.h.request('/v1/hospitality/accounts/exceptions/resolve', accountant, { exception: ex.id, clearTo: 'gatewayFees', resolution: 'Provider fee not itemised' })).status, 403);
  await w.ok(w.h.request('/v1/hospitality/accounts/exceptions/resolve', approver, { exception: ex.id, clearTo: 'gatewayFees', resolution: 'Provider fee not itemised' }), 200);
  assert.equal((await w.h.request('/v1/hospitality/accounts/exceptions/resolve', approver, { exception: ex.id, clearTo: 'gatewayFees', resolution: 'Again' })).json().error, 'exception_already_resolved');
  tb = trialBalance(await journal());
  assert.equal(tb.balanced, true);
  assert.equal(tb.rows.find(x => x.account === 'HSP-2900')?.balanceMinor ?? 0, 0, 'suspense cleared');
  assert.equal(tb.rows.find(x => x.account === 'HSP-1300')!.balanceMinor, 0, 'settlement receivable cleared');
  // Every entry is traceable to its source and unique per source key.
  const keys = (await journal()).map(e => e.sourceKey);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.includes('payment|' + cash.id) && keys.includes('payment|' + online.id));
  const page = await w.h.request('/temple/hospitality-accounts', accountant);
  assert.match(page.text, /data-balanced="true"/);
  assert.equal((await w.h.request('/temple/hospitality-accounts', w.desk.a)).status, 404);
});

test('accounts: export needs an approved account map for the configured destination; a failed send is an exception and the retry sends once', async () => {
  const { w, r, accountant, approver, selfApprover } = await moneyWorld();
  await w.ok(w.book('a', r.paid.id, { payment: { mode: 'cash' } }));
  assert.equal((await w.h.request('/v1/hospitality/accounts/exports', accountant, { requestKey: 'exp-key-000001' })).json().error, 'account_map_not_approved');
  const accounts = { cashOnHand: 'SYN-1100', settlementReceivable: 'SYN-1300', bank: 'SYN-1200', accommodationIncome: 'SYN-4100', prasadaIncome: 'SYN-4200',
    refundsPayable: 'SYN-2100', gatewayFees: 'SYN-5100', suspense: 'SYN-2900' };
  const map = (await w.ok(w.h.request('/v1/hospitality/accounts/maps', accountant, { accounts, destination: 'local-sandbox', reason: 'Synthetic chart for sandbox' }))).map;
  assert.equal((await w.h.request('/v1/hospitality/accounts/maps', accountant, { accounts, destination: 'local-sandbox', reason: 'Second proposal' })).json().error, 'map_already_pending');
  assert.equal((await w.h.request('/v1/hospitality/accounts/maps/decide', selfApprover, { map: map.id, decision: 'approve', reason: 'Self approval' })).status, 403);
  await w.ok(w.h.request('/v1/hospitality/accounts/maps/decide', approver, { map: map.id, decision: 'approve', reason: 'Sandbox chart approved' }), 200);
  w.h.accountsSandbox.fail(1);
  const first = await w.ok(w.h.request('/v1/hospitality/accounts/exports', accountant, { requestKey: 'exp-key-000001' }));
  assert.deepEqual([first.export.status, first.export.error], ['failed', 'sandbox_unavailable']);
  assert.equal((await w.h.hospitalityStore.find('exceptions', { institution: w.temple('a'), kind: 'export_failed' })).length, 1);
  const retry = await w.ok(w.h.request('/v1/hospitality/accounts/exports', accountant, { requestKey: 'exp-key-000001' }));
  assert.equal(retry.export.status, 'sent');
  const again = await w.ok(w.h.request('/v1/hospitality/accounts/exports', accountant, { requestKey: 'exp-key-000001' }), 200);
  assert.equal(again.replayed, true);
  assert.equal(w.h.accountsSandbox.received.size, 1, 'one batch in the sandbox');
  const [batch] = [...w.h.accountsSandbox.received.values()];
  assert.ok(batch.batch.entries.every(e => e.lines.every(l => l.account.startsWith('SYN-'))), 'the export restates pilot-coded entries in the approved map codes');
  assert.equal((await w.h.request('/v1/hospitality/accounts/exports', accountant, { requestKey: 'exp-key-000002' })).json().error, 'nothing_to_export');
  // Temple B finance cannot read or act on temple A accounts.
  const accountantB = await w.h.signIn(demoLogin, 'accountant@temple-b');
  const pageB = await w.h.request('/temple/hospitality-accounts', accountantB);
  assert.ok(!pageB.text.includes('SYN-1100'));
  assert.equal((await w.h.request('/v1/hospitality/payments/refund-retry', accountantB, { order: (await w.h.hospitalityStore.find('payments', {}))[0]?.id ?? '00000000-0000-4000-8000-000000000000' })).status, 403);
});

test('accounts: a batch that failed before export claims existed (pre-batch-2 shape) is claimed on retry; no entry is sent twice (migration rehearsal finding)', async () => {
  const { w, r, accountant, approver } = await moneyWorld();
  await w.ok(w.book('a', r.paid.id, { payment: { mode: 'cash' } }));
  const accounts = { cashOnHand: 'SYN-1100', settlementReceivable: 'SYN-1300', bank: 'SYN-1200', accommodationIncome: 'SYN-4100', prasadaIncome: 'SYN-4200',
    refundsPayable: 'SYN-2100', gatewayFees: 'SYN-5100', suspense: 'SYN-2900' };
  const map = (await w.ok(w.h.request('/v1/hospitality/accounts/maps', accountant, { accounts, destination: 'local-sandbox', reason: 'Synthetic chart for sandbox' }))).map;
  await w.ok(w.h.request('/v1/hospitality/accounts/maps/decide', approver, { map: map.id, decision: 'approve', reason: 'Sandbox chart approved' }), 200);
  const store = w.h.hospitalityStore;
  // The earlier release set exportId only after a successful send: make the failed batch's entries unclaimed, as it left them.
  const legacy = async (requestKey: string) => {
    w.h.accountsSandbox.fail(1);
    const failed = (await w.ok(w.h.request('/v1/hospitality/accounts/exports', accountant, { requestKey }))).export;
    assert.equal(failed.status, 'failed');
    await store.transact(async tx => { for (const id of failed.entryIds) assert.ok(await tx.update('journal', id, { exportId: failed.id }, {}, ['exportId'])); });
    return failed;
  };
  const old = await legacy('exp-legacy-000001');
  const retry = await w.ok(w.h.request('/v1/hospitality/accounts/exports', accountant, { requestKey: 'exp-legacy-000001' }));
  assert.equal(retry.export.status, 'sent');
  assert.ok((await store.find('journal', { institution: w.temple('a') })).filter(e => old.entryIds.includes(e.id)).every(e => e.exportId === old.id), 'claimed by the retried batch');
  assert.equal((await w.h.request('/v1/hospitality/accounts/exports', accountant, { requestKey: 'exp-legacy-000002' })).json().error, 'nothing_to_export');
  assert.equal(w.h.accountsSandbox.received.size, 1);
  // Another legacy failed batch whose entries a newer export then carried: the old batch's retry is refused rather than sending them again.
  await w.ok(w.book('a', r.paid.id, { payment: { mode: 'cash' } }));
  const unexported = (await store.find('journal', { institution: w.temple('a') })).filter(e => !e.exportId);
  assert.ok(unexported.length > 0, "a second booking gives new entries");
  {
    const old2 = await legacy('exp-legacy-000003');
    const newer = await w.ok(w.h.request('/v1/hospitality/accounts/exports', accountant, { requestKey: 'exp-legacy-000004' }));
    assert.equal(newer.export.status, 'sent');
    const refused = await w.h.request('/v1/hospitality/accounts/exports', accountant, { requestKey: 'exp-legacy-000003' });
    assert.deepEqual([refused.status, refused.json().error], [409, 'export_entry_claimed_elsewhere']);
    assert.ok(old2.entryIds.every((id: string) => newer.export.entryIds.includes(id)));
  }
  const sent = [...w.h.accountsSandbox.received.values()].flatMap(b => b.batch.entries.map(e => e.sourceKey));
  assert.equal(new Set(sent).size, sent.length, 'no entry reached the sandbox twice');
});

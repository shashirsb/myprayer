// Refunds and settlement: request with a reason, independent approver of the same temple, approval revokes the receipt and tickets
// atomically (a refunded ticket is refused at the gate), idempotent payout through the synthetic refund provider, captured-but-unfulfilled
// payments, the redemption/refund race, and reconciliation of gross, refunds and net by temple, counter, shift and IST business day.
// Every refused action is in the audit trail. Synthetic data only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoFinanceApprover, demoGrantApprover, demoLogin, demoSecondCounter } from '../dev/demo.ts';
import { bookingWorld } from './booking-world.ts';
import type { T } from './booking-world.ts';

async function refundWorld(options: { startAt?: number; gate?: boolean } = {}) {
  const w = await bookingWorld({ capacity: 60, ...options });
  const { h } = w;
  h.advance(61_000);   // sign-in is throttled to 5 per login per minute; the booking world used 4
  // Every refund ends with the Executive Officer (two levels): the finance approver checks, then the EO (a different person) decides.
  const checker = { a: await h.signIn(demoFinanceApprover, 'finance-approver@temple-a'), b: await h.signIn(demoFinanceApprover, 'finance-approver@temple-b') };
  const approver = { a: await h.signIn(demoGrantApprover, 'executive-officer@temple-a'), b: await h.signIn(demoGrantApprover, 'executive-officer@temple-b') };
  const gate = await h.signIn(demoLogin, 'gate-verifier@temple-a');
  h.advance(61_000);
  const accountant = { a: await h.signIn(demoLogin, 'accountant@temple-a'), b: await h.signIn(demoLogin, 'accountant@temple-b') };
  const selfApprover = await h.signIn(demoLogin, 'executive-officer@temple-a');   // the same person as the requesting cashier
  let k = 0, s = 0;
  const paid = async (t: T, quantity = 1, who = w.cashier[t], slot?: string) => {
    const held = await h.request('/v1/ticketing/holds', who, { slot: slot ?? w.slot[t], quantity, requestKey: 'rk-' + (++k) + '-' + t + '-hold' });
    assert.equal(held.status, 201, held.text);
    const hold = held.json().hold;
    const order = (await h.request('/v1/ticketing/orders', who, { hold: hold.id })).json().order;
    assert.equal((await w.capture(t, order)).json().outcome, 'booked');
    return { order, receipt: [...h.bookingStore.receiptsById.values()].find(r => r.orderId === order.id)! };
  };
  const print = async (t: T, receiptId: string, count: number) => {
    assert.equal((await h.stepUp(w.cashier[t], 'print:syn-counter-01')).status, 200);
    const r = await h.request('/v1/ticketing/prints', w.cashier[t], { receipt: receiptId, count, requestKey: 'rp-' + (++k) + '-' + t + '-print-key', printer: 'syn-printer-01' });
    assert.equal(r.status, 201, r.text);
    return [...h.printStore.ticketsById.values()].filter(x => x.receiptId === receiptId).sort((a, b) => a.index - b.index);
  };
  // A request is checked straight away by the temple's finance approver (level 1) unless told not to; the tests below exercise level 2.
  const check = (refund: string, who = checker.a) => h.request('/v1/workflow/verify', who, { kind: 'refunds', id: refund, check: h.refundStore.refundsById.get(refund)?.workflowCheck?.id });
  const request = async (orderId: string, reason = 'Devotee cannot attend', who = w.cashier.a, checked = true) => {
    const r = await h.request('/v1/refunds/request', who, { order: orderId, reason });
    if (checked && r.status === 201) {
      const id = r.json().refund.id;
      if (h.refundStore.refundsById.get(id)?.workflowCheck?.state === 'waiting') {
        const c = (await check(id, checker.a)).status === 200 ? null : await check(id, checker.b);
        assert.ok(!c || c.status === 200, c?.text ?? '');
      }
    }
    return r;
  };
  const decide = (refund: string, who = approver.a, decision = 'approve', note = '') => h.request('/v1/refunds/decide', who, { refund, decision, note });
  const retry = (refund: string, who = approver.a) => h.request('/v1/refunds/retry', who, { refund });
  const scan = (qr: string) => h.request('/v1/admission/scan', gate, { qr, scanId: 'rscan-' + String(++s).padStart(8, '0'), deviceId: 'refund-gate' });
  const settle = async (t: T, from?: string, to?: string) => {
    const query = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) });
    return h.refunds.reconcile(accountant[t].split('=')[1], { from: query.get('from'), to: query.get('to') });
  };
  const ledger = (orderId: string) => [...h.bookingStore.ledger.values()].filter(e => e.orderId === orderId);
  const events = async (prefix = 'refund.') => (await h.events()).filter(e => e.action.startsWith(prefix));
  return { ...w, approver, checker, check, gate, accountant, selfApprover, paid, print, request, decide, retry, scan, settle, ledger, events };
}

test('end to end: a paid booking is refunded by an independent approver; its tickets are refused at the gate; printing and reprints stop; places return; the ledger balances', async () => {
  const w = await refundWorld();
  const { order, receipt } = await w.paid('a', 3);
  const tickets = await w.print('a', receipt.id, 2);   // two printed, one original still unprinted
  const bookedBefore = w.slotOf(w.slot.a).booked ?? 0;
  assert.equal((await w.request(order.id, '  ')).json().error, 'reason_required');
  const requested = await w.request(order.id);
  assert.equal(requested.status, 201, requested.text);
  const refund = requested.json().refund;
  assert.deepEqual([refund.status, refund.kind, refund.amountMinor], ['pending', 'booking', order.amountMinor]);
  const selfPage = await w.h.request('/temple/refunds',w.selfApprover);
  assert.ok(selfPage.text.includes('Another authorized person') && !selfPage.text.includes('data-form="refund-approve"'));
  assert.ok((await w.h.request('/temple/refunds',w.approver.a)).text.includes('data-form="refund-approve"'));
  // Not independent, wrong temple, or no approval power: refused and audited.
  assert.deepEqual([(await w.decide(refund.id, w.selfApprover)).json().error], ['self_approval_refused']);
  assert.equal((await w.decide(refund.id, w.approver.b)).status, 403);
  assert.equal((await w.decide(refund.id, w.cashier.a)).status, 403);
  assert.equal((await w.decide(refund.id, w.approver.a, 'reject', '')).json().error, 'reason_required');
  const approved = await w.decide(refund.id, w.approver.a, 'approve', 'Synthetic approval');
  assert.equal(approved.status, 200, approved.text);
  assert.deepEqual([approved.json().refund.status, approved.json().refund.providerRef?.startsWith('synrf_')], ['refunded', true]);
  // Tickets revoked: each is refused at the gate as refunded; nothing admitted.
  for (const t of tickets) {
    const r = (await w.scan(t.qr)).json();
    assert.deepEqual([r.outcome, r.reason], ['refused', 'refunded']);
  }
  assert.equal((await w.h.request(`/v1/public/temples/${w.code('a')}/receipts/verify?qr=${encodeURIComponent(receipt.qr)}`)).json().receipt.status, 'refunded');
  assert.equal((await w.h.request('/v1/ticketing/prints', w.cashier.a, { receipt: receipt.id, count: 1, requestKey: 'after-refund-01', printer: 'syn-printer-01' })).json().error, 'receipt_refunded');
  assert.equal((await w.h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: tickets[0].id, reason: 'Wants a copy' })).json().error, 'ticket_refunded');
  assert.equal(w.slotOf(w.slot.a).booked, bookedBefore - 3, 'places returned to sale');
  assert.equal(w.h.bookingStore.orders.get(order.id)!.status, 'refunded');
  // Money: one collection, one payout; net zero for this order. A second request is refused.
  assert.deepEqual(w.ledger(order.id).map(e => e.kind + ':' + e.amountMinor).sort(), ['collection:' + order.amountMinor, 'refund:' + order.amountMinor]);
  assert.equal((await w.request(order.id)).json().error, 'refund_exists');
  const report = await w.settle('a');
  assert.deepEqual([report.totals.gross, report.totals.refunds, report.totals.net, report.checks.collectionsMatchPayments, report.checks.refundsMatchPayouts],
    [order.amountMinor, order.amountMinor, 0, true, true]);
  const actions = (await w.events()).map(e => e.action + ':' + e.outcome + ':' + (e.reason ?? ''));
  for (const a of ['refund.request:allowed:', 'refund.approve:allowed:', 'refund.process:allowed:', 'refund.request:denied:reason_required', 'refund.decide:denied:self_approval_refused',
    'refund.decide:denied:temple_scope_mismatch', 'refund.decide:denied:permission_denied', 'refund.decide:denied:reason_required', 'refund.request:denied:refund_exists']) {
    assert.ok(actions.includes(a), a);
  }
});

test('redemption racing refund approval: never admitted and refunded; both commit orders occur; no refund once admitted (policy default)', async () => {
  const w = await refundWorld({ gate: true });
  // Book and print everything before the slot starts (holds close at the start), then race inside the booked window.
  const booked: { order: Awaited<ReturnType<typeof w.paid>>['order']; ticket: Awaited<ReturnType<typeof w.print>>[number] }[] = [];
  for (let i = 0; i < 7; i++) { const { order, receipt } = await w.paid('a', 1); booked.push({ order, ticket: (await w.print('a', receipt.id, 1))[0] }); }
  w.toWindow();
  const seen = new Set<string>();
  for (let i = 0; i < 6; i++) {
    const { order, ticket } = booked[i];
    const refund = (await w.request(order.id)).json().refund;
    const late = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    const [scanned, approved] = await Promise.all([i % 2 ? w.scan(ticket.qr) : late(20).then(() => w.scan(ticket.qr)), i % 2 ? late(20).then(() => w.decide(refund.id)) : w.decide(refund.id)]);
    const t = w.h.printStore.ticketsById.get(ticket.id) as { admittedAt?: string; status?: string };
    assert.ok(!(t.admittedAt && t.status === 'refunded'), 'never both');
    if (scanned.json().outcome === 'admitted') {
      seen.add('admission-first');
      assert.deepEqual([approved.status, approved.json().error, w.h.refundStore.refundsById.get(refund.id)!.status], [409, 'ticket_already_admitted', 'pending']);
      assert.equal(w.ledger(order.id).filter(e => e.kind === 'refund').length, 0, 'no money returned');
      assert.equal((await w.decide(refund.id, w.approver.a, 'reject', 'Ticket was used')).status, 200);
    } else {
      seen.add('refund-first');
      assert.deepEqual([scanned.json().reason, approved.json().refund.status], ['refunded', 'refunded']);
    }
  }
  assert.deepEqual([...seen].sort(), ['admission-first', 'refund-first']);
  // A refund request for a booking whose ticket was admitted is refused up front.
  const { order, ticket } = booked[6];
  assert.equal((await w.scan(ticket.qr)).json().outcome, 'admitted');
  assert.equal((await w.request(order.id)).json().error, 'ticket_already_admitted');
});

test('idempotent: concurrent requests make one refund, concurrent approvals one decision, and retries after a decline or a lost response pay out once', async () => {
  const w = await refundWorld();
  const { order } = await w.paid('a', 2);
  const requests = await Promise.all(Array.from({ length: 4 }, () => w.request(order.id)));
  assert.deepEqual(requests.map(r => r.status).sort(), [201, 409, 409, 409]);
  const refund = requests.find(r => r.status === 201)!.json().refund;
  w.h.refundProvider.script('decline');
  const approvals = await Promise.all(Array.from({ length: 3 }, () => w.decide(refund.id)));
  assert.deepEqual(approvals.map(r => r.status).sort(), [200, 409, 409]);
  assert.equal(w.h.refundStore.refundsById.get(refund.id)!.status, 'failed', 'declined by the provider: approved, not paid');
  assert.equal(w.ledger(order.id).filter(e => e.kind === 'refund').length, 0);
  const retries = await Promise.all(Array.from({ length: 4 }, () => w.retry(refund.id)));
  assert.ok(retries.every(r => r.status === 200 || r.status === 409), retries.map(r => r.status).join(','));
  assert.equal(w.h.refundStore.refundsById.get(refund.id)!.status, 'refunded');
  assert.equal(w.h.refundProvider.payouts.size, 1, 'paid out once');
  assert.equal(w.ledger(order.id).filter(e => e.kind === 'refund').length, 1, 'recorded once');
  assert.equal((await w.retry(refund.id)).json().error, 'refund_already_completed');
  // The provider pays out but its response is lost: the refund shows failed; a retry finds the same payout and completes once.
  const second = await w.paid('a', 1);
  const r2 = (await w.request(second.order.id)).json().refund;
  w.h.refundProvider.script('timeout_after_payout');
  const lost = (await w.decide(r2.id)).json().refund;
  assert.deepEqual([lost.status, lost.attempts.at(-1).outcome], ['failed', 'no_response']);
  assert.equal(w.h.refundProvider.payouts.size, 2, 'the provider did pay out');
  const done = (await w.retry(r2.id)).json().refund;
  assert.deepEqual([done.status, w.h.refundProvider.payouts.size, w.ledger(second.order.id).filter(e => e.kind === 'refund').length], ['refunded', 2, 1]);
  assert.equal((await w.retry(r2.id, w.cashier.a)).status, 403, 'retry needs the approval permission');
  assert.equal((await w.events('refund.process')).filter(e => e.outcome === 'allowed').length, 2);
});

test('captured but unfulfilled: the payment is a collection and an exception until refunded; its refund needs no tickets and balances the day', async () => {
  const w = await refundWorld();
  const hold = (await w.h.request('/v1/ticketing/holds', w.cashier.a, { slot: w.slot.a, quantity: 2, requestKey: 'unfulfilled-hold-01' })).json().hold;
  const order = (await w.h.request('/v1/ticketing/orders', w.cashier.a, { hold: hold.id })).json().order;
  w.h.advance(601_000);
  assert.deepEqual([(await w.capture('a', order)).json().outcome], ['late_unfulfilled']);
  assert.equal(w.h.bookingStore.orders.get(order.id)!.status, 'captured_unfulfilled');
  assert.deepEqual(w.ledger(order.id).map(e => e.kind + ':' + e.fulfilment), ['collection:unfulfilled']);
  let report = await w.settle('a');
  assert.deepEqual([report.totals.gross, report.exceptions.unfulfilledNotRefunded.map(o => o.orderId)], [order.amountMinor, [order.id]]);
  const settlement = async () => (await w.h.request('/temple/finance',w.accountant.a)).text;
  const before = await settlement();
  assert.ok(before.includes('data-form="refund-request"') && before.includes(order.id));
  const refund = (await w.request(order.id, 'Payment arrived after the hold expired',w.accountant.a)).json().refund;
  assert.ok(!(await settlement()).includes('data-form="refund-request"'));
  assert.deepEqual([refund.kind, refund.amountMinor, refund.receiptId], ['unfulfilled', order.amountMinor, undefined]);
  assert.equal((await w.decide(refund.id)).json().refund.status, 'refunded');
  assert.equal(w.h.bookingStore.orders.get(order.id)!.status, 'refunded');
  report = await w.settle('a');
  assert.deepEqual([report.totals.net, report.exceptions.unfulfilledNotRefunded.length, report.exceptions.refundsCompleted.length, report.checks.collectionsMatchPayments, report.checks.refundsMatchPayouts],
    [0, 0, 1, true, true]);
});

test('reconciliation: gross, refunds and net by temple, counter, shift and IST business day, by cashier and service, with balance checks', async () => {
  const start = Date.parse('2026-12-10T09:00:00+05:30');
  const w = await refundWorld({ startAt: start });
  // Sessions expire across these clock jumps, as real ones would: sign in again at each point in time (5 sign-ins per login per minute).
  const at = async (iso: string) => {
    w.h.freeze(Date.parse(iso));
    w.h.resetSessions();
    const s = { cashierA: await w.h.signIn(demoLogin, 'cashier@temple-a'), cashierB: await w.h.signIn(demoLogin, 'cashier@temple-b'),
      officerA: await w.h.signIn(demoLogin, 'executive-officer@temple-a'), counter2: await w.h.signIn(demoSecondCounter, 'cashier@temple-a@counter-02'),
      checker: await w.h.signIn(demoFinanceApprover, 'finance-approver@temple-a'), approver: await w.h.signIn(demoGrantApprover, 'executive-officer@temple-a') };
    w.h.advance(61_000);
    Object.assign(w.accountant, { a: await w.h.signIn(demoLogin, 'accountant@temple-a'), b: await w.h.signIn(demoLogin, 'accountant@temple-b') });
    return s;
  };
  const slotAt = async (officer: string, item: string, date: string) => {
    const r = await w.h.request('/v1/ticketing/slots', officer, { item, date, start: '18:00', end: '19:00', capacity: '20' });
    assert.equal(r.status, 201, r.text);
    return r.json().slot.id as string;
  };
  let s = await at('2026-12-10T09:30:00+05:30');
  const slotA = await slotAt(s.officerA, w.item.a, '2026-12-12');
  const m1 = await w.paid('a', 2, s.cashierA, slotA);                // day 1, counter 01, morning: 2 × ₹30
  s = await at('2026-12-10T14:00:00+05:30');
  const e1 = await w.paid('a', 1, s.cashierA, slotA);                // day 1, counter 01, evening
  const e2 = await w.paid('a', 3, s.counter2, slotA);                // day 1, counter 02, evening
  const b1 = await w.paid('b', 1, s.cashierB);                       // temple B, day 1
  s = await at('2026-12-11T10:00:00+05:30');
  const m2 = await w.paid('a', 1, s.cashierA, slotA);                // day 2, counter 01, morning
  const refund = (await w.request(m1.order.id, 'Devotee cannot attend', s.cashierA, false)).json().refund;
  assert.equal((await w.check(refund.id, s.checker)).status, 200);
  assert.equal((await w.decide(refund.id, s.approver)).json().refund.status, 'refunded');   // paid out on day 2, attributed to m1's counter/shift
  const day1 = await w.settle('a', '2026-12-10');
  const rows = Object.fromEntries(day1.byDayCounterShift.map(r => [r.key, [r.gross, r.refunds, r.net]]));
  assert.deepEqual(rows, {
    '2026-12-10|syn-counter-01|evening': [3000, 0, 3000],
    '2026-12-10|syn-counter-01|morning': [6000, 0, 6000],
    '2026-12-10|syn-counter-02|evening': [9000, 0, 9000],
  });
  assert.deepEqual([day1.totals, day1.checks.collectionsMatchPayments, day1.checks.refundsMatchPayouts], [{ gross: 18000, refunds: 0, net: 18000 }, true, true]);
  const day2 = await w.settle('a', '2026-12-11');
  assert.deepEqual(Object.fromEntries(day2.byDayCounterShift.map(r => [r.key, [r.gross, r.refunds, r.net]])), {
    '2026-12-11|syn-counter-01|morning': [3000, 6000, -3000],
  });
  assert.deepEqual(day2.totals, { gross: 3000, refunds: 6000, net: -3000 });
  const both = await w.settle('a', '2026-12-10', '2026-12-11');
  assert.deepEqual([both.totals, both.checks.collectionsMatchPayments, both.checks.refundsMatchPayouts], [{ gross: 21000, refunds: 6000, net: 15000 }, true, true]);
  assert.equal(both.byCashier.length, 2, 'two cashiers');
  assert.deepEqual(both.byCashier.find(r => r.key === demoSecondCounter)!.net, 9000, 'counter 02 cashier');
  assert.deepEqual(both.byService.map(r => [r.key, r.net]), [['Morning Darshan', 15000]]);
  assert.deepEqual(both.exceptions.refundsCompleted.map(r => r.id), [refund.id]);
  // Temple B sees only its own collection; A's figures and orders are absent.
  const b = await w.settle('b', '2026-12-10', '2026-12-11');
  assert.deepEqual(b.totals, { gross: b1.order.amountMinor, refunds: 0, net: b1.order.amountMinor });
  assert.ok(!JSON.stringify(b).includes(m1.order.id) && !JSON.stringify(b).includes('syn-counter-02'));
  void e1; void e2; void m2;
  // The statement is a drawer for the accountant; a cashier cannot reconcile.
  const drawer = await w.h.request('/temple?area=finance&from=2026-12-10&to=2026-12-11', w.accountant.a);
  assert.match(drawer.text, /data-settlement-totals data-gross="21000" data-refunds="6000" data-net="15000"/);
  assert.match(drawer.text, /data-settlement-checks="balanced"/);
  await assert.rejects(w.h.refunds.reconcile(s.cashierA.split('=')[1], {}), { status: 403 });
});

test('refusals are audited: another temple, an order not yet paid, a pending refund retried, and refunds during ticketing suspension follow the same controls', async () => {
  const w = await refundWorld();
  const { order } = await w.paid('a', 1);
  assert.equal((await w.request(order.id, 'Cross-temple probe', w.cashier.b)).status, 403);
  const hold = (await w.h.request('/v1/ticketing/holds', w.cashier.a, { slot: w.slot.a, quantity: 1, requestKey: 'unpaid-hold-0001' })).json().hold;
  const unpaid = (await w.h.request('/v1/ticketing/orders', w.cashier.a, { hold: hold.id })).json().order;
  assert.equal((await w.request(unpaid.id)).json().error, 'order_not_refundable');
  const refund = (await w.request(order.id)).json().refund;
  assert.equal((await w.retry(refund.id)).json().error, 'refund_not_approved');
  const denied = (await w.events()).filter(e => e.outcome === 'denied').map(e => e.reason);
  for (const r of ['temple_scope_mismatch', 'order_not_refundable', 'refund_not_approved']) assert.ok(denied.includes(r), r);
  assert.ok((await w.events()).filter(e => e.institution === 'syn-temple-b').every(e => !JSON.stringify(e).includes(order.id)), 'B evidence names nothing of A');
  // During suspension (not settled by the blueprint; default: refunds continue), the same independent approval applies.
  await w.h.enable('syn-temple-a', 'suspended', ['darshan', 'seva']);
  assert.equal((await w.decide(refund.id, w.selfApprover)).json().error, 'self_approval_refused');
  assert.equal((await w.decide(refund.id)).json().refund.status, 'refunded');
});

test('cashier refund page links to own paid sale and keeps other temples and approvers separate', async () => {
  const w = await refundWorld();
  const {h} = w;
  const page = (cookie:string) => h.request('/temple/refunds',cookie);
  assert.ok((await page(w.cashier.a)).text.includes('Choose the original payment'));
  const a = await w.paid('a'), b = await w.paid('b');
  // Supply both institutions to verify that recentPaid enforces the active assignment.
  Object.assign(h.bookingStore,{recentPaid:async () => Array.from(h.bookingStore.orders.values())});
  const mine = h.bookingStore.orders.get(a.order.id)!;
  const other = h.bookingStore.orders.get(b.order.id)!;
  const html = (await page(w.cashier.a)).text;
  const url = '/temple/counter/holds/'+mine.holdId;
  assert.ok(html.includes(url+'#request-refund'));
  assert.ok(!html.includes(other.holdId));
  assert.ok(!(await page(w.approver.a)).text.includes('Choose the original payment'));
  const sale = await h.request(url,w.cashier.a);
  assert.ok(sale.text.includes('id="request-refund"') && sale.text.includes('Request refund'));
  assert.ok((await h.request('/temple/counter?hold='+mine.holdId,w.cashier.a)).text.includes('Request refund'));
});

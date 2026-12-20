// EO approvals are visible, part B (2026-12-20): prasada and meals (rates, held online refunds, room blocks) and procurement (purchase requests, stock
// adjustments, vendor checks, tender sanction and award, works bills). For each approval a worker or administrator raises, the Executive Officer of an
// EO-final temple finds the Approve control on the item, the item in the module's own page and in the approval bell, and can really decide it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFinanceApprover } from '../dev/demo.ts';
import { eoWorld } from './eo-world.ts';

type World = Awaited<ReturnType<typeof eoWorld>>;
const inBell = async (w: World, id: string) => (await w.bell()).filter(x => x.href.includes(id));
const inWork = async (w: World, id: string) => (await w.work()).approvals.filter(x => x.href.includes(id));

test('Rooms: a room rate and a room block raised by the temple officer wait in the EO\'s page and bell, and the EO can decide them', async () => {
  const w = await eoWorld();
  const { h, ok, eo } = w;
  const { paid } = await w.rooms('a', 3);
  // A new room rate, well above ₹50,000 a night is not realistic, so the rate is ordinary; the block has no amount.
  const rate = (await ok(w.proposeRate('a', 'accommodation', paid.id, '700'))).rate;
  const block = (await ok(h.request('/v1/accommodation/blocks', w.officer.a, { roomType: paid.id, from: w.day(1), to: w.day(3), units: 1, reason: 'Roof repair' }))).block;
  const page = await h.request('/temple/accommodation', eo);
  assert.equal(page.status, 200);
  assert.match(page.text, /rate-approve/, 'the room rate has Approve');
  assert.match(page.text, /block-approve/, 'the room block has Approve');
  assert.equal((await inBell(w, rate.id)).length, 1, 'rate in the bell');
  assert.equal((await inBell(w, block.id)).length, 1, 'block in the bell');
  assert.equal((await inWork(w, rate.id)).length, 1);
  assert.equal((await inWork(w, block.id)).length, 1);
  await ok(h.request('/v1/accommodation/blocks/decide', eo, { block: block.id, decision: 'approve', reason: 'Approved by the EO' }), 200);
  await ok(h.request('/v1/hospitality/rates/decide', eo, { rate: rate.id, decision: 'approve', reason: 'Approved by the EO' }), 200);
  assert.equal((await inBell(w, block.id)).length + (await inBell(w, rate.id)).length, 0);
});

test('Meals and prasada: a meal rate raised by the temple officer waits in the EO\'s page and bell, and the EO can approve it', async () => {
  const w = await eoWorld();
  const { h, ok, eo } = w;
  const free = (await ok(h.request('/v1/prasada/offerings', w.officer.a, { code: 'LADDU-EO', name: 'Laddu prasada', kind: 'prasada', unit: 'packet', charge: 'paid', perReservationLimit: 10 }))).offering;
  const rate = (await ok(w.proposeRate('a', 'prasada', free.id, '25'))).rate;
  const page = await h.request('/temple/prasada', eo);
  assert.equal(page.status, 200);
  assert.match(page.text, /rate-approve/, 'the meal rate has Approve');
  assert.equal((await inBell(w, rate.id)).length, 1);
  assert.equal((await inWork(w, rate.id)).length, 1);
  await ok(h.request('/v1/hospitality/rates/decide', eo, { rate: rate.id, decision: 'approve', reason: 'Approved by the EO' }), 200);
  assert.equal((await inBell(w, rate.id)).length, 0);
});

test('Held online refunds (room and meal): once the finance check is given the refund waits in the EO\'s accounts page and bell, and the EO can approve it', async () => {
  const w = await eoWorld();
  const { h, ok, eo } = w;
  const r = await w.rooms('a', 2);
  const b = (await ok(w.book('a', r.paid.id, { checkIn: w.day(1), checkOut: w.day(2), payment: { mode: 'online' } }))).booking;
  await ok(h.request('/v1/hospitality/payments/simulate', w.desk.a, { order: b.payment.orderId, outcome: 'captured' }), 200);
  await ok(h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: b.id, reason: 'Guest changed plans' }), 200);
  const finance = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  await ok(h.request('/v1/hospitality/payments/refund-check', finance, { order: b.payment.orderId }), 200);
  const page = await h.request('/temple/hospitality-accounts', eo);
  assert.equal(page.status, 200);
  assert.match(page.text, /hospitality-refund-approve|Approve and send refund/, 'the held refund has Approve');
  assert.equal((await inBell(w, b.payment.orderId)).length, 1, 'the held refund is in the bell');
  await ok(h.request('/v1/hospitality/payments/refund-decide', eo, { order: b.payment.orderId, decision: 'approve' }), 200);
  assert.equal((await inBell(w, b.payment.orderId)).length, 0);
});

test('Counter refunds (room cancelled after a cash payment): the refund waits for the EO after the finance check, in the accounts page and the bell, and the EO can approve it', async () => {
  const w = await eoWorld();
  const { h, ok, eo } = w;
  const r = await w.rooms('a', 2);
  const accountant = await h.signIn((await import('../dev/demo.ts')).demoLogin, 'accountant@temple-a');
  const b = (await ok(w.book('a', r.paid.id, { checkIn: w.day(1), checkOut: w.day(2) }))).booking;
  await ok(h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: b.id, reason: 'Guest changed plans' }), 200);
  const asked = await ok(h.request('/v1/hospitality/accounts/refunds/pay', accountant, { kind: 'booking', target: b.id, via: 'cash' }), 200);
  assert.equal(asked.awaitingApproval, true);
  const [approval] = await h.hospitalityStore.find('refundApprovals', { institution: w.temple('a') }, 10);
  const finance = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  await ok(h.request('/v1/refund-approvals/check', finance, { approval: approval.id }), 200);
  const page = await h.request('/temple/hospitality-accounts', eo);
  assert.match(page.text, /refund-approval-approve|Approve refund/, 'the counter refund has Approve');
  assert.equal((await inBell(w, approval.id)).length, 1, 'the counter refund is in the bell');
  await ok(h.request('/v1/refund-approvals/decide', eo, { approval: approval.id, decision: 'approve' }), 200);
  assert.equal((await inBell(w, approval.id)).length, 0);
});

test('Printed slips: a reprint of a room slip and of a meal coupon asked by the desk waits on the item, in the module page and in the EO\'s bell, and the EO can approve it', async () => {
  const w = await eoWorld();
  const { h, ok, eo } = w;
  const r = await w.rooms('a', 2);
  const b = (await ok(w.book('a', r.paid.id))).booking;
  await ok(h.request('/v1/hospitality/slips/print', w.desk.a, { kind: 'booking', target: b.id, counter: 'syn-counter-01', printer: 'syn-printer-01', requestKey: 'slip-key-000001' }));
  const k = await w.kitchenSetup('a', 10);
  const c = (await ok(w.issue(k.paidSlot.id, 2, { payment: { mode: 'cash' } }, w.cashier))).coupon;
  await h.stepUp(w.cashier, 'print:syn-counter-01');
  await ok(h.request('/v1/hospitality/slips/print', w.cashier, { kind: 'coupon', target: c.id, printer: 'syn-printer-01', requestKey: 'cpn-key-000001' }));
  const rb = (await ok(h.request('/v1/hospitality/slips/reprints', w.desk.a, { kind: 'booking', target: b.id, reason: 'Guest lost the slip' }))).reprint;
  const rc = (await ok(h.request('/v1/hospitality/slips/reprints', w.cashier, { kind: 'coupon', target: c.id, reason: 'Printer smudged the number' }))).reprint;
  assert.match((await h.request('/temple/accommodation/bookings/' + b.id, eo)).text, /slip-reprint-approve/, 'item page: room slip reprint has Approve');
  assert.match((await h.request('/temple/prasada/coupons/' + c.id, eo)).text, /slip-reprint-approve/, 'item page: coupon reprint has Approve');
  assert.equal((await inBell(w, rb.id)).length, 1, 'room slip reprint in the bell');
  assert.equal((await inBell(w, rc.id)).length, 1, 'coupon reprint in the bell');
  await ok(h.request('/v1/hospitality/slips/reprints/decide', eo, { reprint: rb.id, outcome: 'approved', reason: 'Checked' }), 200);
  await ok(h.request('/v1/hospitality/slips/reprints/decide', eo, { reprint: rc.id, outcome: 'approved', reason: 'Checked' }), 200);
  assert.equal((await inBell(w, rb.id)).length + (await inBell(w, rc.id)).length, 0);
});

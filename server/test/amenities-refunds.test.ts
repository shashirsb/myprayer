// M14-02 / SH-01 / SH-02 (pre-GCP batch 2): refund of a collected vehicle-service fee after cancellation, end to end. Cancellation reverses the
// income into refunds payable in the same transaction; an accounts holder who did not cancel pays it in cash, by recorded bank transfer or
// through the synthetic refund provider (decline, lost answer and retry included); the provider never pays twice for one booking; journal
// stays balanced and refunds payable reconciles to the open refunds. AM-10 refundPayoutModes / refundSeparatePayer are demo policy only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin, demoSanitationAccountant } from '../dev/demo.ts';
import { verifyChain } from '../src/evidence.ts';
import { trialBalance } from '../src/hospitality-accounts.ts';
import { amenitiesWorld } from './amenities-world.ts';
import { upiPaid } from './upi-helper.ts';
import { payApproved } from './refund-steps.ts';

async function world() {
  const x = await amenitiesWorld();
  const { p, ok, req, h } = x;
  const desk = await x.point({ kind: 'vehicle', station: 'syn-parking-01', capacity: undefined });
  const sv = (await ok(req('/v1/amenities/services', p.officer.a, { point: desk.id, requestKey: x.w.next('avc'), code: 'VP1', name: 'Vahana pooja', description: 'Blessing of a new vehicle',
    vehicleClasses: 'car', durationMinutes: 20, dailyCapacity: 10, amount: '101', reason: 'Requested by devotees' }))).service;
  await ok(req('/v1/amenities/services/decide', p.approver.a, { service: sv.id, decision: 'approve', note: 'Synthetic approval' }), 200);
  let n = 0;
  const book = async (mode = 'upi') => (await ok(req('/v1/amenities/services/bookings', p.parking.a, { service: sv.id, requestKey: x.w.next('avb'), day: x.w.today, vehicleClass: 'car',
    plate: 'KA0' + (++n) + 'AB12' + (10 + n), devoteeName: 'Synthetic Devotee', payment: mode === 'cash' ? { mode: 'cash' } : { mode: 'upi', reference: await upiPaid(h, p.parking.a, '101') } }))).booking;
  const cancel = (id: string, who = p.parking.a) => ok(req('/v1/amenities/services/bookings/cancel', who, { booking: id, reason: 'Devotee could not come' }), 200);
  const accountant = await h.signIn(demoLogin, 'accountant@temple-a');
  // Every refund ends with the EO: a first attempt records the request, the finance approver and the EO approve, then it is paid.
  const pay = (booking: string, via: string, who = accountant, extra: Record<string, unknown> = {}) => payApproved(h, () => req('/v1/amenities/services/bookings/refund', who, { booking, via, ...extra }));
  const journal = () => h.hospitalityStore.find('amenityJournal', { institution: 'syn-temple-a' }, 1000);
  const ledger = () => h.hospitality.amenityOps.refunds.ledger('syn-temple-a');
  const refundOf = async (id: string) => (await h.hospitalityStore.get('amenityServiceBookings', id))!.refund;
  return { ...x, sv, book, cancel, accountant, pay, journal, ledger, refundOf };
}

test('cancellation refund end to end: due on cancel with income reversed, paid once by a different accounts holder, journal balanced and reconciled', async () => {
  const x = await world();
  const { h, p } = x;
  const cashBooking = await x.book('cash'), upiBooking = await x.book('upi'), bankBooking = await x.book('upi');
  const kept = await x.book('upi');
  for (const b of [cashBooking, upiBooking, bankBooking]) await x.cancel(b.id);
  assert.deepEqual(await x.refundOf(cashBooking.id), { status: 'due', amountMinor: 10100, dueAt: (await x.refundOf(cashBooking.id))!.dueAt, attempts: 0 });
  assert.equal((await x.journal()).filter(e => e.kind === 'refund_due').length, 3);
  let l = await x.ledger();
  assert.deepEqual([l.open.length, l.payableMinor, l.reconciled], [3, 30300, true]);
  // Refusals: the counter attendant who cancelled has no accounts power; a mode not
  // allowed by AM-10 (bank is not in the proposed modes); a kept booking has no refund; nothing posts.
  assert.equal((await x.pay(cashBooking.id, 'cash', p.parking.a)).status, 403);
  assert.equal((await x.pay(bankBooking.id, 'bank', x.accountant, { reference: 'SYNBANK-0001' })).json().error, 'refund_mode_not_allowed');
  assert.equal((await x.pay(kept.id, 'cash')).json().error, 'no_refund_due');
  // Cash at the counter: paid once; a second attempt is refused.
  const paidCash = await x.pay(cashBooking.id, 'cash');
  assert.equal(paidCash.status, 200, paidCash.text);
  assert.equal(paidCash.json().booking.refund.status, 'paid');
  assert.equal((await x.pay(cashBooking.id, 'cash')).json().error, 'refund_already_paid');
  // Provider: a decline leaves it failed (retryable); a lost answer after payout leaves it unknown; the retry replays the same payout.
  h.hospitalityRefunds.script('decline');
  const declined = await x.pay(upiBooking.id, 'provider');
  assert.deepEqual([declined.status, declined.json().booking.refund.status, declined.json().booking.refund.lastError], [200, 'failed', 'synthetic_decline']);
  h.hospitalityRefunds.script('timeout_after_payout');
  const lost = await x.pay(upiBooking.id, 'provider');
  assert.deepEqual([lost.json().booking.refund.status, lost.json().booking.refund.lastError], ['unknown', 'provider_response_lost']);
  // Concurrent retries: exactly one claims the call; the provider pays this booking once in total.
  const retries = await Promise.all([x.pay(upiBooking.id, 'provider'), x.pay(upiBooking.id, 'provider'), x.pay(upiBooking.id, 'provider')]);
  assert.equal(retries.filter(r => r.status === 200 && r.json().booking.refund.status === 'paid').length, 1, retries.map(r => r.status + ':' + (r.json().error ?? r.json().booking?.refund?.status)).join(' '));
  assert.ok(retries.every(r => r.status === 200 || ['refund_in_progress', 'refund_already_paid'].includes(r.json().error)));
  const payout = h.hospitalityRefunds.payouts.get('amenity-refund|' + upiBooking.id)!;
  assert.equal(payout.amountMinor, 10100);
  assert.equal([...h.hospitalityRefunds.payouts.keys()].filter(k => k === 'amenity-refund|' + upiBooking.id).length, 1);
  assert.equal((await x.refundOf(upiBooking.id))!.attempts, 3);
  // Journal: fee, refund due and refund paid per booking, each once; trial balance balanced; refunds payable equals the one open refund.
  const entries = await x.journal();
  assert.equal(entries.filter(e => e.kind === 'refund_paid').length, 2);
  assert.equal(new Set(entries.map(e => e.sourceKey)).size, entries.length);
  const tb = trialBalance(entries);
  assert.equal(tb.balanced, true);
  assert.equal(tb.rows.find(r => r.account === '4530-DEMO')!.balanceMinor, -10100, 'only the kept booking remains as income');
  l = await x.ledger();
  assert.deepEqual([l.open.map(o => o.number), l.payableMinor, l.reconciled, l.paid], [[bankBooking.number], 10100, true, 2]);
  // The accounts page lists the open refund with a pay form; temple B sees none of it.
  const page = await h.request('/temple/hospitality-accounts', x.accountant);
  assert.match(page.text, new RegExp(`data-amenity-refund="${bankBooking.number.replace(/[/]/g, '\\/')}:due"`));
  assert.equal((await h.hospitality.amenityOps.refunds.ledger('syn-temple-b')).open.length, 0);
  const accountantB = await h.signIn(demoLogin, 'accountant@temple-b');
  assert.equal((await x.pay(bankBooking.id, 'cash', accountantB)).status, 404);
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'amenity.service.refund' && e.outcome === 'denied' && e.reason === 'refund_mode_not_allowed'));
  assert.equal(verifyChain(events).ok, true);
});

test('AM-10 refundSeparatePayer: the person who cancelled cannot pay the refund; a recorded decision allowing bank transfers enables that mode', async () => {
  const x = await world();
  const b = await x.book('upi');
  // The super test user (demo-operator) holds both a supervisor role (which may cancel) and the accounts role: it cancels as supervisor,
  // then cannot pay its own cancellation as accountant.
  const selfSupervisor = await x.h.signIn(demoLogin, 'module-supervisor@temple-a');
  await x.cancel(b.id, selfSupervisor);
  const own = await x.pay(b.id, 'cash', x.accountant);
  assert.deepEqual([own.status, own.json().error], [403, 'self_review_refused']);
  // A different accounts holder (another synthetic accountant of temple A) pays it.
  const other = await x.h.signIn(demoSanitationAccountant, 'accountant@temple-a');
  const paid = await x.pay(b.id, 'cash', other);
  assert.deepEqual([paid.status, paid.json().booking?.refund?.paidBy], [200, demoSanitationAccountant], paid.text);
  await x.rule('AM-10', { serviceApproval: true, maxServicesPerDay: 200, refundPayoutModes: ['cash', 'provider', 'bank'], refundSeparatePayer: true });
  const b2 = await x.book('upi');
  await x.cancel(b2.id);
  assert.equal((await x.pay(b2.id, 'bank', x.accountant)).json().error, 'reference_required');
  const bank = await x.pay(b2.id, 'bank', x.accountant, { reference: 'SYNBANK-0002' });
  assert.equal(bank.status, 200, bank.text);
  assert.deepEqual([bank.json().booking.refund.via, bank.json().booking.refund.reference], ['bank', 'SYNBANK-0002']);
});

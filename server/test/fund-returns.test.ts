// Returned cheques, reversed payments and chargebacks after a receipt was issued or banked: one mechanism, requested with a bank reference and evidence, decided by
// someone else, posted as a linked adjustment that leaves the receipt and its bank deposit on record. Synthetic data, in-memory stores, local only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trialBalance } from '../src/fund-ledger.ts';
import { fundWorld } from './fund-world.ts';
import { upiPaid } from './upi-helper.ts';

type W = Awaited<ReturnType<typeof fundWorld>>;
const journal = (w: W) => [...w.h.fundStore.data.journal.values()].filter(e => e.institution === 'syn-temple-a');
const bal = (w: W, account: string) => trialBalance(journal(w)).rows.filter(r => r.account === account).reduce((s, r) => s + r.balanceMinor, 0);
const ask = (w: W, who: string, body: Record<string, unknown>) => w.h.request('/v1/funds/returns', who, { effectiveOn: w.today, reference: 'BANK-RET-1', evidenceRef: 'SCAN-0001', reason: 'The bank returned the cheque unpaid', ...body });
const decide = (w: W, who: string, id: string, decision = 'approve') => w.h.request('/v1/funds/corrections/decide', who, { correction: id, decision, reason: 'Checked the bank advice' });

test('returned cheque after banking: separate approval, linked adjustment, receipt and deposit unchanged, books balanced, public status changes', async () => {
  const w = await fundWorld();
  const r = (await w.donate('a', { amount: '1000', mode: 'cheque', reference: 'CHQ-100100' })).json().receipt;
  const cash = (await w.donate('a', { amount: '100' })).json().receipt;
  const rem = (await w.remit('a', [r.id], '1000', { reference: 'DEP-RET-1' })).json().remittance;
  const before = JSON.stringify([...w.h.fundStore.data.remittances.values()].find(x => x.id === rem.id)?.receiptIds);
  // Rules: cash cannot be returned, wrong type for the payment, missing reference or evidence, too much, wrong people.
  assert.equal((await ask(w, w.counter.a, { receipt: cash.id, type: 'payment_reversal' })).json().error, 'return_not_for_cash');
  assert.equal((await ask(w, w.counter.a, { receipt: r.id, type: 'chargeback' })).json().error, 'return_type_not_for_payment');
  assert.equal((await ask(w, w.counter.a, { receipt: r.id, type: 'returned_cheque', reference: 'x' })).json().error, 'bank_reference_required');
  assert.equal((await ask(w, w.counter.a, { receipt: r.id, type: 'returned_cheque', evidenceRef: '' })).json().error, 'evidence_required');
  assert.equal((await ask(w, w.counter.a, { receipt: r.id, type: 'returned_cheque', amount: '1000.01' })).json().error, 'exceeds_reversible_amount');
  assert.equal((await ask(w, w.counter.a, { receipt: r.id, type: 'returned_cheque', effectiveOn: '2999-01-01' })).json().error, 'invalid_effective_date');
  assert.equal((await ask(w, w.gate, { receipt: r.id, type: 'returned_cheque' })).status, 403);
  assert.equal((await ask(w, w.counter.b, { receipt: r.id, type: 'returned_cheque' })).status, 403, 'another temple');
  // Partial return of 400 then a duplicate bank reference, then the remaining 600.
  const first = await ask(w, w.counter.a, { receipt: r.id, type: 'returned_cheque', amount: '400' });
  assert.equal(first.status, 201, first.text);
  const c1 = first.json().correction;
  assert.equal((await ask(w, w.counter.a, { receipt: r.id, type: 'returned_cheque', amount: '100', reference: 'BANK-RET-2' })).json().error, 'correction_already_pending');
  assert.equal((await decide(w, w.counter.a, c1.id)).status, 403, 'the requester cannot decide');
  assert.equal((await decide(w, w.reviewer.b, c1.id)).status, 403, 'another temple cannot decide');
  const adjustedBefore = (await w.h.request('/v1/funds/receipts/' + r.id, w.accountant.a)).status;
  const approved = await decide(w, w.reviewer.a, c1.id);
  assert.equal(approved.status, 200, approved.text);
  const after = [...w.h.fundStore.data.donations.values()].find(x => x.id === r.id)!;
  assert.deepEqual([after.status, after.amountMinor, after.returnedMinor, after.number], ['issued', 100000, 40000, r.number], 'receipt kept, 400 came back');
  assert.equal(JSON.stringify([...w.h.fundStore.data.remittances.values()].find(x => x.id === rem.id)?.receiptIds), before, 'the deposit keeps its receipts');
  assert.equal([...w.h.fundStore.data.remittances.values()].find(x => x.id === rem.id)?.adjustments?.length, 1, 'the deposit shows a linked adjustment');
  assert.equal((await ask(w, w.counter.a, { receipt: r.id, type: 'returned_cheque', amount: '100' })).json().error, 'duplicate_return_reference', 'same bank reference twice');
  assert.equal((await w.h.request('/v1/funds/corrections', w.counter.a, { receipt: r.id, action: 'void', reason: 'Trying to cancel a part-returned receipt' })).json().error, 'receipt_has_returns');
  // A rejected request leaves the receipt as it was and its reference may be used again.
  const rejected = (await ask(w, w.counter.a, { receipt: r.id, type: 'returned_cheque', amount: '100', reference: 'BANK-RET-3' })).json().correction;
  await decide(w, w.reviewer.a, rejected.id, 'reject');
  assert.equal([...w.h.fundStore.data.donations.values()].find(x => x.id === r.id)?.returnedMinor, 40000);
  const second = (await ask(w, w.counter.a, { receipt: r.id, type: 'returned_cheque', amount: '600', reference: 'BANK-RET-3' })).json().correction;
  assert.equal((await decide(w, w.reviewer.a, second.id)).status, 200);
  // Approving twice posts nothing more.
  assert.equal((await decide(w, w.reviewer.a, second.id)).status, 409);
  const full = [...w.h.fundStore.data.donations.values()].find(x => x.id === r.id)!;
  assert.equal(full.returnedMinor, 100000);
  assert.equal(full.returns?.length, 2);
  // Books: original issue, banking and two returns, still balanced; the bank gave the money back, income fell, nothing was deleted.
  const tb = trialBalance(journal(w));
  assert.equal(tb.balanced, true);
  assert.equal(journal(w).filter(e => e.kind === 'donation.return').length, 2);
  assert.equal(bal(w, '1200'), 0, 'bank holds nothing of the returned cheque');
  assert.equal(bal(w, '4100'), -10000, 'only the cash gift of 100 remains as income');
  // Public check: reversed, no amount or donor.
  const page = await w.h.request('/verify/receipt/' + full.verifyRef, undefined);
  assert.match(page.text, /payment reversed/i);
  assert.doesNotMatch(page.text, /1,000|CHQ-100100|BANK-RET/);
  void adjustedBefore;
});

test('UPI reversal and card chargeback use the same mechanism with their own labels; a replacement receipt links to the return', async () => {
  const w = await fundWorld();
  const upi = (await w.donate('a', { amount: '500', mode: 'upi', reference: await upiPaid(w.h, w.counter.a, '500') })).json().receipt;
  const card = (await w.donate('a', { amount: '300', mode: 'card', reference: 'CARD-9001' })).json().receipt;
  const u = (await ask(w, w.counter.a, { receipt: upi.id, type: 'payment_reversal', reference: 'UPI-REV-1' })).json().correction;
  const k = (await ask(w, w.counter.a, { receipt: card.id, type: 'chargeback', reference: 'CB-77', amount: '100' })).json().correction;
  assert.deepEqual([u.payment.type, k.payment.type], ['payment_reversal', 'chargeback']);
  assert.equal((await decide(w, w.reviewer.a, u.id)).status, 200);
  assert.equal((await decide(w, w.reviewer.a, k.id)).status, 200);
  const rows = [...w.h.fundStore.data.donations.values()];
  assert.equal(rows.find(x => x.id === upi.id)?.returnedMinor, 50000);
  assert.equal(rows.find(x => x.id === card.id)?.returnedMinor, 10000, 'partial: the receipt stays valid for the rest');
  const partial = await w.h.request('/verify/receipt/' + card.verifyRef, undefined);
  assert.match(partial.text, /adjusted/i);
  // The donor paid again: a new receipt of its own, linked to the approved return.
  const again = (await w.donate('a', { amount: '500', mode: 'upi', reference: await upiPaid(w.h, w.counter.a, '500'), requestKey: 'again-0001' })).json().receipt;
  const link = await w.h.request('/v1/funds/returns/link', w.counter.a, { correction: u.id, number: again.number });
  assert.equal(link.status, 200, link.text);
  assert.equal([...w.h.fundStore.data.donations.values()].find(x => x.id === again.id)?.afterReturn?.originalNumber, upi.number);
  assert.equal((await w.h.request('/v1/funds/returns/link', w.counter.a, { correction: u.id, number: again.number })).json().error, 'replacement_already_linked');
  // The receipt page for staff shows what came back and what is realised.
  const html = (await w.h.request('/temple/donations/receipts/' + upi.id, w.reviewer.a)).text;
  assert.match(html, /data-realised-minor="0"/);
  assert.equal(trialBalance(journal(w)).balanced, true);
});

// Fund collection, extended backlog: the double-entry journal and its invariants; donation void and void-and-reissue and hundi count
// adjustments, each independently approved and never editing the original; hundi box changes; donation and hundi photos in private object
// storage; the numbered hundi count acknowledgement; the sample tax certificate (no eligibility claim); the valuables register with custody
// history, transfer, valuation, verification and disposal; variance alerts with escalation; role-aware inactive guidance and the opt-in
// seeded demo; the backfill migration with an interrupted run and a clean retry; the witness face step-up after a full sign-in with a
// synthetic camera. Synthetic data, in-memory stores, local only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { demoFinanceApprover, demoLogin, demoSecondCustodian } from '../dev/demo.ts';
import { fundPolicyFixtures } from '../dev/fund-policy-fixtures.ts';
import { migrateFunds } from '../src/fund-books.ts';
import { balanced, trialBalance } from '../src/fund-ledger.ts';
import { defaultFundPolicy, financialYear, pendingConfirmation, pendingExternal } from '../src/fund-policy.ts';
import { encodeJpeg } from '../src/receipt-image-process.ts';
import { fundWorld } from './fund-world.ts';
import { upiPaid } from './upi-helper.ts';

const photo = readFileSync(new URL('./fixtures/receipt-photo-exif.jpg', import.meta.url));
// A second, different synthetic photo (a gradient, encoded here; the progressive fixture is refused by design).
const photo2 = encodeJpeg({ width: 400, height: 300, rgb: Uint8Array.from({ length: 400 * 300 * 3 }, (_, i) => (Math.floor(i / 3) % 400) * 255 / 400 | 0) }, 85);
type W = Awaited<ReturnType<typeof fundWorld>>;
const journal = (w: W, institution = 'syn-temple-a') => [...w.h.fundStore.data.journal.values()].filter(e => e.institution === institution);
const balanceOf = (w: W, account: string, fund?: string) => trialBalance(journal(w)).rows.filter(r => r.account === account && (fund === undefined || r.fund === fund)).reduce((s, r) => s + r.balanceMinor, 0);
const correction = (w: W, who: string, body: Record<string, unknown>) => w.h.request('/v1/funds/corrections', who, body);
const decideCorrection = (w: W, who: string, id: string, decision = 'approve') => w.h.request('/v1/funds/corrections/decide', who, { correction: id, decision, reason: 'Synthetic independent decision' });

test('journal: every posting balances, duplicates post once, the policy codes are used, and an unbalanced draft is refused', async () => {
  assert.throws(() => balanced({ institution: 't', sourceKey: 'x', kind: 'k', postedAt: '', postedBy: '', businessDay: '2026-12-06', refs: {}, memo: 'x', policy: defaultFundPolicy,
    lines: [{ account: '1100', debitMinor: 100, creditMinor: 0 }, { account: '4100', debitMinor: 0, creditMinor: 99 }] } as never), /ledger_unbalanced/);
  assert.equal(financialYear('2027-03-31', 4), '2026-27');
  assert.equal(financialYear('2027-04-01', 4), '2027-28');
  const w = await fundWorld();
  const cash = (await w.donate('a', { amount: '501' })).json().receipt;
  const upi = (await w.donate('a', { amount: '1116', fund: 'annadana', mode: 'upi', reference: await upiPaid(w.h, w.counter.a, '1116') })).json().receipt;
  const entries = journal(w);
  assert.equal(entries.length, 2);
  assert.ok(entries.every(e => e.lines.reduce((s, l) => s + l.debitMinor - l.creditMinor, 0) === 0));
  assert.deepEqual([balanceOf(w, '1100'), balanceOf(w, '1120'), balanceOf(w, '4100', 'general'), balanceOf(w, '4110', 'annadana')], [50100, 111600, -50100, -111600]);
  // Remittance: cash on hand moves to the bank, a short deposit sits in variance suspense until reviewed.
  const rem = (await w.remit('a', [cash.id], '500', { reference: 'DEP-LEDGER-1' })).json().remittance;
  assert.deepEqual([balanceOf(w, '1100'), balanceOf(w, '1200'), balanceOf(w, '2900')], [0, 50000, 100]);
  await w.h.request('/v1/funds/remittances/review', w.reviewer.a, { remittance: rem.id, decision: 'accept', reason: 'Synthetic variance acceptance' });
  assert.deepEqual([balanceOf(w, '2900'), balanceOf(w, '4900')], [0, 100]);
  // The settlement of the UPI receipt; then a hundi count, deposit and its own income account.
  await w.remit('a', [upi.id], '1116', { kind: 'settlement', reference: 'SETTLE-LEDGER-1' });
  const { opening } = await w.counted();
  await w.witness(opening.id, w.reviewer.a, '5730');
  await w.finalize(opening.id);
  assert.deepEqual([balanceOf(w, '1150'), balanceOf(w, '4200')], [573000, -573000]);
  await w.h.request('/v1/hundi/openings/remit', w.accountant.a, { opening: opening.id, reference: 'HUNDI-LEDGER-1', depositedOn: w.today, amount: '5730' });
  assert.equal(balanceOf(w, '1150'), 0);
  const tb = trialBalance(journal(w));
  assert.equal(tb.balanced, true);
  assert.equal(new Set(journal(w).map(e => e.sourceKey)).size, journal(w).length, 'one entry per source');
  // Journal page and API for finance staff; refused to the gate role and to the other temple's view of this one.
  const page = await w.h.request('/temple/donations/ledger', w.accountant.a);
  assert.equal(page.status, 200, page.text);
  assert.match(page.text, /data-ledger-check="balanced"/);
  assert.match(page.text, /data-trial-balance/);
  assert.equal((await w.h.request('/temple/donations/ledger', w.gate)).status, 404);
  assert.doesNotMatch((await w.h.request('/temple/donations/ledger', w.accountant.b)).text, /DEP-LEDGER-1|HUNDI-LEDGER-1/);
  assert.ok((await w.funds()).some(e => e.action === 'funds.ledger.read' && e.outcome === 'allowed'));
});

test('donation void: requested with a reason, decided by an independent approver; the original stays as voided, out of totals, and is reversed', async () => {
  const w = await fundWorld();
  const r = (await w.donate('a', { amount: '751' })).json().receipt;
  assert.equal((await correction(w, w.counter.a, { receipt: r.id, action: 'void', reason: 'short' })).json().error, 'correction_reason_required');
  assert.equal((await correction(w, w.gate, { receipt: r.id, action: 'void', reason: 'Wrong receipt issued' })).status, 403);
  assert.equal((await correction(w, w.counter.b, { receipt: r.id, action: 'void', reason: 'Wrong receipt issued' })).status, 403, 'another temple');
  const req = await correction(w, w.counter.a, { receipt: r.id, action: 'void', reason: 'Wrong receipt issued at the counter' });
  assert.equal(req.status, 201, req.text);
  const c = req.json().correction;
  assert.deepEqual([c.kind, c.status, c.targetNumber], ['donation_void', 'pending', r.number]);
  assert.equal((await correction(w, w.counter.a, { receipt: r.id, action: 'void', reason: 'Wrong receipt issued again' })).json().error, 'correction_already_pending');
  // The cashier/requester (the super user also holds the approver role) cannot decide; no approval power is refused; another temple's approver too.
  assert.equal((await decideCorrection(w, w.selfApprover, c.id)).json().error, 'self_review_refused');
  assert.equal((await decideCorrection(w, w.accountant.a, c.id)).status, 403);
  assert.equal((await decideCorrection(w, w.reviewer.b, c.id)).status, 403);
  const done = await decideCorrection(w, w.reviewer.a, c.id);
  assert.equal(done.status, 200, done.text);
  assert.equal(done.json().correction.status, 'approved');
  const original = w.h.fundStore.data.donations.get(r.id)!;
  assert.deepEqual([original.status, original.amountMinor, original.number, original.voided?.correctionId], ['voided', 75100, r.number, c.id], 'original kept, marked voided');
  assert.equal((await decideCorrection(w, w.reviewer.a, c.id)).json().error, 'correction_already_decided');
  assert.equal((await correction(w, w.counter.a, { receipt: r.id, action: 'void', reason: 'Void it a second time' })).json().error, 'receipt_voided');
  // Totals exclude it; the journal reverses it; the print shows VOIDED.
  const report = await w.h.funds.donations.reconciliation(w.accountant.a.split('=')[1], {});
  assert.equal(report.total, 0);
  assert.deepEqual([balanceOf(w, '1100'), balanceOf(w, '4100'), trialBalance(journal(w)).balanced], [0, 0, true]);
  assert.match((await w.h.request('/temple/donations/receipts/' + r.id + '/print', w.counter.a)).text, /VOIDED/);
  assert.equal((await w.remit('a', [r.id], '751')).json().error, 'receipt_voided');
  // Corrections list for finance staff and the approver; evidence names the fields, never donor details.
  const list = await w.h.request('/temple/donations/corrections', w.reviewer.a);
  assert.equal(list.status, 200, list.text);
  assert.match(list.text, new RegExp(r.number.replaceAll('/', '\\/')));
  const ev = (await w.funds()).filter(e => e.action.startsWith('funds.correction.'));
  assert.ok(ev.some(e => e.action === 'funds.correction.request' && e.outcome === 'allowed'));
  assert.deepEqual(ev.filter(e => e.action === 'funds.correction.decide' && e.outcome === 'denied').map(e => e.reason).sort(), ['correction_already_decided', 'permission_denied', 'self_review_refused', 'temple_scope_mismatch'].sort());
  assert.equal(JSON.stringify(await w.h.events()).includes('Lakshmi'), false);
});

test('donation reissue: a new numbered receipt replaces the original with lineage; a remitted receipt keeps amount and mode and its remittance, without double counting', async () => {
  const w = await fundWorld();
  const r = (await w.donate('a', { amount: '1001', donor: { name: 'Typo Nmae Donor' } })).json().receipt;
  assert.equal((await correction(w, w.counter.a, { receipt: r.id, action: 'reissue', reason: 'Donor name misspelt', fund: 'general', amount: '1001', mode: 'cash', donorKind: 'named', donor: { name: 'Typo Nmae Donor' } })).json().error, 'no_change');
  const req = await correction(w, w.counter.a, { receipt: r.id, action: 'reissue', reason: 'Donor name misspelt and fund wrong', fund: 'annadana', amount: '1001', mode: 'cash', donorKind: 'named', donor: { name: 'Typo Name Donor', phone: '9876500001' } });
  assert.equal(req.status, 201, req.text);
  assert.deepEqual(req.json().correction.changedFields.sort(), ['donorDetails', 'fund']);
  assert.equal(JSON.stringify(req.json()).includes('Typo Name Donor'), false, 'the proposal never carries donor details');
  const decided = (await decideCorrection(w, w.reviewer.a, req.json().correction.id)).json().correction;
  const fresh = w.h.fundStore.data.donations.get(decided.result.id)!;
  const old = w.h.fundStore.data.donations.get(r.id)!;
  assert.deepEqual([old.status, old.replacedBy?.id, fresh.replaces?.id, fresh.fund.id, fresh.amountMinor, fresh.seq], ['voided', fresh.id, r.id, 'annadana', 100100, 2]);
  assert.equal(w.h.fundStore.data.donors.get(fresh.donorId!)!.name, 'Typo Name Donor');
  assert.deepEqual([balanceOf(w, '4100', 'general'), balanceOf(w, '4110', 'annadana'), balanceOf(w, '1100')], [0, -100100, 100100]);
  // A remitted (reconciled) receipt: amount changes are refused; a fund change keeps the remittance link and adds a substitution.
  const rem = (await w.remit('a', [fresh.id], '1001', { reference: 'DEP-REISSUE-1' })).json().remittance;
  assert.equal((await correction(w, w.counter.a, { receipt: fresh.id, action: 'void', reason: 'Void a remitted receipt' })).json().error, 'receipt_already_remitted');
  assert.equal((await correction(w, w.counter.a, { receipt: fresh.id, action: 'reissue', reason: 'Amount was different', fund: 'annadana', amount: '1002', mode: 'cash', donorKind: 'named', donor: { name: 'Typo Name Donor' } })).json().error, 'remitted_receipt_amount_locked');
  const req2 = await correction(w, w.accountant.a, { receipt: fresh.id, action: 'reissue', reason: 'Fund should be Goshala', fund: 'goshala', amount: '1001', mode: 'cash', donorKind: 'named', donor: { name: 'Typo Name Donor', phone: '9876500001' } });
  assert.equal(req2.status, 201, req2.text);
  const third = (await decideCorrection(w, w.reviewer.a, req2.json().correction.id)).json().correction.result;
  const reissued = w.h.fundStore.data.donations.get(third.id)!;
  assert.deepEqual([reissued.remittanceId, !!reissued.reconciledAt], [rem.id, true]);
  const remittance = w.h.fundStore.data.remittances.get(rem.id)!;
  assert.deepEqual([remittance.receiptIds, remittance.substitutions?.map(s => [s.from, s.to])], [[fresh.id], [[fresh.id, reissued.id]]]);
  const report = await w.h.funds.donations.reconciliation(w.accountant.a.split('=')[1], {});
  assert.deepEqual([report.total, report.reconciled, report.balanced], [100100, 100100, true], 'counted once');
  assert.deepEqual([balanceOf(w, '1200'), balanceOf(w, '4130', 'goshala'), balanceOf(w, '4110'), trialBalance(journal(w)).balanced], [100100, -100100, 0, true]);
  // Lineage is visible on the new receipt; a receipt in variance review cannot be corrected.
  assert.match((await w.h.request('/temple/donations/receipts/' + reissued.id, w.counter.a)).text, new RegExp(fresh.number.replaceAll('/', '\\/')));
  const another = (await w.donate('a', { amount: '300' })).json().receipt;
  await w.remit('a', [another.id], '299', { reference: 'DEP-REVIEW-1' });
  assert.equal((await correction(w, w.counter.a, { receipt: another.id, action: 'void', reason: 'Receipt in variance review' })).json().error, 'receipt_in_review');
  // A rejected reissue removes the proposed donor details and changes nothing.
  const req3 = await correction(w, w.counter.a, { receipt: another.id, action: 'reissue', reason: 'Proposed name change', fund: 'general', amount: '300', mode: 'cash', donorKind: 'named', donor: { name: 'Proposed Other Name' } }).catch(() => null);
  assert.equal(req3?.json().error, 'receipt_in_review');
  const d = (await w.donate('a', { amount: '20' })).json().receipt;
  const req4 = (await correction(w, w.counter.a, { receipt: d.id, action: 'reissue', reason: 'Proposed name change', fund: 'general', amount: '20', mode: 'cash', donorKind: 'named', donor: { name: 'Proposed Other Name' } })).json().correction;
  assert.equal((await decideCorrection(w, w.reviewer.a, req4.id, 'reject')).json().correction.status, 'rejected');
  assert.equal([...w.h.fundStore.data.donors.values()].some(x => x.name === 'Proposed Other Name'), false);
  assert.equal(w.h.fundStore.data.donations.get(d.id)!.status, 'issued');
});

test('concurrent decisions on one correction apply it once', async () => {
  const w = await fundWorld();
  const r = (await w.donate('a', { amount: '42' })).json().receipt;
  const c = (await correction(w, w.counter.a, { receipt: r.id, action: 'reissue', reason: 'Fund should be annadana', fund: 'annadana', amount: '42', mode: 'cash', donorKind: 'anonymous' })).json().correction;
  const results = await Promise.all([decideCorrection(w, w.reviewer.a, c.id), decideCorrection(w, w.reviewer.a, c.id), decideCorrection(w, w.reviewer.a, c.id)]);
  assert.deepEqual(results.map(x => x.status).sort(), [200, 409, 409]);
  assert.equal([...w.h.fundStore.data.donations.values()].length, 2, 'one reissue');
  assert.equal(trialBalance(journal(w)).balanced, true);
});

test('hundi adjustment: a recount after finalization is approved independently, kept beside the original count, and supersedes an open variance', async () => {
  const w = await fundWorld();
  const { opening } = await w.counted();
  const adjust = (who: string, body: Record<string, unknown>) => w.h.request('/v1/hundi/adjustments', who, { opening: opening.id, ...body });
  assert.equal((await adjust(w.hundi.a, { lines: { n100: '1' }, reason: 'Recount before finalize' })).json().error, 'adjustment_not_allowed');
  await w.witness(opening.id, w.reviewer.a, '5730');
  await w.finalize(opening.id);
  assert.equal((await adjust(w.hundi.a, { lines: { n500: '10', n100: '7', c10: '3' }, reason: 'Same count submitted again' })).json().error, 'no_change');
  assert.equal((await adjust(w.hundi.a, { lines: { n500: '-1' }, reason: 'Invalid recount lines' })).json().error, 'invalid_denomination_count');
  assert.equal((await adjust(w.gate, { lines: { n500: '10' }, reason: 'Gate cannot adjust' })).status, 403);
  // Deposit short by ₹100: variance review opens; then a recount finds a ₹100 note was double counted.
  const remit = await w.h.request('/v1/hundi/openings/remit', w.accountant.a, { opening: opening.id, reference: 'HUNDI-ADJ-1', depositedOn: w.today, amount: '5630' });
  assert.equal(remit.json().opening.remittance.status, 'variance_review');
  const req = await adjust(w.hundi.a, { lines: { n500: '10', n100: '6', c10: '3' }, reason: 'Recount found one note counted twice', evidenceRefs: 'IMG-SYN-RECOUNT-1' });
  assert.equal(req.status, 201, req.text);
  assert.deepEqual([req.json().correction.hundi.totalMinor, req.json().correction.hundi.deltaMinor], [563000, -10000]);
  assert.equal((await decideCorrection(w, w.selfApprover, req.json().correction.id)).json().error, 'self_review_refused', 'the counter/preparer cannot approve');
  const ok = await decideCorrection(w, w.reviewer.a, req.json().correction.id);
  assert.equal(ok.status, 200, ok.text);
  const o = w.h.fundStore.data.openings.get(opening.id)!;
  assert.deepEqual([o.count!.totalMinor, o.adjustments?.length, o.adjustments?.[0].totalMinor, o.status, o.remittance?.status, o.remittance?.varianceMinor],
    [573000, 1, 563000, 'remitted', 'matched', 0], 'original count kept; adjustment recorded; variance cleared');
  assert.equal(o.exceptions.find(x => x.kind === 'remittance_variance')!.status, 'superseded');
  assert.deepEqual([balanceOf(w, '1150'), balanceOf(w, '4200'), balanceOf(w, '2900'), trialBalance(journal(w)).balanced], [0, -563000, 0, true]);
  assert.equal((await adjust(w.hundi.a, { lines: { n500: '10' }, reason: 'Another recount after deposit' })).json().error, 'remitted_opening_locked');
  const drawer = await w.h.request('/temple/hundi/openings/' + opening.id, w.hundi.a);
  assert.match(drawer.text, /5,730\.00/);
  assert.match(drawer.text, /5,630\.00/);
  const summary = await w.h.funds.hundi.summary('syn-temple-a', w.today, w.today);
  assert.deepEqual([summary.countedMinor, summary.remittedMinor, summary.varianceMinor], [563000, 563000, 0]);
});

test('hundi box changes: location, fund and retirement need a reason, are refused while a count is open, and keep the history', async () => {
  const w = await fundWorld();
  const b = await w.box('a', 'HB-EDIT', 'SEAL-E-1');
  const update = (body: Record<string, unknown>, who = w.hundi.a) => w.h.request('/v1/hundi/boxes/update', who, { box: b.id, ...body });
  assert.equal((await update({ location: 'North corridor', reason: 'short' })).json().error, 'correction_reason_required');
  assert.equal((await update({ reason: 'Nothing actually changes here' })).json().error, 'no_change');
  assert.equal((await update({ location: 'North corridor', reason: 'Box moved for renovation' }, w.hundi.b)).status, 403);
  const moved = await update({ location: 'North corridor', fund: 'annadana', reason: 'Box moved for renovation works' });
  assert.equal(moved.status, 200, moved.text);
  assert.deepEqual([moved.json().box.location, moved.json().box.fund.id, moved.json().box.history.length], ['North corridor', 'annadana', 1]);
  const o = (await w.open(b.id, { sealFound: 'SEAL-E-1' })).json().opening;
  assert.equal((await update({ status: 'retired', reason: 'Retire while a count is open' })).json().error, 'box_already_open');
  assert.equal(o.fund.id, 'annadana');
  await w.count(o.id); await w.witness(o.id, w.reviewer.a, '5730'); await w.finalize(o.id);
  assert.equal((await update({ status: 'retired', reason: 'Box replaced by a new one' })).json().box.status, 'retired');
  assert.equal((await w.open(b.id, { sealFound: w.h.fundStore.data.boxes.get(b.id)!.seal.number })).json().error, 'box_not_active');
  const page = await w.h.request('/temple/hundi/boxes/' + b.id + '/edit', w.hundi.a);
  assert.equal(page.status, 200, page.text);
  assert.match(page.text, /Box moved for renovation works/);
});

test('photos: donation and hundi photos are re-encoded without metadata into private storage under opaque keys; reads are audited; replacements clean up; locks apply', async () => {
  const w = await fundWorld();
  const r = (await w.donate('a')).json().receipt;
  const up = (body: Buffer, who = w.counter.a, id = r.id, type = 'image/jpeg') => w.h.raw('/v1/funds/donations/image?receipt=' + id, who, body, type);
  assert.equal((await up(photo, w.accountant.a)).status, 403);
  assert.equal((await up(photo, w.counter.b)).status, 403);
  assert.equal((await up(Buffer.from('not an image'), w.counter.a, r.id, 'image/png')).status, 415);
  const first = await up(photo);
  assert.equal(first.status, 201, first.text);
  const stored = w.h.fundStore.data.donations.get(r.id)!.image!;
  assert.match(stored.key, /^receipt-images\/v1\/[0-9a-f-]{36}\.jpg$/);
  assert.equal(stored.key.includes(r.id) || stored.key.includes('temple'), false, 'opaque key');
  const object = w.h.imageObjects.objects.get(stored.key)!;
  assert.equal(object.body.includes(Buffer.from('Exif')), false, 'camera metadata removed');
  assert.ok(object.body.length < photo.length * 2);
  assert.equal((await up(photo)).json().replayed, true, 'same photo again is a replay');
  const read = await w.h.raw('/temple/donations/receipts/' + r.id + '/image', w.accountant.a);
  assert.deepEqual([read.status, read.headers['content-type'], read.headers['cache-control']], [200, 'image/jpeg', 'no-store, private']);
  assert.equal((await w.h.raw('/temple/donations/receipts/' + r.id + '/image', w.counter.b)).status, 403);
  assert.equal((await w.h.raw('/temple/donations/receipts/' + r.id + '/image', w.gate)).status, 403);
  // Replace: the old object is retired and deleted; version 2.
  const second = await up(photo2);
  assert.equal(second.json().image.version, 2);
  assert.equal(w.h.imageObjects.objects.has(stored.key), false, 'replaced object deleted');
  assert.equal(w.h.fundStore.data.imageObjects.get(stored.key)!.state, 'deleted');
  // A failed storage write leaves no reference and nothing behind.
  w.h.imageObjects.failNext = op => op === 'put';
  assert.equal((await up(photo)).status, 503);
  w.h.imageObjects.failNext = undefined;
  assert.equal(w.h.fundStore.data.donations.get(r.id)!.image!.version, 2);
  // Remitted receipts are locked; the print shows the photo; a receipt without a photo still prints (existing receipts).
  await w.remit('a', [r.id], '501', { reference: 'DEP-PHOTO-1' });
  assert.equal((await up(photo)).json().error, 'fund_image_locked');
  assert.match((await w.h.request('/temple/donations/receipts/' + r.id + '/print', w.counter.a)).text, /\/image/);
  const plain = (await w.donate('a')).json().receipt;
  assert.equal((await w.h.request('/temple/donations/receipts/' + plain.id + '/print', w.counter.a)).status, 200);
  assert.equal((await w.h.raw('/temple/donations/receipts/' + plain.id + '/image', w.counter.a)).status, 404);
  // Hundi count photo: during counting only.
  const { opening } = await w.counted();
  const hu = await w.h.raw('/v1/hundi/openings/image?opening=' + opening.id, w.hundi.a, photo);
  assert.equal(hu.status, 201, hu.text);
  assert.equal((await w.h.raw('/temple/hundi/openings/' + opening.id + '/image', w.custodian)).status, 200, 'custodian may view');
  await w.witness(opening.id, w.reviewer.a, '5730'); await w.finalize(opening.id);
  assert.equal((await w.h.raw('/v1/hundi/openings/image?opening=' + opening.id, w.hundi.a, photo2)).json().error, 'fund_image_locked');
  // Stale pending uploads are swept; evidence holds facts only.
  w.h.fundStore.data.imageObjects.set('receipt-images/v1/00000000-0000-4000-8000-000000000001.jpg', { key: 'receipt-images/v1/00000000-0000-4000-8000-000000000001.jpg', institution: 'syn-temple-a', owner: 'donation:x', state: 'pending', createdAt: '2020-01-01T00:00:00.000Z', updatedAt: '2020-01-01T00:00:00.000Z' });
  assert.equal((await w.h.funds.images.sweep()).deleted, 1);
  const ev = (await w.funds()).filter(e => /image/.test(e.action));
  assert.ok(ev.some(e => e.action === 'funds.donation.image.attach' && e.detail?.metadataRemoved === true));
  assert.ok(ev.some(e => e.action === 'funds.donation.image.read' && e.outcome === 'allowed'));
  assert.ok(ev.some(e => e.action === 'hundi.count.image.attach'));
  assert.equal(JSON.stringify(ev).includes('receipt-images/'), false, 'no storage keys in evidence');
});

test('hundi acknowledgement: a stable number at finalization; print and download are scoped and audited', async () => {
  const w = await fundWorld();
  const { opening } = await w.counted();
  const ack = (who: string, download = false) => w.h.raw('/temple/hundi/openings/' + opening.id + '/acknowledgement' + (download ? '?download=1' : ''), who);
  assert.equal((await ack(w.hundi.a)).status, 409, 'not before finalization');
  await w.witness(opening.id, w.reviewer.a, '5730');
  await w.finalize(opening.id);
  const number = w.h.fundStore.data.openings.get(opening.id)!.acknowledgementNumber!;
  assert.equal(number, `${w.code('a')}/HCA-${w.today.slice(0, 4)}/000001`);
  const print = await ack(w.hundi.a);
  assert.equal(print.status, 200, print.text);
  assert.match(print.text, /data-hundi-acknowledgement/);
  assert.match(print.text, new RegExp(number.replaceAll('/', '\\/')));
  assert.match(print.text, /5,730\.00/);
  const download = await ack(w.accountant.a, true);
  assert.match(String(download.headers['content-disposition']), /attachment; filename="hundi-acknowledgement-/);
  assert.equal((await ack(w.hundi.b)).status, 403);
  assert.equal((await ack(w.gate)).status, 403);
  assert.equal(w.h.fundStore.data.openings.get(opening.id)!.acknowledgementNumber, number, 'stable across prints');
  const ev = (await w.funds()).filter(e => e.action.startsWith('hundi.acknowledgement'));
  assert.deepEqual(ev.filter(e => e.outcome === 'allowed').map(e => e.action), ['hundi.acknowledgement.print', 'hundi.acknowledgement.download']);
  assert.ok(ev.filter(e => e.outcome === 'denied').length >= 3);
});

test('sample tax certificate: only for reconciled named receipts, issued by an independent approver, numbered per financial year, marked SAMPLE; revoking unblocks a correction', async () => {
  const w = await fundWorld();
  const certRef = await upiPaid(w.h, w.counter.a, '2500');
  const r = (await w.donate('a', { amount: '2500', mode: 'upi', reference: certRef, donor: { name: 'Certificate Donor Synthetic' } })).json().receipt;
  const ask = (receipt: string, who = w.accountant.a) => w.h.request('/v1/funds/certificates', who, { receipt });
  assert.equal((await ask(r.id)).json().error, 'receipt_not_reconciled');
  const anon = (await w.donate('a', { donorKind: 'anonymous', donor: undefined })).json().receipt;
  const bigCash = (await w.donate('a', { amount: '2500' })).json().receipt;
  await w.remit('a', [r.id], '2500', { kind: 'settlement', reference: 'SETTLE-CERT-1' });
  await w.remit('a', [anon.id, bigCash.id], '3001', { reference: 'DEP-CERT-1' });
  assert.equal((await ask(anon.id)).json().error, 'certificate_needs_named_donor');
  assert.equal((await ask(bigCash.id)).json().error, 'mode_not_eligible', 'cash above the sample limit');
  assert.equal((await ask(r.id, w.counter.a)).status, 403, 'counter staff cannot request');
  const req = await ask(r.id);
  assert.equal(req.status, 201, req.text);
  const cert = req.json().certificate;
  assert.equal((await ask(r.id)).json().error, 'certificate_already_active');
  const decide = (who: string, decision = 'issue') => w.h.request('/v1/funds/certificates/decide', who, { certificate: cert.id, decision, reason: 'Synthetic certificate decision' });
  assert.equal((await decide(w.selfApprover)).json().error, 'self_review_refused');
  const issued = await decide(w.reviewer.a);
  assert.equal(issued.status, 200, issued.text);
  const fy = financialYear(w.today, 4);
  assert.equal(issued.json().certificate.number, `${w.code('a')}/TXC-${fy}/000001`);
  const printed = await w.h.raw('/temple/donations/certificates/' + cert.id + '/print', w.accountant.a);
  assert.equal(printed.status, 200, printed.text);
  assert.match(printed.text, /data-sample-banner/);
  assert.match(printed.text, /SAMPLE/);
  assert.match(printed.text, /NO TAX ELIGIBILITY IS CLAIMED/);
  assert.match(printed.text, /Certificate Donor Synthetic/);
  assert.match(printed.text, /SYN-REGISTRATION-PENDING/);
  assert.equal((await w.h.raw('/temple/donations/certificates/' + cert.id + '/print', w.accountant.b)).status, 403);
  assert.ok((await w.funds()).some(e => e.action === 'funds.donor.read' && e.detail?.purpose === 'statutory_certificate'));
  // A certified receipt cannot be corrected until the certificate is revoked.
  assert.equal((await correction(w, w.accountant.a, { receipt: r.id, action: 'reissue', reason: 'Fix donor name spelling', fund: 'general', amount: '2500', mode: 'upi', reference: certRef, donorKind: 'named', donor: { name: 'Certificate Donor Corrected' } })).json().error, 'certificate_issued');
  assert.equal((await w.h.request('/v1/funds/certificates/revoke', w.reviewer.a, { certificate: cert.id, reason: 'short' })).json().error, 'correction_reason_required');
  const revoked = await w.h.request('/v1/funds/certificates/revoke', w.reviewer.a, { certificate: cert.id, reason: 'Donor name to be corrected first' });
  assert.equal(revoked.json().certificate.status, 'revoked', revoked.text);
  const withdrawnPrint = await w.h.raw('/temple/donations/certificates/' + cert.id + '/print', w.accountant.a);
  assert.equal(withdrawnPrint.status, 409);
  assert.match(withdrawnPrint.text, /Back to certificates/);
  assert.doesNotMatch(withdrawnPrint.text, /Certificate Donor Synthetic/);
  const fix = await correction(w, w.accountant.a, { receipt: r.id, action: 'reissue', reason: 'Fix donor name spelling', fund: 'general', amount: '2500', mode: 'upi', reference: certRef, donorKind: 'named', donor: { name: 'Certificate Donor Corrected' } });
  assert.equal(fix.status, 201, fix.text);
  const page = await w.h.request('/temple/donations/certificates', w.accountant.a);
  assert.match(page.text, /sample/i);
  assert.match(page.text, /FC-6/);
  assert.equal(JSON.stringify((await w.funds()).filter(e => e.action.startsWith('funds.certificate'))).includes('Certificate Donor'), false);
});

test('valuables register: numbered at finalization; custody, transfer, valuation, verification and disposal with separation of duties and full history', async () => {
  const w = await fundWorld();
  const b = await w.box('a');
  const o = (await w.open(b.id, { sealFound: b.seal.number })).json().opening;
  await w.count(o.id, { n100: '2' }, { finds: { 1: { category: 'gold', description: 'Small gold chain', quantity: '1', weightGrams: '4.25' } } });
  await w.witness(o.id, w.reviewer.a, '200');
  await w.finalize(o.id);
  const v = [...w.h.fundStore.data.valuables.values()][0];
  assert.equal(v.registerNumber, `${w.code('a')}/VAL-${w.today.slice(0, 4)}/000001`);
  assert.deepEqual(v.history!.map(x => x.action), ['recorded']);
  const call = (path: string, who: string, body: Record<string, unknown>) => w.h.request('/v1/hundi/valuables/' + path, who, { valuable: v.id, ...body });
  assert.equal((await w.h.request('/v1/hundi/valuables/custody', w.custodian, { valuable: v.id, registerRef: 'VR-SYN-0001', location: 'Strong room A' })).status, 200);
  // Transfer: only the current custodian, never to oneself or to the person who recorded the find; the recipient accepts.
  assert.equal((await call('transfer', w.custodian2, { to: demoSecondCustodian, location: 'Strong room B', reason: 'Strong room A under repair' })).json().error, 'not_current_custodian');
  assert.equal((await call('transfer', w.custodian, { to: 'demo-asset-custodian', location: 'Strong room B', reason: 'Strong room A under repair' })).json().error, 'self_transfer_refused');
  assert.equal((await call('transfer', w.custodian, { to: 'demo-operator', location: 'Strong room B', reason: 'Strong room A under repair' })).json().error, 'self_custody_refused');
  const t = await call('transfer', w.custodian, { to: demoSecondCustodian, location: 'Strong room B', reason: 'Strong room A under repair' });
  assert.equal(t.json().valuable.status, 'transfer_pending', t.text);
  assert.equal((await call('transfer/accept', w.custodian, { decision: 'accept' })).json().error, 'not_transfer_recipient');
  const accepted = await call('transfer/accept', w.custodian2, { decision: 'accept' });
  assert.deepEqual([accepted.json().valuable.status, accepted.json().valuable.custodian, accepted.json().valuable.location], ['in_custody', demoSecondCustodian, 'Strong room B']);
  // Valuation by the valuer only (not a custodian or the recorder).
  assert.equal((await call('value', w.custodian2, { value: '25000', basis: 'Assay report SYN-1' })).status, 403);
  assert.equal((await call('value', w.valuer, { value: 'lots', basis: 'Assay report SYN-1' })).json().error, 'invalid_valuation');
  assert.equal((await call('value', w.valuer, { value: '25000', basis: 'Assay report SYN-1' })).json().valuable.valuation.valueMinor, 2500000);
  // Verification: never by the current custodian; a missing item raises an alert; found again resolves it.
  assert.equal((await call('verify', w.custodian2, { outcome: 'present', note: 'Seen in the strong room' })).json().error, 'self_verification_refused');
  const missing = await call('verify', w.custodian, { outcome: 'missing', note: 'Not found during verification' });
  assert.equal(missing.json().valuable.history.at(-1).detail.outcome, 'missing', missing.text);
  const alert = [...w.h.fundStore.data.alerts.values()].find(a => a.sourceKey === 'valuable:' + v.id)!;
  assert.deepEqual([alert.status, alert.source.kind, alert.level], ['open', 'valuable_missing', 'ministry'], 'valued at ₹25,000: Ministry at once');
  assert.match((await w.h.request('/ministry/funds', w.ministryFinance)).text, new RegExp(v.registerNumber!.replaceAll('/', '\\/')));
  assert.equal((await call('verify', w.valuer, { outcome: 'present', note: 'Found in the wrong tray' })).json().valuable.status, 'in_custody');
  assert.equal(w.h.fundStore.data.alerts.get(alert.id)!.status, 'resolved');
  // Disposal: requested by the custodian, approved by an independent approver.
  assert.equal((await call('disposal', w.custodian2, { method: 'melted', reason: 'Send to the treasury' })).json().error, 'invalid_disposal');
  assert.equal((await call('disposal', w.custodian2, { method: 'deposited_to_treasury', reason: 'Deposit with the treasury per order' })).json().valuable.status, 'disposal_pending');
  assert.equal((await call('disposal/decide', w.selfApprover, { decision: 'approve', reason: 'Self approval attempt' })).json().error, 'self_review_refused', 'the recorder cannot approve');
  const disposed = await call('disposal/decide', w.reviewer.a, { decision: 'approve', reason: 'Treasury deposit approved' });
  assert.equal(disposed.json().valuable.status, 'disposed', disposed.text);
  const final = w.h.fundStore.data.valuables.get(v.id)!;
  assert.deepEqual(final.history!.map(x => x.action), ['recorded', 'received', 'transfer_requested', 'transferred', 'valued', 'verified', 'verified', 'disposal_requested', 'disposed']);
  assert.equal((await call('verify', w.valuer, { outcome: 'present', note: 'After disposal' })).json().error, 'invalid_valuable_state');
  // Register page and item drawer, scoped to the temple.
  const reg = await w.h.request('/temple/hundi/valuables', w.custodian);
  assert.equal(reg.status, 200, reg.text);
  assert.match(reg.text, new RegExp(v.registerNumber!.replaceAll('/', '\\/')));
  const item = await w.h.request('/temple/hundi/valuables/' + v.id, w.valuer);
  assert.match(item.text, /data-custody-history/);
  assert.equal((await w.h.request('/temple/hundi/valuables/' + v.id, w.hundi.b)).status, 403);
});

test('concurrent custody transfers of one valuable: one wins', async () => {
  const w = await fundWorld();
  const b = await w.box('a');
  const o = (await w.open(b.id, { sealFound: b.seal.number })).json().opening;
  await w.count(o.id, { n100: '1' }, { finds: { 1: { category: 'silver', description: 'Silver coin', quantity: '1' } } });
  await w.witness(o.id, w.reviewer.a, '100'); await w.finalize(o.id);
  const v = [...w.h.fundStore.data.valuables.values()][0];
  await w.h.request('/v1/hundi/valuables/custody', w.custodian, { valuable: v.id, registerRef: 'VR-SYN-0002' });
  const body = { valuable: v.id, to: demoSecondCustodian, location: 'Strong room B', reason: 'Moving to strong room B' };
  const r = await Promise.all([1, 2, 3].map(() => w.h.request('/v1/hundi/valuables/transfer', w.custodian, body)));
  assert.deepEqual(r.map(x => x.status).sort(), [200, 409, 409]);
  assert.equal(w.h.fundStore.data.valuables.get(v.id)!.history!.filter(x => x.action === 'transfer_requested').length, 1);
});

test('variance alerts: raised for the temple, escalated to Ministry finance oversight after 48 hours or at once above ₹10,000, acknowledged, resolved, logged locally', async () => {
  const w = await fundWorld();
  const small = (await w.donate('a', { amount: '300' })).json().receipt;
  await w.remit('a', [small.id], '299', { reference: 'DEP-ALERT-1' });
  let alerts = [...w.h.fundStore.data.alerts.values()];
  assert.deepEqual(alerts.map(a => [a.level, a.status, a.amountMinor]), [['temple', 'open', -100]]);
  assert.equal((await w.h.funds.alerts.sweep()).raised, 0, 'idempotent');
  const page = await w.h.request('/temple/donations/reconcile', w.reviewer.a);
  assert.match(page.text, /data-fund-alerts/);
  // Ministry does not see a temple-level alert.
  assert.doesNotMatch((await w.h.request('/ministry/funds', w.ministryFinance)).text, /DEP-ALERT-1/);
  // Large variance: Ministry at once.
  const big = (await w.donate('a', { amount: '20000', mode: 'cheque', reference: 'CHQ-SYN-1' })).json().receipt;
  await w.remit('a', [big.id], '9000', { reference: 'DEP-ALERT-BIG', kind: 'bank_deposit' }).then(async r => { if (r.status !== 201) assert.fail(r.text); });
  alerts = [...w.h.fundStore.data.alerts.values()];
  const bigAlert = alerts.find(a => a.amountMinor === -1100000)!;
  assert.equal(bigAlert.level, 'ministry');
  const ministry = await w.h.request('/ministry/funds', w.ministryFinance);
  assert.equal(ministry.status, 200, ministry.text);
  assert.match(ministry.text, /data-ministry-alerts/);
  assert.match(ministry.text, /DEP-ALERT-BIG/);
  const ack = (who: string, alert: string, note = 'Checked with the bank branch') => w.h.request('/v1/funds/alerts/acknowledge', who, { alert, note });
  assert.equal((await ack(w.ministryFinance, bigAlert.id, 'x')).json().error, 'acknowledgement_note_required');
  assert.equal(await w.h.workCount(w.ministryFinance, 'Finance alerts to acknowledge'), 1);
  assert.match((await w.h.request('/ministry/modules/finance', w.ministryFinance)).text, /funds#fund-alerts/);
  assert.equal((await ack(w.ministryFinance, bigAlert.id)).json().alert.status, 'acknowledged');
  assert.equal(await w.h.workCount(w.ministryFinance, 'Finance alerts to acknowledge'), 0);
  assert.equal((await ack(w.gate, bigAlert.id)).status, 403);
  // Time passes: the small one escalates after 48 hours.
  w.h.advance(49 * 3_600_000);
  const swept = await w.h.funds.alerts.sweep();
  assert.equal(swept.escalated, 1);
  const smallAlert = [...w.h.fundStore.data.alerts.values()].find(a => a.amountMinor === -100)!;
  assert.equal(smallAlert.level, 'ministry');
  // Decide the variance: the alert resolves on the next sweep.
  w.h.resetSessions();
  const reviewer = await w.h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  const remId = [...w.h.fundStore.data.remittances.values()].find(r => r.reference === 'DEP-ALERT-1')!.id;
  assert.equal((await w.h.request('/v1/funds/remittances/review', reviewer, { remittance: remId, decision: 'accept', reason: 'One rupee short at the bank' })).status, 200);
  assert.equal(w.h.fundStore.data.alerts.get(smallAlert.id)!.status, 'resolved');
  // Local delivery log: raise, escalate, resolve; no donor details.
  assert.deepEqual([...new Set(w.h.fundAlertLog.map(l => l.action))].sort(), ['escalate', 'raise', 'resolve']);
  assert.equal(JSON.stringify(w.h.fundAlertLog).includes('Lakshmi'), false);
  const ev = (await w.funds()).filter(e => e.action.startsWith('funds.alert.'));
  assert.ok(['funds.alert.raise', 'funds.alert.escalate', 'funds.alert.resolve', 'funds.alert.acknowledge'].every(a => ev.some(e => e.action === a)));
  // Concurrent sweeps raise once.
  const counterAgain = await w.h.signIn(demoLogin, 'donation-counter-worker@temple-a');
  const another = (await w.donate('a', { amount: '50' }, counterAgain)).json().receipt;
  const acct = await w.h.signIn(demoLogin, 'accountant@temple-a');
  await w.h.request('/v1/funds/remittances', acct, { reference: 'DEP-ALERT-RACE', kind: 'bank_deposit', depositedOn: w.today, amount: '49', receipts: [another.id] });
  await Promise.all([w.h.funds.alerts.sweep(), w.h.funds.alerts.sweep(), w.h.funds.alerts.sweep()]);
  assert.equal([...w.h.fundStore.data.alerts.values()].filter(a => a.source.ref === 'DEP-ALERT-RACE').length, 1);
});

test('inactive module: role-aware guidance and next steps instead of an empty page; local seed is opt-in and still uses two people', async () => {
  const w = await fundWorld({ activate: [] });
  // Until the module is open its pages show only the readiness milestones (src/module-milestones.ts); setup mode keeps the guidance.
  const milestones = await w.h.request('/temple/donations', w.counter.a);
  assert.match(milestones.text, /data-module-milestones="funds:not_open"/);
  assert.match(milestones.text, /Ministry registry approver/);
  assert.doesNotMatch(milestones.text, /data-funds-guidance/);
  const counter = await w.h.request('/temple/donations?setup=1', w.counter.a);
  assert.match(counter.text, /data-funds-guidance/);
  assert.match(counter.text, /data-funds-module="not_requested"/);
  assert.match(counter.text, /Donation counter worker/i);
  assert.match(counter.text, /issue receipts/i);
  const hundi = await w.h.request('/temple/hundi?setup=1', w.hundi.a);
  assert.match(hundi.text, /data-funds-guidance/);
  assert.match(hundi.text, /count, finalize and print acknowledgements/i);
  assert.match(counter.text, /data-demo-seed-hint/);
  // Seeded demo: temple A active through the real two-person decision; temple B stays inactive.
  const s = await fundWorld({ activate: [], env: { MYPRAYER_DEMO_FUNDS_SEED: 'local' } });
  assert.equal((await s.h.funds.donations.module('syn-temple-a')).state, 'active');
  assert.notEqual((await s.h.funds.donations.module('syn-temple-b')).state, 'active');
  const ev = (await s.funds()).filter(e => e.action.startsWith('funds.module.') && e.outcome === 'allowed');
  const proposer = ev.find(e => e.action === 'funds.module.propose')!.actor, approverActor = ev.find(e => e.action === 'funds.module.approve')!.actor;
  assert.ok(proposer && approverActor && proposer !== approverActor, 'two different people');
  assert.equal([...s.h.fundStore.data.donations.values()].length, 3);
  assert.ok([...s.h.fundStore.data.donations.values()].every(d => d.synthetic));
  assert.doesNotMatch((await s.h.request('/temple/donations', s.counter.a)).text, /data-funds-guidance/);
  assert.match((await s.h.request('/temple/donations', s.counter.b)).text, /data-module-milestones="funds:not_open"/);
  assert.match((await s.h.request('/temple/donations', s.counter.a)).text, /data-module-readiness="funds:open"/);
  // Not seeded outside the local demo.
  const { demoFundSeedAllowed } = await import('../dev/fund-demo.ts');
  assert.equal(demoFundSeedAllowed({ MYPRAYER_DEMO_FUNDS_SEED: 'local', MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'production' }), false);
  assert.equal(demoFundSeedAllowed({ MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development' }), false);
});

test('migration: records from the previous release get journal entries, acknowledgement and register numbers; an interrupted run retries cleanly and a rerun changes nothing', async () => {
  const w = await fundWorld();
  const r1 = (await w.donate('a', { amount: '100' })).json().receipt;
  const r2 = (await w.donate('a', { amount: '200' })).json().receipt;
  const v = (await correction(w, w.counter.a, { receipt: r2.id, action: 'void', reason: 'Void before migration' })).json().correction;
  await decideCorrection(w, w.reviewer.a, v.id);
  const rem = (await w.remit('a', [r1.id], '99', { reference: 'DEP-MIG-1' })).json().remittance;
  await w.h.request('/v1/funds/remittances/review', w.reviewer.a, { remittance: rem.id, decision: 'accept', reason: 'Migration fixture' });
  const b = await w.box('a');
  const o = (await w.open(b.id, { sealFound: b.seal.number })).json().opening;
  await w.count(o.id, { n100: '3' }, { finds: { 1: { category: 'gold', description: 'Gold ring', quantity: '1' } } });
  await w.witness(o.id, w.reviewer.a, '300'); await w.finalize(o.id);
  await w.h.request('/v1/hundi/openings/remit', w.accountant.a, { opening: o.id, reference: 'HUNDI-MIG-1', depositedOn: w.today, amount: '300' });
  const before = trialBalance(journal(w));
  const ack = w.h.fundStore.data.openings.get(o.id)!.acknowledgementNumber;
  // Strip what this release adds, as if written by the previous release.
  w.h.fundStore.data.journal.clear();
  for (const [id, x] of w.h.fundStore.data.openings) { const { acknowledgementNumber: _a, ...rest } = x; w.h.fundStore.data.openings.set(id, rest as never); }
  for (const [id, x] of w.h.fundStore.data.valuables) { const { registerNumber: _r, history: _h, version: _v, ...rest } = x; w.h.fundStore.data.valuables.set(id, rest as never); }
  const options = { clock: w.h.clock, registry: w.h.registryStore, policies: fundPolicyFixtures };
  await assert.rejects(migrateFunds(w.h.fundStore, options as never, { stopAfter: 2 }), /migration_interrupted/);
  const partial = w.h.fundStore.data.journal.size;
  assert.ok(partial > 0 && partial < before.rows.length + 10);
  const second = await migrateFunds(w.h.fundStore, options as never);
  assert.ok(second.journal > 0 && second.acknowledgements === 1 && second.valuables === 1, JSON.stringify(second));
  const after = trialBalance(journal(w));
  assert.deepEqual([after.balanced, after.debitMinor, after.rows.map(r => [r.account, r.balanceMinor])], [true, before.debitMinor, before.rows.map(r => [r.account, r.balanceMinor])]);
  assert.ok([...w.h.fundStore.data.journal.values()].every(e => e.migrated));
  assert.match(w.h.fundStore.data.openings.get(o.id)!.acknowledgementNumber!, /HCA-/);
  assert.notEqual(w.h.fundStore.data.openings.get(o.id)!.acknowledgementNumber, ack, 'a new number in the same series (the stripped one is not reused)');
  const third = await migrateFunds(w.h.fundStore, options as never);
  assert.deepEqual([third.journal, third.acknowledgements, third.valuables], [0, 0, 0]);
  assert.ok((await w.h.events()).some(e => e.action === 'funds.migration.run'));
});

test('witness face step-up after a full sign-in (password and synthetic camera): verified frames sign, dark frames are denied, nothing is retained', async () => {
  const w = await fundWorld({ env: { MYPRAYER_DEMO_CAMERA: 'synthetic-content' } });
  const { opening } = await w.counted();
  const lit = photo.toString('base64');
  const dark = encodeJpeg({ width: 64, height: 64, rgb: new Uint8Array(64 * 64 * 3) }, 80).toString('base64');
  // Full sign-in: password, then two live frames.
  const first = await w.h.request('/v1/password', '', { login: demoFinanceApprover, password: w.h.password });
  assert.equal(first.status, 200, first.text);
  const signedIn = await w.h.request('/v1/photo/complete', first.attempt, { frames: [lit, lit] });
  assert.equal(signedIn.status, 200, signedIn.text);
  const session = (await w.h.request('/v1/assignment', signedIn.cookie, { assignment: 'finance-approver@temple-a' })).cookie;
  // Without a fresh verification the witness is refused.
  const refused = await w.witness(opening.id, session, '5730');
  assert.equal(refused.json().error, 'fresh_verification_required', refused.text);
  const purpose = 'hundi-witness:' + opening.id;
  const start = await w.h.request('/v1/step-up/start', session, { purpose });
  assert.equal(start.status, 200, start.text);
  const denied = await w.h.request('/v1/step-up/complete', session + '; ' + start.attempt, { purpose, frames: [dark, dark] });
  assert.notEqual(denied.status, 200, 'dark frames are denied');
  assert.equal((await w.witness(opening.id, session, '5730')).json().error, 'fresh_verification_required');
  const again = await w.h.request('/v1/step-up/start', session, { purpose });
  const verified = await w.h.request('/v1/step-up/complete', session + '; ' + again.attempt, { purpose, frames: [lit, lit] });
  assert.equal(verified.status, 200, verified.text);
  const signed = await w.witness(opening.id, session, '5730');
  assert.equal(signed.status, 200, signed.text);
  assert.equal(signed.json().opening.witnesses[0].stepUp, 'verified');
  const all = JSON.stringify(await w.h.events());
  assert.equal(all.includes(lit.slice(0, 40)) || all.includes(dark.slice(0, 40)), false, 'no frames in evidence');
});

test('pending decisions: FC-1..FC-10 remain held and FX-1..FX-3 are listed on the Ministry page', async () => {
  assert.deepEqual(pendingConfirmation.map(p => p.id), ['FC-1', 'FC-2', 'FC-3', 'FC-4', 'FC-5', 'FC-6', 'FC-7', 'FC-8', 'FC-9', 'FC-10']);
  assert.deepEqual(pendingExternal.map(p => p.id), ['FX-1', 'FX-2', 'FX-3']);
  const w = await fundWorld({ activate: [] });
  const page = await w.h.request('/ministry/funds', w.operator);
  assert.match(page.text, /FX-3/);
  assert.match(page.text, /FC-10/);
});

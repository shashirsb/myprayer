// Fund collection (donations, reconciliation, hundi): module enablement, idempotent numbered receipts without admission, donor details by
// role and purpose, reconciliation against remittance references with independent variance review, sealed box → count → witness →
// finalize → remittance with variance and exception routing, non-cash finds to custody, two-temple isolation, concurrency, Ministry
// aggregates and the auditor's funds lineage. Every refused action is evidenced. Synthetic data, in-memory stores, local only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoApprover, demoAssetCustodian, demoFinanceApprover, demoLogin, demoRegistryApprover, demoRegistryOperator } from '../dev/demo.ts';
import { defaultFundPolicy, pendingConfirmation, policyFor, toPaise } from '../src/fund-policy.ts';
import { istDay } from '../src/settlement.ts';
import { harness } from './demo-harness.ts';

type T = 'a' | 'b';
async function fundWorld(options: { activate?: T[] } = {}) {
  const h = await harness();
  const minute = () => h.advance(61_000);   // sign-in is throttled to 5 per login per minute
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const approverDist2 = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-2');
  const counter = { a: await h.signIn(demoLogin, 'donation-counter-worker@temple-a'), b: await h.signIn(demoLogin, 'donation-counter-worker@temple-b') };
  const accountant = { a: await h.signIn(demoLogin, 'accountant@temple-a'), b: await h.signIn(demoLogin, 'accountant@temple-b') };
  minute();
  const hundi = { a: await h.signIn(demoLogin, 'hundi-counter@temple-a'), b: await h.signIn(demoLogin, 'hundi-counter@temple-b') };
  const officer = await h.signIn(demoLogin, 'executive-officer@temple-a');   // same person as every super-user role
  const selfApprover = await h.signIn(demoLogin, 'finance-approver@temple-a');
  const gate = await h.signIn(demoLogin, 'gate-verifier@temple-a');
  minute();
  const auditor = await h.signIn(demoLogin, 'auditor@temple-a');
  const custodianSelf = await h.signIn(demoLogin, 'asset-custodian@temple-a');
  const reviewer = { a: await h.signIn(demoFinanceApprover, 'finance-approver@temple-a'), b: await h.signIn(demoFinanceApprover, 'finance-approver@temple-b') };
  const admin = { a: await h.signIn(demoApprover, 'appointed-administrator@temple-a'), b: await h.signIn(demoApprover, 'appointed-administrator@temple-b') };
  const custodian = await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a');
  const temple = (t: T) => 'syn-temple-' + t;
  const code = (t: T) => h.registryStore.temples.get(temple(t))!.registryCode;
  const today = istDay(h.clock());
  const setModule = async (t: T, state: string, who = approver) => {
    const proposed = await h.request('/v1/funds/module/propose', operator, { temple: temple(t), state, reason: 'Synthetic module change' });
    assert.equal(proposed.status, 201, proposed.text);
    const decided = await h.request('/v1/funds/module/decide', who, { change: proposed.json().change.id, decision: 'approve', reason: 'Synthetic approval' });
    assert.equal(decided.status, 200, decided.text);
  };
  for (const t of options.activate ?? ['a', 'b']) await setModule(t, 'active');
  let k = 0;
  const donate = (t: T, fields: Record<string, unknown> = {}, who = counter[t]) => h.request('/v1/funds/donations', who, {
    requestKey: 'don-key-' + String(++k).padStart(6, '0'), fund: 'general', amount: '501', mode: 'cash', donorKind: 'named', donor: { name: 'Lakshmi Devi Rao', phone: '9876501234' }, ...fields });
  const remit = (t: T, receipts: string[], amount: string, fields: Record<string, unknown> = {}, who = accountant[t]) =>
    h.request('/v1/funds/remittances', who, { reference: 'DEP-' + String(++k).padStart(5, '0'), kind: 'bank_deposit', depositedOn: today, amount, receipts, ...fields });
  const box = async (t: T, boxCode = 'HB-0' + (++k), seal = 'SEAL-' + (1000 + k)) => {
    const r = await h.request('/v1/hundi/boxes', hundi[t], { code: boxCode, location: 'Synthetic sanctum entrance', fund: 'general', seal });
    assert.equal(r.status, 201, r.text);
    return r.json().box as { id: string; code: string; seal: { number: string } };
  };
  const open = (boxId: string, fields: Record<string, unknown> = {}, t: T = 'a') => h.request('/v1/hundi/openings', hundi[t], { box: boxId, requestKey: 'hun-key-' + String(++k).padStart(6, '0'), sealIntact: 'yes', ...fields });
  const count = (opening: string, lines: Record<string, string> = { n500: '10', n100: '7', c10: '3' }, extra: Record<string, unknown> = {}, t: T = 'a') =>
    h.request('/v1/hundi/openings/count', hundi[t], { opening, lines, ...extra });
  const witness = (opening: string, who: string, observedTotal: string, decision = 'attest', reason?: string) =>
    h.request('/v1/hundi/openings/witness', who, { opening, decision, observedTotal, ...(reason ? { reason } : {}) });
  const finalize = (opening: string, newSeal = 'SEAL-N' + (++k), t: T = 'a') => h.request('/v1/hundi/openings/finalize', hundi[t], { opening, newSeal });
  const review = (opening: string, exception: string, decision: string, who = reviewer.a) => h.request('/v1/hundi/exceptions/review', who, { opening, exception, decision, reason: 'Synthetic review decision' });
  const funds = async () => (await h.events()).filter(e => /^(funds|hundi)\./.test(e.action));
  // A ready-to-finalize opening with 5,730.00 counted (10 x 500 + 7 x 100 + 3 x 10 coins).
  const counted = async (t: T = 'a') => {
    const b = await box(t);
    const o = (await open(b.id, { sealFound: b.seal.number }, t)).json().opening;
    assert.equal((await count(o.id, undefined, undefined, t)).status, 200);
    return { box: b, opening: o as { id: string; number: string } };
  };
  return { h, operator, approver, approverDist2, counter, accountant, hundi, officer, selfApprover, gate, auditor, custodianSelf, custodian, reviewer, admin, temple, code, today,
    setModule, donate, remit, box, open, count, witness, finalize, review, funds, counted };
}

test('policy: rupees parse to integer paise, fixtures merge over the defaults, invalid fixtures fail closed, and open rules are listed', () => {
  assert.deepEqual(['1001', '1001.5', '1001.50', '0.01', '1,00,001'].map(toPaise), [100100, 100150, 100150, 1, 10000100]);
  assert.deepEqual(['10.555', '-1', '1e3', '', 'abc', 1.5].map(toPaise), [null, null, null, null, null, null]);
  assert.equal(policyFor('anything')!.version, defaultFundPolicy.version);
  assert.equal(policyFor('t', { t: { hundi: { ...defaultFundPolicy.hundi, witnessesRequired: 3 } } })!.hundi.witnessesRequired, 3);
  assert.equal(policyFor('t', { t: { hundi: { ...defaultFundPolicy.hundi, witnessesRequired: 0 } } }), null);
  assert.equal(policyFor('t', { t: { funds: [{ id: 'annadana', name: 'Annadana', kind: 'designated' }] } }), null, 'a general fund is required');
  assert.ok(pendingConfirmation.length >= 8);
});

test('module enablement: refused until the Ministry activates it with two different people; suspension stops writes but keeps reads', async () => {
  const w = await fundWorld({ activate: [] });
  assert.equal((await w.donate('a')).json().error, 'funds_module_not_active');
  const proposed = await w.h.request('/v1/funds/module/propose', w.operator, { temple: 'syn-temple-a', state: 'active', reason: 'Synthetic activation' });
  assert.equal(proposed.status, 201);
  assert.equal((await w.h.request('/v1/funds/module/propose', w.operator, { temple: 'syn-temple-a', state: 'active', reason: 'Second proposal' })).json().error, 'change_already_pending');
  // The proposer holds no approval power; an approver of another district is out of scope.
  assert.equal((await w.h.request('/v1/funds/module/decide', w.operator, { change: proposed.json().change.id, decision: 'approve', reason: 'Self decision' })).status, 403);
  assert.equal((await w.h.request('/v1/funds/module/decide', w.approverDist2, { change: proposed.json().change.id, decision: 'approve', reason: 'Wrong district' })).status, 403);
  // Temple staff cannot propose a module change.
  assert.equal((await w.h.request('/v1/funds/module/propose', w.officer, { temple: 'syn-temple-a', state: 'active', reason: 'Temple-side attempt' })).status, 403);
  assert.equal((await w.h.request('/v1/funds/module/decide', w.approver, { change: proposed.json().change.id, decision: 'approve', reason: 'Synthetic approval' })).status, 200);
  assert.equal((await w.h.request('/v1/funds/module/decide', w.approver, { change: proposed.json().change.id, decision: 'approve', reason: 'Again' })).json().error, 'change_already_decided');
  assert.equal((await w.donate('a')).status, 201);
  assert.equal((await w.donate('b')).json().error, 'funds_module_not_active', 'temple B stays off');
  await w.setModule('a', 'suspended');
  assert.equal((await w.donate('a')).json().error, 'funds_module_not_active');
  assert.equal((await w.h.request('/temple/donations', w.counter.a)).status, 200, 'records stay readable');
  const events = await w.funds();
  assert.ok(events.some(e => e.action === 'funds.module.approve' && e.outcome === 'allowed'));
  assert.ok(events.filter(e => e.action === 'funds.module.decide' && e.outcome === 'denied').length >= 2);
});

test('donation: named and anonymous receipts are numbered per temple and year, in integer paise, with no admission; donor details are masked', async () => {
  const w = await fundWorld();
  const named = await w.donate('a', { amount: '1001.50', fund: 'annadana' });
  assert.equal(named.status, 201, named.text);
  const r = named.json().receipt;
  assert.equal(r.number, `${w.code('a')}/DON-${w.today.slice(0, 4)}/000001`);
  assert.deepEqual([r.amountMinor, r.fund.kind, r.admission, r.donorDisplay, r.mode, r.paymentSource], [100150, 'designated', 'none', 'L••• D••• R•••', 'cash', 'recorded_offline']);
  assert.equal('qr' in r, false, 'a donation receipt carries no QR');
  const anon = await w.donate('a', { donorKind: 'anonymous', donor: undefined, mode: 'upi', reference: 'UPI-SYN-0001' });
  assert.equal(anon.status, 201, anon.text);
  assert.deepEqual([anon.json().receipt.seq, anon.json().receipt.donorDisplay, anon.json().receipt.donorId], [2, 'Anonymous', undefined]);
  assert.equal((await w.donate('b')).json().receipt.seq, 1, 'temple B numbers on its own');
  // Validation (each refusal evidenced).
  assert.equal((await w.donate('a', { donorKind: 'anonymous' })).json().error, 'anonymous_with_donor_details');
  assert.equal((await w.donate('a', { mode: 'card' })).json().error, 'payment_reference_required');
  assert.equal((await w.donate('a', { reference: 'CASH-1' })).json().error, 'reference_not_expected_for_cash');
  assert.equal((await w.donate('a', { amount: '10.555' })).json().error, 'invalid_amount');
  assert.equal((await w.donate('a', { amount: '0.50' })).json().error, 'amount_out_of_range');
  assert.equal((await w.donate('a', { fund: 'unknown' })).json().error, 'invalid_fund');
  assert.equal((await w.donate('a', { donor: { name: 'X' } })).json().error, 'donor_name_required');
  assert.equal((await w.donate('a', { donor: { name: 'Valid Name', phone: '12' } })).json().error, 'invalid_donor_phone');
  assert.equal((await w.donate('a', { requestKey: 'x' })).json().error, 'request_key_required');
  // A donation receipt never admits: its number is not a ticket QR, and no ticket exists for it.
  const scan = await w.h.request('/v1/admission/scan', w.gate, { qr: r.number, scanId: 'fund-scan-000001', deviceId: 'fund-gate' });
  assert.notEqual(scan.json().outcome, 'admitted');
  assert.equal([...w.h.printStore.ticketsById.values()].length, 0);
  // Roles without the counter power, and staff of another temple, cannot issue.
  for (const who of [w.accountant.a, w.officer, w.gate]) assert.equal((await w.donate('a', {}, who)).status, 403);
  const denied = (await w.funds()).filter(e => e.action === 'funds.donation.issue' && e.outcome === 'denied');
  assert.ok(denied.length >= 12, 'every refusal is evidenced: ' + denied.length);
  // Donor details never enter evidence or the mart.
  const all = JSON.stringify(await w.h.events());
  assert.equal(all.includes('Lakshmi') || all.includes('9876501234'), false);
});

test('idempotency: a retried receipt returns the same receipt, a reused key with other content is refused, and concurrent retries issue one receipt', async () => {
  const w = await fundWorld();
  const body = { requestKey: 'retry-key-0000001', fund: 'general', amount: '251', mode: 'cash', donorKind: 'named', donor: { name: 'Synthetic Donor' } };
  const results = await Promise.all(Array.from({ length: 6 }, () => w.h.request('/v1/funds/donations', w.counter.a, body)));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 200, 200, 200, 200, 201]);
  assert.equal(new Set(results.map(r => r.json().receipt.id)).size, 1);
  assert.equal([...w.h.fundStore.data.donations.values()].length, 1);
  assert.equal([...w.h.fundStore.data.donors.values()].length, 1, 'one donor record');
  assert.equal(w.h.fundStore.counters.get('syn-temple-a|DON-' + w.today.slice(0, 4)), 1, 'no number was skipped');
  const changed = await w.h.request('/v1/funds/donations', w.counter.a, { ...body, amount: '252' });
  assert.equal(changed.json().error, 'request_key_reused');
  const replays = (await w.funds()).filter(e => e.action === 'funds.donation.issue' && e.detail?.replayed === true);
  assert.equal(replays.length, 5, 'each duplicate retry is evidenced as a replay');
});

test('donor details: only counter and finance staff of the temple, only with a stated purpose; every read and refusal is audited', async () => {
  const w = await fundWorld();
  const r = (await w.donate('a', { donor: { name: 'Meera Synthetic', phone: '9123456780', address: '1 Synthetic Street' } })).json().receipt;
  const read = (who: string, purpose?: string) => w.h.request('/v1/funds/donations/donor', who, { receipt: r.id, ...(purpose ? { purpose } : {}) });
  assert.equal((await read(w.counter.a)).json().error, 'donor_purpose_required');
  assert.equal((await read(w.counter.a, 'curiosity')).json().error, 'donor_purpose_required');
  const ok = await read(w.counter.a, 'donor_request');
  assert.deepEqual([ok.status, ok.json().donor.name, ok.json().donor.phone], [200, 'Meera Synthetic', '9123456780']);
  assert.equal((await read(w.accountant.a, 'reconciliation_query')).status, 200);
  for (const who of [w.officer, w.auditor, w.gate, w.counter.b, w.accountant.b, w.operator]) assert.equal((await read(who, 'donor_request')).status, 403);
  // The receipt page shows the masked name; the deep link with a purpose shows the details (audited).
  const page = await w.h.request('/temple/donations/receipts/' + r.id, w.counter.a);
  assert.match(page.text, /M••• S•••/);
  assert.doesNotMatch(page.text, /Meera Synthetic/);
  assert.match((await w.h.request('/temple/donations/receipts/' + r.id + '?purpose=statutory_certificate', w.counter.a)).text, /Meera Synthetic/);
  const print = await w.h.request('/temple/donations/receipts/' + r.id + '/print', w.counter.a);
  assert.match(print.text, /confers no darshan, seva or any other admission/);
  assert.match(print.text, /Meera Synthetic/);
  assert.equal((await w.h.request('/temple/donations/receipts/' + r.id + '/print', w.officer)).status, 403);
  const events = (await w.funds()).filter(e => e.action === 'funds.donor.read');
  assert.deepEqual(events.filter(e => e.outcome === 'allowed').map(e => e.detail?.purpose), ['donor_request', 'reconciliation_query', 'statutory_certificate', 'receipt_print']);
  assert.ok(events.filter(e => e.outcome === 'denied').length >= 9);
  // Another temple's attempt is recorded in its own temple, with only a digest of the reference.
  const foreign = events.find(e => e.outcome === 'denied' && e.institution === 'syn-temple-b');
  assert.equal(foreign?.detail?.crossTenant, true);
  assert.equal(foreign?.record, undefined);
  assert.equal(JSON.stringify(await w.h.events()).includes('Meera'), false);
});

test('reconciliation: receipts link to one remittance by reference; a variance needs an independent reviewer; rejection releases the receipts', async () => {
  const w = await fundWorld();
  const cash = [(await w.donate('a', { amount: '500' })).json().receipt, (await w.donate('a', { amount: '250.25' })).json().receipt];
  const upi = (await w.donate('a', { amount: '1000', mode: 'upi', reference: 'UPI-SYN-7788' })).json().receipt;
  assert.equal((await w.remit('a', [upi.id], '1000')).json().error, 'mode_not_in_remittance_kind');
  assert.equal((await w.remit('a', [cash[0].id], '500', {}, w.counter.a)).status, 403, 'the counter cannot reconcile');
  assert.equal((await w.remit('a', [cash[0].id], '500', {}, w.accountant.b)).json().error, 'receipt_not_found', 'another temple cannot reconcile: the receipt does not exist for it');
  assert.equal((await w.remit('a', [cash[0].id], '500', { depositedOn: '2999-01-01' })).json().error, 'invalid_deposit_date');
  // Settlement for the UPI receipt matches exactly.
  const settled = await w.remit('a', [upi.id], '1000', { kind: 'settlement', reference: 'SETTLE-SYN-01' });
  assert.deepEqual([settled.status, settled.json().remittance.status], [201, 'matched']);
  assert.ok(w.h.fundStore.data.donations.get(upi.id)!.reconciledAt);
  assert.equal((await w.remit('a', [upi.id], '1000', { kind: 'settlement', reference: 'SETTLE-SYN-02' })).json().error, 'receipt_already_remitted');
  // Bank deposit short by 0.25: variance review.
  const short = await w.remit('a', cash.map(r => r.id), '750', { reference: 'DEP-SYN-SHORT' });
  assert.deepEqual([short.json().remittance.status, short.json().remittance.varianceMinor], ['variance_review', -25]);
  assert.equal((await w.remit('a', [cash[0].id], '500', { reference: 'DEP-SYN-SHORT' })).json().error, 'receipt_already_remitted');
  const id = short.json().remittance.id;
  const decide = (who: string, decision: string) => w.h.request('/v1/funds/remittances/review', who, { remittance: id, decision, reason: 'Synthetic variance review' });
  assert.equal((await decide(w.selfApprover, 'accept')).json().error, 'self_review_refused', 'the preparer cannot review');
  assert.equal((await decide(w.reviewer.b, 'accept')).status, 403, 'a reviewer of another temple cannot');
  assert.equal((await decide(w.accountant.a, 'accept')).status, 403, 'no review power');
  assert.equal((await decide(w.reviewer.a, 'reject')).json().remittance.status, 'rejected');
  assert.equal(w.h.fundStore.data.donations.get(cash[0].id)!.remittanceId, undefined, 'rejection releases the receipts');
  assert.equal((await decide(w.reviewer.a, 'accept')).json().error, 'remittance_not_in_review');
  // The freed reference can carry the corrected deposit.
  const again = await w.remit('a', cash.map(r => r.id), '750.25', { reference: 'DEP-SYN-SHORT' });
  assert.equal(again.json().remittance.status, 'matched');
  // Another variance, accepted by the independent reviewer, reconciles its receipts.
  const extra = (await w.donate('a', { amount: '100' })).json().receipt;
  const over = (await w.remit('a', [extra.id], '101', { reference: 'DEP-SYN-OVER' })).json().remittance;
  assert.equal((await w.h.request('/v1/funds/remittances/review', w.reviewer.a, { remittance: over.id, decision: 'accept', reason: 'Bank counted an extra rupee' })).json().remittance.status, 'variance_accepted');
  assert.ok(w.h.fundStore.data.donations.get(extra.id)!.reconciledAt);
  const report = await w.h.funds.donations.reconciliation(w.accountant.a.split('=')[1], {});
  assert.deepEqual([report.total, report.reconciled, report.inReview, report.open, report.balanced], [185025, 185025, 0, 0, true]);
  const page = await w.h.request('/temple/donations/reconcile', w.accountant.a);
  assert.match(page.text, /data-reconcile-check="balanced"/);
  assert.match(page.text, /DEP-SYN-OVER/);
  const ev = await w.funds();
  assert.deepEqual(ev.filter(e => e.action === 'funds.remittance.review' && e.outcome === 'denied').map(e => e.reason).sort(), ['permission_denied', 'remittance_not_in_review', 'self_review_refused', 'temple_scope_mismatch'].sort());
  assert.ok(ev.some(e => e.action === 'funds.remittance.reject') && ev.some(e => e.action === 'funds.remittance.accept'));
});

test('reconciliation concurrency: two remittances racing for the same receipt link it once', async () => {
  const w = await fundWorld();
  const r = (await w.donate('a', { amount: '300' })).json().receipt;
  const [x, y] = await Promise.all([w.remit('a', [r.id], '300', { reference: 'RACE-1' }), w.remit('a', [r.id], '300', { reference: 'RACE-2' })]);
  assert.deepEqual([x.status, y.status].sort(), [201, 409]);
  assert.equal([x, y].find(z => z.status === 409)!.json().error, 'receipt_already_remitted');
  assert.equal([...w.h.fundStore.data.remittances.values()].length, 1);
});

test('hundi: sealed box → count by denomination → independent witness → finalize and reseal → remittance matched; totals stay apart from donations', async () => {
  const w = await fundWorld();
  const b = await w.box('a', 'hb-main', 'SEAL-A-0001');
  assert.equal(b.code, 'HB-MAIN');
  assert.equal((await w.h.request('/v1/hundi/boxes', w.hundi.a, { code: 'HB-MAIN', location: 'Duplicate box', fund: 'general', seal: 'SEAL-X-1' })).json().error, 'box_code_taken');
  assert.equal((await w.h.request('/v1/hundi/boxes', w.counter.a, { code: 'HB-2', location: 'Somewhere else', fund: 'general', seal: 'SEAL-X-2' })).status, 403);
  const opened = await w.open(b.id, { sealFound: 'SEAL-A-0001' });
  assert.equal(opened.status, 201, opened.text);
  const o = opened.json().opening;
  assert.equal(o.number, `${w.code('a')}/HUN-${w.today.slice(0, 4)}/000001`);
  assert.deepEqual([o.status, o.exceptions.length, w.h.fundStore.data.boxes.get(b.id)!.openOpeningId], ['counting', 0, o.id]);
  assert.equal((await w.open(b.id, { sealFound: 'SEAL-A-0001' })).json().error, 'box_already_open');
  // Count: 10 x ₹500, 7 x ₹100, 3 x ₹10 coin = ₹5,730.00 = 573000 paise.
  assert.equal((await w.count(o.id, { n500: '-1' })).json().error, 'invalid_denomination_count');
  assert.equal((await w.count(o.id, { n3: '1' })).json().error, 'invalid_denomination_count');
  const counted = await w.count(o.id);
  assert.deepEqual([counted.json().opening.status, counted.json().opening.count.totalMinor], ['awaiting_witness', 573000]);
  assert.equal((await w.count(o.id)).json().error, 'invalid_opening_state', 'the count is locked for witnessing');
  // Witnessing: never the preparer or counter (the super user also holds witness roles), a witness role is required, totals must agree.
  assert.equal((await w.witness(o.id, w.officer, '5730')).json().error, 'self_witness_refused');
  assert.equal((await w.witness(o.id, w.custodian, '5730')).json().error, 'witness_not_eligible');
  assert.equal((await w.witness(o.id, w.reviewer.b, '5730')).status, 403, 'a witness of another temple is refused');
  assert.equal((await w.finalize(o.id)).json().error, 'witnesses_required');
  assert.equal((await w.witness(o.id, w.reviewer.a, '5700')).json().error, 'observed_total_mismatch');
  const attested = await w.witness(o.id, w.reviewer.a, '5730.00');
  assert.deepEqual([attested.status, attested.json().opening.status, attested.json().opening.witnesses[0].stepUp], [200, 'ready', 'bypass']);
  assert.equal((await w.witness(o.id, w.reviewer.a, '5730')).json().error, 'witness_already_signed');
  assert.equal((await w.finalize(o.id, 'SEAL-A-0001')).json().error, 'new_seal_required');
  const done = await w.finalize(o.id, 'SEAL-A-0002');
  assert.equal(done.json().opening.status, 'finalized', done.text);
  const sealed = w.h.fundStore.data.boxes.get(b.id)!;
  assert.deepEqual([sealed.seal.number, sealed.openOpeningId, sealed.sealHistory.length], ['SEAL-A-0002', undefined, 2]);
  // Remittance: the counter cannot record it; the finance user can; the reference is unique.
  const remitBody = { opening: o.id, reference: 'HUNDI-DEP-01', depositedOn: w.today, amount: '5730' };
  assert.equal((await w.h.request('/v1/hundi/openings/remit', w.hundi.a, remitBody)).status, 403);
  const remitted = await w.h.request('/v1/hundi/openings/remit', w.accountant.a, remitBody);
  assert.deepEqual([remitted.json().opening.status, remitted.json().opening.remittance.varianceMinor], ['remitted', 0]);
  assert.equal((await w.h.request('/v1/hundi/openings/remit', w.accountant.a, remitBody)).json().error, 'invalid_opening_state');
  // A donation remittance may not reuse a hundi deposit reference.
  const d = (await w.donate('a', { amount: '10' })).json().receipt;
  assert.equal((await w.remit('a', [d.id], '10', { reference: 'HUNDI-DEP-01' })).json().error, 'remittance_reference_used');
  // Anonymous box money is never a donor receipt and stays out of donation totals.
  const report = await w.h.funds.donations.reconciliation(w.accountant.a.split('=')[1], {});
  assert.equal(report.total, 1000);
  assert.equal(report.remittances.some(r => r.reference === 'HUNDI-DEP-01'), false);
  const summary = await w.h.funds.hundi.summary('syn-temple-a', w.today, w.today);
  assert.deepEqual([summary.countedMinor, summary.remittedMinor, summary.varianceMinor], [573000, 573000, 0]);
  const page = await w.h.request('/temple/donations/reconcile', w.accountant.a);
  assert.match(page.text, /data-hundi-totals data-counted="573000"/);
  const ev = (await w.funds()).filter(e => e.record === o.id);
  assert.deepEqual([...new Set(ev.filter(e => e.outcome === 'allowed').map(e => e.action))],
    ['hundi.opening.start', 'hundi.count.record', 'hundi.count.witness', 'hundi.count.finalize', 'hundi.remittance.record']);
  assert.ok(ev.filter(e => e.outcome === 'denied').length >= 8);
});

test('hundi exceptions: a seal discrepancy needs evidence and an independent review before finalization', async () => {
  const w = await fundWorld();
  const b = await w.box('a', 'HB-SEAL', 'SEAL-S-0001');
  assert.equal((await w.open(b.id, { sealFound: 'SEAL-S-9999' })).json().error, 'evidence_reference_required');
  assert.equal((await w.open(b.id, { sealFound: 'SEAL-S-0001', sealIntact: 'no', evidenceRefs: ['IMG-SYN-1'] })).json().error, 'discrepancy_note_required');
  assert.equal((await w.open(b.id, { sealFound: 'SEAL-S-0001', sealIntact: 'no', evidenceRefs: ['bad ref!'], note: 'Seal cut at the hasp' })).json().error, 'invalid_evidence_reference');
  const opened = await w.open(b.id, { sealFound: 'SEAL-S-9999', evidenceRefs: 'IMG-SYN-0001, VID-SYN-0002', note: 'Seal number does not match the register' });
  assert.equal(opened.status, 201, opened.text);
  const o = opened.json().opening;
  const [exception] = o.exceptions;
  assert.deepEqual([exception.kind, exception.status, exception.evidenceRefs], ['seal_discrepancy', 'open', ['IMG-SYN-0001', 'VID-SYN-0002']]);
  await w.count(o.id);
  await w.witness(o.id, w.reviewer.a, '5730');
  assert.deepEqual((await w.finalize(o.id)).json().error, 'open_exceptions');
  assert.equal((await w.review(o.id, exception.id, 'accept', w.selfApprover)).json().error, 'self_review_refused');
  assert.equal((await w.review(o.id, exception.id, 'recount')).json().error, 'invalid_decision');
  assert.equal((await w.review(o.id, exception.id, 'accept', w.reviewer.b)).status, 403);
  const accepted = await w.review(o.id, exception.id, 'accept');
  assert.equal(accepted.json().opening.exceptions[0].status, 'accepted', accepted.text);
  assert.equal((await w.review(o.id, exception.id, 'accept')).json().error, 'exception_already_decided');
  assert.equal((await w.finalize(o.id)).json().opening.status, 'finalized');
  const ev = await w.funds();
  assert.ok(ev.some(e => e.action === 'hundi.exception.raise' && e.detail?.kind === 'seal_discrepancy'));
  assert.ok(ev.some(e => e.action === 'hundi.exception.accept' && e.record === o.id));
});

test('hundi exceptions: a witness dispute can order a recount; a remittance variance is decided by an independent reviewer', async () => {
  const w = await fundWorld();
  const { opening } = await w.counted();
  assert.equal((await w.witness(opening.id, w.admin.a, '', 'dispute')).json().error, 'invalid_witness_statement');
  const disputed = await w.witness(opening.id, w.admin.a, '5720', 'dispute', 'One ₹10 coin is a foreign coin');
  const dispute = disputed.json().opening.exceptions[0];
  assert.deepEqual([dispute.kind, disputed.json().opening.status], ['witness_dispute', 'awaiting_witness']);
  // The preparer cannot decide it, nor can someone without review power.
  assert.equal((await w.review(opening.id, dispute.id, 'recount', w.selfApprover)).json().error, 'self_review_refused');
  assert.equal((await w.review(opening.id, dispute.id, 'recount', w.custodian)).status, 403, 'no review power');
  // Recount ordered by an independent reviewer: count and witnesses cleared.
  const recount = await w.review(opening.id, dispute.id, 'recount', w.reviewer.a);
  assert.deepEqual([recount.json().opening.status, recount.json().opening.count, recount.json().opening.recounts], ['counting', undefined, 1]);
  await w.count(opening.id, { n500: '10', n100: '7', c10: '2' });
  assert.equal((await w.witness(opening.id, w.reviewer.a, '5720')).json().opening.status, 'ready');
  assert.equal((await w.finalize(opening.id)).json().opening.status, 'finalized');
  // Deposited ₹5,700 against ₹5,720 counted: variance exception.
  const remit = await w.h.request('/v1/hundi/openings/remit', w.accountant.a, { opening: opening.id, reference: 'HUNDI-DEP-V1', depositedOn: w.today, amount: '5700' });
  const o = remit.json().opening;
  const variance = o.exceptions.find((x: { kind: string }) => x.kind === 'remittance_variance');
  assert.deepEqual([o.status, o.remittance.status, o.remittance.varianceMinor, variance.amountMinor], ['finalized', 'variance_review', -2000, -2000]);
  assert.equal((await w.review(opening.id, variance.id, 'accept', w.selfApprover)).json().error, 'self_review_refused');
  // Reject: the deposit entry is cleared and can be recorded again with the same reference.
  assert.equal((await w.review(opening.id, variance.id, 'reject')).json().opening.remittance, undefined);
  const again = await w.h.request('/v1/hundi/openings/remit', w.accountant.a, { opening: opening.id, reference: 'HUNDI-DEP-V1', depositedOn: w.today, amount: '5710' });
  const second = again.json().opening.exceptions.find((x: { kind: string; status: string }) => x.kind === 'remittance_variance' && x.status === 'open');
  const accepted = await w.review(opening.id, second.id, 'accept');
  assert.deepEqual([accepted.json().opening.status, accepted.json().opening.remittance.status], ['remitted', 'variance_accepted']);
  const record = [...w.h.fundStore.data.remittances.values()].filter(r => r.openingId === opening.id);
  assert.deepEqual(record.map(r => r.status).sort(), ['rejected', 'variance_accepted']);
  const ministry = await w.h.request('/ministry/funds', w.operator);
  assert.match(ministry.text, /data-funds-oversight/);
});

test('hundi policy fixture: temple B needs two independent witnesses; the same witness cannot sign twice', async () => {
  const w = await fundWorld();
  const { opening } = await w.counted('b');
  const first = await w.witness(opening.id, w.reviewer.b, '5730');
  assert.deepEqual([first.json().opening.status, first.json().opening.witnesses.length], ['awaiting_witness', 1]);
  assert.equal((await w.witness(opening.id, w.reviewer.b, '5730')).json().error, 'witness_already_signed');
  assert.equal((await w.finalize(opening.id, undefined, 'b')).json().error, 'witnesses_required');
  const second = await w.witness(opening.id, w.admin.b, '5730');
  assert.deepEqual([second.json().opening.status, second.json().opening.witnesses.map((x: { role: string }) => x.role)], ['ready', ['finance-approver', 'appointed-administrator']]);
  assert.equal((await w.finalize(opening.id, undefined, 'b')).json().opening.policy.version, 'funds-fixture-syn-temple-b-v1');
});

test('hundi concurrency: racing opens, witnesses and finalizations each take effect once', async () => {
  const w = await fundWorld();
  const b = await w.box('a');
  const opens = await Promise.all([w.open(b.id, { sealFound: b.seal.number }), w.open(b.id, { sealFound: b.seal.number }), w.open(b.id, { sealFound: b.seal.number })]);
  assert.deepEqual(opens.map(r => r.status).sort(), [201, 409, 409]);
  const o = opens.find(r => r.status === 201)!.json().opening;
  // The same request key retried returns the same opening.
  const replay = await w.h.request('/v1/hundi/openings', w.hundi.a, { box: b.id, requestKey: o.requestKey, sealFound: b.seal.number, sealIntact: 'yes' });
  assert.deepEqual([replay.status, replay.json().opening.id, replay.json().replayed], [200, o.id, true]);
  const counts = await Promise.all([w.count(o.id), w.count(o.id)]);
  assert.deepEqual(counts.map(r => r.status).sort(), [200, 409]);
  const witnesses = await Promise.all([w.witness(o.id, w.reviewer.a, '5730'), w.witness(o.id, w.reviewer.a, '5730')]);
  // The second signature by the same person loses: the first one already moved the count to ready (one witness required here).
  assert.deepEqual(witnesses.map(r => r.status).sort(), [200, 409]);
  assert.equal(w.h.fundStore.data.openings.get(o.id)!.witnesses.length, 1);
  const finals = await Promise.all([w.finalize(o.id, 'SEAL-RACE-1'), w.finalize(o.id, 'SEAL-RACE-2')]);
  assert.deepEqual(finals.map(r => r.status).sort(), [200, 409]);
  const box = w.h.fundStore.data.boxes.get(b.id)!;
  assert.equal(box.sealHistory.length, 2, 'resealed exactly once');
});

test('non-cash finds are handed to an asset custodian who did not count them', async () => {
  const w = await fundWorld();
  const b = await w.box('a');
  const o = (await w.open(b.id, { sealFound: b.seal.number })).json().opening;
  assert.equal((await w.count(o.id, { n100: '2' }, { finds: { 1: { category: 'gold', description: 'Small gold chain', quantity: '1', weightGrams: 'heavy' } } })).json().error, 'invalid_denomination_count');
  const counted = await w.count(o.id, { n100: '2' }, { finds: { 1: { category: 'gold', description: 'Small gold chain', quantity: '1', weightGrams: '4.25', evidenceRef: 'IMG-SYN-GOLD-1' },
    2: { category: 'foreign_currency', description: 'USD 1 note', quantity: '2' }, 3: { category: '', description: '', quantity: '' } } });
  assert.equal(counted.json().opening.count.finds.length, 2, counted.text);
  await w.witness(o.id, w.reviewer.a, '200');
  await w.finalize(o.id);
  const valuables = [...w.h.fundStore.data.valuables.values()];
  assert.deepEqual(valuables.map(v => [v.category, v.status, v.weightMilligrams]).sort(), [['foreign_currency', 'awaiting_custody', undefined], ['gold', 'awaiting_custody', 4250]]);
  const gold = valuables.find(v => v.category === 'gold')!;
  const take = (who: string) => w.h.request('/v1/hundi/valuables/custody', who, { valuable: gold.id, registerRef: 'VR-SYN-0001' });
  assert.equal((await take(w.custodianSelf)).json().error, 'self_custody_refused');
  assert.equal((await take(w.hundi.a)).status, 403);
  assert.equal((await take(w.custodian)).json().valuable.status, 'in_custody');
  assert.equal((await take(w.custodian)).json().error, 'valuable_already_in_custody');
  assert.ok((await w.funds()).some(e => e.action === 'hundi.valuable.custody' && e.outcome === 'allowed' && e.detail?.openingId === o.id));
});

test('two-temple isolation: records, pages and actions of one temple are refused to the other, without revealing them', async () => {
  const w = await fundWorld();
  const receipt = (await w.donate('a')).json().receipt;
  const { opening, box } = await w.counted('a');
  // Temple B staff, direct references to temple A records.
  assert.equal((await w.h.request('/temple/donations/receipts/' + receipt.id, w.counter.b)).status, 403);
  assert.equal((await w.h.request('/temple/hundi/openings/' + opening.id, w.hundi.b)).status, 403);
  assert.equal((await w.h.request('/v1/hundi/openings/count', w.hundi.b, { opening: opening.id, lines: { n100: '1' } })).status, 403);
  assert.equal((await w.h.request('/v1/hundi/openings', w.hundi.b, { box: box.id, requestKey: 'iso-key-000001', sealFound: 'x-seal', sealIntact: 'yes' })).status, 403);
  assert.equal((await w.h.request('/v1/hundi/openings/witness', w.admin.b, { opening: opening.id, decision: 'attest', observedTotal: '5730' })).status, 403);
  assert.equal((await w.h.request('/v1/funds/remittances', w.accountant.b, { reference: 'ISO-1', kind: 'bank_deposit', depositedOn: w.today, amount: '501', receipts: [receipt.id] })).json().error,
    'receipt_not_found', 'temple B cannot see the receipt: it is not found in its own temple');
  // Lists show only the own temple.
  const listB = await w.h.request('/temple/donations', w.counter.b);
  assert.doesNotMatch(listB.text, new RegExp(receipt.number.replaceAll('/', '\\/')));
  assert.doesNotMatch((await w.h.request('/temple/hundi', w.hundi.b)).text, new RegExp(opening.number.replaceAll('/', '\\/')));
  // Pages a role does not hold are absent; roles without fund powers see no fund navigation.
  assert.equal((await w.h.request('/temple/donations', w.gate)).status, 404);
  assert.equal((await w.h.request('/temple/hundi', w.gate)).status, 404);
  assert.doesNotMatch((await w.h.request('/temple', w.gate)).text, /Donations and hundi/);
  assert.match((await w.h.request('/temple', w.counter.a)).text, /Donations and hundi/);
  // Cross-tenant refusals are evidenced in the actor's own temple with a digest only.
  const foreign = (await w.funds()).filter(e => e.outcome === 'denied' && e.institution === 'syn-temple-b' && e.detail?.crossTenant === true);
  assert.ok(foreign.length >= 4);
  assert.ok(foreign.every(e => e.record === undefined && typeof e.detail?.referenceDigest === 'string'));
});

test('Ministry oversight: aggregates per temple in the assignment scope only, without donor details', async () => {
  const w = await fundWorld();
  await w.donate('a', { amount: '1001', donor: { name: 'Hidden Donor Name' } });
  const page = await w.h.request('/ministry/funds', w.approver);
  assert.equal(page.status, 200, page.text);
  assert.match(page.text, /data-funds-temple="syn-temple-a"/);
  assert.doesNotMatch(page.text, /syn-temple-c/, 'district 1 approver sees district 1 only');
  assert.doesNotMatch(page.text, /Hidden Donor Name|H••• D•••/);
  const dist2 = await w.h.request('/ministry/funds', w.approverDist2);
  assert.match(dist2.text, /data-funds-temple="syn-temple-c"/);
  assert.doesNotMatch(dist2.text, /data-funds-temple="syn-temple-a"/);
  const state = await w.h.request('/ministry/funds', w.operator);
  assert.match(state.text, /data-funds-temple="syn-temple-c"/);
  assert.match(state.text, /FC-2/);
  assert.equal((await w.h.request('/ministry/funds', w.counter.a)).status, 403, 'temple staff have no Ministry view');
  const view = await w.h.funds.donations.ministryView(w.operator.split('=')[1], i => w.h.funds.hundi.openingsFor(i));
  assert.equal(view.rows.find(r => r.temple.id === 'syn-temple-a')!.donations.totalMinor, 100100);
});

test('audit lineage: an auditor traces a donation receipt and a hundi opening, including refused actions, from the evidence chain alone', async () => {
  const w = await fundWorld();
  const r = (await w.donate('a', { amount: '700' })).json().receipt;
  await w.h.request('/v1/funds/donations/donor', w.officer, { receipt: r.id, purpose: 'donor_request' });   // refused, evidenced
  await w.h.request('/v1/funds/donations/donor', w.counter.a, { receipt: r.id, purpose: 'donor_request' });
  const rem = (await w.remit('a', [r.id], '690', { reference: 'LIN-DEP-1' })).json().remittance;
  await w.h.request('/v1/funds/remittances/review', w.reviewer.a, { remittance: rem.id, decision: 'accept', reason: 'Bank short by ten rupees' });
  const trace = await w.h.request('/v1/audit/funds?ref=' + encodeURIComponent(r.number), w.auditor);
  assert.equal(trace.status, 200, trace.text);
  assert.equal(trace.json().chainOk, true);
  assert.deepEqual(trace.json().trace.events.map((e: { action: string; outcome: string }) => e.action + ':' + e.outcome),
    ['funds.donation.issue:allowed', 'funds.donor.read:denied', 'funds.donor.read:allowed', 'funds.remittance.record:allowed', 'funds.remittance.accept:allowed']);
  const { opening } = await w.counted();
  await w.witness(opening.id, w.officer, '5730');   // self witness, refused
  await w.witness(opening.id, w.reviewer.a, '5730');
  await w.finalize(opening.id);
  const hundiTrace = await w.h.request('/v1/audit/funds?ref=' + encodeURIComponent(opening.number), w.auditor);
  assert.deepEqual(hundiTrace.json().trace.events.map((e: { action: string; outcome: string }) => e.action + ':' + e.outcome),
    ['hundi.opening.start:allowed', 'hundi.count.record:allowed', 'hundi.count.witness:denied', 'hundi.count.witness:allowed', 'hundi.count.finalize:allowed', 'hundi.box.reseal:allowed']);
  const page = await w.h.request('/audit/funds?ref=' + encodeURIComponent(opening.number), w.auditor);
  assert.match(page.text, /data-funds-trail/);
  assert.equal((await w.h.request('/audit/funds?ref=NO-SUCH-REF', w.auditor)).status, 404);
  assert.equal((await w.h.request('/v1/audit/funds?ref=' + encodeURIComponent(r.number), w.counter.a)).status, 403, 'not an auditor');
  // Every fund event reaches the reporting mart through the outbox.
  const forwarded = await w.h.request('/v1/dev/mart/forward', w.auditor, {});
  assert.equal(forwarded.json().pending, 0);
  const mart = await w.h.reporting.rows();
  const fundEvents = (await w.funds()).length;
  assert.equal(mart.filter(row => /^(funds|hundi)\./.test(String(row.action))).length, fundEvents);
});

test('reviewers whose only fund power is an approval-type permission can open the pages they act on (found in Chrome)', async () => {
  const w = await fundWorld();
  const r = (await w.donate('a', { amount: '120' })).json().receipt;
  const rem = (await w.remit('a', [r.id], '100')).json().remittance;
  const { opening } = await w.counted();
  for (const url of ['/temple/donations/reconcile', '/temple/donations/remittances/' + rem.id, '/temple/hundi', '/temple/hundi/openings/' + opening.id, '/temple/donations/receipts/' + r.id]) {
    const page = await w.h.request(url, w.reviewer.a);
    assert.equal(page.status, 200, url + ' ' + page.text.slice(0, 200));
  }
  assert.match((await w.h.request('/temple/donations/remittances/' + rem.id, w.reviewer.a)).text, /data-form="remittance-accept"/);
  assert.match((await w.h.request('/temple/hundi/openings/' + opening.id, w.reviewer.a)).text, /data-form="hundi-witness"/);
  // Reading never lets them act outside their temple or reveal donors.
  assert.equal((await w.h.request('/temple/donations/remittances/' + rem.id, w.reviewer.b)).status, 403);
  assert.equal((await w.h.request('/v1/funds/donations/donor', w.reviewer.a, { receipt: r.id, purpose: 'donor_request' })).status, 403);
});

// Pre-GCP batch 5, M09-01 and M09-02: lease auctions, deeds, deposits, renewal and closure; rent revisions, SAMPLE late fees and taxes, notices,
// encroachment and the eviction-case link. Every decision is taken by a different authorised approver; money moves post balanced journal
// entries and the temple still reconciles; temple B never sees or changes temple A records; the rules are provisional (LR-9 … LR-18) and an
// approved synthetic fixture changes behaviour while production stays gated. Clock: 2027-01-10 10:00 IST (test/hospitality-world.ts).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { demoAssetCustodian, demoLogin, demoSanitationAccountant } from '../dev/demo.ts';
import { estateDefaults, estateFamily, estateRuleIds } from '../src/estate-rules.ts';
import { lifecycleWorld } from './estate-world.ts';
import { upiPaid } from './upi-helper.ts';
import { payApproved } from './refund-steps.ts';

test('M09-01 auctions: reserve and increment, independent close, failed auctions, the lease goes to the winner at no less than the winning bid', async () => {
  const x = await lifecycleWorld();
  const { w, h } = x;
  const p = await x.property();
  const open = (fields: Record<string, unknown> = {}, who = x.clerk.a, prop = p.id) => x.post('/v1/estate/auctions', who, { property: prop, reserveRent: '5000', startMonth: '2027-02', termMonths: '11', closesOn: '2027-01-20', purpose: 'Pooja articles shop', ...fields });
  for (const [f, err] of [[{ reserveRent: '0' }, 'invalid_reserve'], [{ closesOn: '2027-03-30' }, 'invalid_closing_day'], [{ startMonth: '2026-12' }, 'invalid_start_month']] as const) assert.equal((await open(f)).json().error, err);
  assert.equal((await open({}, x.accountant)).status, 403, 'the accountant does not open auctions');
  const auction = (await w.ok(open())).record;
  assert.match(auction.number, /\/AUC\/000001$/); assert.equal(auction.status, 'open');
  assert.equal((await open()).json().error, 'auction_already_open', 'one open auction per property');
  // No lease can be proposed while the auction is open.
  const proposeBody = { property: p.id, lesseeName: 'Synthetic Bidder Two', lesseeKind: 'individual', purpose: 'Pooja articles shop', rent: '5300', startMonth: '2027-02', termMonths: '11', dueDay: '5' };
  assert.equal((await x.post('/v1/estate/leases', x.clerk.a, proposeBody)).json().error, 'auction_open');
  // Bids: the reserve, then the increment (5 % proposed, LR-9).
  const bid = (bidderName: string, amount: string, who = x.clerk.a) => x.post('/v1/estate/auctions/bids', who, { auction: auction.id, bidderName, amount, bidderPhone: '9000011111' });
  assert.equal((await bid('Synthetic Bidder One', '4999')).json().error, 'bid_below_reserve');
  await w.ok(bid('Synthetic Bidder One', '5000'));
  const low = await bid('Synthetic Bidder Two', '5200');
  assert.equal(low.json().error, 'bid_below_increment');
  await w.ok(bid('Synthetic Bidder Two', '5300'));
  assert.equal((await bid('Synthetic Bidder One', '9999', x.clerk.b)).status, 403, 'temple B cannot bid on temple A auctions');
  const drawer = await w.ok(h.request('/v1/estate/record?id=' + auction.id, x.approver.a), 200);
  assert.equal(drawer.record.data.bids.length, 2); assert.equal(drawer.record.data.bids[0].phone, '••••••1111', 'bidder phones are masked');
  // Close: not the clerk, not someone who opened it; a different appointed administrator closes it.
  assert.equal((await h.request('/v1/estate/auctions/close', x.clerk.a, { auction: auction.id, decision: 'close', reason: 'Bids closed' })).status, 403);
  const own = (await w.ok(open({}, x.selfClerk, (await x.property({}, x.selfClerk)).id))).record;
  const selfClose = await h.request('/v1/estate/auctions/close', x.selfApprover, { auction: own.id, decision: 'close', reason: 'Bids closed' });
  assert.equal(selfClose.status, 403); assert.equal(selfClose.json().error, 'self_review_refused');
  const closed = await w.ok(h.request('/v1/estate/auctions/close', x.approver.a, { auction: auction.id, decision: 'close', reason: 'Highest bid accepted' }), 200);
  assert.equal(closed.auction.status, 'awarded'); assert.equal(closed.auction.data.winner.name, 'Synthetic Bidder Two'); assert.equal(closed.auction.data.winner.amountMinor, 530000);
  assert.equal((await h.request('/v1/estate/auctions/close', x.approver.a, { auction: auction.id, decision: 'close', reason: 'Again' })).json().error, 'auction_already_decided');
  // A lone bidder: the auction fails (minimum two bidders proposed).
  const lone = (await w.ok(open({}, x.clerk.a, (await x.property()).id))).record;
  await w.ok(x.post('/v1/estate/auctions/bids', x.clerk.a, { auction: lone.id, bidderName: 'Synthetic Lone Bidder', amount: '6000' }));
  assert.equal((await w.ok(h.request('/v1/estate/auctions/close', x.approver.a, { auction: lone.id, decision: 'close', reason: 'Closing day reached' }), 200)).auction.status, 'failed');
  // The lease: only to the winner, only through the auction, at no less than the winning bid.
  assert.equal((await x.post('/v1/estate/leases', x.clerk.a, proposeBody)).json().error, 'auction_award_pending');
  assert.equal((await x.post('/v1/estate/leases', x.clerk.a, { ...proposeBody, auction: auction.id, lesseeName: 'Synthetic Bidder One' })).json().error, 'lessee_not_auction_winner');
  assert.equal((await x.post('/v1/estate/leases', x.clerk.a, { ...proposeBody, auction: auction.id, rent: '5250' })).json().error, 'rent_below_winning_bid');
  const won = (await w.ok(x.post('/v1/estate/leases', x.clerk.a, { ...proposeBody, auction: auction.id }))).lease;
  assert.equal(won.auctionId, auction.id);
  const after = await w.ok(h.request('/v1/estate/record?id=' + auction.id, x.clerk.a), 200);
  assert.equal(after.record.status, 'converted'); assert.equal(after.record.data.leaseNumber, won.number);
  // Evidence never carries bidder names or phones.
  const ev = (await x.events()).filter(e => e.action.startsWith('estate.auction'));
  assert.ok(ev.some(e => e.action === 'estate.auction.awarded' && e.outcome === 'allowed'));
  assert.ok(ev.some(e => e.outcome === 'denied' && e.reason === 'bid_below_increment'));
  assert.ok(!JSON.stringify(ev).includes('Synthetic Bidder') && !JSON.stringify(ev).includes('9000011111'));
});

test('M09-01 deeds, deposits, renewal and closure: deposit settles arrears, the refund is paid by someone else, the temple reconciles', async () => {
  const x = await lifecycleWorld();
  const { w, h } = x;
  const { l } = await x.lease();
  // Deed: once per lease, the SAMPLE stamp duty is shown for checking (5 % of a year's rent proposed).
  const hash = 'a'.repeat(64);
  assert.equal((await x.post('/v1/estate/deeds', x.clerk.a, { lease: l.id, deedNumber: 'SYN-DEED-1', executedOn: '2027-02-01', stampDuty: '2700', documentHash: hash })).json().error, 'invalid_execution_date');
  const deed = (await w.ok(x.post('/v1/estate/deeds', x.clerk.a, { lease: l.id, deedNumber: 'SYN-DEED-1', executedOn: '2026-10-28', registrationOffice: 'Synthetic sub-registrar', registrationNumber: 'SYN-REG-77', stampDuty: '2700', documentHash: hash }))).deed;
  assert.equal(deed.data.sampleStampDutyMinor, 270000); assert.equal(deed.data.stampDutyCheck, 'matches_sample');
  assert.equal((await x.post('/v1/estate/deeds', x.clerk.a, { lease: l.id, deedNumber: 'SYN-DEED-2', executedOn: '2026-10-28', stampDuty: '1', documentHash: hash })).json().error, 'deed_already_recorded');
  assert.equal((await w.ok(h.request('/v1/estate/lease?id=' + l.id, x.clerk.a), 200)).lease.deed.number, 'SYN-DEED-1');
  // Deposit: 3 months' rent (LR-11 proposed), received by the accountant as a liability (not income).
  const dep = (await w.ok(x.post('/v1/estate/deposits', x.clerk.a, { lease: l.id }))).deposit;
  assert.equal(dep.data.amountMinor, 1350000);
  assert.equal((await x.post('/v1/estate/deposits/receive', x.clerk.a, { deposit: dep.id, mode: 'cash' })).status, 403, 'the clerk does not receive money');
  const held = (await w.ok(x.post('/v1/estate/deposits/receive', x.accountant, { deposit: dep.id, mode: 'bank-transfer', reference: 'SYN-NEFT-DEP-1' }))).deposit;
  assert.equal(held.status, 'held');
  let rec = await x.recon();
  assert.equal(rec.books.depositsHeldMinor, 1350000); assert.equal(rec.reconciled, true, JSON.stringify(rec.exceptions));
  // Demands: November paid, December and January outstanding (9,000).
  const nov = await x.demand(l.id, '2026-11'); await x.demand(l.id, '2026-12'); await x.demand(l.id, '2027-01');
  await w.ok(x.post('/v1/estate/receipts', x.accountant, { demand: nov.id, amount: '4500', mode: 'cash' }));
  // Renewal window (3 months before the end, 2027-10) is not open yet.
  assert.equal((await x.post('/v1/estate/renewals', x.clerk.a, { lease: l.id, months: '12', rent: '4800', reason: 'Renewal for another year' })).json().error, 'renewal_window_not_open');
  // Closure by surrender after January, requested by demo-operator as clerk; approved by a different appointed administrator.
  assert.equal((await x.post('/v1/estate/closures', x.selfClerk, { lease: l.id, kind: 'expiry', lastMonth: '2027-01', reason: 'Lessee leaves' })).json().error, 'expiry_is_end_of_term');
  const closure = (await w.ok(x.post('/v1/estate/closures', x.selfClerk, { lease: l.id, kind: 'surrender', lastMonth: '2027-01', reason: 'Lessee surrenders the shop' }))).closure;
  assert.equal((await x.post('/v1/estate/closures', x.clerk.a, { lease: l.id, kind: 'surrender', lastMonth: '2027-01', reason: 'Second request' })).json().error, 'closure_already_open');
  const selfDecide = await h.request('/v1/estate/closures/decide', x.selfApprover, { closure: closure.id, decision: 'approve', reason: 'Approve closure' });
  assert.equal(selfDecide.json().error, 'self_review_refused');
  const decided = await w.ok(h.request('/v1/estate/closures/decide', x.approver.a, { closure: closure.id, decision: 'approve', reason: 'Surrender accepted' }), 200);
  assert.equal(decided.lease.status, 'closed'); assert.equal(decided.lease.endMonth, '2027-01'); assert.equal(decided.lease.schedule.length, 3);
  assert.equal(decided.closure.data.depositAdjustedMinor, 900000); assert.equal(decided.closure.data.refundDueMinor, 450000); assert.equal(decided.closure.data.arrearsAfterMinor, 0);
  assert.equal((await w.ok(h.request('/v1/estate/property?id=' + l.propertyId, x.clerk.a), 200)).property.status, 'vacant');
  const demands = (await w.ok(h.request('/v1/estate/lease?id=' + l.id, x.clerk.a), 200)).demands;
  assert.ok(demands.every((d: { status: string }) => d.status === 'paid'), 'arrears settled from the deposit');
  assert.equal((await x.post('/v1/estate/demands', x.clerk.a, { lease: l.id, period: '2027-01' })).json().error, 'lease_not_active');
  // Refund: never by the person who requested the closure (LR-11); a different accountant pays it once.
  const refused = await x.post('/v1/estate/deposits/refund', x.accountant, { deposit: dep.id, mode: 'cash' });
  assert.equal(refused.json().error, 'refund_by_closure_requester');
  const refundKey = w.next('ref');
  // Every refund ends with the EO: the first attempt records the request; the finance approver checks and the EO approves; then it is paid.
  const refunded = (await w.ok(payApproved(h, () => h.request('/v1/estate/deposits/refund', x.accountant2, { deposit: dep.id, requestKey: refundKey, mode: 'bank-transfer', reference: 'SYN-NEFT-REF-1' })))).deposit;
  assert.equal(refunded.status, 'refunded'); assert.equal(refunded.data.refundedMinor, 450000);
  assert.equal((await h.request('/v1/estate/deposits/refund', x.accountant2, { deposit: dep.id, requestKey: refundKey, mode: 'bank-transfer', reference: 'SYN-NEFT-REF-1' })).json().replayed, true);
  rec = await x.recon();
  assert.equal(rec.books.depositsHeldMinor, 0); assert.equal(rec.reconciled, true, JSON.stringify(rec.exceptions));
  // The adjustment receipts are real receipts (verifiable) of mode deposit-adjustment.
  const lv = await w.ok(h.request('/v1/estate/lease?id=' + l.id, x.clerk.a), 200);
  assert.equal(lv.receipts.filter((r: { mode: string }) => r.mode === 'deposit-adjustment').length, 2);
  assert.equal(lv.reconciliation.reconciled, true, JSON.stringify(lv.reconciliation.exceptions));

  // Renewal of a lease ending in February 2027 (window open from December 2026): escalation capped at 10 %, approved by someone else.
  const { l: ending } = await x.lease({ startMonth: '2026-03', termMonths: '12' });
  assert.equal((await x.post('/v1/estate/renewals', x.clerk.a, { lease: ending.id, months: '12', rent: '5000', reason: 'Renewal for another year' })).json().error, 'escalation_above_limit');
  const renewal = (await w.ok(x.post('/v1/estate/renewals', x.clerk.a, { lease: ending.id, months: '12', rent: '4860', reason: 'Renewal for another year at 8 %' }))).record;
  assert.equal(renewal.data.fromMonth, '2027-03'); assert.equal(renewal.data.toMonth, '2028-02');
  const ok = await w.ok(h.request('/v1/estate/renewals/decide', x.approver.a, { renewal: renewal.id, decision: 'approve', reason: 'Renewal approved' }), 200);
  assert.equal(ok.lease.endMonth, '2028-02'); assert.equal(ok.lease.schedule.length, 24); assert.equal(ok.lease.schedule[12].rentMinor, 486000);
  assert.equal((await h.request('/v1/estate/renewals/decide', x.approver.a, { renewal: renewal.id, decision: 'approve', reason: 'Again' })).json().error, 'renewal_already_decided');
});

test('M09-02 revisions, SAMPLE late fees and taxes, notices, encroachment and the eviction-case link', async () => {
  const x = await lifecycleWorld();
  const { w, h } = x;
  const { l } = await x.lease({ startMonth: '2026-01', termMonths: '24' });
  const d1 = await x.demand(l.id, '2026-10');
  // Revision: at least 12 months after the start (2027-01), at most 15 %, only for months not yet demanded.
  assert.equal((await x.post('/v1/estate/revisions', x.clerk.a, { lease: l.id, fromMonth: '2026-12', rent: '4900', reason: 'Market revision' })).json().error, 'revision_too_soon');
  assert.equal((await x.post('/v1/estate/revisions', x.clerk.a, { lease: l.id, fromMonth: '2027-02', rent: '6000', reason: 'Market revision' })).json().error, 'revision_above_limit');
  const rev = (await w.ok(x.post('/v1/estate/revisions', x.clerk.a, { lease: l.id, fromMonth: '2027-02', rent: '5000', reason: 'Market revision of 11 %' }))).record;
  assert.equal((await h.request('/v1/estate/revisions/decide', x.clerk.a, { revision: rev.id, decision: 'approve', reason: 'ok' })).status, 403);
  const applied = await w.ok(h.request('/v1/estate/revisions/decide', x.approver.a, { revision: rev.id, decision: 'approve', reason: 'Revision approved' }), 200);
  assert.equal(applied.lease.schedule.find((s: { period: string }) => s.period === '2027-02').rentMinor, 500000);
  assert.equal(applied.lease.schedule.find((s: { period: string }) => s.period === '2027-01').rentMinor, undefined);
  // SAMPLE late fee: the October demand is 97 days past due (due 2026-10-05) → step 3 at 30 days; 2 % of 4,500 = 90.
  const fee = (await w.ok(x.post('/v1/estate/charges/late-fee', x.clerk.a, { demand: d1.id }))).charge;
  assert.equal(fee.data.kind, 'late_fee'); assert.equal(fee.data.sample, true); assert.equal(fee.data.amountMinor, 9000); assert.equal(fee.data.step, 3);
  assert.equal((await x.post('/v1/estate/charges/late-fee', x.clerk.a, { demand: d1.id })).json().error, 'charge_already_recorded', 'once per step');
  const jan = await x.demand(l.id, '2027-01');
  assert.equal((await x.post('/v1/estate/charges/late-fee', x.clerk.a, { demand: jan.id })).json().error, 'not_overdue_enough');
  // SAMPLE tax on a shop demand: 18 % → 810; agricultural land is not taxed by the proposed rule.
  const tax = (await w.ok(x.post('/v1/estate/charges/tax', x.clerk.a, { demand: jan.id }))).charge;
  assert.equal(tax.data.amountMinor, 81000);
  const land = await x.lease({ startMonth: '2026-12', termMonths: '12' });
  await w.ok(h.request('/v1/estate/properties', x.clerk.a, { requestKey: w.next('p'), reference: 'SYN-LAND-1', name: 'Paddy field', kind: 'agricultural-land', location: 'Survey 9' }));
  assert.ok(land);
  // Charges are paid by the accountant (part payment allowed), and the temple reconciles with charges in the receivable.
  let rec = await x.recon();
  assert.equal(rec.books.taxPayableMinor, 81000); assert.equal(rec.books.lateFeeIncomeMinor, 9000); assert.equal(rec.reconciled, true, JSON.stringify(rec.exceptions));
  await w.ok(x.post('/v1/estate/charges/pay', x.accountant, { charge: tax.id, amount: '500', mode: 'cash' }));
  assert.equal((await x.post('/v1/estate/charges/pay', x.accountant, { charge: tax.id, amount: '400', mode: 'cash' })).json().error, 'over_allocation');
  const paid = (await w.ok(x.post('/v1/estate/charges/pay', x.accountant, { charge: tax.id, amount: '310', mode: 'upi', reference: await upiPaid(x.h, x.accountant, '310') }))).charge;
  assert.equal(paid.status, 'paid');
  rec = await x.recon();
  assert.equal(rec.reconciled, true, JSON.stringify(rec.exceptions));
  // Notices: arrears (30 days past due, proposed) once per lease and month; simulated dispatch and acknowledgement.
  const notice = (await w.ok(x.post('/v1/estate/notices', x.clerk.a, { kind: 'arrears', lease: l.id }))).notice;
  assert.match(notice.number, /\/NTC\/000001$/); assert.equal(notice.data.arrearsMinor, 450000); assert.match(notice.data.templateState, /engineering draft/);
  assert.equal((await x.post('/v1/estate/notices', x.clerk.a, { kind: 'arrears', lease: l.id })).json().error, 'notice_already_recorded');
  const ack0 = await x.post('/v1/estate/notices/delivery', x.clerk.a, { notice: notice.id, step: 'acknowledge' });
  assert.equal(ack0.json().error, 'notice_already_decided', 'acknowledged only after dispatch');
  await w.ok(x.post('/v1/estate/notices/delivery', x.clerk.a, { notice: notice.id, step: 'dispatch', mode: 'registered-post', reference: 'SYN-RPAD-0001' }));
  const ack = (await w.ok(x.post('/v1/estate/notices/delivery', x.clerk.a, { notice: notice.id, step: 'acknowledge', on: '2027-01-10' }))).notice;
  assert.equal(ack.status, 'acknowledged'); assert.equal(ack.data.dispatch.simulated, true);
  // Encroachment: reported with a photo hash, a notice gives 15 days (proposed), linked to a governance case, resolved by an approver.
  const p = await x.property();
  const enc = (await w.ok(x.post('/v1/estate/encroachments', x.clerk.a, { property: p.id, location: 'North compound wall', description: 'A tea stall built against the north wall', extentSqm: '6', photoHash: 'b'.repeat(64) }))).encroachment;
  const encNotice = (await w.ok(x.post('/v1/estate/notices', x.clerk.a, { kind: 'encroachment', encroachment: enc.id }))).notice;
  assert.equal(encNotice.data.complyBy, '2027-01-25');
  assert.equal((await w.ok(h.request('/v1/estate/record?id=' + enc.id, x.clerk.a), 200)).record.status, 'notice_issued');
  assert.equal((await h.request('/v1/estate/encroachments/resolve', x.approver.a, { encroachment: enc.id, outcome: 'referred', reason: 'Not removed' })).json().error, 'case_link_required');
  assert.equal((await x.post('/v1/estate/cases/link', x.clerk.a, { record: enc.id, caseNumber: 'SYN/GOV/NOPE' })).json().error, 'case_not_found');
  const temple = h.registryStore.temples.get('syn-temple-a')!;
  await h.hospitalityStore.transact(async tx => { await tx.insert('govCases', { id: randomUUID(), number: 'SYN/EVC/000001', seq: 1, institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope,
    requestKey: 'gov-seed-1', status: 'routed', kind: 'eviction', subject: 'Synthetic eviction case' } as never); });
  const linked = (await w.ok(x.post('/v1/estate/cases/link', x.clerk.a, { record: enc.id, caseNumber: 'SYN/EVC/000001' }))).record;
  assert.equal(linked.data.evictionCase.caseNumber, 'SYN/EVC/000001');
  assert.equal((await x.post('/v1/estate/cases/link', x.clerk.b, { record: enc.id, caseNumber: 'SYN/EVC/000001' })).status, 403, 'temple B cannot touch it');
  const resolved = (await w.ok(h.request('/v1/estate/encroachments/resolve', x.approver.a, { encroachment: enc.id, outcome: 'referred', reason: 'Referred to the eviction case' }), 200)).encroachment;
  assert.equal(resolved.status, 'resolved');
  // Evidence: no lessee or devotee text, the encroachment description stays out.
  const ev = await x.events();
  assert.ok(!JSON.stringify(ev).includes('tea stall'));
  assert.ok(ev.some(e => e.action === 'estate.revision.approve'));
});

test('M09 rules and gate: proposed values with rationale and approver; a synthetic fixture changes behaviour; production refuses activation; module gate', async () => {
  // Every LR rule has a title, rule text, rationale and approver; parameters validate.
  for (const r of estateFamily.rules) { assert.ok(r.title && r.rule && r.approver, r.id); if (Number(r.id.slice(3)) >= 9) assert.ok(r.rationale, r.id); }
  assert.deepEqual(estateFamily.validate('LR-9', { minimumBidders: '0' }), { error: 'invalid_parameters', field: 'minimumBidders' });
  assert.equal(estateFamily.settings([], false).policy.source, 'demo-default');
  assert.deepEqual(estateFamily.settings([], true).missing, estateRuleIds);
  assert.equal(estateDefaults.deedBeforeFirstDemand, false);
  const x = await lifecycleWorld();
  const { w, h } = x;
  // A synthetic fixture for LR-10 (deed before the first demand) through the Ministry rule path changes behaviour locally (labelled synthetic).
  w.minute();
  const decider = await h.signIn(demoLogin, 'registry-approver@state');
  const v = (await w.ok(h.request('/v1/hospitality/rules/propose', w.operator, { rule: 'LR-10', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for LR-10 (local verification only).',
    reason: 'Synthetic fixture', parameters: { deedBeforeFirstDemand: 'true', sampleStampDutyPercent: '5' } }))).version;
  assert.equal(v.parameters.deedBeforeFirstDemand, true);
  assert.equal((await h.request('/v1/hospitality/rules/propose', w.operator, { rule: 'LR-9', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for LR-9 (local verification only).',
    reason: 'Synthetic fixture', parameters: { minimumBidders: '0' } })).json().error, 'invalid_parameters');
  await w.ok(h.request('/v1/hospitality/rules/review', w.approver, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
  await w.ok(h.request('/v1/hospitality/rules/decide', decider, { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/LR-10', orderDate: w.today,
    authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision' }), 200);
  const { l } = await x.lease();
  assert.equal((await x.post('/v1/estate/demands', x.clerk.a, { lease: l.id, period: '2026-11' })).json().error, 'deed_not_recorded');
  await w.ok(x.post('/v1/estate/deeds', x.clerk.a, { lease: l.id, deedNumber: 'SYN-DEED-9', executedOn: '2026-10-30', stampDuty: '2700', documentHash: 'c'.repeat(64) }));
  await w.ok(x.post('/v1/estate/demands', x.clerk.a, { lease: l.id, period: '2026-11' }));
  const overview = await w.ok(h.request('/v1/estate', x.clerk.a), 200);
  assert.equal(overview.rules.sources['LR-10'].state, 'approved-synthetic-fixture'); assert.equal(overview.rules.productionReady, false);
  // Module gate: a suspended temple refuses lease decisions (temple B, district 2).
  const change = await w.ok(h.request('/v1/hospitality/module/propose', w.operator, { temple: 'syn-temple-b', module: 'estate', state: 'suspended', reason: 'Synthetic suspension' }));
  await w.ok(h.request('/v1/hospitality/module/decide', w.approver, { change: change.change.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  const pb = (await w.ok(h.request('/v1/estate/properties', x.clerk.b, { requestKey: w.next('p'), reference: 'SYN-B-1', name: 'Shop B', kind: 'shop', location: 'Temple B street' }))).property;
  const lb = (await w.ok(h.request('/v1/estate/leases', x.clerk.b, { property: pb.id, requestKey: w.next('l'), lesseeName: 'Synthetic B Lessee', rent: '1000', startMonth: '2026-12', termMonths: '6', purpose: 'Shop' }))).lease;
  const blocked = await h.request('/v1/estate/leases/decide', x.approver.b, { lease: lb.id, decision: 'approve', reason: 'Approve while suspended' });
  assert.equal(blocked.status, 409); assert.equal(blocked.json().error, 'estate_module_not_active');
});

test('M09-03 activation gate: in production the estate module cannot be activated until every LR rule has a departmental decision', async () => {
  const { memoryHospitality } = await import('../dev/hospitality.ts');
  const { fixtureTemples, memoryRegistry } = await import('../dev/registry.ts');
  const { assignmentFor, temples } = await import('../dev/roster.ts');
  const { memoryEvidence } = await import('../src/evidence.ts');
  const { makeHospitalityServices } = await import('../src/hospitality-services.ts');
  const evidence = memoryEvidence();
  const registry = memoryRegistry(evidence, fixtureTemples());
  const store = memoryHospitality(evidence, registry.serial);
  const [A] = temples;
  const actors: Record<string, unknown> = {
    operator: { personId: 'syn-operator', assignment: assignmentFor('registry-operator', { institution: 'syn-state' }), synthetic: true },
    approver: { personId: 'syn-approver', assignment: assignmentFor('registry-approver', { institution: 'syn-state', jurisdiction: A.jurisdiction }), synthetic: true },
  };
  const h = makeHospitalityServices(store, { activeActor: async (s: string) => actors[s] as never }, { registry, production: true, clock: () => new Date('2027-01-10T04:30:00Z') });
  const change = await h.accommodation.core.proposeModule('operator', { temple: A.institution, module: 'estate', state: 'active', reason: 'Synthetic production check' });
  const has = (reason: string) => (e: unknown) => String((e as Error).message).includes(reason) || JSON.stringify(e).includes(reason);
  await assert.rejects(h.accommodation.core.decideModule('approver', { change: change.id, decision: 'approve', reason: 'Synthetic' }), has('estate_rules_pending'));
  assert.ok((await evidence.all()).some(e => e.reason === 'estate_rules_pending'), 'refusal evidenced');
});

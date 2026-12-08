// Module 16: tender publication, sealed bids, opening, conflicts, evaluation and the documented award with distinct signers (TW-1 … TW-6).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoTenderPanel } from '../dev/demo.ts';
import { tendersWorld } from './tenders-world.ts';

type Reply = { status: number; text: string; json: () => Record<string, any> };
const refused = async (reply: Promise<Reply> | Reply, status: number, reason: string) => { const r = await reply; assert.equal(r.status, status, r.text); assert.equal(r.json().error, reason, r.text); };

test('publication needs a routed, sanctioned estimate within the sanctioner\'s authority and a long enough bid period', async () => {
  const { ok, req, who, create, day } = await tendersWorld();
  const t = await create();
  await refused(req('/v1/tenders/publish', await who.officer(), { tender: t.id }), 409, 'tender_not_sanctioned');
  await refused(req('/v1/tenders/sanction', await who.sanction(), { tender: t.id, decision: 'approve', reason: 'Synthetic sanction' }), 409, 'tender_not_routed');
  await ok(req('/v1/tenders/route', await who.officer(), { tender: t.id }), 200);
  await refused(req('/v1/tenders/sanction', await who.officer(), { tender: t.id, decision: 'approve', reason: 'Synthetic sanction' }), 403, 'permission_denied');
  const returned = await ok(req('/v1/tenders/sanction', await who.sanction(), { tender: t.id, decision: 'return', reason: 'Synthetic: revise the due date' }), 200);
  assert.equal(returned.tender.status, 'draft');
  await ok(req('/v1/tenders/revise', await who.officer(), { tender: t.id, bidDueDay: day(3), bidDueTime: '15:00', reason: 'Synthetic: shorter bid period' }), 200);
  await ok(req('/v1/tenders/route', await who.officer(), { tender: t.id }), 200);
  await ok(req('/v1/tenders/sanction', await who.sanction(), { tender: t.id, decision: 'approve', reason: 'Synthetic sanction' }), 200);
  await refused(req('/v1/tenders/publish', await who.officer(), { tender: t.id }), 409, 'bid_period_too_short');
  // An estimate above the sanctioner's instrument is refused (the instrument limit is ₹50,000).
  const big = await create({ code: 'TND-9', items: 'BIG; Large work; cum; 1000; 2000' });
  await ok(req('/v1/tenders/route', await who.officer(), { tender: big.id }), 200);
  const r = await req('/v1/tenders/sanction', await who.sanction(), { tender: big.id, decision: 'approve', reason: 'Synthetic sanction' });
  assert.equal(r.status, 403, r.text);
});

test('bids are sealed until the opening; vendors must be verified, not debarred and in category; duplicate and late bids are refused', async () => {
  const x = await tendersWorld();
  const { ok, req, who, day } = x;
  const t = await x.published();
  const v1 = await x.vendor(1), v2 = await x.vendor(2);
  const unverified = (await ok(req('/v1/tenders/vendors', await who.officer(), { requestKey: x.w.next('ven'), name: 'Unverified Traders', registrationRef: 'SYN-REG-7777', city: 'Hassan', categories: 'works' }))).vendor;
  await refused(x.bid(t, unverified.id), 409, 'vendor_not_verified');
  const goods = await x.vendor(4, 'a', 'goods');
  await refused(x.bid(t, goods), 409, 'vendor_category_mismatch');
  await refused(x.bid(t, v1, 1, { emdAmount: 1 }), 400, 'emd_below_required');
  const first = await ok(x.bid(t, v1, 1));
  assert.deepEqual(first.bid.rates, [], 'the bid is returned sealed');
  assert.equal(first.bid.totalMinor, null);
  await refused(x.bid(t, v1, 0.9), 409, 'bid_already_received');
  // Same request key and body: a replay, not a second bid.
  const key = x.w.next('bid');
  const a = await req('/v1/tenders/bids', await who.officer(), { tender: t.id, vendor: v2, requestKey: key, rates: { PLINTH: '1900', PAINT: '95' }, emdReference: 'DD-100001', emdAmount: t.emdMinor / 100 });
  assert.equal(a.status, 201, a.text);
  const b = await req('/v1/tenders/bids', await who.officer(), { tender: t.id, vendor: v2, requestKey: key, rates: { PLINTH: '1900', PAINT: '95' }, emdReference: 'DD-100001', emdAmount: t.emdMinor / 100 });
  assert.equal(b.status, 200);
  assert.equal(b.json().replayed, true);
  await refused(req('/v1/tenders/bids', await who.officer(), { tender: t.id, vendor: v2, requestKey: key, rates: { PLINTH: '1800', PAINT: '95' }, emdReference: 'DD-100001', emdAmount: t.emdMinor / 100 }), 409, 'request_key_reused');
  // Sealed before the opening: panel members and officers see the bids but no rates or totals.
  const sealed = await x.detail(t.id, await who.panel(0, t.code));
  assert.equal(sealed.sealed, true);
  for (const bid of sealed.bids) { assert.deepEqual(bid.rates, [], 'no rates before the opening'); assert.equal(bid.totalMinor, null); }
  // Withdrawal before the due time, then the due time passes.
  const withdrawn = await ok(req('/v1/tenders/bids/withdraw', await who.officer(), { bid: a.json().bid.id, reason: 'Synthetic withdrawal' }), 200);
  assert.equal(withdrawn.bid.status, 'withdrawn');
  await refused(req('/v1/tenders/open', await who.officer(), { tender: t.id, present: demoTenderPanel.slice(0, 2).join('\n') }), 409, 'opening_before_due_time');
  await x.at(day(9), '16:00');
  await refused(x.bid(t, v2, 0.95), 409, 'bid_after_due_time');
});

test('the opening needs the panel quorum; recusal, declarations and independent evaluations are enforced before the report is final', async () => {
  const x = await tendersWorld();
  const { ok, req, who } = x;
  const t = await x.published();
  const v = [await x.vendor(1), await x.vendor(2), await x.vendor(3)];
  const bids: { id: string }[] = [];
  for (const [i, f] of [1, 0.9, 1.1].entries()) bids.push((await ok(x.bid(t, v[i]!, f))).bid);
  await x.at(t.bidDueAt.slice(0, 10), '15:30');
  await refused(req('/v1/tenders/open', await who.officer(), { tender: t.id, present: demoTenderPanel[0]! }), 409, 'panel_quorum_not_met');
  await refused(req('/v1/tenders/open', await who.officer(), { tender: t.id, present: demoTenderPanel[0]! + '\n' + 'demo-nobody' }), 409, 'not_on_panel');
  await refused(req('/v1/tenders/open', await who.exec(), { tender: t.id, present: demoTenderPanel.slice(0, 2).join('\n') }), 403, 'permission_denied');
  const opened = await ok(req('/v1/tenders/open', await who.officer(), { tender: t.id, present: demoTenderPanel.slice(0, 2).join('\n') }), 200);
  assert.equal(opened.tender.status, 'opened');
  const view = await x.detail(t.id, await who.panel(0, t.code));
  assert.equal(view.sealed, false);
  assert.equal(view.bids.length, 3);
  // A declaration is required before evaluating; a recused member cannot evaluate; the officer who prepared cannot evaluate.
  await refused(req('/v1/tenders/evaluations', await who.panel(0, t.code), { tender: t.id, bid: bids[0]!.id, qualified: 'true', reason: 'Synthetic evaluation' }), 409, 'declaration_required');
  await ok(req('/v1/tenders/conflicts', await who.panel(1, t.code), { tender: t.id, conflicted: 'true', note: 'Relative of one bidder' }), 200);
  await refused(req('/v1/tenders/conflicts', await who.panel(1, t.code), { tender: t.id, conflicted: 'false', note: 'Changed my mind' }), 409, 'already_declared');
  await refused(req('/v1/tenders/evaluations', await who.panel(1, t.code), { tender: t.id, bid: bids[0]!.id, qualified: 'true', reason: 'Synthetic evaluation' }), 409, 'recused');
  await x.declare(t, [0, 2, 3]);
  await refused(req('/v1/tenders/evaluations', await who.officer(), { tender: t.id, bid: bids[0]!.id, qualified: 'true', reason: 'Synthetic evaluation' }), 403, 'permission_denied');
  await x.evaluate(t, bids[0]!.id, true, [0]);
  await refused(req('/v1/tenders/evaluations', await who.panel(0, t.code), { tender: t.id, bid: bids[0]!.id, qualified: 'false', reason: 'Synthetic second look' }), 409, 'already_evaluated');
  // A panel member of another tender code has no say on this one.
  await refused(req('/v1/tenders/evaluations', await who.panel(2, 'TND-2'), { tender: t.id, bid: bids[1]!.id, qualified: 'true', reason: 'Synthetic evaluation' }), 403, 'permission_denied');
  await refused(req('/v1/tenders/evaluations/finalise', await who.panel(0, t.code), { tender: t.id }), 409, 'evaluations_incomplete');
  await x.evaluate(t, bids[0]!.id, true, [2]);
  await x.evaluate(t, bids[1]!.id, true, [0, 2]);
  await x.evaluate(t, bids[2]!.id, false, [0, 2]);
  const fin = await ok(req('/v1/tenders/evaluations/finalise', await who.panel(0, t.code), { tender: t.id }), 200);
  assert.equal(fin.tender.status, 'evaluated');
  assert.equal(fin.tender.report.recommended.bidId, bids[1]!.id, 'the lowest qualified bid is recommended');
  assert.match(fin.tender.report.checksum, /^[a-f0-9]{64}$/);
});

test('the award needs signers bound to the tender, with an instrument covering the value, distinct from each other; low competition and over-estimate awards are controlled', async () => {
  const x = await tendersWorld();
  const { ok, req, who } = x;
  const e = await x.evaluated();
  const t = e.tender;
  await refused(req('/v1/tenders/award', await who.officer(), { tender: t.id, decision: 'approve', reason: 'Synthetic award' }), 403, 'permission_denied');
  await refused(req('/v1/tenders/award', await who.panel(0, t.code), { tender: t.id, decision: 'approve', reason: 'Synthetic award' }), 403, 'permission_denied');
  // A sanctioner assigned to another tender code, and one whose instrument is below the value.
  await refused(req('/v1/tenders/award', await who.signer(0, 'TND-2'), { tender: t.id, decision: 'approve', reason: 'Synthetic award' }), 403, 'permission_denied');
  const small = await req('/v1/tenders/award', await who.signer(2, t.code), { tender: t.id, decision: 'approve', reason: 'Synthetic award' });
  assert.equal(small.status, 403, small.text);
  const first = await ok(req('/v1/tenders/award', await who.signer(0, t.code), { tender: t.id, decision: 'approve', reason: 'Synthetic award approval' }), 200);
  assert.equal(first.tender.status, 'awarded', 'one signer below the two-signer value (TW-6)');
  assert.match(first.tender.award.number, /./);
  await refused(req('/v1/tenders/award', await who.signer(1, t.code), { tender: t.id, decision: 'approve', reason: 'Synthetic award approval' }), 409, 'tender_not_evaluated');
});

test('above the two-signer value two different sanctioners sign; the same one cannot sign twice and a rejection cancels', async () => {
  const x = await tendersWorld();
  const { ok, req, who } = x;
  await x.rule('TW-6', { twoSignersAboveMinor: 1000, maxAboveEstimatePercent: 10, signerNotEvaluator: true });
  const e = await x.evaluated({ code: 'TND-3' });
  const t = e.tender;
  const first = await ok(req('/v1/tenders/award', await who.signer(0, t.code), { tender: t.id, decision: 'approve', reason: 'Synthetic first signature' }), 200);
  assert.equal(first.tender.status, 'evaluated');
  assert.equal(first.tender.award.signatures.length, 1);
  await refused(req('/v1/tenders/award', await who.signer(0, t.code), { tender: t.id, decision: 'approve', reason: 'Synthetic second signature' }), 409, 'already_signed');
  const second = await ok(req('/v1/tenders/award', await who.signer(1, t.code), { tender: t.id, decision: 'approve', reason: 'Synthetic second signature' }), 200);
  assert.equal(second.tender.status, 'awarded');
  assert.equal(second.tender.award.signatures.length, 2);
  assert.notEqual(second.tender.award.signatures[0].by, second.tender.award.signatures[1].by);
  // A rejection by a sanctioner closes the tender (no contract can follow).
  const r = await x.evaluated({ code: 'TND-4' });
  const rejected = await ok(req('/v1/tenders/award', await who.signer(1, r.tender.code), { tender: r.tender.id, decision: 'reject', reason: 'Synthetic rejection of the award' }), 200);
  assert.equal(rejected.tender.status, 'cancelled');
  await refused(req('/v1/works/contracts', await who.officer(), { requestKey: x.w.next('wc'), tender: r.tender.id, startDay: x.day(10), endDay: x.day(100), securityReference: 'BG-1', securityAmount: 5000, milestones: 'Work; ' + x.day(50) + '; 100' }), 409, 'tender_not_awarded');
});

test('a single bid needs a recorded justification, and an award far above the estimate is refused', async () => {
  const x = await tendersWorld();
  const { ok, req, who } = x;
  const t = await x.published({ code: 'TND-3' });
  const v = await x.vendor(1);
  const b = (await ok(x.bid(t, v, 1.15))).bid;
  await x.open(t);
  await x.declare(t);
  await x.evaluate(t, b.id);
  await ok(req('/v1/tenders/evaluations/finalise', await who.panel(0, t.code), { tender: t.id }), 200);
  const e = await x.fresh(t.id);
  assert.equal(e.report!.lowCompetition, true);
  await refused(req('/v1/tenders/award', await who.signer(0, t.code), { tender: t.id, decision: 'approve', reason: 'Synthetic award' }), 409, 'award_above_estimate_limit');
  const t2 = await x.published({ code: 'TND-4' });
  const b2 = (await ok(x.bid(t2, v, 0.95))).bid;
  await x.open(t2);
  await x.declare(t2);
  await x.evaluate(t2, b2.id);
  await ok(req('/v1/tenders/evaluations/finalise', await who.panel(0, t2.code), { tender: t2.id }), 200);
  await refused(req('/v1/tenders/award', await who.signer(0, t2.code), { tender: t2.id, decision: 'approve', reason: 'Synthetic award' }), 400, 'justification_required');
  const done = await ok(req('/v1/tenders/award', await who.signer(0, t2.code), { tender: t2.id, decision: 'approve', reason: 'Synthetic award', justification: 'Only one bid; rates are below the estimate (synthetic).' }), 200);
  assert.equal(done.tender.status, 'awarded');
});

test('vendor debarment, corrigenda and cancellation', async () => {
  const x = await tendersWorld();
  const { ok, req, who, day } = x;
  const t = await x.published();
  const v = await x.vendor(1);
  await refused(req('/v1/tenders/vendors/debar', await who.officer(), { vendor: v, until: day(30), reason: 'Synthetic debarment' }), 403, 'permission_denied');
  await ok(req('/v1/tenders/vendors/debar', await who.sanction(), { vendor: v, until: day(30), reason: 'Synthetic debarment for the test' }), 200);
  await refused(x.bid(t, v), 409, 'vendor_debarred');
  await ok(req('/v1/tenders/vendors/lift', await who.sanction2(), { vendor: v, reason: 'Synthetic lifting' }), 200);
  assert.equal((await x.bid(t, v)).status, 201);
  // A corrigendum can only extend the due time by the minimum notice.
  await refused(req('/v1/tenders/corrigendum', await who.officer(), { tender: t.id, bidDueDay: t.bidDueAt.slice(0, 10), bidDueTime: '10:00', reason: 'Synthetic corrigendum' }), 409, 'corrigendum_must_extend');
  const c = await ok(req('/v1/tenders/corrigendum', await who.officer(), { tender: t.id, bidDueDay: day(14), bidDueTime: '15:00', reason: 'Synthetic extension of the due date' }), 200);
  assert.ok(Date.parse(c.tender.bidDueAt) > Date.parse(t.bidDueAt));
  assert.equal(c.tender.corrigenda.length, 1);
  await refused(req('/v1/tenders/cancel', await who.exec(), { tender: t.id, reason: 'Synthetic cancellation' }), 403, 'permission_denied');
  const cancelled = await ok(req('/v1/tenders/cancel', await who.officer(), { tender: t.id, reason: 'Synthetic cancellation of the tender' }), 200);
  assert.equal(cancelled.tender.status, 'cancelled');
  await refused(x.bid(t, v, 0.9), 409, 'tender_not_open_for_bids');
});

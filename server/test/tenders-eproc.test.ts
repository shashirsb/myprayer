// Pre-GCP batch 4, M16-03: e-procurement controls. Clarifications published without naming who asked, award challenges in the standstill
// period (no contract while one is open; decided by an independent sanctioner), earnest money release and forfeiture, retender of a cancelled
// tender, performance security covering the defect liability period, and defects that hold the closure. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { addDays } from '../src/hospitality-core.ts';
import { istDay } from '../src/settlement.ts';
import { tendersWorld } from './tenders-world.ts';

const refused = async (p: Promise<{ status: number; json(): { error?: string } }>, status: number, error?: string) => {
  const r = await p;
  assert.equal(r.status, status, JSON.stringify(r.json()));
  if (error) assert.equal(r.json().error, error);
};

test('M16-03: clarifications until the cut-off, answers published to all bidders and the public notice without the asker', async () => {
  const x = await tendersWorld();
  const { ok, req, who, h } = x;
  const t = await x.published();
  await x.vendor(1); await x.vendor(2);
  const ask = async (i: number, q: string, code = t.code) => req('/v1/tenders/clarifications', await who.vendor(i, code), { tender: t.id, requestKey: x.w.next('clr'), question: q });
  await refused(ask(0, 'Is the plinth to be cement or lime mortar?', 'TND-2'), 403);
  await refused(req('/v1/tenders/clarifications', await who.officer(), { tender: t.id, requestKey: x.w.next('clr'), question: 'Officer asking himself a question' }), 403);
  const q1 = await ok(ask(0, 'Is the plinth to be cement or lime mortar?'));
  assert.equal(q1.replayed, false);
  // The vendor's staff cannot answer; a scope answer needs a corrigendum first.
  await refused(req('/v1/tenders/clarifications/answer', await who.vendor(1, t.code), { clarification: q1.clarification.id, answer: 'Lime mortar as per the heritage norms' }), 403);
  await refused(req('/v1/tenders/clarifications/answer', await who.officer(), { clarification: q1.clarification.id, answer: 'Lime mortar as per the heritage norms', corrigendum: 'true' }), 409, 'corrigendum_required_first');
  await ok(req('/v1/tenders/clarifications/answer', await who.officer(), { clarification: q1.clarification.id, answer: 'Lime mortar as per the heritage norms (synthetic)' }), 200);
  await refused(req('/v1/tenders/clarifications/answer', await who.officer(), { clarification: q1.clarification.id, answer: 'A second answer to the same question' }), 409, 'clarification_already_answered');
  // Both bidders' staff see the published answer; neither sees who asked.
  for (const i of [0, 1]) {
    const v = await ok(req('/v1/procurement/tender-controls?tender=' + t.id, await who.vendor(i, t.code)), 200);
    assert.equal(v.published.length, 1);
    assert.equal(v.published[0].answer, 'Lime mortar as per the heritage norms (synthetic)');
    assert.ok(!JSON.stringify(v.published).includes('askedBy') && !JSON.stringify(v).includes('demo-tender-vendor-1'));
    assert.deepEqual(v.securities, []);
  }
  const code = h.registryStore.temples.get('syn-temple-a')!.registryCode;
  const pub = (await ok(req('/v1/public/temples/' + code + '/tenders', ''), 200)).tenders.find((r: { number: string }) => r.number === t.number);
  assert.equal(pub.clarifications.length, 1);
  assert.ok(!JSON.stringify(pub).includes('demo-tender-vendor'));
  // Temple B's officer cannot read the controls of temple A's tender.
  await refused(req('/v1/procurement/tender-controls?tender=' + t.id, await who.officer('b')), 404);
  // After the cut-off (PX-11: 3 days before the due time) no question is accepted.
  await x.jump(Date.parse(t.bidDueAt) - 2 * 86_400_000 - h.clock().getTime());
  await refused(ask(1, 'Can the painting be done after the festival?'), 409, 'clarification_period_closed');
  const ev = await x.events();
  assert.ok(ev.some(e => e.action === 'tender.clarification.answer' && e.outcome === 'allowed' && e.detail?.published === true));
});

test('M16-03: a challenge in the standstill period holds the contract; an independent sanctioner decides; upheld cancels; EMD settled; retender linked', async () => {
  const x = await tendersWorld();
  const { ok, req, who } = x;
  const a = await x.awarded();
  const t = a.tender, code = t.code;
  assert.equal((t.award as unknown as { vendorName: string }).vendorName, 'Synthetic Builders 2');
  const challenge = async (i: number, grounds = 'The lowest bid ignored the lime mortar specification published in the clarification') =>
    req('/v1/tenders/challenges', await who.vendor(i, code), { tender: t.id, requestKey: x.w.next('chl'), grounds });
  await refused(challenge(1), 409, 'award_holder_cannot_challenge');
  const c = (await ok(challenge(0))).challenge;
  await refused(challenge(0), 409, 'challenge_already_open');
  // No contract while the challenge is open; the challenger's EMD is held too.
  await refused(req('/v1/works/contracts', await who.officer(), { requestKey: x.w.next('wc'), tender: t.id, startDay: x.day(10), endDay: x.day(130), securityReference: 'BG-SYN-001', securityAmount: 1350,
    milestones: 'Plinth; ' + x.day(60) + '; 50\nPaint; ' + x.day(120) + '; 50' }), 409, 'challenge_pending');
  const challengerBid = a.bids[0]!.id, otherBid = a.bids[2]!.id;
  await refused(req('/v1/tenders/securities/emd-release', await who.accountant(), { bid: challengerBid, reference: 'REL-SYN-0001' }), 409, 'challenge_pending');
  // Decision: not the officer, not the award signer (not independent), not a sanctioner bound elsewhere.
  await refused(req('/v1/tenders/challenges/decide', await who.officer(), { challenge: c.id, outcome: 'upheld', reason: 'Officer deciding' }), 403);
  await refused(req('/v1/tenders/challenges/decide', await who.signer(0, code), { challenge: c.id, outcome: 'upheld', reason: 'Signer deciding' }), 403, 'decider_not_independent');
  await refused(req('/v1/tenders/challenges/decide', await who.signer(1, 'TND-2'), { challenge: c.id, outcome: 'upheld', reason: 'Wrong binding' }), 403);
  const decided = await ok(req('/v1/tenders/challenges/decide', await who.signer(1, code), { challenge: c.id, outcome: 'upheld', reason: 'Specification not applied in the evaluation (synthetic)' }), 200);
  assert.equal(decided.challenge?.status ?? 'upheld', 'upheld');
  const cancelled = await x.fresh(t.id);
  assert.equal(cancelled.status, 'cancelled');
  // EMD: the accountant releases one bidder's; a sanctioner of the tender forfeits another's with a reason; never twice.
  await refused(req('/v1/tenders/securities/emd-release', await who.officer(), { bid: challengerBid, reference: 'REL-SYN-0001' }), 403);
  await ok(req('/v1/tenders/securities/emd-release', await who.accountant(), { bid: challengerBid, reference: 'REL-SYN-0001' }), 200);
  await refused(req('/v1/tenders/securities/emd-release', await who.accountant(), { bid: challengerBid, reference: 'REL-SYN-0002' }), 409, 'emd_already_settled');
  await refused(req('/v1/tenders/securities/emd-forfeit', await who.accountant(), { bid: otherBid, reason: 'Bidder withdrew after the opening' }), 403);
  await ok(req('/v1/tenders/securities/emd-forfeit', await who.signer(1, code), { bid: otherBid, reason: 'Bidder withdrew after the opening (synthetic)' }), 200);
  // Retender: a new draft with a new code, linked both ways; only once.
  const due = addDays(istDay(x.h.clock()), 12);
  await refused(req('/v1/tenders/retender', await who.officer(), { tender: t.id, requestKey: x.w.next('rt'), code: 'TND-1', bidDueDay: due, bidDueTime: '15:00' }), 409, 'tender_code_exists');
  const rt = (await ok(req('/v1/tenders/retender', await who.officer(), { tender: t.id, requestKey: x.w.next('rt'), code: 'TND-3', bidDueDay: due, bidDueTime: '15:00' }))).tender;
  assert.equal(rt.status, 'draft');
  assert.equal(rt.retenderOf.number, t.number);
  assert.equal(((await x.fresh(t.id)) as unknown as { retenderedAs?: { number: string } }).retenderedAs?.number, rt.number);
  await refused(req('/v1/tenders/retender', await who.officer(), { tender: t.id, requestKey: x.w.next('rt'), code: 'TND-4', bidDueDay: due, bidDueTime: '15:00' }), 409, 'already_retendered');
  const view = await ok(req('/v1/procurement/tender-controls?tender=' + t.id, await who.officer()), 200);
  assert.equal(view.securities.length, 2);
  assert.deepEqual(view.securities.map((s: { status: string }) => s.status).sort(), ['forfeited', 'released']);
  const ev = await x.events();
  for (const action of ['tender.challenge.file', 'tender.challenge.decide', 'tender.emd.release', 'tender.emd.forfeit', 'tender.retender']) assert.ok(ev.some(e => e.action === action && e.outcome === 'allowed'), action);
  assert.ok(ev.some(e => e.action === 'tender.challenge.decide' && e.outcome === 'denied'), 'refusals are audited');
});

test('M16-03: no challenge after the contract; performance security covers the defect liability period; defects hold the closure and the security', async () => {
  const x = await tendersWorld();
  const { ok, req, who, day } = x;
  const a = await x.active();
  const code = a.tender.code, c = a.contract as typeof a.contract & { securityMinor: number; endDay: string };
  // The performance security must cover the contract end plus the defect liability period.
  const needed = addDays(c.endDay, 365);
  await refused(req('/v1/tenders/securities/performance', await who.officer(), { contract: c.id, reference: 'BG-SYN-001', amount: c.securityMinor / 100, validUntil: addDays(needed, -1) }), 409, 'security_expires_before_dlp_end');
  await refused(req('/v1/tenders/securities/performance', await who.officer(), { contract: c.id, reference: 'BG-SYN-001', amount: c.securityMinor / 100 - 1, validUntil: needed }), 400, 'security_below_contract');
  const sec = (await ok(req('/v1/tenders/securities/performance', await who.officer(), { contract: c.id, reference: 'BG-SYN-001', amount: c.securityMinor / 100, validUntil: needed }))).security;
  // The award holder cannot challenge after the contract.
  await refused(req('/v1/tenders/challenges', await who.vendor(0, code), { tender: a.tender.id, requestKey: x.w.next('chl'), grounds: 'Too late a challenge against the award of the contract' }), 409, 'contract_already_drafted');
  // Complete the works.
  await x.at(day(10), '11:00');
  for (const m of c.milestones) {
    await ok(req('/v1/works/milestones/progress', await who.engineer(), { contract: c.id, milestone: m.id, progress: 100, note: 'Synthetic progress' }), 200);
    await ok(req('/v1/works/milestones/claim', await who.vendor(1, code), { contract: c.id, milestone: m.id }), 200);
    await ok(req('/v1/works/milestones/certify', await who.certifier(), { contract: c.id, milestone: m.id, decision: 'certify', note: 'Synthetic certification' }), 200);
  }
  await refused(req('/v1/works/defects', await who.engineer(), { contract: c.id, requestKey: x.w.next('def'), description: 'Hairline crack in the plinth joint', location: 'East wall', dueDay: day(30) }), 409, 'contract_not_in_defect_liability');
  await ok(req('/v1/works/contracts/complete', await who.certifier(), { contract: c.id, note: 'Synthetic completion certificate' }), 200);
  await refused(req('/v1/works/defects', await who.vendor(1, code), { contract: c.id, requestKey: x.w.next('def'), description: 'Hairline crack in the plinth joint', location: 'East wall', dueDay: day(30) }), 403);
  const key = x.w.next('def');
  const d = (await ok(req('/v1/works/defects', await who.engineer(), { contract: c.id, requestKey: key, description: 'Hairline crack in the plinth joint', location: 'East wall', dueDay: day(30) }))).defect;
  const again = await ok(req('/v1/works/defects', await who.engineer(), { contract: c.id, requestKey: key, description: 'Hairline crack in the plinth joint', location: 'East wall', dueDay: day(30) }), 200);
  assert.equal(again.defect.id, d.id);
  // Only the contractor's own staff rectify; the reporter cannot verify; a certifier verifies.
  await refused(req('/v1/works/defects/rectify', await who.vendor(0, code), { defect: d.id, note: 'Rectified by the wrong vendor' }), 403);
  await ok(req('/v1/works/defects/rectify', await who.vendor(1, code), { defect: d.id, note: 'Joint raked and repointed in lime (synthetic)' }), 200);
  await refused(req('/v1/works/defects/verify', await who.engineer(), { defect: d.id, note: 'Self verification' }), 403);
  // After the defect liability period the closure waits for the open defect.
  await x.at(addDays(day(10), 366), '11:00');
  await refused(req('/v1/works/contracts/close', await who.certifier(), { contract: c.id, note: 'Synthetic closure' }), 409, 'defects_open');
  await refused(req('/v1/tenders/securities/performance-release', await who.accountant(), { security: sec.id }), 409, 'contract_not_closed');
  await ok(req('/v1/works/defects/verify', await who.certifier(), { defect: d.id, note: 'Repointing checked (synthetic)' }), 200);
  await ok(req('/v1/works/contracts/close', await who.certifier(), { contract: c.id, note: 'Synthetic closure' }), 200);
  await refused(req('/v1/tenders/securities/performance-release', await who.officer(), { security: sec.id }), 403);
  const rel = await ok(req('/v1/tenders/securities/performance-release', await who.accountant(), { security: sec.id }), 200);
  assert.equal(rel.security.status, 'released');
  const ev = await x.events();
  for (const action of ['works.security.record', 'works.defect.report', 'works.defect.rectify', 'works.defect.verify', 'works.security.release']) assert.ok(ev.some(e => e.action === action && e.outcome === 'allowed'), action);
});

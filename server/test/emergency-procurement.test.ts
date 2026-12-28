// Phase 7 round 2: emergency procurement under a PROVISIONAL temple policy. Disabled until the District Commissioner approves a policy; the raiser never decides; paper evidence before approval;
// within the Executive Officer's limit the temple decides, above it (or when split purchases add up) the District Commissioner decides; a different finance reviewer reviews by a deadline;
// an overdue review blocks the next emergency purchase; the other temple stays disabled. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFinanceApprover, demoTenderOfficer } from '../dev/demo.ts';
import { procurementWorld } from './procurement-world.ts';

const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

test('emergency procurement: disabled by default, enabled by a DC-approved provisional policy, limits, split bypass, evidence, mandatory review, overdue, other temple stays off', async () => {
  const p = await procurementWorld({ procurement: ['a', 'b'] });
  const { req, ok, who, w } = p;
  const raise = async (body: Record<string, unknown>, t: 'a' | 'b' = 'a') => req('/v1/stores/emergency', await who.buyer(t), { requestKey: w.next('emg'), item: 'Generator repair parts', vendor: 'Synthetic Works', reason: 'The generator failed before the festival', amount: '9000', ...body });
  // no policy: refused
  assert.equal((await raise({})).json().error, 'emergency_procurement_disabled');
  // the temple's approver proposes; the proposer cannot approve; the DC approves; temple B stays disabled
  const prop = await req('/v1/stores/emergency/policy', await who.approver(), { requestKey: w.next('pol'), eoLimit: '10000', dcLimit: '50000', reviewDays: 0, splitWindowDays: 7, reason: 'Provisional until the department confirms thresholds' });
  assert.equal(prop.status, 201, prop.text); const policy = prop.json().policy;
  assert.equal((await req('/v1/stores/emergency', await who.buyer(), { requestKey: w.next('emg'), item: 'x', vendor: 'y', reason: 'pending policy', amount: '1' })).json().error, 'emergency_procurement_disabled', 'a proposed policy is not yet in force');
  assert.equal((await req('/v1/stores/emergency/policy/decide', await who.approver(), { policy: policy.id, decision: 'approve', reason: 'Self approval attempt' })).status, 403);
  const dcDecision = await req('/v1/stores/emergency/policy/decide', w.approver, { policy: policy.id, decision: 'approve', reason: 'Provisional policy accepted' });
  assert.equal(dcDecision.status, 200, dcDecision.text);
  assert.equal((await raise({}, 'b')).json().error, 'emergency_procurement_disabled', 'the other temple has no policy');
  // validation
  assert.equal((await raise({ amount: '0' })).json().error, 'invalid_amount');
  assert.equal((await raise({ reason: 'short' })).json().error, 'reason_required');
  assert.equal((await raise({ amount: '60000' })).json().error, 'above_emergency_ceiling');
  assert.equal((await req('/v1/stores/emergency', await who.kitchen(), { requestKey: w.next('emg'), item: 'x', vendor: 'y', reason: 'not a buyer at all', amount: '5' })).status, 403);
  // within the EO limit: evidence first, raiser cannot decide, EO's approver decides
  const small = (await ok(raise({}), 201)).purchase; assert.equal(small.route, 'eo');
  const decide = async (id: string, who_: string, decision = 'approve') => req('/v1/stores/emergency/decide', who_, { purchase: id, decision, reason: 'Checked the breakdown report' });
  assert.equal((await decide(small.id, await who.approver())).json().error, 'evidence_missing');
  assert.equal((await w.h.raw('/v1/procurement/emergency-file?' + new URLSearchParams({ emergency: small.id, name: 'bill.pdf' }), await who.buyer(), pdf, 'application/pdf')).status, 201);
  assert.equal((await decide(small.id, await who.buyer())).status, 403, 'the raiser cannot decide');
  const approved = (await ok(decide(small.id, await who.approver()), 200)).purchase;
  assert.equal(approved.status, 'approved'); assert.ok(approved.reviewDueOn > '');
  // review: a different finance reviewer who neither raised nor approved
  assert.equal((await req('/v1/stores/emergency/review', await who.approver(), { purchase: small.id, finding: 'justified', reason: 'Looks fine' })).status, 403, 'the approver who decided it cannot review it');
  // above the EO limit: the DC decides, the temple approver cannot
  const big = (await ok(req('/v1/stores/emergency', await who.buyer(), { requestKey: w.next('emg'), item: 'Roof leak repair', vendor: 'Other Works', reason: 'Rain is entering the sanctum', amount: '20000' }), 201)).purchase; assert.equal(big.route, 'dc');
  await w.h.raw('/v1/procurement/emergency-file?' + new URLSearchParams({ emergency: big.id, name: 'quote.pdf' }), await who.buyer(), pdf, 'application/pdf');
  // the review of the first is still pending, due in 3 days: not overdue yet, so the second could be raised
  assert.equal((await decide(big.id, await who.approver())).status, 403, 'above the EO limit the temple cannot decide');
  assert.equal((await decide(big.id, w.approver)).status, 200, 'the DC decides');
  // split purchase: two purchases to the same vendor within the window add up past the EO limit, so the second goes to the DC
  const s1 = (await ok(raise({ vendor: 'Split Works', amount: '6000' }), 201)).purchase, s2 = (await ok(raise({ vendor: 'Split Works', amount: '6000' }), 201)).purchase;
  assert.equal(s1.route, 'eo'); assert.equal(s2.route, 'dc'); assert.equal(s2.splitSuspected, true);
  // the District Commissioner can review a purchase the temple decided; not one the DC decided
  const dcr = (await ok(raise({ vendor: 'Review Works', amount: '2000' }), 201)).purchase;
  await w.h.raw('/v1/procurement/emergency-file?' + new URLSearchParams({ emergency: dcr.id, name: 'quote.pdf' }), await who.buyer(), pdf, 'application/pdf');
  assert.equal((await decide(dcr.id, await who.approver())).status, 200);
  assert.equal((await req('/v1/stores/emergency/review', w.approver, { purchase: dcr.id, finding: 'justified', reason: 'The District Commissioner checked the bill' })).status, 200, 'the DC reviews a purchase the temple decided');
  assert.equal((await req('/v1/stores/emergency/review', w.approver, { purchase: big.id, finding: 'justified', reason: 'I decided this one myself' })).status, 403, 'the DC does not review what the DC decided');
  // mandatory review and overdue: after the due date the temple cannot raise another until reviewed
  const fin = await who.finance();
  const reviewed = await req('/v1/stores/emergency/review', fin, { purchase: small.id, finding: 'justified', reason: 'The bill matches the breakdown report' });
  assert.equal(reviewed.status, 200, reviewed.text);
  assert.equal((await req('/v1/stores/emergency/review', fin, { purchase: small.id, finding: 'justified', reason: 'Again' })).json().error, 'already_reviewed');
  w.h.advance(2 * 86_400_000); w.h.resetSessions();
  const buyer2 = await w.h.signIn(demoTenderOfficer, 'procurement-officer@temple-a'), fin2 = await w.h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  const raise2 = (body: Record<string, unknown>) => req('/v1/stores/emergency', buyer2, { requestKey: w.next('emg'), item: 'Generator repair parts', vendor: 'Synthetic Works', reason: 'The generator failed before the festival', amount: '9000', ...body });
  assert.equal((await raise2({ vendor: 'Late Works' })).json().error, 'emergency_review_overdue', 'big was approved and is now overdue without a review');
  assert.equal((await req('/v1/stores/emergency/review', fin2, { purchase: big.id, finding: 'not_justified', reason: 'Quote was not compared; to be explained' })).status, 200);
  assert.equal((await raise2({ vendor: 'Late Works' })).status, 201, 'reviewed, so the temple can raise again');
});

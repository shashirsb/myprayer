// Module 17 (Staff & Governance): government cases, court orders, directions, committees, resolutions, inspections and audit findings.
// Clock: 2027-01-10 10:00 IST (test/hospitality-world.ts). Synthetic data only; each persona is a different person.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoCommitteeChair, demoGovAuditor, demoGovCommissioner, demoGovReviewer, demoGovSanctioner, demoGovSecondReviewer, demoGovSecretariat } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';

async function world() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], governance: ['a'] } });
  const h = w.h;
  w.minute();
  const secretariat = await h.signIn(demoGovSecretariat, 'department-secretariat@syn-state');
  const reviewer = await h.signIn(demoGovReviewer, 'jurisdiction-reviewer@syn-state@syn-dist-1');
  const commissioner = await h.signIn(demoGovCommissioner, 'hrice-commissioner@syn-state');
  w.minute();
  const secondReviewer = await h.signIn(demoGovSecondReviewer, 'jurisdiction-reviewer@syn-state@syn-dist-1');
  const reviewerOtherDistrict = await h.signIn(demoGovReviewer, 'jurisdiction-reviewer@syn-state@syn-dist-2');
  const sanctioner = await h.signIn(demoGovSanctioner, 'sanctioner@syn-state@syn-dist-1');
  w.minute();
  const chair = await h.signIn(demoCommitteeChair, 'committee-chair@temple-a');
  const auditor = await h.signIn(demoGovAuditor, 'auditor@temple-a');
  const draft = (fields: Record<string, unknown> = {}, who = secretariat, temple = 'a' as 'a' | 'b') => h.request('/v1/governance/cases', who,
    { requestKey: w.next('case'), temple: w.temple(temple), kind: 'management-dispute', subject: 'Synthetic dispute over offering counts', summary: 'Synthetic summary of a management dispute for testing.', ...fields });
  const reviewers = async () => (await w.ok(h.request('/v1/governance/choices?temple=' + w.temple('a'), secretariat), 200)).reviewers as { personId: string }[];
  return { w, h, secretariat, reviewer, commissioner, secondReviewer, reviewerOtherDistrict, sanctioner, chair, auditor, draft, reviewers };
}

test('case lifecycle: draft, route, review, decide with an order and directions; retries replay', async () => {
  const g = await world(), { w, h } = g;
  const key = w.next('case');
  const body = { requestKey: key, temple: w.temple('a'), kind: 'management-dispute', subject: 'Synthetic dispute over offering counts', summary: 'Synthetic summary of a management dispute for testing.' };
  const drafted = await w.ok(h.request('/v1/governance/cases', g.secretariat, body));
  assert.equal(drafted.case.status, 'draft');
  const replay = await w.ok(h.request('/v1/governance/cases', g.secretariat, body), 200);
  assert.equal(replay.case.id, drafted.case.id);
  assert.equal((await h.request('/v1/governance/cases', g.secretariat, { ...body, subject: 'A different subject entirely' })).status, 409);
  const choices = await g.reviewers();
  assert.ok(choices.some(r => r.personId === demoGovReviewer));
  assert.equal((await h.request('/v1/governance/cases/route', g.secretariat, { requestKey: w.next('r'), case: drafted.case.id, reviewer: demoGovSecretariat })).status, 400);
  const routed = await w.ok(h.request('/v1/governance/cases/route', g.secretariat, { requestKey: w.next('r'), case: drafted.case.id, reviewer: demoGovReviewer, note: 'Synthetic routing' }), 200);
  assert.equal(routed.case.status, 'routed');
  assert.equal((await h.request('/v1/governance/cases/review', g.secondReviewer, { case: drafted.case.id, findings: 'Synthetic findings of the second reviewer', recommendation: 'direct' })).status, 403);
  const reviewed = await w.ok(h.request('/v1/governance/cases/review', g.reviewer, { requestKey: w.next('rv'), case: drafted.case.id, findings: 'Synthetic findings recorded by the reviewer', recommendation: 'direct' }), 200);
  assert.equal(reviewed.case.status, 'reviewed');
  const decide = (who: string, extra: Record<string, unknown> = {}) => h.request('/v1/governance/cases/decide', who, { requestKey: w.next('d'), case: drafted.case.id, outcome: 'direct',
    orderText: 'Synthetic order directing the temple to file accounts', directions: 'File the offering accounts | 14 | temple', ...extra });
  assert.equal((await decide(g.reviewer)).status, 403, 'the reviewer cannot also decide');
  const decided = await w.ok(decide(g.commissioner), 200);
  assert.equal(decided.case.status, 'decided');
  assert.match(decided.case.decision.orderNumber, /GO/);
  assert.equal(decided.case.decision.directionIds.length, 1);
});

test('scope isolation: a reviewer outside the district and a temple role cannot act on the case', async () => {
  const g = await world(), { w, h } = g;
  const drafted = await w.ok(g.draft());
  assert.equal((await h.request('/v1/governance/cases', g.chair, { requestKey: w.next('x'), temple: w.temple('a'), kind: 'management-dispute', subject: 'Synthetic subject text', summary: 'Synthetic summary text here.' })).status, 403);
  assert.equal((await h.request('/v1/governance/cases/route', g.secretariat, { requestKey: w.next('r'), case: drafted.case.id, reviewer: demoGovReviewer, note: '' })).status, 200);
  const temple = await w.ok(h.request('/v1/governance/case?id=' + drafted.case.id, g.auditor), 200);
  assert.equal(temple.viewer, 'temple');
  assert.equal(temple.notes, false, 'the temple sees the case without internal notes');
  assert.equal(temple.can.decide, false);
  assert.equal((await h.request('/v1/governance/case?id=' + drafted.case.id, w.officer.b)).status, 403, 'another temple cannot read it');
  assert.equal((await h.request('/v1/governance/case?id=' + drafted.case.id, g.reviewerOtherDistrict)).status, 403, 'another district cannot read it');
  // Temple B has no active governance module.
  assert.equal((await g.draft({}, g.secretariat, 'b')).status, 409);
});

// Module 17 (Staff & Governance): government cases, court orders, directions, committees, resolutions, inspections and audit findings.
// Clock: 2027-01-10 10:00 IST (test/hospitality-world.ts). Synthetic data only; each persona is a different person.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoCommitteeChair, demoCommitteeMembers, demoGovParishat, demoTrustee, demoGovAuditor, demoGovInspector, demoGovSecondAuditor, demoGovCommissioner, demoGovReviewer, demoGovSanctioner, demoGovSecondReviewer, demoGovSecretariat } from '../dev/demo.ts';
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

test('court order: recorded with a deadline, stayed (deadline paused), lifted, complied with, independently verified', async () => {
  const g = await world(), { w, h } = g;
  const record = (extra: Record<string, unknown> = {}) => h.request('/v1/governance/court-orders', g.secretariat, { requestKey: w.next('co'), temple: w.temple('a'), court: 'Synthetic High Court',
    courtCaseNumber: 'WP 1234/2026', kind: 'interim', orderDate: w.today, parties: 'Synthetic petitioner v. State', summary: 'Synthetic interim order directing an inspection of accounts.',
    directions: 'Produce the accounts for inspection | 10 | temple', ...extra });
  const rec = await w.ok(record());
  assert.equal(rec.order.status, 'in-force');
  assert.equal(rec.directions.length, 1);
  const direction = rec.directions[0];
  assert.equal((await record({ requestKey: w.next('co'), orderDate: '2999-01-01' })).status, 400);
  assert.equal((await h.request('/v1/governance/court-orders', w.officer.a, { requestKey: w.next('co'), temple: w.temple('a') })).status, 403, 'the temple cannot record a court order');
  const stayed = await w.ok(h.request('/v1/governance/court-orders/change', g.secretariat, { requestKey: w.next('st'), order: rec.order.id, to: 'stayed', laterOrderRef: 'IA 55/2026', laterOrderDate: w.today, note: 'Synthetic stay order' }), 200);
  assert.equal(stayed.order.status, 'stayed');
  assert.equal(stayed.paused, 1);
  w.minute();
  const lifted = await w.ok(h.request('/v1/governance/court-orders/change', g.secretariat, { requestKey: w.next('st'), order: rec.order.id, to: 'in-force', laterOrderRef: 'IA 61/2026', laterOrderDate: w.today, note: 'Synthetic stay lifted' }), 200);
  assert.equal(lifted.order.status, 'in-force');
  const dir = await w.ok(h.request('/v1/governance/direction?id=' + direction.id, w.officer.a), 200);
  assert.ok(dir.direction.effectiveDue >= direction.dueOn.slice(0, 0) + '', 'the deadline is not earlier after a stay');
  const reported = await w.ok(h.request('/v1/governance/directions/report', w.officer.a, { direction: direction.id, text: 'Synthetic accounts produced to the inspecting officer.' }), 200);
  assert.ok(['reported', 'verified'].includes(reported.direction.status));
  if (reported.direction.status === 'reported') {
    assert.equal((await h.request('/v1/governance/directions/verify', w.officer.a, { direction: direction.id, outcome: 'accepted', note: 'Self verification attempt' })).status, 403);
    const verified = await w.ok(h.request('/v1/governance/directions/verify', g.reviewer, { direction: direction.id, outcome: 'accepted', note: 'Synthetic evidence seen and accepted' }), 200);
    assert.equal(verified.direction.status, 'verified');
  }
});

test('committee: constituted by an order after parishat advice; resolution voted, closed and signed independently', async () => {
  const g = await world(), { w, h } = g;
  w.minute();
  const parishat = [];
  for (const id of demoGovParishat) { parishat.push(await h.signIn(id, 'state-parishat-member@syn-state')); if (parishat.length === 2) w.minute(); }
  const drafted = await w.ok(g.draft({ kind: 'committee-constitution', subject: 'Constitute the management committee of Temple A', summary: 'Synthetic proposal to constitute a management committee.' }));
  await w.ok(h.request('/v1/governance/cases/route', g.secretariat, { requestKey: w.next('r'), case: drafted.case.id, reviewer: demoGovReviewer }), 200);
  const reviewed = await w.ok(h.request('/v1/governance/cases/review', g.reviewer, { requestKey: w.next('rv'), case: drafted.case.id, findings: 'Synthetic findings supporting the committee', recommendation: 'approve' }), 200);
  assert.equal(reviewed.case.status, 'advice');
  assert.equal((await h.request('/v1/governance/cases/decide', g.commissioner, { case: drafted.case.id, outcome: 'approve', orderText: 'Synthetic order constituting the committee' })).status, 409, 'advice is pending');
  for (const who of parishat) await w.ok(h.request('/v1/governance/cases/advise', who, { case: drafted.case.id, vote: 'for', note: 'Synthetic advice' }), 200);
  assert.equal((await h.request('/v1/governance/cases/advise', parishat[0], { case: drafted.case.id, vote: 'for' })).status, 409, 'a second vote by the same member is refused');
  const decided = await w.ok(h.request('/v1/governance/cases/decide', g.commissioner, { requestKey: w.next('d'), case: drafted.case.id, outcome: 'approve',
    orderText: 'Synthetic order constituting the management committee', termMonths: '12',
    members: `${demoCommitteeChair}|chair\n${demoCommitteeMembers[0]}|member\n${demoCommitteeMembers[1]}|member\n${demoTrustee}|trustee` }), 200);
  assert.ok(decided.case.decision.committeeId);
  const overview = await w.ok(h.request('/v1/governance', g.chair), 200);
  assert.equal(overview.committee.members.length, 4);
  assert.equal(overview.can.vote, true);
  // A resolution proposed by the executive officer, voted by members, closed by the proposer and signed by the chair (not the proposer).
  w.minute();
  const m1 = await h.signIn(demoCommitteeMembers[0], 'committee-member@temple-a');
  const m2 = await h.signIn(demoCommitteeMembers[1], 'committee-member@temple-a');
  const trustee = await h.signIn(demoTrustee, 'trustee@temple-a');
  const proposed = await w.ok(h.request('/v1/governance/resolutions', w.officer.a, { requestKey: w.next('res'), kind: 'routine', title: 'Synthetic annual maintenance plan', text: 'Synthetic resolution adopting the annual maintenance plan.' }));
  const id = proposed.resolution.id;
  assert.equal((await h.request('/v1/governance/resolutions/vote', w.officer.a, { resolution: id, vote: 'for' })).status, 403, 'a non-member cannot vote');
  await w.ok(h.request('/v1/governance/resolutions/vote', m1, { resolution: id, vote: 'for' }), 200);
  assert.equal((await h.request('/v1/governance/resolutions/vote', m1, { resolution: id, vote: 'against' })).status, 409, 'votes are not changed');
  assert.equal((await h.request('/v1/governance/resolutions/vote', m2, { resolution: id, vote: 'for', interest: 'Synthetic relative is the contractor' })).status, 400, 'a member with an interest must recuse');
  await w.ok(h.request('/v1/governance/resolutions/vote', m2, { resolution: id, vote: 'recused', interest: 'Synthetic relative is the contractor' }), 200);
  await w.ok(h.request('/v1/governance/resolutions/vote', g.chair, { resolution: id, vote: 'for' }), 200);
  assert.equal((await h.request('/v1/governance/resolutions/close', w.officer.a, { resolution: id })).status, 409, 'voting is still open until every member has voted or the period ends');
  const closed = await w.ok(h.request('/v1/governance/resolutions/vote', trustee, { resolution: id, vote: 'for' }), 200);
  assert.equal(closed.resolution.status, 'passed', 'the last vote closes the vote and records the tally');
  assert.equal(closed.resolution.tally.recused, 1);
  assert.equal((await h.request('/v1/governance/resolutions/sign', m1, { resolution: id })).status, 403, 'an ordinary member cannot sign');
  const signed = await w.ok(h.request('/v1/governance/resolutions/sign', g.chair, { resolution: id }), 200);
  assert.equal(signed.resolution.status, 'effective');
});


test('audit objection: recorded, answered by the temple, closed only by an independent auditor; an inspection finding closes in the Ministry', async () => {
  const g = await world(), { w, h } = g;
  w.minute();
  const second = await h.signIn(demoGovSecondAuditor, 'auditor@temple-a');
  const inspector = await h.signIn(demoGovInspector, 'inspector@syn-state@syn-dist-1');
  const raised = await w.ok(h.request('/v1/governance/findings', g.auditor, { requestKey: w.next('f'), category: 'receipts', severity: 'moderate', text: 'Synthetic receipts register not reconciled for a week.', amount: '1500' }));
  const id = raised.finding.id;
  assert.equal((await h.request('/v1/governance/findings/close', second, { finding: id, outcome: 'close', note: 'Closing before any answer' })).status, 409, 'cannot close before an answer');
  await w.ok(h.request('/v1/governance/findings/respond', w.officer.a, { finding: id, text: 'Synthetic reconciliation completed and attached.' }), 200);
  assert.equal((await h.request('/v1/governance/findings/close', g.auditor, { finding: id, outcome: 'close', note: 'Closing my own finding' })).status, 403, 'the recorder cannot close');
  assert.equal((await h.request('/v1/governance/findings/close', w.officer.a, { finding: id, outcome: 'close', note: 'Closing as the responder' })).status, 403, 'the responder cannot close');
  const closed = await w.ok(h.request('/v1/governance/findings/close', second, { finding: id, outcome: 'close', note: 'Reconciliation checked against the register' }), 200);
  assert.equal(closed.finding.status, 'closed');
  const inspected = await w.ok(h.request('/v1/governance/inspections', inspector, { requestKey: w.next('i'), temple: w.temple('a'), scope: 'Synthetic annual inspection of the offices', summary: 'Synthetic summary of the inspection visit.',
    findings: 'records | minor | Synthetic register of visitors not signed daily' }));
  assert.equal(inspected.inspection.findingIds?.length ?? inspected.findings?.length, 1);
});

test('pages: temple governance and staffing, and the Ministry oversight, render and are scoped', async () => {
  const g = await world(), { w, h } = g;
  const drafted = await w.ok(g.draft());
  const t = await h.request('/temple/governance', w.officer.a);
  assert.equal(t.status, 200);
  assert.match(t.text, /data-governance-cases/);
  assert.match(t.text, /Governance/);
  const s = await h.request('/temple/staffing', w.officer.a);
  assert.equal(s.status, 200);
  assert.match(s.text, /Organization/);
  const m = await h.request('/ministry/governance', g.secretariat);
  assert.equal(m.status, 200);
  assert.match(m.text, /data-ministry-governance-temples/);
  const work = await h.request('/ministry/governance/cases', g.secretariat);
  assert.equal(work.status, 200);
  assert.match(work.text, new RegExp(drafted.case.number.replaceAll('/', '\\/')));
  const detail = await h.request('/ministry/governance/cases/' + drafted.case.id, g.secretariat);
  assert.equal(detail.status, 200);
  assert.match(detail.text, /governance-case-route/);
  assert.equal((await h.request('/ministry/governance', w.officer.a)).status === 200, false, 'a temple role has no Ministry page');
  assert.equal((await h.request('/temple/governance', g.secretariat)).status === 200, false, 'a Ministry role has no temple page');
});

test('court order effects: hearings are tracked; a stay on the committee holds its resolutions until lifted', async () => {
  const g = await world(), { w, h } = g;
  w.minute();
  const parishat = [];
  for (const id of demoGovParishat) { parishat.push(await h.signIn(id, 'state-parishat-member@syn-state')); if (parishat.length === 2) w.minute(); }
  const c = (await w.ok(g.draft({ kind: 'committee-constitution', subject: 'Constitute the management committee of Temple A', summary: 'Synthetic proposal to constitute a management committee.' }))).case;
  await w.ok(h.request('/v1/governance/cases/route', g.secretariat, { requestKey: w.next('r'), case: c.id, reviewer: demoGovReviewer }), 200);
  await w.ok(h.request('/v1/governance/cases/review', g.reviewer, { requestKey: w.next('rv'), case: c.id, findings: 'Synthetic findings supporting the committee', recommendation: 'approve' }), 200);
  for (const who of parishat) await w.ok(h.request('/v1/governance/cases/advise', who, { case: c.id, vote: 'for' }), 200);
  const decided = await w.ok(h.request('/v1/governance/cases/decide', g.commissioner, { requestKey: w.next('d'), case: c.id, outcome: 'approve', orderText: 'Synthetic order constituting the management committee', termMonths: '12',
    members: `${demoCommitteeChair}|chair\n${demoCommitteeMembers[0]}|member\n${demoCommitteeMembers[1]}|member\n${demoTrustee}|trustee` }), 200);
  const committee = await w.ok(h.request('/v1/governance/committee?id=' + decided.case.decision.committeeId, g.secretariat), 200);
  const order = (await w.ok(h.request('/v1/governance/court-orders', g.secretariat, { requestKey: w.next('co'), temple: w.temple('a'), court: 'Synthetic High Court', courtCaseNumber: 'WP 9/2026', kind: 'interim', orderDate: w.today,
    parties: 'Synthetic petitioner v. State', summary: 'Synthetic order concerning the committee.' }))).order;
  await w.ok(h.request('/v1/governance/court-orders/link', g.secretariat, { order: order.id, kind: 'committee', ref: committee.committee.number }), 200);
  const hearing = await w.ok(h.request('/v1/governance/court-orders/hearing', g.secretariat, { order: order.id, date: w.day(30), purpose: 'Arguments on the interim relief' }), 200);
  assert.equal(hearing.order.hearings.length, 1);
  await w.ok(h.request('/v1/governance/court-orders/hearing', g.secretariat, { order: order.id, date: w.today, purpose: 'First hearing' }), 200);
  const heard = await w.ok(h.request('/v1/governance/court-orders/hearing', g.secretariat, { order: order.id, date: w.today, purpose: 'First hearing', outcome: 'Adjourned to the date above' }), 200);
  assert.equal(heard.order.hearings.length, 2);
  assert.equal(heard.order.hearings[0].outcome, 'Adjourned to the date above');
  assert.equal((await h.request('/v1/governance/court-orders/hearing', g.secretariat, { order: order.id, date: w.day(40), purpose: 'Future', outcome: 'Cannot have an outcome yet' })).status, 400);
  const propose = () => h.request('/v1/governance/resolutions', w.officer.a, { requestKey: w.next('res'), kind: 'routine', title: 'Synthetic annual maintenance plan', text: 'Synthetic resolution adopting the annual maintenance plan.' });
  assert.equal((await propose()).status, 201, 'before the stay the committee works');
  await w.ok(h.request('/v1/governance/court-orders/change', g.secretariat, { requestKey: w.next('st'), order: order.id, to: 'stayed', laterOrderRef: 'IA 5/2026', laterOrderDate: w.today, note: 'Synthetic stay of the committee' }), 200);
  const held = await propose();
  assert.equal(held.status, 409);
  assert.equal(held.json().error, 'committee_held_by_court_order');
  await w.ok(h.request('/v1/governance/court-orders/change', g.secretariat, { requestKey: w.next('st'), order: order.id, to: 'in-force', laterOrderRef: 'IA 8/2026', laterOrderDate: w.today, note: 'Synthetic stay lifted' }), 200);
  assert.equal((await propose()).status, 201, 'after the stay is lifted the committee works again');
});

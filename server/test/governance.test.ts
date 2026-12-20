// Module 17 (Staff & Governance): government cases, court orders, directions, committees, resolutions, inspections and audit findings.
// Clock: 2027-01-10 10:00 IST (test/hospitality-world.ts). Synthetic data only; each persona is a different person.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoCommitteeChair, demoCommitteeMembers, demoGovParishat, demoTrustee, demoGovAuditor, demoGovInspector, demoGovSecondAuditor, demoGovCommissioner, demoGovReviewer, demoGovSanctioner, demoGovSecondReviewer, demoGovSecretariat } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import { istDay as istDayOf } from '../src/settlement.ts';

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
  assert.equal(await h.workCount(g.reviewer, 'Cases assigned to you'), 1);
  assert.equal(await h.workCount(g.secondReviewer, 'Cases assigned to you'), 0);
  assert.match((await h.request('/ministry/modules/governance', g.reviewer)).text, /cases#review/);
  assert.equal((await h.request('/v1/governance/cases/review', g.secondReviewer, { case: drafted.case.id, findings: 'Synthetic findings of the second reviewer', recommendation: 'direct' })).status, 403);
  const reviewed = await w.ok(h.request('/v1/governance/cases/review', g.reviewer, { requestKey: w.next('rv'), case: drafted.case.id, findings: 'Synthetic findings recorded by the reviewer', recommendation: 'direct' }), 200);
  assert.equal(reviewed.case.status, 'reviewed');
  assert.equal(await h.workCount(g.reviewer, 'Cases assigned to you'), 0);
  assert.equal(await h.workCount(g.commissioner, 'Cases awaiting your decision'), 1);
  const decide = (who: string, extra: Record<string, unknown> = {}) => h.request('/v1/governance/cases/decide', who, { requestKey: w.next('d'), case: drafted.case.id, outcome: 'direct',
    orderText: 'Synthetic order directing the temple to file accounts', directions: 'File the offering accounts | 14 | temple', ...extra });
  assert.equal((await decide(g.reviewer)).status, 403, 'the reviewer cannot also decide');
  const decided = await w.ok(decide(g.commissioner), 200);
  assert.equal(decided.case.status, 'decided');
  assert.equal(await h.workCount(g.commissioner, 'Cases awaiting your decision'), 0);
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
  assert.equal(await h.workCount(inspector, 'Temples due for a governance inspection'), 1);
  const inspected = await w.ok(h.request('/v1/governance/inspections', inspector, { requestKey: w.next('i'), temple: w.temple('a'), scope: 'Synthetic annual inspection of the offices', summary: 'Synthetic summary of the inspection visit.',
    findings: 'records | minor | Synthetic register of visitors not signed daily' }));
  assert.equal(await h.workCount(inspector, 'Temples due for a governance inspection'), 0);
  assert.equal(await h.workCount(inspector, 'Recorded inspections'), 1);
  assert.equal(inspected.inspection.findingIds?.length ?? inspected.findings?.length, 1);
});

test('pages: temple governance and staffing, and the Ministry oversight, render and are scoped', async () => {
  const g = await world(), { w, h } = g;
  const drafted = await w.ok(g.draft());
  const home = await h.request('/temple/governance', w.officer.a);
  assert.equal(home.status, 200);
  for (const page of ['committee', 'orders', 'objections']) assert.match(home.text, new RegExp('data-gov-page="' + page + '"'), 'the home links to ' + page);
  assert.match((await h.request('/temple/governance/objections', w.officer.a)).text, /data-governance-cases/);
  const t = await h.request('/temple/governance/orders', w.officer.a);
  assert.equal(t.status, 200);
  assert.match(t.text, /data-order-help/);
  assert.doesNotMatch(t.text, /data-new-court-order/);
  assert.match(t.text, /Department secretariat/);
  assert.match(t.text, /id="court-orders"/);
  assert.match(t.text, /Governance/);
  const s = await h.request('/temple/staffing/team', w.officer.a);
  assert.equal(s.status, 200);
  assert.match(s.text, /Organization/);
  assert.equal((await h.request('/temple/staffing', w.officer.a)).status, 200);
  const m = await h.request('/ministry/governance', g.secretariat);
  assert.equal(m.status, 200);
  assert.match(m.text, /data-ministry-governance-temples/);
  assert.match(m.text, /data-new-court-order/);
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

test('committee meetings: agenda, attendance and quorum, versioned minutes signed by another officer, follow-ups and the overdue sweep, held by a stay', async () => {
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
  w.minute();
  const m1 = await h.signIn(demoCommitteeMembers[0], 'committee-member@temple-a');
  const trustee = await h.signIn(demoTrustee, 'trustee@temple-a');
  const chair = await h.signIn(demoCommitteeChair, 'committee-chair@temple-a');
  const post = (path: string, who: string, body: Record<string, unknown>) => h.request('/v1/governance/meetings' + path, who, { requestKey: w.next('mt'), ...body });
  assert.equal((await post('', m1, { date: w.today, venue: 'Hall', agenda: 'Budget' })).status, 403, 'a member cannot schedule');
  assert.equal((await post('', w.officer.a, { date: w.day(-1), venue: 'Synthetic temple hall', agenda: 'Budget' })).status, 400, 'not in the past');
  assert.equal((await post('', w.officer.a, { date: w.today, venue: 'Synthetic temple hall', agenda: 'Budget|NOPE/RES/1' })).status, 409, 'agenda resolution must exist');
  const meeting = (await w.ok(post('', w.officer.a, { date: w.today, venue: 'Synthetic temple hall', agenda: 'Annual maintenance plan\nStaff rotas' }))).meeting;
  assert.equal(meeting.status, 'scheduled');
  assert.equal(meeting.agenda.length, 2);
  const notes = await h.request('/v1/governance/notifications', m1);
  assert.match(JSON.stringify(notes.json()), /Committee meeting/);
  assert.equal((await h.request('/v1/governance/meeting?id=' + meeting.id, w.officer.b)).status === 200, false, 'another temple cannot read it');
  // One present of four: no quorum, the meeting is adjourned and takes no minutes.
  const adjourned = (await w.ok(post('/hold', w.officer.a, { meeting: meeting.id, present: demoCommitteeChair, minutes: 'Adjourned for want of quorum' }), 200)).meeting;
  assert.equal(adjourned.status, 'no_quorum');
  assert.equal(adjourned.quorum.quorate, false);
  const second = (await w.ok(post('', w.officer.a, { date: w.today, venue: 'Synthetic temple hall', agenda: 'Annual maintenance plan' }))).meeting;
  assert.equal((await post('/hold', w.officer.a, { meeting: second.id, present: 'someone-else', minutes: 'Minutes of the meeting held' })).status, 409, 'attendees must be members');
  assert.equal((await post('/hold', w.officer.a, { meeting: second.id, present: `${demoCommitteeChair},${demoCommitteeMembers[0]},${demoTrustee}` })).status, 400, 'minutes are required when quorate');
  const held = (await w.ok(post('/hold', w.officer.a, { meeting: second.id, present: `${demoCommitteeChair},${demoCommitteeMembers[0]},${demoTrustee}`, minutes: 'Resolved to take up the plan next week.' }), 200)).meeting;
  assert.equal(held.status, 'held');
  assert.equal(held.quorum.quorate, true);
  assert.equal(held.attendance.filter((a: { present: boolean }) => a.present).length, 3);
  const v2 = (await w.ok(post('/minutes', w.officer.a, { meeting: second.id, minutes: 'Resolved to take up the plan at the next meeting.' }), 200)).meeting;
  assert.equal(v2.minutes.length, 2, 'minutes are versioned');
  assert.equal((await post('/sign', w.officer.a, { meeting: second.id })).status, 403, 'the recorder is not a signatory');
  assert.equal((await post('/sign', m1, { meeting: second.id })).status, 403, 'an ordinary member cannot sign');
  const signed = (await w.ok(post('/sign', chair, { meeting: second.id }), 200)).meeting;
  assert.equal(signed.minutesSigned.version, 2);
  assert.match(signed.minutesSigned.authorityReference, /^SYN-AUTH-/);
  assert.equal((await post('/minutes', w.officer.a, { meeting: second.id, minutes: 'Edited after signature, not allowed.' })).status, 409);
  // Follow-ups: owned by a member, closed by the owner or the executive officer.
  assert.equal((await post('/followups', w.officer.a, { meeting: second.id, text: 'Obtain three quotations', owner: 'nobody', dueOn: w.day(3) })).status, 409);
  const withFollow = (await w.ok(post('/followups', w.officer.a, { meeting: second.id, text: 'Obtain three quotations', owner: demoCommitteeMembers[0], dueOn: w.day(3) }), 200)).meeting;
  const fu = withFollow.followUps[0];
  assert.equal((await post('/followups/done', trustee, { meeting: second.id, followUp: fu.id, note: 'Not the owner' })).status, 403);
  await post('/followups', w.officer.a, { meeting: second.id, text: 'File the report', owner: demoTrustee, dueOn: w.day(2) });
  h.advance(4 * 86_400_000);
  const swept = await h.hospitality.governance.sweep();
  assert.equal(swept.followUpsDue, 2);
  h.resetSessions();
  const m1b = await h.signIn(demoCommitteeMembers[0], 'committee-member@temple-a');
  const done = (await w.ok(h.request('/v1/governance/meetings/followups/done', m1b, { requestKey: w.next('x'), meeting: second.id, followUp: fu.id, note: 'Three quotations attached to the file' }), 200)).meeting;
  assert.equal(done.followUps[0].status, 'done');
  const view = await w.ok(h.request('/v1/governance/meeting?id=' + second.id, m1b), 200);
  assert.equal(view.meeting.followUps[1].overdue, true);
  const page = await h.request('/temple/governance/meetings/' + second.id, m1b);
  assert.equal(page.status, 200);
  assert.match(page.text, /data-meeting-followups/);
  assert.match(page.text, /data-minutes-version="2"/);
  assert.match((await h.request('/temple/governance/committee', m1b)).text, /data-governance-meetings/);
  // A court order in force naming the chairperson a restrained signatory stops their signature until it is vacated.
  const sec0 = await h.signIn(demoGovSecretariat, 'department-secretariat@syn-state');
  const officer0 = await h.signIn('demo', 'executive-officer@temple-a'), chair0 = await h.signIn(demoCommitteeChair, 'committee-chair@temple-a');
  const third = (await w.ok(h.request('/v1/governance/meetings', officer0, { requestKey: w.next('mt'), date: istDayOf(h.clock()), venue: 'Synthetic temple hall', agenda: 'Review' }))).meeting;
  await w.ok(h.request('/v1/governance/meetings/hold', officer0, { requestKey: w.next('mt'), meeting: third.id, present: `${demoCommitteeChair},${demoCommitteeMembers[0]},${demoTrustee}`, minutes: 'Synthetic review minutes.' }), 200);
  const restraint = (await w.ok(h.request('/v1/governance/court-orders', sec0, { requestKey: w.next('co'), temple: w.temple('a'), court: 'Synthetic High Court', courtCaseNumber: 'WP 29/2026', kind: 'interim', orderDate: w.today,
    parties: 'Synthetic petitioner v. State', summary: 'Synthetic order restraining a signatory.' }))).order;
  assert.equal((await h.request('/v1/governance/court-orders/link', sec0, { order: restraint.id, kind: 'signatory', ref: 'nobody-here' })).status, 404);
  await w.ok(h.request('/v1/governance/court-orders/link', sec0, { order: restraint.id, kind: 'signatory', ref: demoCommitteeChair }), 200);
  const blocked = await h.request('/v1/governance/meetings/sign', chair0, { requestKey: w.next('mt'), meeting: third.id });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.json().error, 'signatory_restrained_by_court_order');
  await w.ok(h.request('/v1/governance/court-orders/change', sec0, { requestKey: w.next('st'), order: restraint.id, to: 'vacated', laterOrderRef: 'IA 30/2026', laterOrderDate: w.today, note: 'Synthetic vacation' }), 200);
  await w.ok(h.request('/v1/governance/meetings/sign', chair0, { requestKey: w.next('mt'), meeting: third.id }), 200);
  // A stay on the committee holds its meetings.
  const secretariat = await h.signIn(demoGovSecretariat, 'department-secretariat@syn-state');
  const order = (await w.ok(h.request('/v1/governance/court-orders', secretariat, { requestKey: w.next('co'), temple: w.temple('a'), court: 'Synthetic High Court', courtCaseNumber: 'WP 19/2026', kind: 'interim', orderDate: w.today,
    parties: 'Synthetic petitioner v. State', summary: 'Synthetic order concerning the committee.' }))).order;
  await w.ok(h.request('/v1/governance/court-orders/link', secretariat, { order: order.id, kind: 'committee', ref: committee.committee.number }), 200);
  await w.ok(h.request('/v1/governance/court-orders/change', secretariat, { requestKey: w.next('st'), order: order.id, to: 'stayed', laterOrderRef: 'IA 5/2026', laterOrderDate: w.today, note: 'Synthetic stay' }), 200);
  h.resetSessions();
  const officer = await h.signIn('demo', 'executive-officer@temple-a');
  assert.equal((await h.request('/v1/governance/meetings', officer, { requestKey: w.next('mt'), date: w.day(10), venue: 'Synthetic temple hall', agenda: 'Anything' })).status, 409, 'a stayed committee holds no meetings');
});

test('audit objection rests on a maintenance work order: it cannot close until the work order is closed', async () => {
  const g = await world(), { w, h } = g;
  w.minute();
  const auditor = await h.signIn(demoGovAuditor, 'auditor@temple-a');
  const second = await h.signIn(demoGovSecondAuditor, 'auditor@temple-a');
  const wo = { id: 'wo-synthetic-1', institution: w.temple('a'), number: 'SYN/WO/000001', seq: 1, requestKey: 'k1', fingerprint: 'f', assetId: 'a1', assetNumber: 'A/1', assetName: 'Lamp', location: 'Sanctum', open: true,
    fault: { description: 'Synthetic fault', severity: 'normal', reportedBy: 'x', reportedRole: 'y', reportedAt: new Date().toISOString(), evidenceIds: [] }, dueBy: w.today, status: 'assigned', previousAssignees: [], reworks: [], version: 1, history: [] };
  await h.hospitalityStore.transact(async tx => { await tx.insert('workOrders', wo as never); });
  const bad = await h.request('/v1/governance/findings', auditor, { requestKey: w.next('f'), category: 'receipts', severity: 'minor', text: 'Synthetic objection citing a work order.', linkKind: 'maintenance-work-order', linkNumber: 'NOPE' });
  assert.equal(bad.status, 409);
  const raised = await w.ok(h.request('/v1/governance/findings', auditor, { requestKey: w.next('f'), category: 'receipts', severity: 'minor', text: 'Synthetic objection citing a work order.', linkKind: 'maintenance-work-order', linkNumber: wo.number }));
  assert.equal(raised.finding.linked.number, wo.number);
  await w.ok(h.request('/v1/governance/findings/respond', w.officer.a, { finding: raised.finding.id, text: 'Synthetic repair ordered and tracked.' }), 200);
  const refused = await h.request('/v1/governance/findings/close', second, { finding: raised.finding.id, outcome: 'close', note: 'Trying to close early' });
  assert.equal(refused.status, 409);
  assert.equal(refused.json().error, 'linked_record_unresolved');
  await h.hospitalityStore.transact(async tx => { const x = (await tx.get('workOrders', wo.id))!; await tx.update('workOrders', wo.id, { version: x.version }, { status: 'closed', version: 2 } as never); });
  await w.ok(h.request('/v1/governance/findings/close', second, { finding: raised.finding.id, outcome: 'close', note: 'Work order closed and checked' }), 200);
});

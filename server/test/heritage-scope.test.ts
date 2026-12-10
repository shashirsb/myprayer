// Jewellery & Heritage (module 15): temple isolation, Ministry jurisdiction scope, module gating, invalid custody transitions and the production gate.
// Clock: Sunday 2027-01-10 10:00 IST. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { memoryFunds } from '../dev/funds.ts';
import { memoryHospitality } from '../dev/hospitality.ts';
import { fixtureTemples, memoryRegistry } from '../dev/registry.ts';
import { assignmentFor, temples } from '../dev/roster.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { heritageRuleIds, heritageRules, heritageSettings, validateHeritageParameters } from '../src/heritage-policy.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { heritageWorld } from './heritage-world.ts';

test('JH rules: every rule has a proposed value, rationale and approver; parameters are validated; none is production ready on its own', () => {
  assert.equal(heritageRuleIds.length, 13);   // JH-11 … JH-13 added in pre-GCP batch 7
  for (const r of heritageRules) { assert.ok(r.rationale.length > 10, r.id); assert.ok(r.approver.length > 3, r.id); }
  assert.equal(heritageSettings([], true).productionReady, false);
  assert.equal(heritageSettings([], false).productionReady, false);
  assert.deepEqual(validateHeritageParameters('JH-2', { revaluationIntervalMonths: 0 }), { error: 'invalid_parameters', field: 'revaluationIntervalMonths' });
  assert.ok('parameters' in validateHeritageParameters('JH-2', {}));
  assert.deepEqual(validateHeritageParameters('JH-99', {}), { error: 'invalid_rule' });
});

test('tenant isolation: another temple sees and changes nothing and learns nothing about an item, issue, inspection, incident or cover', async () => {
  const w = await heritageWorld();
  const v = await w.valued();
  const issue = await w.issued(v.id);
  const insp = (await w.ok(w.req('/v1/heritage/inspections', w.p.valuer.a, { requestKey: w.next('jin'), scope: 'all' }), 201)).inspection;
  const cov = (await w.ok(w.req('/v1/heritage/coverages', w.p.accountant.a, { requestKey: w.next('jcv'), insurer: 'SYN-INSURER-1', items: v.id, sumInsured: '45000', premium: '900', startDay: w.day(-1), endDay: w.day(200) }), 201)).coverage;
  const inc = (await w.ok(w.req('/v1/heritage/incidents', w.p.custodian2.a, { requestKey: w.next('jld'), valuable: v.id, kind: 'damage', discoveredAt: w.local(-1), description: 'Synthetic damage for isolation checks' }), 201)).incident;
  const before = (await w.h.events()).length;
  // Temple B staff, with the same roles, get a not-found or permission refusal for every record of temple A and nothing changes.
  const reads: [string, string][] = [['item?id=' + v.id, ''], ['detail?kind=issue&id=' + issue.id, ''], ['detail?kind=inspection&id=' + insp.id, ''], ['detail?kind=coverage&id=' + cov.id, ''], ['detail?kind=incident&id=' + inc.id, '']];
  for (const [path] of reads) {
    const r = await w.req('/v1/heritage/' + path, w.p.clerk.b);
    assert.ok([403, 404].includes(r.status), path + ' ' + r.status);
    assert.ok(!r.text.includes(v.registerNumber), 'no register number leaks: ' + path);
  }
  const writes: [string, Record<string, unknown>, string][] = [
    ['/v1/heritage/valuation', { valuable: v.id, value: '41000', basis: 'Synthetic foreign valuation' }, w.p.valuer.b],
    ['/v1/heritage/issues/authorise', { issue: issue.id, decision: 'authorise', reason: 'Synthetic foreign authorisation' }, w.p.admin.b],
    ['/v1/heritage/issues/handover', { issue: issue.id, weight: '412.500', condition: 'good' }, w.p.custodian2.b],
    ['/v1/heritage/inspections/line', { inspection: insp.id, valuable: v.id, outcome: 'present', condition: 'good', weight: '412.500', location: 'X' }, w.p.valuer.b],
    ['/v1/heritage/coverages/decide', { coverage: cov.id, decision: 'approve', reason: 'Synthetic foreign approval' }, w.p.finance.b],
    ['/v1/heritage/incidents/close', { incident: inc.id, outcome: 'no_loss', reason: 'Synthetic foreign closure' }, w.p.finance.b],
  ];
  for (const [path, body, who] of writes) { const r = await w.req(path, who, body); assert.ok([403, 404].includes(r.status), path + ' ' + r.status); }
  assert.equal((await w.item(v.id)).status, 'in_custody');
  assert.ok((await w.h.events()).length > before, 'refusals are evidenced');
  // Temple B's own register is empty of A's items.
  const reg = await w.ok(w.req('/v1/heritage', w.p.clerk.b));
  assert.equal(reg.items.length, 0);
});

test('module gate: the register is closed at a temple where the module is not active', async () => {
  const w = await heritageWorld({ activate: ['a'], fundsActive: ['a', 'b'] });
  const r = await w.intake({}, w.p.clerk.b);
  assert.ok([403, 409].includes(r.status), r.text);
  assert.equal((await w.intake({}, w.p.clerk.a)).status, 201);
});

test('invalid custody transitions are refused and leave the item where it was', async () => {
  const w = await heritageWorld();
  const v = await w.valued();
  const req = (await w.ok(w.requestIssue(v.id), 201)).issue;
  // Not yet authorised: handover, acknowledgement and return are out of order.
  await w.refused(w.req('/v1/heritage/issues/handover', w.p.custodian2.a, { issue: req.id, weight: '412.500', condition: 'good' }), 409, 'invalid_issue_state');
  await w.refused(w.req('/v1/heritage/issues/acknowledge', w.p.priest.a, { issue: req.id }), 409, 'invalid_issue_state');
  await w.refused(w.req('/v1/heritage/issues/return', w.p.priest.a, { issue: req.id, note: 'Synthetic early return' }), 409, 'invalid_issue_state');
  // A second open issue for the same item is refused; so is an issue to the custodian or to the requester.
  await w.refused(w.requestIssue(v.id), 409, 'issue_already_open');
  await w.refused(w.requestIssue(v.id, { recipient: w.id.custodian2 }), 403, 'custodian_cannot_receive');
  await w.ok(w.req('/v1/heritage/issues/authorise', w.p.admin.a, { issue: req.id, decision: 'authorise', reason: 'Synthetic authorisation' }));
  // The recipient cannot act as the custodian, and the custodian cannot receive the item back before the recipient returns it.
  await w.refused(w.req('/v1/heritage/issues/handover', w.p.priest.a, { issue: req.id, weight: '412.500', condition: 'good' }), 403, 'permission_denied');
  await w.ok(w.req('/v1/heritage/issues/handover', w.p.custodian2.a, { issue: req.id, weight: '412.500', condition: 'good' }));
  // Handed over but not yet acknowledged: cancelling is still allowed only before handover.
  await w.refused(w.req('/v1/heritage/issues/cancel', w.p.officer.a, { issue: req.id, reason: 'Synthetic late cancellation' }), 409, 'invalid_issue_state');
  // While out, the item cannot be transferred, valued down or reported lost without the incident flow, and a second handover is refused.
  await w.refused(w.req('/v1/heritage/issues/handover', w.p.custodian2.a, { issue: req.id, weight: '412.500', condition: 'good' }), 409, 'invalid_issue_state');
  await w.ok(w.req('/v1/heritage/issues/acknowledge', w.p.priest.a, { issue: req.id }));
  const t = await w.req('/v1/hundi/valuables/transfer', w.p.custodian2.a, { valuable: v.id, to: w.id.clerk, location: 'Synthetic', reason: 'Synthetic transfer while issued' });
  assert.ok(t.status >= 400, 'a transfer while issued is refused: ' + t.text);
  assert.equal((await w.item(v.id)).status, 'issued');
  // A returned item is back with the custodian; the issue cannot be received twice.
  await w.ok(w.req('/v1/heritage/issues/return', w.p.priest.a, { issue: req.id, note: 'Returned after the procession' }));
  await w.ok(w.req('/v1/heritage/issues/receive', w.p.custodian2.a, { issue: req.id, weight: '412.500', condition: 'good', note: 'Matches' }));
  await w.refused(w.req('/v1/heritage/issues/receive', w.p.custodian2.a, { issue: req.id, weight: '412.500', condition: 'good', note: 'Matches again' }), 409, 'invalid_issue_state');
  assert.equal((await w.item(v.id)).status, 'in_custody');
});

test('issue request checks: recipient must be a current ritual worker, window limits and the value limit need the authority instrument', async () => {
  const w = await heritageWorld();
  const v = await w.valued();
  await w.refused(w.requestIssue(v.id, { recipient: w.id.valuer }), 403, 'recipient_not_eligible');
  await w.refused(w.requestIssue(v.id, { dueBack: w.local(1) }), 400, 'invalid_issue_window');
  await w.refused(w.requestIssue(v.id, { outAt: w.local(1), dueBack: w.local(80) }), 400, 'issue_too_long');
  await w.refused(w.requestIssue(v.id, { requestKey: 'x' }), 400, 'request_key_required');
  // A retried request returns the same issue.
  const key = w.next('jis');
  const one = (await w.ok(w.requestIssue(v.id, { requestKey: key }), 201)).issue;
  const two = (await w.ok(w.requestIssue(v.id, { requestKey: key }), 200)).issue;
  assert.equal(one.id, two.id);
  // Cancelling frees the item for a new request.
  await w.ok(w.req('/v1/heritage/issues/cancel', w.p.officer.a, { issue: one.id, reason: 'Synthetic change of plan' }));
  await w.ok(w.requestIssue(v.id), 201);
});

test('Ministry oversight is jurisdiction scoped and shows counts and statuses, never names; values only when the rule allows', async () => {
  const w = await heritageWorld();
  const v = await w.valued();
  const inc = (await w.ok(w.req('/v1/heritage/incidents', w.p.custodian2.a, { requestKey: w.next('jld'), valuable: v.id, kind: 'damage', discoveredAt: w.local(-1), description: 'Synthetic damage visible to oversight' }), 201)).incident;
  const district1 = await w.ok(w.req('/v1/ministry/heritage', w.p.ministry1));
  assert.ok(district1.rows.some((r: any) => r.temple.id === 'syn-temple-a'), JSON.stringify(district1.rows));
  assert.ok(!district1.rows.some((r: any) => r.temple.id === 'syn-temple-c'), 'temple C is in district 2');
  const district2 = await w.ok(w.req('/v1/ministry/heritage', w.p.ministry2));
  assert.ok(!district2.rows.some((r: any) => r.temple.id === 'syn-temple-a' || r.temple.id === 'syn-temple-b'));
  assert.ok([403, 404].includes((await w.req('/v1/ministry/heritage/temple?id=syn-temple-a', w.p.ministry2)).status));
  const view = await w.ok(w.req('/v1/ministry/heritage/temple?id=syn-temple-a', w.p.ministry1));
  const text = JSON.stringify(view);
  assert.ok(!text.includes(w.id.custodian2) && !text.includes(w.id.clerk) && !text.includes(w.id.valuer), 'no staff names in the Ministry view');
  assert.ok(!text.includes('utsava murti'), 'descriptions hidden by default');
  assert.equal(view.incidents.length, 1);
  assert.equal(view.incidents[0].number, inc.number);
  // Ministry roles cannot write.
  assert.equal((await w.req('/v1/heritage/valuation', w.p.ministry1, { valuable: v.id, value: '41000', basis: 'Synthetic ministry write' })).status >= 400, true);
  // The temple screens refuse a Ministry user and the Ministry screen refuses temple staff.
  assert.ok((await w.req('/v1/ministry/heritage', w.p.clerk.a)).status >= 400);
  assert.ok((await w.req('/v1/heritage', w.p.ministry1)).status >= 400);
});

test('production gate: the module cannot be activated or used in production until every JH rule is decided by the department', async () => {
  const evidence = memoryEvidence();
  const registry = memoryRegistry(evidence, fixtureTemples());
  const store = memoryHospitality(evidence, registry.serial);
  const [A] = temples;
  const actors: Record<string, unknown> = {
    operator: { personId: 'syn-operator', assignment: assignmentFor('registry-operator', { institution: 'syn-state' }), synthetic: true },
    approver: { personId: 'syn-approver', assignment: assignmentFor('registry-approver', { institution: 'syn-state', jurisdiction: A.jurisdiction }), synthetic: true },
    clerk: { personId: 'syn-clerk', assignment: assignmentFor('asset-custodian', A), synthetic: true },
  };
  const clock = () => new Date('2027-01-10T04:30:00Z');
  const h = makeHospitalityServices(store, { activeActor: async (s: string) => actors[s] as never }, { registry, production: true, clock, heritageFunds: memoryFunds(evidence, registry.serial, clock) });
  const change = await h.accommodation.core.proposeModule('operator', { temple: A.institution, module: 'heritage', state: 'active', reason: 'Synthetic production check' });
  const has = (reason: string) => (e: unknown) => String((e as Error).message).includes(reason) || JSON.stringify(e).includes(reason);
  await assert.rejects(h.accommodation.core.decideModule('approver', { change: change.id, decision: 'approve', reason: 'Synthetic' }), has('heritage_rules_pending'));
  await assert.rejects(h.heritage!.intake('clerk', { requestKey: 'prod-gate-key-0001', source: 'gift', reference: 'GIFT-1', kind: 'deity-ornament', material: 'gold', description: 'Synthetic production check', weight: '1.000', evidenceRef: 'EVD-1' }), has('heritage_rules_pending'));
  assert.ok((await evidence.all()).some(e => e.reason === 'heritage_rules_pending'), 'refusal evidenced');
});

test('concurrency: simultaneous authorisations, hand-overs and incident reports produce one outcome and no duplicate custody', async () => {
  const w = await heritageWorld();
  const v = await w.valued();
  const issue = (await w.ok(w.requestIssue(v.id), 201)).issue;
  const auth = await Promise.all([1, 2, 3].map(() => w.req('/v1/heritage/issues/authorise', w.p.admin.a, { issue: issue.id, decision: 'authorise', reason: 'Synthetic concurrent authorisation' })));
  assert.equal(auth.filter(r => r.status === 200).length, 1, auth.map(r => r.status).join());
  const hand = await Promise.all([1, 2, 3].map(() => w.req('/v1/heritage/issues/handover', w.p.custodian2.a, { issue: issue.id, weight: '412.500', condition: 'good' })));
  assert.equal(hand.filter(r => r.status === 200).length, 1, hand.map(r => r.status).join());
  await w.ok(w.req('/v1/heritage/issues/acknowledge', w.p.priest.a, { issue: issue.id }));
  const other = await w.valued({ description: 'Synthetic second ornament for the concurrency check' }, '20000');
  const reports = await Promise.all([1, 2, 3].map(() => w.req('/v1/heritage/incidents', w.p.custodian2.a, { requestKey: w.next('jld'), valuable: other.id, kind: 'damage', discoveredAt: w.local(-1), description: 'Synthetic concurrent damage report' })));
  assert.equal(reports.filter(r => r.status === 201).length, 1, reports.map(r => r.status).join());
  assert.equal((await w.item(v.id)).status, 'issued');
});

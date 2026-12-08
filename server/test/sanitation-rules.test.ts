// Module 12 follow-up: the SN-1 … SN-16 rule workflow end to end: propose, independent review, department decision (approved, rejected, missing),
// segregation of duties, parameters that change behaviour, and the production gate. Everything approved here is a labelled SYNTHETIC fixture:
// no departmental approval is recorded or implied.
import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitationRuleIds, sanitationRules, sanitationSettings, validateSanitationParameters } from '../src/sanitation-policy.ts';
import { opsWorld } from './sanitation-ops-world.ts';
import type { OpsWorld } from './sanitation-ops-world.ts';

const propose = (x: OpsWorld, id: string, parameters: Record<string, unknown>, jurisdiction = 'syn-dist-1') =>
  x.h.request('/v1/hospitality/rules/propose', x.w.operator, { rule: id, jurisdiction, text: 'Synthetic fixture text for ' + id + ' (local verification only).', parameters, reason: 'Synthetic fixture' });
const review = (x: OpsWorld, version: string, who = x.w.approver, recommendation = 'approve') => x.h.request('/v1/hospitality/rules/review', who, { version, recommendation, note: 'Synthetic review' });
const decide = (x: OpsWorld, version: string, outcome = 'approved', who = x.ruleDecider) => x.h.request('/v1/hospitality/rules/decide', who, { version, outcome, orderReference: 'SYNTHETIC-FIXTURE/' + version.slice(0, 6),
  orderDate: x.w.today, authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision' });
const fixture = async (x: OpsWorld, id: string, parameters: Record<string, unknown>) => {
  const v = (await x.ok(propose(x, id, parameters), 201)).version;
  await x.ok(review(x, v.id), 200);
  return (await x.ok(decide(x, v.id), 200)).version;
};

test('rules SN-13 to SN-16: proposed values with rationale and approver; validated parameters; every family member is in the workflow', async () => {
  assert.deepEqual(sanitationRuleIds, Array.from({ length: 16 }, (_, i) => 'SN-' + (i + 1)));
  for (const r of sanitationRules.slice(12)) {
    assert.ok(r.rule.length > 30 && r.rationale.length > 20 && r.approver.length > 10, r.id + ' carries a proposed value, a rationale and the approver');
    assert.ok(Object.keys(r.parameters).length > 0, r.id + ' has parameters');
  }
  assert.ok('error' in validateSanitationParameters('SN-13', { maxRatePerRoundMinor: 5 }));
  assert.ok('error' in validateSanitationParameters('SN-14', { payoutMaxAttempts: 0 }));
  assert.ok('error' in validateSanitationParameters('SN-14', { invoiceWindowDays: 400 }));
  assert.ok('error' in validateSanitationParameters('SN-15', { maxMoveQuantity: -1 }));
  assert.ok('error' in validateSanitationParameters('SN-16', { breachSamples: 0 }));
  assert.ok('error' in validateSanitationParameters('SN-16', { breachActions: ['shutdown'] }));
  assert.ok(!('error' in validateSanitationParameters('SN-16', { breachSamples: 3, breachCooldownMinutes: 60 })));
  // Production gate: missing, synthetic-only and partly departmental are all not ready; all sixteen departmental is ready; fixtures never apply in production.
  const version = (rule: string, synthetic: boolean, parameters: Record<string, unknown> = {}) => ({ id: rule, rule, version: 1, status: 'approved', parameters, ...(synthetic ? { synthetic: true } : {}), decision: { orderReference: 'G.O. SYN 1' } }) as never;
  assert.deepEqual(sanitationSettings([], true).missing, sanitationRuleIds);
  assert.equal(sanitationSettings(sanitationRuleIds.map(r => version(r, true)), true).productionReady, false);
  assert.deepEqual(sanitationSettings(sanitationRuleIds.map(r => version(r, r === 'SN-16')), true).missing, ['SN-16']);
  assert.equal(sanitationSettings(sanitationRuleIds.map(r => version(r, false)), true).productionReady, true);
  assert.equal(sanitationSettings(sanitationRuleIds.slice(0, 15).map(r => version(r, false)), true).productionReady, false);
  assert.equal(sanitationSettings([version('SN-14', true, { invoiceToleranceMinor: 500 })], false).settings.invoiceToleranceMinor, 500);
  assert.equal(sanitationSettings([version('SN-14', true, { invoiceToleranceMinor: 500 })], true).settings.invoiceToleranceMinor, 0, 'a synthetic fixture never applies in production');
});

test('rules workflow: segregation of duties, rejected and missing decisions, approved synthetic fixtures change behaviour per district', async () => {
  const x = await opsWorld();
  const { w, h, ok } = x;
  await x.checklist('a');
  // Missing: with no decision every rule reports as a demo default and the Ministry view lists all sixteen as missing.
  const ministry = await ok(h.request('/v1/ministry/sanitation', x.ministry1), 200);
  assert.equal(ministry.rows.find((r: { temple: { id: string } }) => r.temple.id === x.t('a')).rulesMissing.length, 16);
  assert.equal((await ok(h.request('/v1/sanitation/contracts', x.accountant.a), 200)).sources['SN-14'].state, 'demo-default');
  // Validation and permissions.
  assert.equal((await propose(x, 'SN-14', { payoutMaxAttempts: 99 })).json().error, 'invalid_parameters');
  assert.equal((await propose(x, 'SN-17', {})).status >= 400, true);
  assert.equal((await h.request('/v1/hospitality/rules/propose', x.officer.a, { rule: 'SN-14', jurisdiction: 'syn-dist-1', text: 'Not the Ministry (synthetic).', parameters: {}, reason: 'x' })).status, 403, 'a temple officer cannot propose a rule');
  // Segregation of duties: the proposer cannot review; the reviewer cannot decide; a decision needs the order reference, date and authority.
  const v = (await ok(propose(x, 'SN-14', { invoiceToleranceMinor: 500, invoiceWindowDays: 45 }), 201)).version;
  assert.equal((await review(x, v.id, w.operator)).status, 403, 'the proposer holds no review power');
  // The same person cannot review and then decide (checked with the synthetic state approver, who holds both powers).
  const viaOperator = (await ok(propose(x, 'SN-15', {}, 'syn-dist-2'), 201)).version;
  await ok(review(x, viaOperator.id, x.ruleDecider), 200);
  assert.equal((await decide(x, viaOperator.id, 'approved', x.ruleDecider)).json().error, 'self_review_refused', 'the reviewer cannot also decide');
  assert.equal((await decide(x, v.id)).status >= 400, true, 'a version that has not been reviewed cannot be decided');
  await ok(review(x, v.id), 200);
  assert.equal((await decide(x, v.id, 'approved', x.w.approver)).status >= 400, true, 'the reviewer cannot decide');
  assert.equal((await h.request('/v1/hospitality/rules/decide', x.ruleDecider, { version: v.id, outcome: 'approved', note: 'No order reference (synthetic)' })).json().error, 'order_reference_required');
  // Rejected: the version is closed, nothing changes, and the rule stays missing (a demo default).
  const rejected = (await ok(decide(x, v.id, 'rejected'), 200)).version;
  assert.deepEqual([rejected.status, rejected.synthetic], ['rejected', true]);
  assert.equal((await ok(h.request('/v1/sanitation/contracts', x.accountant.a), 200)).settings.invoiceToleranceMinor, 0);
  assert.equal((await ok(h.request('/v1/sanitation/contracts', x.accountant.a), 200)).sources['SN-14'].state, 'demo-default');
  // Approved synthetic fixtures: SN-13 (no engagement approval), SN-14 (tolerance), SN-15 (consumables off), SN-16 (one reading is enough).
  const sn13 = await fixture(x, 'SN-13', { contractApproval: false });
  assert.equal(sn13.synthetic, true);
  await fixture(x, 'SN-14', { invoiceToleranceMinor: 500 });
  await fixture(x, 'SN-16', { breachSamples: 1 });
  const view = await ok(h.request('/v1/sanitation/contracts', x.accountant.a), 200);
  assert.deepEqual([view.settings.contractApproval, view.settings.invoiceToleranceMinor, view.sources['SN-14'].state], [false, 500, 'approved-synthetic-fixture']);
  const a1 = await x.area('a');
  const c = (await ok(h.request('/v1/sanitation/contracts', x.officer.a, { requestKey: w.next('ctr'), code: 'SYN-CREW-1', vendorName: 'Synthetic Cleaning Services', vendorRef: x.crewVendorRef, areas: [a1.id],
    ratePerRoundMinor: 25000, validFrom: '2027-01-09', validTo: '2027-03-01', reason: 'Synthetic engagement' }), 201)).contract;
  assert.equal(c.status, 'active', 'SN-13 fixture: no independent approval required');
  await x.closedCrewRound(a1.id);
  assert.equal((await x.invoice(c.id, 25400, 'VND-RULE-001')).status, 201, 'SN-14 fixture: 4.00 over is within the 5.00 tolerance');
  assert.equal((await x.invoice(c.id, 25000, 'VND-RULE-002')).json().error, 'no_verified_rounds');
  // A rule applies per district: temple B is in the same district, so it follows the same fixture; the dist-2 proposal above was never decided and changes nothing.
  assert.deepEqual([(await ok(h.request('/v1/sanitation/contracts', x.accountant.b), 200)).settings.invoiceToleranceMinor, (await ok(h.request('/v1/sanitation/contracts', x.accountant.b), 200)).sources['SN-14'].state], [500, 'approved-synthetic-fixture']);
  // SN-15 fixture: consumables disabled for the district.
  await fixture(x, 'SN-15', { consumablesEnabled: false });
  assert.equal((await h.request('/v1/sanitation/stock/items', x.storekeeper.a, { requestKey: w.next('itm'), code: 'PHENYL', name: 'Phenyl', unit: 'litre', lowStockAt: 1 })).json().error, 'consumables_not_enabled');
  // SN-16 fixture: one breaching reading opens the round.
  const reg = await ok(h.request('/v1/sanitation/sensors', x.officer.a, { requestKey: w.next('sen'), code: 'BIN-RULE', name: 'Bin sensor', kind: 'bin-fill', area: a1.id, op: 'gt', threshold: 80, severity: 'minor', action: 'inspection' }), 201);
  const r = await x.reading(reg.deviceKey, { seq: 1, value: 95, measuredAt: new Date(x.h.clock().getTime()).toISOString() });
  assert.equal(r.json().routed.action, 'inspection');
  const audit = (await x.h.events()).filter(e => e.action.startsWith('hospitality.rules.'));
  assert.ok(audit.some(e => e.action === 'hospitality.rules.reject') && audit.some(e => e.action === 'hospitality.rules.approve') && audit.some(e => e.outcome === 'denied' && e.reason === 'self_review_refused'));
});

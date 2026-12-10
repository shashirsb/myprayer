// Pre-GCP batch 4: the PX rules are provisional (proposed value, rationale, approver), decided only through the Ministry pilot-rule path, and in
// production nothing here runs (module activation and writes refused) until the department has decided every PX rule. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin, demoRegistryApprover, demoRegistryOperator } from '../dev/demo.ts';
import { memoryHospitality } from '../dev/hospitality.ts';
import { fixtureTemples, memoryRegistry } from '../dev/registry.ts';
import { assignmentFor, temples } from '../dev/roster.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { procurementDefaults, procurementRuleIds, procurementRules, procurementSettings, validateProcurementParameters } from '../src/procurement-policy.ts';
import { matchLine, priceLines } from '../src/procurement.ts';
import { procurementWorld } from './procurement-world.ts';

test('PX rules: every rule names a rationale and an approver; defaults are demo-default and never production-ready', () => {
  assert.deepEqual(procurementRuleIds, Array.from({ length: 13 }, (_, i) => 'PX-' + (i + 1)));
  for (const r of procurementRules) { assert.ok(r.rationale.length > 20 && r.approver.length > 20, r.id); assert.ok(Object.keys(r.parameters).length > 0, r.id); }
  const s = procurementSettings([], false);
  assert.equal(s.productionReady, false);
  assert.equal(s.policy.source, 'demo-default');
  assert.equal(s.missing.length, 13);
  // A synthetic approval is used locally but never counts in production.
  const synthetic = [{ rule: 'PX-3', version: 1, status: 'approved', synthetic: true, parameters: { minQuotes: 2 } }];
  assert.equal(procurementSettings(synthetic, false).settings.minQuotes, 2);
  assert.equal(procurementSettings(synthetic, false).sources['PX-3']!.state, 'approved-synthetic-fixture');
  assert.equal(procurementSettings(synthetic, true).settings.minQuotes, procurementDefaults.minQuotes);
  assert.deepEqual(validateProcurementParameters('PX-7', { gstGoodsPercent: 99 }), { error: 'invalid_parameters', field: 'gstGoodsPercent' });
});

test('three-way match arithmetic: quantity, rate and tax tolerances', () => {
  const [line] = priceLines([{ n: 1, kind: 'ingredient', itemId: 'x', name: 'Rice', unit: 'g', quantity: 1000, rateMinor: 20, category: 'goods' }], procurementDefaults);
  assert.deepEqual([line!.netMinor, line!.taxMinor, line!.taxPercent], [20000, 1000, 5]);
  assert.deepEqual(matchLine(line, 1000, { quantity: 1000, rateMinor: 20, taxMinor: 1000 }, procurementDefaults).issues, []);
  assert.deepEqual(matchLine(line, 900, { quantity: 1000, rateMinor: 20, taxMinor: 1000 }, procurementDefaults).issues, ['quantity_above_accepted']);
  assert.deepEqual(matchLine(line, 1000, { quantity: 1000, rateMinor: 21, taxMinor: 1050 }, procurementDefaults).issues, ['rate_differs_from_order']);
  assert.deepEqual(matchLine(line, 1000, { quantity: 1000, rateMinor: 20, taxMinor: 1300 }, procurementDefaults).issues, ['tax_differs_from_computed']);
  assert.deepEqual(matchLine(line, 1000, { quantity: 1000, rateMinor: 21, taxMinor: 1050 }, { ...procurementDefaults, rateTolerancePercent: 5 }).issues, []);
  assert.deepEqual(matchLine(undefined, 0, { quantity: 1, rateMinor: 1, taxMinor: 0 }, procurementDefaults).issues, ['line_not_on_order']);
});

test('a decided PX rule changes behaviour locally with its source shown (synthetic fixture, not a departmental decision)', async () => {
  const p = await procurementWorld({ procurement: ['a'] });
  const { req, ok, who, w } = p;
  w.minute();
  const m = { operator: await w.h.signIn(demoRegistryOperator, 'registry-operator@syn-state'), approver: await w.h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1'),
    decider: await w.h.signIn(demoLogin, 'registry-approver@state') };
  const v = (await ok(req('/v1/hospitality/rules/propose', m.operator, { rule: 'PX-3', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for PX-3 (local verification only).', parameters: { minQuotes: 1, singleQuoteBelowMinor: 0, quoteCeilingMinor: 500000, lowestUnlessJustified: true }, reason: 'Synthetic fixture' }))).version;
  await ok(req('/v1/hospitality/rules/review', m.approver, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
  await ok(req('/v1/hospitality/rules/decide', m.decider, { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/PX-3', orderDate: w.today, authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision' }), 200);
  const board = await ok(req('/v1/procurement', await who.accountant()), 200);
  assert.equal(board.sources['PX-3'].state, 'approved-synthetic-fixture');
  assert.equal(board.settings.minQuotes, 1);
  assert.equal(board.policy.source, 'mixed');
  // Invalid parameters are refused at proposal.
  assert.equal((await req('/v1/hospitality/rules/propose', m.operator, { rule: 'PX-5', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for PX-5 (invalid).', parameters: { rateTolerancePercent: 50 }, reason: 'Synthetic' })).status, 400);
});

test('production gate: procurement and maintenance billing cannot be activated or used until every PX rule is decided by the department', async () => {
  const evidence = memoryEvidence();
  const registry = memoryRegistry(evidence, fixtureTemples());
  const store = memoryHospitality(evidence, registry.serial);
  const [A] = temples;
  const actors: Record<string, unknown> = {
    operator: { personId: 'syn-operator', assignment: assignmentFor('registry-operator', { institution: 'syn-state' }), synthetic: true },
    approver: { personId: 'syn-approver', assignment: assignmentFor('registry-approver', { institution: 'syn-state', jurisdiction: A.jurisdiction }), synthetic: true },
    accountant: { personId: 'syn-accountant', assignment: assignmentFor('accountant', A), synthetic: true },
  };
  const h = makeHospitalityServices(store, { activeActor: async (s: string) => actors[s] as never }, { registry, production: true });
  const has = (reason: string) => (e: unknown) => String((e as Error).message).includes(reason) || JSON.stringify(e).includes(reason);
  for (const module of ['procurement', 'maintenance']) {
    const change = await h.accommodation.core.proposeModule('operator', { temple: A.institution, module, state: 'active', reason: 'Synthetic production check' });
    await assert.rejects(h.accommodation.core.decideModule('approver', { change: change.id, decision: 'approve', reason: 'Synthetic' }), has('procurement_rules_pending'));
  }
  await assert.rejects(h.procurement.recordBudget('accountant', { requestKey: 'prod-gate-key-0001', head: 'KITCHEN', name: 'Kitchen', amount: 1000 }), has('procurement_rules_pending'));
  assert.ok((await evidence.all()).filter(e => e.reason === 'procurement_rules_pending').length >= 3, 'refusals evidenced');
});

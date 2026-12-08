// The opt-in local heritage demo seed (never in production): runs through the real services (module activation by two Ministry people, JH rules as
// labelled synthetic fixtures, items taken into custody by someone other than the clerk, valued by a valuer, a requested issue, bound simulated cover and an incident).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoAssetCustodian, demoAssetValuer, demoFinanceApprover, demoLogin, demoSecondCustodian } from '../dev/demo.ts';
import { harness } from './demo-harness.ts';

test('heritage seed: two temples, valued items, a requested issue, bound cover and a damage incident at A; rules are synthetic fixtures', async () => {
  const h = await harness({ env: { MYPRAYER_DEMO_HERITAGE_SEED: 'local' } });
  const clerkA = await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a'), clerkB = await h.signIn(demoAssetCustodian, 'asset-custodian@temple-b');
  const a = (await h.request('/v1/heritage', clerkA)).json(), b = (await h.request('/v1/heritage', clerkB)).json();
  assert.equal(a.moduleState, 'active'); assert.equal(b.moduleState, 'active');
  assert.ok(Object.values(a.sources as Record<string, { state: string }>).every(s => s.state === 'approved-synthetic-fixture'), 'JH-1 … JH-10 are labelled synthetic fixtures');
  assert.equal(a.productionReady, false);
  assert.equal(a.items.filter((i: { heritage?: unknown }) => i.heritage).length, 4);
  assert.equal(b.items.length, 1);
  assert.ok(a.items.every((i: { valuation?: unknown; custodian?: string }) => i.valuation && i.custodian === demoSecondCustodian));
  assert.equal(a.issues.length, 1); assert.equal(a.issues[0].status, 'requested');
  assert.equal(a.coverages.length, 1); assert.equal(a.coverages[0].status, 'bound');
  assert.equal(a.incidents.length, 1); assert.equal(a.incidents[0].kind, 'damage');
  // The person who requested the issue cannot authorise it; the administrator can.
  const sameAdmin = await h.signIn(demoLogin, 'appointed-administrator@temple-a');
  const issue = a.issues[0].id;
  assert.equal((await h.request('/v1/heritage/issues/authorise', sameAdmin, { issue, decision: 'authorise', reason: 'Synthetic self authorisation' })).status, 403);
  const admin = await h.signIn(demoApprover, 'appointed-administrator@temple-a');
  assert.equal((await h.request('/v1/heritage/issues/authorise', admin, { issue, decision: 'authorise', reason: 'Synthetic authorisation' })).status, 200);
  void demoAssetValuer; void demoFinanceApprover;
});

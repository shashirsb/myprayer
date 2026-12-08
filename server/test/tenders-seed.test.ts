// The opt-in local tenders demo seed (never in production): the module active at both temples, TW rules as labelled synthetic fixtures, verified vendors,
// a published tender with one bid at A and a draft at B (the same tender code in two tenants).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoTenderOfficer } from '../dev/demo.ts';
import { harness } from './demo-harness.ts';

test('tenders seed: two temples, a published tender with three sealed bids past their due time at A, a draft at B; rules are synthetic fixtures', async () => {
  const h = await harness({ env: { MYPRAYER_DEMO_TENDERS_SEED: 'local' } });
  const a = (await h.request('/v1/tenders', await h.signIn(demoTenderOfficer, 'procurement-officer@temple-a'))).json();
  const b = (await h.request('/v1/tenders', await h.signIn(demoTenderOfficer, 'procurement-officer@temple-b'))).json();
  assert.equal(a.moduleState, 'active'); assert.equal(b.moduleState, 'active');
  assert.deepEqual(a.tenders.map((t: { code: string; status: string }) => t.code + ':' + t.status), ['TND-1:published']);
  assert.deepEqual(b.tenders.map((t: { code: string; status: string }) => t.code + ':' + t.status), ['TND-1:draft']);
  assert.equal(a.tenders[0].bids, 3);
  assert.ok(Date.parse(a.tenders[0].bidDueAt) < Date.now(), 'the due time has passed: ready to open');
  assert.equal(a.vendors.length, 3); assert.ok(a.vendors.every((v: { status: string }) => v.status === 'verified'));
  assert.ok(Object.values(a.sources as Record<string, { state: string }>).every(s => s.state === 'approved-synthetic-fixture'), 'TW-1 … TW-12 are labelled synthetic fixtures');
  assert.equal(a.productionReady, false);
});

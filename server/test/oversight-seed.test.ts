// The opt-in local demo seed for Government Oversight (module 18) goes through the real services and leaves two temples with synthetic flags of different ages.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoOvAuditor, demoOvDeputy } from '../dev/demo.ts';
import { harness } from './demo-harness.ts';

test('oversight demo seed: two temples, rules as labelled synthetic fixtures, aged flags, a response with remediation, escalations and a pending export', async () => {
  const h = await harness({ env: { MYPRAYER_DEMO_OVERSIGHT_SEED: 'local' } });
  const store = h.hospitalityStore;
  const flags = await store.find('ovFlags', {});
  assert.equal(flags.length, 5);
  const by = (t: string) => flags.filter(f => f.institution === t);
  assert.equal(by('syn-temple-a').length, 3);
  assert.equal(by('syn-temple-b').length, 2);
  assert.deepEqual(by('syn-temple-a').map(f => f.level).sort(), [0, 2, 2]);
  assert.deepEqual(by('syn-temple-b').map(f => f.level).sort(), [1, 1]);
  assert.equal(flags.filter(f => f.status === 'responded').length, 1);
  assert.equal((await store.find('ovRemediations', {})).length, 2);
  assert.equal((await store.find('ovExports', {})).length, 1);
  const rules = (await store.find('rules', {})).filter(r => r.rule.startsWith('OV-'));
  assert.ok(rules.length >= 10 && rules.every(r => /^SYNTHETIC-FIXTURE/.test(r.decision?.orderReference ?? '')), 'every OV rule is a labelled synthetic fixture');
  h.advance(60_000);
  const deputy = await h.signIn(demoOvDeputy, 'deputy-commissioner@syn-state@syn-dist-1');
  const page = await h.request('/ministry/oversight', deputy);
  assert.equal(page.status, 200);
  assert.match(page.text, /Synthetic Temple B/);
  const dash = (await h.request('/v1/oversight/dashboard', deputy)).json();
  assert.equal(dash.totals.live, 5);
  const auditor = await h.signIn(demoOvAuditor, 'ministry-auditor@syn-state@syn-dist-1');
  assert.equal((await h.request('/ministry/oversight/exports', auditor)).status, 200);
});

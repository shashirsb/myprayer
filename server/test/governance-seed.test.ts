// The opt-in local demo seed for Staff & Governance (module 17) goes through the real services and leaves two temples with synthetic data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoCommitteeChair, demoGovSecretariat } from '../dev/demo.ts';
import { harness } from './demo-harness.ts';

test('governance demo seed: two temples, rules as labelled synthetic fixtures, committee, resolution, order, findings, staffing, budgets', async () => {
  const h = await harness({ env: { MYPRAYER_DEMO_GOVERNANCE_SEED: 'local' } });
  const store = h.hospitalityStore;
  const count = async (kind: string, institution: string) => (await store.find(kind as never, { institution })).length;
  for (const t of ['syn-temple-a', 'syn-temple-b']) {
    assert.ok(await count('govCases', t) >= 1, 'cases at ' + t);
    assert.ok(await count('staffWorkers', t) === 4, 'workers at ' + t);
    assert.ok(await count('staffShifts', t) === 2, 'shifts at ' + t);
    assert.ok(await count('staffBudgets', t) === 1, 'budgets at ' + t);
  }
  const a = 'syn-temple-a';
  assert.equal((await store.find('govCommittees', { institution: a, live: true })).length, 1);
  const [res] = await store.find('govResolutions', { institution: a });
  assert.equal(res.status, 'effective');
  const rules = (await store.find('rules', {})).filter(r => r.rule.startsWith('GV-'));
  assert.ok(rules.length >= 16 && rules.every(r => r.synthetic !== false && /^SYNTHETIC-FIXTURE/.test(r.decision?.orderReference ?? '')), 'every GV rule is a labelled synthetic fixture');
  // The signed-in pages show the seeded data.
  h.advance(60_000);
  const chair = await h.signIn(demoCommitteeChair, 'committee-chair@temple-a');
  const page = await h.request('/temple/governance/committee', chair);
  assert.equal(page.status, 200);
  assert.match(page.text, /Adopt the annual maintenance plan/);
  const approver = await h.signIn(demoApprover, 'appointed-administrator@temple-a');
  const staffing = await h.request('/temple/staffing/pay', approver);
  assert.equal(staffing.status, 200);
  assert.match(staffing.text, /FY2026-27/);
  const secretariat = await h.signIn(demoGovSecretariat, 'department-secretariat@syn-state');
  const ministry = await h.request('/ministry/governance', secretariat);
  assert.match(ministry.text, /Synthetic Temple B/);
});

test('reporting: evidence and the mart outbox carry counts and references only, no case text, names or findings text', async () => {
  const h = await harness({ env: { MYPRAYER_DEMO_GOVERNANCE_SEED: 'local' } });
  const events = (await h.events()).filter(e => /^(governance|staffing)\./.test(e.action));
  assert.ok(events.length > 40, 'the seed left an audit trail');
  const text = JSON.stringify(events);
  for (const secret of ['offering counts', 'Synthetic staff member', 'Synthetic contract worker', 'Synthetic volunteer', 'receipts register', 'cash book', 'Visitor register', 'accounts produced', 'Synthetic relative',
    'Synthetic findings', 'acting arrangement', 'demo-cleaner', 'demo-crew-1']) assert.equal(text.includes(secret), false, 'leaked into evidence: ' + secret);
  assert.ok(events.some(e => e.outcome === 'allowed'));
});

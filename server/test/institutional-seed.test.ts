// The opt-in local institutional demo seed (never in production): runs through the real services (capability activation by two Ministry people, IN rules as
// labelled synthetic fixtures, independent approvals, published public cards), temple by temple. Temple B has only mantapa and education active.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoInstitutionSupervisor, demoLogin } from '../dev/demo.ts';
import { harness } from './demo-harness.ts';

test('institutions seed: six capabilities at A, two at B, synthetic IN fixtures, independent approvals, published cards, and nothing of A at B', async () => {
  const h = await harness({ env: { MYPRAYER_DEMO_INSTITUTIONS: 'local' } });
  const officerA = await h.signIn(demoLogin, 'executive-officer@temple-a'), officerB = await h.signIn(demoLogin, 'executive-officer@temple-b');
  const a = (await h.request('/v1/institutional', officerA)).json(), b = (await h.request('/v1/institutional', officerB)).json();
  assert.deepEqual(a.capabilities.map((c: { state: string }) => c.state), Array(6).fill('active'));
  assert.deepEqual(b.capabilities.filter((c: { state: string }) => c.state === 'active').map((c: { id: string }) => c.id), ['mantapa', 'education']);
  assert.ok(Object.values(a.sources as Record<string, { state: string }>).every(s => s.state === 'approved-synthetic-fixture'), 'IN-1 … IN-14 are labelled synthetic fixtures');
  assert.equal(a.productionReady, false);
  assert.equal(a.cards.published, 5);
  const hall = (await h.request('/v1/institutional/mantapa', officerA)).json();
  assert.equal(hall.halls.length, 1); assert.equal(hall.halls[0].decision.by, demoApprover); assert.notEqual(hall.halls[0].decision.by, hall.halls[0].proposedBy);
  const scholarships = (await h.request('/v1/institutional/scholarships', await h.signIn(demoInstitutionSupervisor, 'module-supervisor@temple-a'))).json();
  assert.equal(scholarships.schemes.length, 1);
  // Public page of A shows five kinds of cards and no marriage, no personal data; B shows nothing.
  const publicA = (await h.request('/v1/public/temples/' + (await h.request('/v1/institutional', officerA)).json().temple.registryCode + '/institutions')).json();
  assert.deepEqual(Object.keys(publicA.sections).sort(), ['affiliates', 'courses', 'programmes', 'publications', 'schemes']);
  const text = JSON.stringify(publicA);
  for (const secret of ['Synthetic Family', 'wedding', 'Synthetic Applicant', 'Synthetic Student', 'Synthetic Sponsor', '9000030']) assert.ok(!text.includes(secret), secret);
  const publicB = (await h.request('/v1/public/temples/' + b.temple.registryCode + '/institutions')).json();
  assert.deepEqual(publicB.sections, {});
  // Temple B has nothing of A's records.
  assert.equal(JSON.stringify((await h.request('/v1/institutional/mantapa', officerB)).json()).includes(hall.halls[0].id), false);
  const ministry = (await h.request('/v1/ministry/institutions', await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1'))).json();
  assert.ok(ministry.rows.length >= 2);
});

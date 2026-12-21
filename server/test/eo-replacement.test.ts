// Replacing a temple's Executive Officer: the post belongs to the temple; the Ministry approves; the outgoing seat and sessions end;
// the new officer takes over; the former officer stays in the history.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoRegistryOperator, demoTicketingSupervisor } from '../dev/demo.ts';
import { harness } from './demo-harness.ts';

test('EO replacement: governed, outgoing seat and sessions end, incoming takes the post, history kept', async () => {
  const h = await harness();
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const onboarded = await h.request('/v1/registry/temples', operator, { id: 'syn-temple-r', name: 'Synthetic Temple R', jurisdiction: 'syn-dist-1', governmentCode: 'GOV-R-0001', reason: 'Synthetic onboarding' });
  assert.equal(onboarded.status, 201, onboarded.text);
  assert.equal((await h.decide(onboarded.json().change)).status, 200);
  const first = (await h.request('/v1/registry/officer', operator, { temple: 'syn-temple-r', nominee: demoApprover, reason: 'First EO' })).json().change as string;
  assert.equal((await h.decide(first)).status, 200);
  const outgoing = await h.signIn(demoApprover, first);
  assert.equal((await h.request('/ministry/registry/temples/syn-temple-r', operator)).status, 200);

  // Without the replace flag a second nomination is refused; the same person is refused as a replacement.
  assert.equal((await h.request('/v1/registry/officer', operator, { temple: 'syn-temple-r', nominee: demoTicketingSupervisor, reason: 'No flag' })).status, 409);
  assert.equal((await h.request('/v1/registry/officer', operator, { temple: 'syn-temple-r', nominee: demoApprover, replace: '1', reason: 'Same person' })).status, 409);

  const proposal = await h.request('/v1/registry/officer', operator, { temple: 'syn-temple-r', nominee: demoTicketingSupervisor, replace: '1', reason: 'Transfer of the outgoing officer' });
  assert.equal(proposal.status, 201, proposal.text);
  const record = () => h.registryStore.temples.get('syn-temple-r')!;
  assert.equal(record().firstOfficer, demoApprover, 'nothing changes before approval');
  // The proposer cannot approve their own proposal; the registry approver decides.
  assert.equal((await h.request('/v1/registry/changes/approve', operator, { change: proposal.json().change, reason: 'Self' })).status, 403);
  assert.equal((await h.decide(proposal.json().change)).status, 200);
  assert.equal(record().firstOfficer, demoTicketingSupervisor);
  assert.deepEqual(record().formerOfficers?.map(f => f.personId), [demoApprover]);
  // The outgoing officer's session is ended: the old cookie no longer works.
  assert.equal((await h.request('/v1/session', outgoing)).status, 401);
  const incoming = await h.signIn(demoTicketingSupervisor, proposal.json().change);
  assert.equal((await h.request('/v1/session', incoming)).status, 200);
  // The history still names the first officer's appointment.
  const history = await h.request('/ministry/registry/temples/syn-temple-r', operator);
  assert.match(history.text, /Earlier executive officers/);
  assert.ok(history.text.includes(demoApprover));
});

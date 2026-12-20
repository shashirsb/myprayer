// RS-1 (Shashi 2026-12-20, decision card "Who signs off a repair that Lakshmi gave to a worker?"): the person who gave a repair to a worker
// may not sign it off; the Executive Officer does. The worker who repaired it still never signs off (MA-6).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoMaintenanceSupervisor } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { assetsWorld, jpeg } from './assets-world.ts';

test('RS-1: the person who gave out a repair cannot sign it off; the EO signs it off', async () => {
  const { w, h, sessions, records } = await assetsWorld();
  const { ok } = w;
  const asset = records.verified;
  const order = (await ok(h.request('/v1/assets/faults', sessions.reporter, { asset: asset.id, requestKey: w.next('wo'), description: 'Generator will not start in the morning', severity: 'high' }))).workOrder;
  const contractor = 'demo-contractor|works-contractor@temple-a';
  await ok(h.request('/v1/assets/work-orders/assign', sessions.supervisor, { workOrder: order.id, assignee: contractor }), 200);
  // The same person also holds a works-certifier seat (like Lakshmi on the laptop: administrator and works certifier).
  const seat = { ...assignmentFor('works-certifier', { institution: w.temple('a'), jurisdiction: 'syn-dist-1' }, h.clock().getTime()), id: 'works-certifier@same-person' };
  h.accounts.get(demoMaintenanceSupervisor)!.assignments.push(seat);
  w.minute();
  const sameCertifier = await h.signIn(demoMaintenanceSupervisor, seat.id);
  await h.raw('/v1/assets/evidence?purpose=repair&workOrder=' + order.id, sessions.contractor, jpeg(7));
  await ok(h.request('/v1/assets/work-orders/repair', sessions.contractor, { workOrder: order.id, summary: 'Cleaned the fuel filter and tested it', conditionAfter: 'good' }), 200);
  // The page tells the giver the EO signs off, and offers no sign-off form.
  const page = await h.request('/temple/assets/work-orders/' + order.id, sameCertifier);
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.text, /\/v1\/assets\/work-orders\/sign-off/);
  const refused = await h.request('/v1/assets/work-orders/sign-off', sameCertifier, { workOrder: order.id, decision: 'approve', note: 'Checked, runs fine' });
  assert.equal(refused.status, 403);
  assert.equal(refused.json().error, 'assigner_sign_off_goes_to_eo', refused.text);
  // The EO of an EO-final temple sees the form and signs it off.
  const eoPage = await h.request('/temple/assets/work-orders/' + order.id, sessions.finalOfficer);
  assert.match(eoPage.text, /\/v1\/assets\/work-orders\/sign-off/);
  const signed = await ok(h.request('/v1/assets/work-orders/sign-off', sessions.finalOfficer, { workOrder: order.id, decision: 'approve', note: 'Checked, runs fine' }), 200);
  assert.equal(signed.workOrder.status, 'closed');
  assert.equal(signed.workOrder.signOff.role, 'executive-officer');
});

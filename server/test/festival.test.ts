// Festival control (module 13): the plan lifecycle, approval separation, shifts, counts and queue actions, incidents, notices, sanitation requests,
// shuttle departures, the after-action review, and the audit record of each step.
import assert from 'node:assert/strict';
import test from 'node:test';
import { festivalWorld } from './festival-world.ts';

test('a plan is built, submitted, approved by a different person, run live and closed', async () => {
  const f = await festivalWorld();
  const { ok, req, p, w } = f;
  let plan = await f.create();
  assert.equal(plan.status, 'draft');
  // An incomplete plan does not submit.
  const early = await req('/v1/festival/plans/submit', p.officer.a, { festival: plan.id });
  assert.equal(early.status, 409, early.text);
  plan = await f.fill(plan);
  plan = await f.gates(plan);
  plan = await f.procession(plan);
  assert.equal(plan.zones.length, 3);
  // The submitter cannot approve; a person without approval power cannot; a different approver can.
  await ok(req('/v1/festival/plans/submit', p.officer.a, { festival: plan.id, version: plan.version }), 200);
  const self = await req('/v1/festival/plans/decide', p.self, { festival: plan.id, decision: 'approve', note: 'Self approval attempt' });
  assert.equal(self.status, 403, self.text);
  assert.equal((await req('/v1/festival/plans/decide', p.control.a, { festival: plan.id, decision: 'approve', note: 'Not an approver' })).status, 403);
  const approved = (await ok(req('/v1/festival/plans/decide', p.approver.a, { festival: plan.id, decision: 'approve', note: 'Synthetic approval' }), 200)).festival;
  assert.equal(approved.status, 'approved');
  // An approved plan that changes goes back to draft.
  const changed = (await ok(f.amend('contacts', { desk: 'Parking desk', name: 'Parking officer', phone: '9000010003', hours: 'All day' }, approved), 200)).festival;
  assert.equal(changed.status, 'approved', 'contacts never need approval');
  const reopened = (await ok(f.amend('shuttles', { code: 'SH2', name: 'Second shuttle', stops: 'A\nB', departures: '08:00', capacity: 10, accessible: 'true' }, changed), 200)).festival;
  assert.equal(reopened.status, 'draft');
  await ok(req('/v1/festival/plans/submit', p.officer.a, { festival: plan.id, version: reopened.version }), 200);
  await ok(req('/v1/festival/plans/decide', p.approver.a, { festival: plan.id, decision: 'approve', note: 'Synthetic approval again' }), 200);
  // Not yet time to go live (more than a day before the first day).
  const tooEarly = await req('/v1/festival/plans/live', p.control.a, { festival: plan.id });
  assert.equal(tooEarly.status, 409);
  await f.jump(3 * 86_400_000);
  const live = (await ok(req('/v1/festival/plans/live', p.control.a, { festival: plan.id }), 200)).festival;
  assert.equal(live.status, 'live');
  // Close before the last day needs early=yes.
  const refused = await req('/v1/festival/plans/close', p.control.a, { festival: plan.id, note: 'Closing early test' });
  assert.equal(refused.status, 409);
  const closed = (await ok(req('/v1/festival/plans/close', p.control.a, { festival: plan.id, note: 'Closing early', early: 'yes' }), 200)).festival;
  assert.equal(closed.status, 'closed');
  assert.ok(closed.reviewDue);
  const actions = (await f.events()).map(e => e.action + ':' + e.outcome);
  for (const a of ['festival.create', 'festival.submit', 'festival.decide', 'festival.golive', 'festival.close']) assert.ok(actions.some(x => x.startsWith(a)), a + ' in ' + actions.join(','));
  void w;
});

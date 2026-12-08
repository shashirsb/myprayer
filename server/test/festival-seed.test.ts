// The opt-in local festival demo seed (never in production): runs through the real services (module activation by two Ministry people, FE rules as
// labelled synthetic fixtures, a plan approved by a different person, shifts, a revised notice, a count and an incident), temple by temple.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoFestivalControl, demoLogin, demoMarshal, demoVolunteer } from '../dev/demo.ts';
import { harness } from './demo-harness.ts';

test('festival seed: two temples, a live festival at A with its shifts, notice, count and incident, a draft plan at B; rules are synthetic fixtures', async () => {
  const h = await harness({ env: { MYPRAYER_DEMO_FESTIVAL_SEED: 'local' } });
  const officerA = await h.signIn(demoLogin, 'executive-officer@temple-a'), officerB = await h.signIn(demoLogin, 'executive-officer@temple-b');
  const a = (await h.request('/v1/festival', officerA)).json(), b = (await h.request('/v1/festival', officerB)).json();
  assert.equal(a.moduleState, 'active'); assert.equal(b.moduleState, 'active');
  assert.deepEqual(a.festivals.map((f: { code: string; status: string }) => f.code + ':' + f.status), ['RATHA-DEMO:live']);
  assert.deepEqual(b.festivals.map((f: { code: string; status: string }) => f.code + ':' + f.status), ['UTSAVA-DEMO:draft']);
  assert.ok(Object.values(a.sources as Record<string, { state: string }>).every(s => s.state === 'approved-synthetic-fixture'), 'FE-1 … FE-13 are labelled synthetic fixtures');
  assert.equal(a.productionReady, false);
  const view = (await h.request('/v1/festival/detail?id=' + a.festivals[0].id, officerA)).json();
  assert.equal(view.festival.decision.by, demoApprover); assert.notEqual(view.festival.decision.by, view.festival.draftedBy);
  assert.equal(view.shifts.length, 2); assert.equal(view.shifts[0].assignees[0].personId, demoMarshal);
  assert.equal(view.notices.filter((n: { current?: boolean }) => n.current).length, 1);
  assert.equal(view.board.find((z: { zone: { code: string } }) => z.zone.code === 'GATE-E').last.count, 430);
  assert.equal(view.incidents.length, 1);
  // The control room, marshal and volunteer see what their roles allow; temple B sees nothing of A.
  assert.equal((await h.request('/v1/festival/detail?id=' + a.festivals[0].id, await h.signIn(demoFestivalControl, 'module-supervisor@temple-a'))).status, 200);
  assert.equal((await h.request('/v1/festival/detail?id=' + a.festivals[0].id, await h.signIn(demoMarshal, 'crowd-worker@temple-a'))).json().mode, 'assigned');
  assert.equal((await h.request('/v1/festival/detail?id=' + a.festivals[0].id, await h.signIn(demoVolunteer, 'volunteer@temple-a'))).json().mode, 'assigned');
  assert.equal((await h.request('/v1/festival/detail?id=' + a.festivals[0].id, officerB)).status, 403);
  const ministry = (await h.request('/v1/ministry/festivals', await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1'))).json();
  assert.equal(ministry.rows.find((r: { temple: { id: string } }) => r.temple.id === 'syn-temple-a').live, 1);
});

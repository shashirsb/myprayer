// Phase 10: cleaning shifts, attendance, absence, replacement and handover. A worker cannot hold overlapping shifts here or at another temple (the refusal never names
// the other temple); unfinished rounds are never lost: handed over at checkout, or moved to the replacement of an absent attendant.
import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitationWorld } from './sanitation-world.ts';

test('shifts: plan, overlap and cross-temple conflicts, check-in window, handover of unfinished rounds at checkout', async () => {
  const x = await sanitationWorld();
  const { h, w } = x;
  await x.checklist('a');
  const area = await x.area('a', { category: 'toilets', name: 'North toilets' });
  const sup = x.supervisor.a;
  const plan = (fields: Record<string, unknown> = {}, who = sup) => h.request('/v1/sanitation/shifts/plan', who, { requestKey: w.next('sft'), day: w.today, start: '09:00', end: '17:00', worker: 'demo-cleaner', areas: [area.id], ...fields });
  const worker = await x.pick('demo-cleaner');
  const body = { requestKey: 'sft-fixed-key-001', day: w.today, start: '09:00', end: '17:00', worker, areas: [area.id], note: 'Morning toilets' };
  const first = await w.ok(h.request('/v1/sanitation/shifts/plan', sup, body), 201);
  assert.match(first.shift.number, /\/SFT\/000001$/);
  assert.equal(first.shift.status, 'planned');
  const again = await w.ok(h.request('/v1/sanitation/shifts/plan', sup, body), 200);
  assert.deepEqual([again.replayed, again.shift.id], [true, first.shift.id]);
  assert.equal((await h.request('/v1/sanitation/shifts/plan', sup, { ...body, end: '18:00' })).json().error, 'request_key_reused');
  // Validation and authority.
  assert.equal((await plan({ worker, day: '2020-01-01' })).json().error, 'day_in_past');
  assert.equal((await plan({ worker, start: '17:00', end: '09:00' })).json().error, 'invalid_shift_length');
  assert.equal((await plan({ worker: 'demo-sanitation-accountant' })).json().error, 'worker_not_eligible');
  assert.equal((await plan({ worker }, x.cleaner.a)).status, 403, 'an attendant cannot plan shifts');
  // Overlap at this temple, and at the other temple (same person holds both seats): refused without naming it.
  assert.equal((await plan({ worker, start: '16:00', end: '20:00' })).json().error, 'shift_conflict');
  const other = await h.request('/v1/sanitation/shifts/plan', x.supervisor.b, { requestKey: w.next('sft'), day: w.today, start: '12:00', end: '14:00', worker: await x.pick('demo-cleaner', x.supervisor.b) });
  assert.deepEqual([other.status, other.json().error], [409, 'worker_unavailable']);
  assert.equal(JSON.stringify(other.json()).includes(w.code('a')), false);
  // No overlap: an evening shift is fine.
  await w.ok(plan({ worker, start: '18:00', end: '21:00' }), 201);
  // Check-in: only the worker; not before the early window (planned 09:00 and now 10:00 is fine; the evening shift is too early).
  const roster = await w.ok(h.request('/v1/sanitation/shifts?day=' + w.today, x.cleaner.a), 200);
  assert.equal(roster.shifts.length, 2, 'the attendant sees her own shifts');
  assert.equal((await h.request('/v1/sanitation/shifts/checkin', x.second.a, { shift: first.shift.id })).json().error, 'permission_denied', 'another attendant cannot act on it (the reason is not disclosed)');
  const evening = roster.shifts.find((s: { start: string }) => s.start === '18:00');
  assert.equal((await h.request('/v1/sanitation/shifts/checkin', x.cleaner.a, { shift: evening.id })).json().error, 'too_early');
  const inn = await w.ok(h.request('/v1/sanitation/shifts/checkin', x.cleaner.a, { shift: first.shift.id }), 200);
  assert.deepEqual([inn.shift.status, !!inn.shift.checkInAt], ['present', true]);
  assert.equal((await w.ok(h.request('/v1/sanitation/shifts/checkin', x.cleaner.a, { shift: first.shift.id }), 200)).replayed, true);
  // Unfinished round: checkout needs a handover to a named eligible person and a note; the round moves and keeps its history.
  const round = await x.once(area.id, { assignee: worker });
  assert.equal((await h.request('/v1/sanitation/shifts/checkout', x.cleaner.a, { shift: first.shift.id })).json().error, 'handover_required');
  assert.equal((await h.request('/v1/sanitation/shifts/checkout', x.cleaner.a, { shift: first.shift.id, handoverTo: worker, note: 'Handing over' })).json().error, 'handover_target_not_eligible', 'not to oneself');
  const next = await x.pick('demo-second-cleaner');
  const out = await w.ok(h.request('/v1/sanitation/shifts/checkout', x.cleaner.a, { shift: first.shift.id, handoverTo: next, note: 'North toilets not yet cleaned' }), 200);
  assert.deepEqual([out.shift.status, out.handedOver, out.shift.handover.rounds], ['completed', 1, [round.id]]);
  const moved = (await w.ok(h.request('/v1/sanitation/round?id=' + round.id, x.second.a), 200)).round;
  assert.equal(moved.assignee.personId, 'demo-second-cleaner');
  assert.equal(moved.previousAssignees.length, 1);
  assert.equal((await h.request('/v1/sanitation/round?id=' + round.id, x.cleaner.a)).status, 403, 'the first attendant no longer sees it');
  // Review by a supervisor (not the worker).
  const reviewed = await w.ok(h.request('/v1/sanitation/shifts/review', sup, { shift: first.shift.id, note: 'Fine' }), 200);
  assert.equal(!!reviewed.shift.review, true);
  assert.equal((await h.request('/v1/sanitation/shifts/review', x.cleaner.a, { shift: first.shift.id })).status, 403);
});

test('shifts: absence needs a reason, a replacement takes the unfinished rounds, conflicts are refused, history is kept', async () => {
  const x = await sanitationWorld();
  const { h, w } = x;
  await x.checklist('a');
  const area = await x.area('a', { category: 'toilets', name: 'South toilets' });
  const sup = x.supervisor.a;
  const worker = await x.pick('demo-cleaner'), second = await x.pick('demo-second-cleaner');
  const shift = (await w.ok(h.request('/v1/sanitation/shifts/plan', sup, { requestKey: w.next('sft'), day: w.today, start: '11:00', end: '15:00', worker, areas: [area.id] }), 201)).shift;
  const round = await x.once(area.id, { assignee: worker, times: '11:30' });
  assert.equal((await h.request('/v1/sanitation/shifts/absent', sup, { shift: shift.id })).json().error, 'reason_required');
  assert.equal((await h.request('/v1/sanitation/shifts/absent', x.cleaner.a, { shift: shift.id, reason: 'Unwell, informed by phone' })).status, 403, 'only a supervisor records an absence');
  const absent = await w.ok(h.request('/v1/sanitation/shifts/absent', sup, { shift: shift.id, reason: 'Unwell, informed by phone' }), 200);
  assert.equal(absent.shift.status, 'absent');
  assert.equal((await h.request('/v1/sanitation/shifts/checkin', x.cleaner.a, { shift: shift.id })).json().error, 'shift_not_open');
  const roster = await w.ok(h.request('/v1/sanitation/shifts?day=' + w.today, sup), 200);
  assert.deepEqual(roster.absentNeedingReplacement, [shift.id]);
  // The replacement may not clash with their own shift.
  await w.ok(h.request('/v1/sanitation/shifts/plan', sup, { requestKey: w.next('sft'), day: w.today, start: '12:00', end: '14:00', worker: second }), 201);
  assert.equal((await h.request('/v1/sanitation/shifts/replace', sup, { shift: shift.id, requestKey: w.next('rpl'), replacement: second })).json().error, 'shift_conflict');
  assert.equal((await h.request('/v1/sanitation/shifts/replace', sup, { shift: shift.id, requestKey: w.next('rpl'), replacement: worker })).json().error, 'worker_not_eligible');
  // A free colleague: the inspector persona (also holds the attendant permission) is eligible.
  const third = await x.pick('demo-sanitation-inspector');
  const rep = await w.ok(h.request('/v1/sanitation/shifts/replace', sup, { shift: shift.id, requestKey: w.next('rpl'), replacement: third }), 201);
  assert.deepEqual([rep.moved, rep.shift.status, rep.replacement.replaces.personId], [1, 'replaced', 'demo-cleaner']);
  const moved = (await w.ok(h.request('/v1/sanitation/round?id=' + round.id, x.inspector.a), 200)).round;
  assert.deepEqual([moved.assignee.personId, moved.previousAssignees[0].personId], ['demo-sanitation-inspector', 'demo-cleaner']);
  assert.equal((await w.ok(h.request('/v1/sanitation/shifts/replace', sup, { shift: shift.id, requestKey: w.next('rpl'), replacement: third }), 200)).replayed, true, 'the same replacement again is a replay');
  assert.equal((await h.request('/v1/sanitation/shifts/replace', sup, { shift: shift.id, requestKey: w.next('rpl'), replacement: second })).json().error, 'shift_not_absent');
  // A temple B supervisor cannot touch temple A's shift.
  assert.equal((await h.request('/v1/sanitation/shifts/absent', x.supervisor.b, { shift: shift.id, reason: 'Not theirs to change' })).status, 403);
});

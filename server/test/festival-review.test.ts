// Festival control (module 13): the after-action review: figures from the record, independent approval, checksum, findings and their completion.
import assert from 'node:assert/strict';
import test from 'node:test';
import { festivalWorld } from './festival-world.ts';

const refusalOf = (r: { json: () => Record<string, any> }) => String(r.json().error ?? '');

test('after-action review: figures come from the record, a different approver signs off, findings are closed by their owners', async () => {
  const f = await festivalWorld();
  const { ok, req, p, w } = f;
  const plan = (await f.both()).a;
  const sh = await f.shift(plan, { start: '07:00', end: '12:00', headcount: 1 });
  await ok(f.assign(sh, 'demo-marshal'), 200);
  await f.at(plan.startDay, '07:05');
  await ok(req('/v1/festival/shifts/attend', p.marshal.a, { shift: sh.id, direction: 'in' }), 200);
  await ok(f.count(plan, 'GATE1', 560), 201);
  f.minutes(5);
  await ok(req('/v1/festival/incidents', p.marshal.a, { festival: plan.id, requestKey: w.next('inc'), category: 'medical', severity: 'high', description: 'A devotee felt dizzy at the east gate (synthetic)' }));
  // Not closed yet: no review.
  assert.equal((await req('/v1/festival/reviews', p.officer.a, { festival: plan.id, requestKey: w.next('rev'), summary: 'A summary of the festival that is long enough' })).status, 409);
  await ok(req('/v1/festival/plans/close', p.control.a, { festival: plan.id, note: 'Closing the festival early', early: 'yes' }), 200);
  const draft = (fields: Record<string, unknown> = {}, who = p.officer.a) => req('/v1/festival/reviews', who, { festival: plan.id, requestKey: w.next('rev'),
    summary: 'The festival ran safely; the east gate reached red once and was managed (synthetic).', findings: `Add a second marshal at the east gate | demo-festival-control | ${f.day(10)}\nWiden the queue barricades | demo-marshal | ${f.day(12)}`, ...fields });
  assert.equal(refusalOf(await draft({ findings: `Bad owner of this finding | nobody-here | ${f.day(10)}` })), 'finding_owner_not_eligible');
  assert.equal(refusalOf(await draft({ findings: `Past due finding text | demo-marshal | 2020-01-01` })), 'invalid_finding_due_date');
  assert.equal((await draft({}, p.marshal.a)).status, 403);
  const review = (await ok(draft())).review;
  assert.equal(review.status, 'draft'); assert.equal(review.findings.length, 2);
  const live = await ok(req('/v1/festival/review?id=' + plan.id, p.officer.a), 200);
  assert.equal(live.live.countsRecorded, 1); assert.equal(live.live.redCounts, 1); assert.equal(live.live.incidents, 1); assert.equal(live.live.checkedIn, 1);
  // Submit fixes the figures and the checksum; a submitted review cannot be rewritten; a different approver decides.
  const submitted = (await ok(req('/v1/festival/reviews/submit', p.officer.a, { review: review.id }), 200)).review;
  assert.equal(submitted.status, 'pending'); assert.match(submitted.checksum, /^[0-9a-f]{64}$/); assert.equal(submitted.figures.redCounts, 1);
  assert.equal((await draft()).status, 409);
  assert.equal((await req('/v1/festival/reviews/decide', p.self, { review: review.id, decision: 'approve', note: 'Own review approval attempt' })).status, 403);
  const decided = (await ok(req('/v1/festival/reviews/decide', p.approver.a, { review: review.id, decision: 'approve', note: 'Reviewed and approved' }), 200)).review;
  assert.equal(decided.status, 'approved');
  // Findings are closed by their owners; someone else (a marshal for the control room's finding) cannot.
  assert.equal((await req('/v1/festival/reviews/findings', p.marshal.a, { review: review.id, finding: 'f1', note: 'Not my finding to close' })).status, 403);
  await ok(req('/v1/festival/reviews/findings', p.control.a, { review: review.id, finding: 'f1', note: 'Second marshal added to the roster' }), 200);
  assert.equal(refusalOf(await req('/v1/festival/reviews/findings', p.control.a, { review: review.id, finding: 'f1', note: 'Closing again' })), 'finding_already_done');
  const after = await ok(req('/v1/festival/review?id=' + plan.id, p.officer.a), 200);
  assert.deepEqual(after.review.findings.map((x: { status: string }) => x.status), ['done', 'open']);
  const ministry = await ok(req('/v1/ministry/festivals/temple?id=syn-temple-a', p.ministry1), 200);
  assert.equal(ministry.festivals[0].review, 'approved');
});

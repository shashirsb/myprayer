// Religious education (IN-4): courses, capacity fence, guardians, teacher-bound attendance with audited corrections, independent certificates, retention.
import assert from 'node:assert/strict';
import test from 'node:test';
import { institutionalWorld } from './institutional-world.ts';

type F = Awaited<ReturnType<typeof institutionalWorld>>;
// A Sunday course that started three weeks ago; its Sundays are the class days (today is a Sunday).
const course = async (f: F, fields: Record<string, unknown> = {}) => {
  const c = (await f.ok(f.req('/v1/institutional/courses', f.p.officer.a, { requestKey: f.key('crs'), code: 'VED' + f.key('c').slice(-3).toUpperCase(), title: 'Synthetic Vedic recitation', teacherName: 'Synthetic Teacher', teacherPersonId: 'demo-priest',
    language: 'sa', level: 'beginner', startDay: f.day(-21), endDay: f.day(60), capacity: 3, weekday: 0, start: '07:00', end: '08:00', ...fields }))).course;
  await f.ok(f.req('/v1/institutional/courses/status', f.p.officer.a, { course: c.id, status: 'open' }), 200);
  return c as { id: string };
};
const enrol = (f: F, c: { id: string }, name: string, fields: Record<string, unknown> = {}, who = f.p.helpdesk.a) => f.req('/v1/institutional/enrolments', who, { course: c.id, requestKey: f.key('enr'), studentName: name, dob: '2005-03-04', ...fields });

test('enrolment respects capacity, age, guardians and duplicates; the teacher sees the roster', async () => {
  const f = await institutionalWorld();
  const { ok, req, p } = f;
  const c = await course(f);
  const a = (await ok(enrol(f, c, 'Synthetic Student One'))).enrolment;
  assert.equal(a.status, 'enrolled');
  // Duplicate (same name and birth date) is refused; a minor needs a guardian; the batch is capped.
  assert.equal((await enrol(f, c, 'Synthetic Student One')).status, 409);
  assert.equal((await enrol(f, c, 'Young Student', { dob: '2018-01-01' })).json().error, 'guardian_required');
  await ok(enrol(f, c, 'Young Student', { dob: '2013-01-01', guardianName: 'Synthetic Guardian', guardianPhone: '9000011111' }));
  await ok(enrol(f, c, 'Synthetic Student Three', { dob: '2000-02-02' }));
  const full = await enrol(f, c, 'Synthetic Student Four', { dob: '2001-02-02' });
  assert.equal(full.status, 409, full.text); assert.equal(full.json().error, 'batch_full');
  // The course teacher needs names to mark attendance; the Ministry never sees them (see the scope test).
  const asTeacher = await ok(req('/v1/institutional/courses?id=' + c.id, p.teacher.a), 200);
  assert.ok(JSON.stringify(asTeacher).includes('Synthetic Student One'));
  const asOfficer = await ok(req('/v1/institutional/courses?id=' + c.id, p.officer.a), 200);
  assert.ok(JSON.stringify(asOfficer).includes('Synthetic Student One'));
  // The audit trail carries no student names.
  assert.ok(!JSON.stringify(await f.h.events()).includes('Synthetic Student One'));
  // Another temple's staff cannot enrol into or read this course.
  assert.equal((await enrol(f, c, 'Cross Temple', {}, p.helpdesk.b)).status, 403);
  assert.equal((await req('/v1/institutional/courses?id=' + c.id, p.officer.b)).status, 403);
});

test('attendance is the course teacher only, corrections need a reason, certificates are independent', async () => {
  const f = await institutionalWorld();
  const { ok, req, p } = f;
  const c = await course(f);
  const e = (await ok(enrol(f, c, 'Synthetic Student One'))).enrolment;
  const sunday = f.day(-7);
  // Another teacher is refused (403 with the reason), the bound teacher can record.
  const other = await req('/v1/institutional/attendance', p.teacher2.a, { course: c.id, day: sunday, marks: { [e.id]: 'present' } });
  assert.equal(other.status, 403); assert.equal(other.json().error, 'not_course_teacher');
  assert.equal((await req('/v1/institutional/attendance', p.teacher.a, { course: c.id, day: f.day(-6), marks: { [e.id]: 'present' } })).json().error, 'not_a_class_day');
  assert.equal((await req('/v1/institutional/attendance', p.teacher.a, { course: c.id, day: f.day(7), marks: { [e.id]: 'present' } })).json().error, 'invalid_class_day');
  await ok(req('/v1/institutional/attendance', p.teacher.a, { course: c.id, day: sunday, marks: { [e.id]: 'absent' } }), 200);
  // A second submission for the day is a correction and needs a reason.
  assert.equal((await req('/v1/institutional/attendance', p.teacher.a, { course: c.id, day: sunday, marks: { [e.id]: 'present' } })).status, 400);
  const corrected = await ok(req('/v1/institutional/attendance', p.teacher.a, { course: c.id, day: sunday, marks: { [e.id]: 'present' }, reason: 'Marked absent by mistake' }), 200);
  assert.equal(corrected.corrected, true);
  // No certificate without attendance at the threshold; then proposed by operations and decided by a different person who did not record attendance.
  await ok(req('/v1/institutional/attendance', p.teacher.a, { course: c.id, day: f.day(-14), marks: { [e.id]: 'absent' } }), 200);
  assert.equal((await req('/v1/institutional/certificates', p.supervisor.a, { enrolment: e.id })).json().error, 'attendance_below_threshold');
  await ok(req('/v1/institutional/attendance', p.teacher.a, { course: c.id, day: f.day(0), marks: { [e.id]: 'present' } }), 200);
  await ok(req('/v1/institutional/attendance', p.teacher.a, { course: c.id, day: f.day(-21), marks: { [e.id]: 'present' } }), 200);
  const proposed = (await ok(req('/v1/institutional/certificates', p.supervisor.a, { enrolment: e.id }), 200)).enrolment;
  assert.equal(proposed.certificate.status, 'proposed');
  assert.equal((await req('/v1/institutional/certificates/decide', p.supervisor.a, { enrolment: e.id, decision: 'approve', note: 'Self' })).status, 403);
  const decided = (await ok(req('/v1/institutional/certificates/decide', p.approver.a, { enrolment: e.id, decision: 'approve', note: 'Attendance verified' }), 200)).enrolment;
  assert.equal(decided.status, 'completed');
});

test('a closed course withdraws its public card and refuses enrolment', async () => {
  const f = await institutionalWorld();
  const { ok, req, p, w } = f;
  const c = await course(f);
  const card = (await ok(req('/v1/institutional/cards', p.officer.a, { requestKey: f.key('crd'), source: { kind: 'course', id: c.id }, title_kn: 'ಕೋರ್ಸ್', summary_kn: 'ವೇದ ಪಠಣ ತರಗತಿಯ ಸಾರ್ವಜನಿಕ ವಿವರ', title_en: 'Vedic recitation', summary_en: 'Public details of the recitation class' }))).card;
  await ok(req('/v1/institutional/cards/publish', p.approver.a, { card: card.id }), 200);
  assert.equal((await ok(req('/v1/public/temples/' + w.code('a') + '/institutions', ''), 200)).sections.courses.length, 1);
  assert.equal((await req('/v1/institutional/courses/status', p.officer.a, { course: c.id, status: 'closed' })).status, 400, 'a reason is required');
  await ok(req('/v1/institutional/courses/status', p.officer.a, { course: c.id, status: 'closed', reason: 'Batch complete' }), 200);
  assert.deepEqual((await ok(req('/v1/public/temples/' + w.code('a') + '/institutions', ''), 200)).sections ?? {}, {});
  assert.equal((await enrol(f, c, 'Late Student')).json().error, 'course_not_open');
});

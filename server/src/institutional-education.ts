// Religious education (Module 19, IN-4): courses with a teacher, a weekly schedule and a batch size; enrolment of students (a guardian for
// the young, nobody under the minimum age, never above the batch size even when two clerks enrol the last place together); attendance recorded
// by the teacher for each class day; completion certificates computed from the attendance record and approved by someone who did not record
// the attendance. Student details are erased after the retention period.
//     course: draft ─► open ─► closed          enrolment: enrolled ─► completed (certificate: proposed ─► issued) | withdrawn
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { maskName, maskPhone } from './fund-core.ts';
import { Refusal, Retry, daysBetween, keyPattern, text, validDay } from './hospitality-core.ts';
import type { InstCourse, InstEnrolment, InstSession } from './institutional-store.ts';
import { languageLabels } from './institutional-policy.ts';
import { P, ageOn, codePattern, entry, fingerprint, intOf, minutesOf, phonePattern, studentKeyOf, timePattern } from './institutional.ts';
import type { Ctx } from './institutional.ts';
import { institutionalConsent } from './institutional-consent.ts';
import { istDay } from './settlement.ts';

const weekday = (day: string) => new Date(Date.parse(day + 'T12:00:00Z')).getUTCDay();
export const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const levelLabels: [string, string][] = [['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']];

export function makeEducation(ctx: Ctx) {
  const { store, core, numberFor, mine, loadOwn, approver, screen, lineage, policyRef, withdrawCards } = ctx;
  const { operation, event, refuse, guarded, activeIn, can, synthetic, readAs } = core;
  const crsFacts = (c: Pick<InstCourse, 'id' | 'number' | 'code'>) => ({ course: c.id, courseNumber: c.number, courseCode: c.code });
  // Student facts for the audit record: numbers and ages only, never names, birth dates or guardians.
  const enrFacts = (e: Pick<InstEnrolment, 'id' | 'number' | 'courseId' | 'courseNumber'>) => ({ studentRecord: e.id, studentRecordNumber: e.number, course: e.courseId, courseNumber: e.courseNumber });
  const showStudent = (e: InstEnrolment, full: boolean): InstEnrolment => full ? e : { ...e, student: { name: e.student.name === '(erased)' ? e.student.name : maskName(e.student.name), dob: e.student.dob.slice(0, 4) + '-••-••',
    ...(e.student.guardianName ? { guardianName: maskName(e.student.guardianName) } : {}), ...(e.student.guardianPhone ? { guardianPhone: maskPhone(e.student.guardianPhone) } : {}) } };
  // Attendance of one enrolment from the sessions held while the student was enrolled: sessions that carry a mark for them.
  const attendanceOf = (enrolmentId: string, sessions: InstSession[]) => {
    const marked = sessions.filter(x => x.marks[enrolmentId]);
    const present = marked.filter(x => x.marks[enrolmentId] === 'present').length;
    return { present, total: marked.length, percent: marked.length ? Math.round(present * 1000 / marked.length) / 10 : 0 };
  };
  const teacherOnly = (op: Parameters<typeof can>[0], place: Parameters<typeof can>[2], course: InstCourse) => can(op, P.operate, place) || can(op, P.configure, place) || (can(op, P.teach, place) && (!course.teacherPersonId || course.teacherPersonId === op.actor.personId));

  return {
    async overview(session: string) {
      const op = await operation(session, 'institutional.education.read');
      const { temple, place, s } = await mine(op, [...P.read], true);
      const [courses, enrolments] = await Promise.all([store.find('instCourses', { institution: temple.id }, 2000), store.find('instEnrolments', { institution: temple.id }, 50000)]);
      await store.record(event(op, 'allowed', place, temple.id, { courses: courses.length }));
      return { temple, place, today: istDay(op.at), personId: op.actor.personId, moduleState: (await core.moduleOf(temple.id, 'education')).state, settings: s, languages: languageLabels, levels: levelLabels,
        courses: courses.sort((a, b) => b.seq - a.seq).map(c => ({ ...c, enrolled: enrolments.filter(e => e.courseId === c.id && e.status === 'enrolled').length })),
        can: { create: can(op, P.configure, place), enrol: can(op, P.configure, place) || can(op, P.operate, place) || can(op, P.intake, place), teach: can(op, P.teach, place) || can(op, P.operate, place), certify: can(op, P.approve, place, readAs(op)) } };
    },
    async course(session: string, id: string) {
      const op = await operation(session, 'institutional.course.read');
      const { doc: c, place, s } = await loadOwn(op, 'instCourses', id, [...P.read], true);
      const [enrolments, sessions, cards] = await Promise.all([store.find('instEnrolments', { courseId: c.id }, 5000), store.find('instSessions', { courseId: c.id }, 2000), store.find('instCards', { sourceId: c.id }, 50)]);
      await store.record(event(op, 'allowed', place, c.id, crsFacts(c)));
      const full = ctx.full(op, place) || can(op, P.teach, place), me = op.actor.personId, today = istDay(op.at);
      return { course: c, today, personId: me, settings: s, cards: cards.sort((a, b) => b.revision - a.revision), weekdays: weekdayNames, sessions: sessions.sort((a, b) => b.day.localeCompare(a.day)).map(x => ({ ...x, present: Object.values(x.marks).filter(m => m === 'present').length, marked: Object.keys(x.marks).length })),
        roster: enrolments.sort((a, b) => a.seq - b.seq).map(e => ({ ...showStudent(e, full), attendance: attendanceOf(e.id, sessions) })), events: await lineage(c.institution, new Set([c.id, ...enrolments.map(e => e.id)])),
        can: { status: c.status !== 'cancelled' && can(op, P.configure, place), enrol: c.status === 'open' && (can(op, P.configure, place) || can(op, P.operate, place) || can(op, P.intake, place)), attend: c.status !== 'cancelled' && teacherOnly(op, place, c),
          certify: can(op, P.approve, place, readAs(op)), propose: can(op, P.configure, place) || can(op, P.operate, place), draftCard: c.status === 'open' && can(op, P.configure, place) } };
    },
    async createCourse(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.course.create');
      const { temple, place, s } = await mine(op, [P.configure]);
      await screen(op, place, body);
      const today = istDay(op.at), requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const code = typeof body.code === 'string' && codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null, title = text(body.title, 3, 120), teacherName = text(body.teacherName, 3, 100);
      const language = typeof body.language === 'string' && languageLabels.some(([k]) => k === body.language) ? body.language : null, level = typeof body.level === 'string' && levelLabels.some(([k]) => k === body.level) ? body.level : null;
      const startDay = validDay(body.startDay) ? body.startDay : null, endDay = validDay(body.endDay) ? body.endDay : null, capacity = intOf(body.capacity), minAge = body.minAge === undefined || body.minAge === '' ? s.educationMinAge : intOf(body.minAge);
      const schedule = (Array.isArray(body.schedule) ? body.schedule : [{ weekday: body.weekday, start: body.start, end: body.end }]).map(x => x as Record<string, unknown>)
        .map(x => ({ weekday: intOf(x.weekday), start: typeof x.start === 'string' && timePattern.test(x.start) ? x.start : null, end: typeof x.end === 'string' && timePattern.test(x.end) ? x.end : null }));
      const badSlot = !schedule.length || schedule.some(x => x.weekday === null || x.weekday > 6 || !x.start || !x.end || minutesOf(x.end) - minutesOf(x.start) < 20);
      const invalid = !requestKey ? 'request_key_required' : !code ? 'invalid_code' : !title ? 'title_required' : !teacherName ? 'teacher_required' : !language ? 'invalid_language' : !level ? 'invalid_level' : badSlot ? 'invalid_schedule'
        : !startDay || !endDay || endDay < startDay || endDay < today || daysBetween(startDay, endDay) > 800 ? 'invalid_course_dates' : capacity === null || capacity < 1 || capacity > s.maxBatchSize ? 'invalid_capacity'
        : minAge === null || minAge < s.educationMinAge || minAge > 100 ? 'invalid_min_age' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const sched = schedule.map(x => ({ weekday: x.weekday!, start: x.start!, end: x.end! }));
      const print = fingerprint({ code, title, teacherName, language, level, startDay, endDay, capacity, minAge, sched });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'education', ['not_requested', 'suspended']);
        const [existing] = await tx.find('instCourses', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.createdBy !== op.actor.personId) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { ...crsFacts(existing), replayed: true }));
          return { course: existing, replayed: true };
        }
        const [taken] = await tx.find('instCourses', { institution: temple.id, code });
        if (taken) throw new Refusal('course_code_taken', 409, { courseCode: code! });
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, temple.id, 'CRS');
        const teacherPersonId = typeof body.teacherPersonId === 'string' && /^[A-Za-z0-9_.@-]{3,80}$/.test(body.teacherPersonId) ? body.teacherPersonId : undefined;
        const c: InstCourse = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, code: code!, title: title!, language: language!, level: level!,
          teacherName: teacherName!, ...(teacherPersonId ? { teacherPersonId } : {}), schedule: sched, startDay: startDay!, endDay: endDay!, capacity: capacity!, minAge: minAge!, status: 'draft', createdBy: op.actor.personId, createdAt: at,
          version: 1, history: [entry(op.actor.personId, at, 'created')], policy: policyRef(await ctx.settingsOf(temple)), ...synthetic(op) };
        if (await tx.insert('instCourses', c) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, c.id, { ...crsFacts(c), title: redactText(title!), language: language!, capacity: capacity!, startDay: startDay!, endDay: endDay!, schedule: sched.map(x => weekdayNames[x.weekday].slice(0, 3) + ' ' + x.start).join(',') }));
        return { course: c, replayed: false };
      });
    },
    async setCourseStatus(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.course.status');
      const { doc: c0, place } = await loadOwn(op, 'instCourses', body.course, [P.configure]);
      const to = body.status === 'open' || body.status === 'closed' || body.status === 'cancelled' ? body.status : null, reason = text(body.reason, 5, 250);
      const allowed: Record<string, string[]> = { draft: ['open', 'cancelled'], open: ['closed', 'cancelled'], closed: [], cancelled: [] };
      if (!to || !allowed[c0.status].includes(to) || ((to === 'cancelled' || to === 'closed') && !reason)) return refuse(op, 'invalid_course_change', 400, place, c0.id, { ...crsFacts(c0), from: c0.status, to: to ?? 'invalid' });
      return guarded(op, place, c0.id, async tx => {
        await activeIn(tx, c0.institution, 'education', ['suspended']);
        const c = await tx.get('instCourses', c0.id);
        if (!c || !allowed[c.status].includes(to)) throw new Refusal('invalid_course_change', 409, { from: c?.status ?? 'missing', to });
        const at = op.at.toISOString();
        if (!await tx.update('instCourses', c.id, { version: c.version }, { status: to, version: c.version + 1, history: [...c.history, entry(op.actor.personId, at, to)] })) throw new Retry();
        const stale = to !== 'open' ? await withdrawCards(tx, c.id, 'course_' + to, at, op.actor.personId) : 0;
        await tx.append(event(op, 'allowed', place, c.id, { ...crsFacts(c), from: c.status, to, ...(reason ? { reason: redactText(reason) } : {}), cardsWithdrawn: stale }));
        return { course: { ...c, status: to } };
      });
    },

    // ---- Enrolment (IN-4) ----
    async enrol(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.enrolment.create');
      const { doc: c0, place, s } = await loadOwn(op, 'instCourses', body.course, [P.configure, P.operate, P.intake]);
      await screen(op, place, body, c0.id);
      const today = istDay(op.at), requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const name = text(body.studentName, 3, 100), dob = validDay(body.dob) && body.dob < today ? body.dob : null;
      const age = dob ? ageOn(dob, today) : null;
      const guardianName = text(body.guardianName, 3, 100) ?? undefined, guardianPhone = typeof body.guardianPhone === 'string' && phonePattern.test(body.guardianPhone.trim()) ? body.guardianPhone.trim() : undefined;
      const invalid = !requestKey ? 'request_key_required' : !name ? 'student_name_required' : !dob || age! > 100 ? 'invalid_dob' : c0.status !== 'open' ? 'course_not_open' : age! < c0.minAge ? 'student_too_young'
        : age! < s.guardianBelowAge && (!guardianName || !guardianPhone) ? 'guardian_required' : null;
      if (invalid) return refuse(op, invalid, invalid === 'course_not_open' ? 409 : 400, place, c0.id, { ...crsFacts(c0), field: invalid });
      const studentKey = studentKeyOf(name!, dob!);
      const print = fingerprint({ course: c0.id, studentKey, guardianName: guardianName ?? null, guardianPhone: guardianPhone ?? null });
      return guarded(op, place, c0.id, async tx => {
        await activeIn(tx, c0.institution, 'education');
        const [existing] = await tx.find('instEnrolments', { institution: c0.institution, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.enrolledBy !== op.actor.personId) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { ...enrFacts(existing), replayed: true }));
          return { enrolment: showStudent(existing, true), replayed: true };
        }
        const c = await tx.get('instCourses', c0.id);
        if (!c || c.status !== 'open') throw new Refusal('course_not_open', 409, crsFacts(c0));
        const live = (await tx.find('instEnrolments', { courseId: c.id })).filter(e => e.status === 'enrolled');
        if (live.some(e => e.studentKey === studentKey)) throw new Refusal('already_enrolled', 409, crsFacts(c));
        if (live.length >= c.capacity) throw new Refusal('batch_full', 409, { ...crsFacts(c), capacity: c.capacity });
        // The course document is the fence: two clerks enrolling the last place together cannot both pass (the second sees a newer version and retries).
        if (!await tx.update('instCourses', c.id, { version: c.version }, { version: c.version + 1 })) throw new Retry();
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, c.institution, 'ENR');
        const e: InstEnrolment = { id: randomUUID(), institution: c.institution, jurisdiction: c.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, courseId: c.id, courseNumber: c.number, courseCode: c.code,
          student: { name: name!, dob: dob!, ...(guardianName ? { guardianName } : {}), ...(guardianPhone ? { guardianPhone } : {}) }, studentKey, status: 'enrolled', enrolledBy: op.actor.personId, enrolledAt: at, version: 1,
          history: [entry(op.actor.personId, at, 'enrolled')], policy: policyRef(await ctx.settingsOf(await ctx.templeOf(c.institution))), ...synthetic(op) };
        e.live = true;
        const consentKey = await institutionalConsent(ctx.options.notices, tx, { consent: body.smsConsent, phone: guardianPhone, institution: c.institution, jurisdiction: c.jurisdiction, by: op.actor.personId, at, source: 'institutional-enrolment', ...synthetic(op) });
        if (consentKey) e.consentKey = consentKey;
        if (await tx.insert('instEnrolments', e) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, e.id, { ...enrFacts(e), age: age!, guardianRecorded: !!guardianName, place: live.length + 1, capacity: c.capacity, smsConsent: !!e.consentKey }));
        return { enrolment: showStudent(e, true), replayed: false };
      });
    },
    async withdraw(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.enrolment.withdraw');
      const { doc: e0, place } = await loadOwn(op, 'instEnrolments', body.enrolment, [P.configure, P.operate]);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, e0.id, enrFacts(e0));
      return guarded(op, place, e0.id, async tx => {
        await activeIn(tx, e0.institution, 'education', ['suspended']);
        const e = await tx.get('instEnrolments', e0.id);
        if (!e || e.status !== 'enrolled') throw new Refusal('enrolment_not_active', 409, enrFacts(e0));
        const at = op.at.toISOString();
        if (!await tx.update('instEnrolments', e.id, { version: e.version }, { status: 'withdrawn', withdrawn: { by: op.actor.personId, at, reason }, version: e.version + 1, history: [...e.history, entry(op.actor.personId, at, 'withdrawn')] }, ['live'])) throw new Retry();
        await tx.append(event(op, 'allowed', place, e.id, { ...enrFacts(e), reason: redactText(reason) }));
        return { enrolment: showStudent({ ...e, status: 'withdrawn' }, true) };
      });
    },

    // ---- Attendance (IN-4): recorded for a class day by the course's teacher (or a supervisor); a correction needs a reason and is kept. ----
    async recordAttendance(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.attendance.record');
      const { doc: c0, place } = await loadOwn(op, 'instCourses', body.course, [P.teach, P.operate, P.configure]);
      if (!teacherOnly(op, place, c0)) return refuse(op, 'not_course_teacher', 403, place, c0.id, crsFacts(c0));
      const today = istDay(op.at), day = validDay(body.day) ? body.day : null;
      const marksIn = body.marks && typeof body.marks === 'object' && !Array.isArray(body.marks) ? body.marks as Record<string, unknown> : null;
      const invalid = !day || day > today || day < c0.startDay || day > c0.endDay ? 'invalid_class_day' : !c0.schedule.some(x => x.weekday === weekday(day)) ? 'not_a_class_day' : !marksIn || !Object.keys(marksIn).length ? 'marks_required'
        : Object.values(marksIn).some(v => v !== 'present' && v !== 'absent') ? 'invalid_marks' : c0.status === 'cancelled' || c0.status === 'draft' ? 'course_not_running' : null;
      if (invalid) return refuse(op, invalid, 400, place, c0.id, { ...crsFacts(c0), field: invalid });
      const reason = text(body.reason, 5, 250);
      return guarded(op, place, c0.id, async tx => {
        await activeIn(tx, c0.institution, 'education', ['suspended']);
        const enrolled = (await tx.find('instEnrolments', { courseId: c0.id })).filter(e => e.status === 'enrolled');
        const ids = new Set(enrolled.map(e => e.id));
        if (Object.keys(marksIn!).some(k => !ids.has(k))) throw new Refusal('student_not_enrolled', 409, crsFacts(c0));
        const key = c0.id + '|' + day, at = op.at.toISOString(), marks = Object.fromEntries(Object.entries(marksIn!).map(([k, v]) => [k, v as 'present' | 'absent']));
        const existing = await tx.get('instSessions', key);
        if (!existing) {
          const x: InstSession = { key, id: randomUUID(), institution: c0.institution, jurisdiction: c0.jurisdiction, courseId: c0.id, day: day!, marks, recordedBy: op.actor.personId, recordedAt: at, version: 1, corrections: [], ...synthetic(op) };
          if (await tx.insert('instSessions', x) === 'duplicate') throw new Retry();
          await tx.append(event(op, 'allowed', place, x.id, { ...crsFacts(c0), day: day!, present: Object.values(marks).filter(m => m === 'present').length, marked: Object.keys(marks).length }));
          return { session: x, corrected: false };
        }
        if (!reason) throw new Refusal('correction_reason_required', 400, crsFacts(c0));
        const merged = { ...existing.marks, ...marks };
        if (!await tx.update('instSessions', key, { version: existing.version }, { marks: merged, version: existing.version + 1, corrections: [...existing.corrections, { by: op.actor.personId, at, reason }] })) throw new Retry();
        await tx.append({ ...event(op, 'allowed', place, existing.id, { ...crsFacts(c0), day: day!, changed: Object.keys(marks).length, reason: redactText(reason) }), action: 'institutional.attendance.correct' });
        return { session: { ...existing, marks: merged }, corrected: true };
      });
    },

    // ---- Certificates (IN-4): proposed from the attendance record, approved by someone who recorded none of it. ----
    async proposeCertificate(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.certificate.propose');
      const { doc: e0, place, s } = await loadOwn(op, 'instEnrolments', body.enrolment, [P.configure, P.operate]);
      const sessions = await store.find('instSessions', { courseId: e0.courseId }, 2000), att = attendanceOf(e0.id, sessions);
      const invalid = e0.status !== 'enrolled' ? 'enrolment_not_active' : e0.certificate && e0.certificate.status !== 'rejected' ? 'certificate_already_proposed' : !att.total ? 'no_attendance_recorded'
        : att.percent < s.certificatePercent ? 'attendance_below_threshold' : null;
      if (invalid) return refuse(op, invalid, 409, place, e0.id, { ...enrFacts(e0), attendancePercent: att.percent, required: s.certificatePercent });
      return guarded(op, place, e0.id, async tx => {
        await activeIn(tx, e0.institution, 'education', ['suspended']);
        const e = await tx.get('instEnrolments', e0.id);
        if (!e || e.status !== 'enrolled' || (e.certificate && e.certificate.status !== 'rejected')) throw new Refusal('certificate_already_proposed', 409, enrFacts(e0));
        const at = op.at.toISOString(), { number } = await numberFor(tx, e.institution, 'CER');
        const certificate = { number, status: 'proposed' as const, attendancePercent: att.percent, proposedBy: op.actor.personId, proposedAt: at };
        if (!await tx.update('instEnrolments', e.id, { version: e.version }, { certificate, version: e.version + 1, history: [...e.history, entry(op.actor.personId, at, 'certificate_proposed', { attendancePercent: att.percent })] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, e.id, { ...enrFacts(e), certificate: number, attendancePercent: att.percent, sessions: att.total }));
        return { enrolment: showStudent({ ...e, certificate }, true) };
      });
    },
    async decideCertificate(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.certificate.decide');
      const { doc: e0, place, s } = await loadOwn(op, 'instEnrolments', body.enrolment, [P.approve]);
      const cert = e0.certificate;
      const sessions = await store.find('instSessions', { courseId: e0.courseId }, 2000);
      if (s.certificateIndependent && sessions.some(x => x.recordedBy === op.actor.personId || x.corrections.some(c => c.by === op.actor.personId))) return refuse(op, 'certifier_not_independent', 403, place, e0.id, enrFacts(e0));
      const authority = await approver(op, place, { initiator: cert?.proposedBy ?? e0.enrolledBy, amountMinor: 0, ref: e0.id });
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, note = text(body.reason ?? body.note, 5, 250);
      if (!decision || !note) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, place, e0.id, enrFacts(e0));
      if (!cert || cert.status !== 'proposed') return refuse(op, 'certificate_not_proposed', 409, place, e0.id, enrFacts(e0));
      return guarded(op, place, e0.id, async tx => {
        await activeIn(tx, e0.institution, 'education', ['suspended']);
        const e = await tx.get('instEnrolments', e0.id);
        if (!e?.certificate || e.certificate.status !== 'proposed') throw new Refusal('certificate_not_proposed', 409);
        const at = op.at.toISOString(), approved = decision === 'approve';
        const certificate = { ...e.certificate, status: approved ? 'issued' as const : 'rejected' as const, decidedBy: op.actor.personId, decidedAt: at, note, authorityReference: authority.authorityReference };
        if (!await tx.update('instEnrolments', e.id, { version: e.version }, { certificate, ...(approved ? { status: 'completed' as const } : {}), version: e.version + 1, history: [...e.history, entry(op.actor.personId, at, 'certificate_' + (approved ? 'issued' : 'rejected'))] }, approved ? ['live'] : [])) throw new Retry();
        await tx.append({ ...event(op, 'allowed', place, e.id, { ...enrFacts(e), certificate: certificate.number, decision, proposedBy: certificate.proposedBy, attendancePercent: certificate.attendancePercent, decisionReason: redactText(note) }), action: 'institutional.certificate.' + decision });
        return { enrolment: showStudent({ ...e, certificate, ...(approved ? { status: 'completed' as const } : {}) }, true) };
      });
    },
  };
}
export type Education = ReturnType<typeof makeEducation>;

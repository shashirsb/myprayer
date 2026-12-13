// Opt-in local demo seed for institutional extensions (module 19), through the real services: the six capabilities activated at temple A by the two-person
// Ministry decision, and mantapa plus religious education at temple B (the other four stay off there to show a disabled tenant); IN-1 … IN-14 approved as
// labelled SYNTHETIC FIXTURES (order reference SYNTHETIC-FIXTURE/IN-n, never departmental, never production-eligible) at their proposed values; at temple A a
// hall with a confirmed cultural programme and a wedding (never public), a cleared publication, a course with a student, goshala animals with feed and a
// sponsorship, a scheme with an awarded application, a reviewed affiliated charity, and published public cards. Never in tests or production:
// MYPRAYER_DEMO_INSTITUTIONS=local with the local demo flags.
import type { FundAccess } from '../src/fund-core.ts';
import { addDays } from '../src/hospitality-core.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { HospitalityServicesOptions } from '../src/hospitality-services.ts';
import type { HospitalityStore } from '../src/hospitality-store.ts';
import { capabilities, institutionalDefaults, institutionalRules } from '../src/institutional-policy.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
import { assignmentFor, state } from './roster.ts';

export function demoInstitutionsSeedAllowed(env: Record<string, string | undefined>) {
  return env.MYPRAYER_DEMO_INSTITUTIONS === 'local' && env.MYPRAYER_DEMO_MODE === 'local' && env.MYPRAYER_ENVIRONMENT === 'development' && env.NODE_ENV !== 'production';
}
type Temple = { id: string; stateScope: string; jurisdiction: string };
type People = { operator: string; approver: string; decider: string; officer: string; admin: string; supervisor: string; helpdesk: string; accountant: string; teacher: string };

export async function seedInstitutions(store: HospitalityStore, options: HospitalityServicesOptions, temples: Temple[], people: People) {
  const clock = options.clock ?? (() => new Date());
  const now = clock(), today = istDay(now);
  const [a, b] = temples;
  if (!a || !b || (await store.find('instHalls', { institution: a.id })).length) return { temples: temples.slice(0, 2).map(t => t.id) };
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const backdate = (x: Assignment): Assignment => ({ ...x, validFrom: since, ...(x.authority ? { authority: x.authority.map(g => ({ ...g, validFrom: since })) } : {}) });
  const as = (role: string, place: Parameters<typeof assignmentFor>[1]) => backdate(assignmentFor(role, place));
  const actors: Record<string, unknown> = {
    operator: { personId: people.operator, assignment: as('registry-operator', { institution: state }), synthetic: true },
    decider: { personId: people.decider, assignment: as('registry-approver', { institution: state }), synthetic: true },
  };
  for (const t of temples.slice(0, 2)) {
    const place = { institution: t.id, jurisdiction: t.jurisdiction };
    actors['approver@' + t.jurisdiction] = { personId: people.approver, assignment: { ...as('registry-approver', { institution: state, jurisdiction: t.jurisdiction }), id: 'registry-approver@' + t.jurisdiction }, synthetic: true };
    for (const [k, person, role] of [['officer', people.officer, 'executive-officer'], ['admin', people.admin, 'appointed-administrator'], ['supervisor', people.supervisor, 'module-supervisor'],
      ['helpdesk', people.helpdesk, 'helpdesk-operator'], ['accountant', people.accountant, 'accountant'], ['teacher', people.teacher, 'ritual-worker']] as const) actors[k + '@' + t.id] = { personId: person, assignment: as(role, place), synthetic: true };
  }
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const workforce = options.workforce ? async (institution: string) => (await options.workforce!(institution)).map(acc => ({ ...acc, assignments: acc.assignments.map(backdate) })) : undefined;
  const at = (when: Date) => makeHospitalityServices(store, access, { ...options, ...(workforce ? { workforce } : {}), clock: () => when });
  let n = 0;
  const k = (p: string) => `demo-seed-${p}-${++n}`;
  const past = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const setup = at(past(10));
  // 1. Capability activation (two-person Ministry decision): all six at A; mantapa and education at B.
  for (const t of temples.slice(0, 2)) for (const module of capabilities) {
    if (t.id === b.id && module !== 'mantapa' && module !== 'education') continue;
    const change = await setup.accommodation.core.proposeModule('operator', { temple: t.id, module, state: 'active', reason: 'Seeded: institutional extensions pilot (synthetic)' });
    await setup.accommodation.core.decideModule('approver@' + t.jurisdiction, { change: change.id, decision: 'approve', reason: 'Seeded: approved for the local pilot (synthetic)' });
  }
  // 2. IN-1 … IN-14 at their proposed values as labelled synthetic fixtures (propose, review by a different person, decide by a third).
  for (const jurisdiction of [...new Set(temples.slice(0, 2).map(t => t.jurisdiction))]) {
    for (const r of institutionalRules) {
      const v = await setup.rules.propose('operator', { rule: r.id, jurisdiction, text: `SYNTHETIC FIXTURE (local demo only, not a departmental rule): ${r.rule}`.slice(0, 1200),
        parameters: Object.fromEntries(Object.keys(r.parameters).map(key => [key, (institutionalDefaults as unknown as Record<string, unknown>)[key]])), reason: 'Synthetic fixture for local verification' });
      await setup.rules.review('approver@' + jurisdiction, { version: v.id, recommendation: 'approve', note: 'Synthetic fixture review' });
      await setup.rules.decide('decider', { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + r.id, orderDate: addDays(today, -10),
        authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision for the local demo' });
    }
  }
  const run = at(past(2));
  const o = 'officer@' + a.id, ap = 'admin@' + a.id, sup = 'supervisor@' + a.id, desk = 'helpdesk@' + a.id, acct = 'accountant@' + a.id;
  const cardTexts = (en: string, kn: string) => ({ title_en: en, summary_en: en + ' (synthetic demo entry for the local pilot).', title_kn: kn, summary_kn: kn + ' (ಸ್ಥಳೀಯ ಪ್ರಯೋಗದ ಕೃತಕ ಮಾಹಿತಿ).' });
  const publish = async (source: { kind: string; id: string }, en: string, kn: string) => {
    const card = (await run.institutional.draftCard(o, { requestKey: k('crd'), source, ...cardTexts(en, kn) })).card;
    await run.institutional.publishCard(ap, { card: card.id });
  };
  // 3. Kalyana mantapa: an approved hall, a confirmed cultural programme (public card) and a wedding (never public).
  const hall = (await run.mantapa.proposeHall(o, { requestKey: k('hal'), code: 'MAIN', name: 'Synthetic Kalyana Mantapa (demo)', capacity: 400, tariff: 20000 })).hall;
  await run.mantapa.decideHall(ap, { hall: hall.id, decision: 'approve', reason: 'Seeded: hall approved (synthetic)' });
  const concert = (await run.mantapa.book(o, { hall: hall.id, requestKey: k('prg'), kind: 'cultural', day: addDays(today, 12), start: '17:00', end: '20:00', title: 'Synthetic Harikatha evening (demo)', organiserName: 'Synthetic Cultural Society', organiserPhone: '9000030001', guests: 200 })).programme;
  await run.mantapa.recordPayment(acct, { programme: concert.id, kind: 'advance', amount: 5000, mode: 'cash' });
  await publish({ kind: 'programme', id: concert.id }, 'Harikatha evening', 'ಹರಿಕಥಾ ಸಂಜೆ');
  const wedding = (await run.mantapa.book(o, { hall: hall.id, requestKey: k('prg'), kind: 'marriage', day: addDays(today, 40), start: '09:00', end: '13:00', title: 'Synthetic wedding (demo)', organiserName: 'Synthetic Family', organiserPhone: '9000030002', guests: 250 })).programme;
  await run.mantapa.recordPayment(acct, { programme: wedding.id, kind: 'advance', amount: 5000, mode: 'cash' });
  // 4. Publications: a book (no media) and an audio with a recorded permission, both cleared by a different person; the audio has a public card.
  const book = (await run.content.createPublication(o, { requestKey: k('pub'), title: 'Synthetic temple history (demo)', kind: 'book', language: 'kn', author: 'Synthetic Author', summary: 'A synthetic history of the temple for the local demo' })).publication;
  await run.content.clearPublication(ap, { publication: book.id, decision: 'clear', reason: 'Seeded: no media; cleared (synthetic)' });
  const audio = (await run.content.createPublication(o, { requestKey: k('pub'), title: 'Synthetic stotra recording (demo)', kind: 'audio', language: 'kn', author: 'Synthetic Choir', summary: 'A synthetic recording of stotras for the local demo',
    mediaName: 'stotra.mp3', mediaMime: 'audio/mpeg', mediaSizeBytes: 3_000_000, mediaSha256: 'c'.repeat(64) })).publication;
  await run.content.recordRights(o, { publication: audio.id, basis: 'temple-authored', holder: 'Synthetic temple choir', evidenceRef: 'SYN-PERM-DEMO-1', grantedOn: addDays(today, -3), expiresOn: addDays(today, 300) });
  await run.content.clearPublication(ap, { publication: audio.id, decision: 'clear', reason: 'Seeded: permission verified (synthetic)' });
  await publish({ kind: 'publication', id: audio.id }, 'Stotra recording', 'ಸ್ತೋತ್ರ ಧ್ವನಿಮುದ್ರಣ');
  // 5. Religious education: an open Sunday course with a student, taught by the bound teacher, a class recorded.
  const course = (await run.education.createCourse(o, { requestKey: k('crs'), code: 'VEDA1', title: 'Synthetic Vedic recitation (demo)', teacherName: 'Synthetic Teacher', teacherPersonId: people.teacher, language: 'sa', level: 'beginner',
    startDay: addDays(today, -14), endDay: addDays(today, 90), capacity: 20, weekday: 0, start: '07:00', end: '08:00' })).course;
  await run.education.setCourseStatus(o, { course: course.id, status: 'open' });
  const student = (await run.education.enrol(desk, { course: course.id, requestKey: k('enr'), studentName: 'Synthetic Student (demo)', dob: '2005-05-05' })).enrolment;
  // The last Sunday on or before the seeding clock's own day (run is two days back), so Mondays and Tuesdays seed too.
  const runDay = istDay(past(2));
  const sunday = addDays(runDay, -(new Date(runDay + 'T00:00:00Z').getUTCDay() % 7));
  await run.education.recordAttendance('teacher@' + a.id, { course: course.id, day: sunday, marks: { [student.id]: 'present' } });
  await publish({ kind: 'course', id: course.id }, 'Vedic recitation class', 'ವೇದ ಪಠಣ ತರಗತಿ');
  const courseB = (await at(past(2)).education.createCourse('officer@' + b.id, { requestKey: k('crs'), code: 'BHAJ1', title: 'Synthetic bhajan class (demo)', teacherName: 'Synthetic Teacher', teacherPersonId: people.teacher, language: 'kn', level: 'beginner',
    startDay: addDays(today, 3), endDay: addDays(today, 60), capacity: 15, weekday: 6, start: '16:00', end: '17:00' })).course;
  await at(past(2)).education.setCourseStatus('officer@' + b.id, { course: courseB.id, status: 'open' });
  // 6. Goshala: animals, a move, feed and produce for today, a sponsorship.
  const cow = (await run.goshala.register(sup, { requestKey: k('ani'), tag: 'COW-0001', species: 'cow', sex: 'female', source: 'donated', arrivedOn: addDays(today, -60), shed: 'SHED1', name: 'Gauri' })).animal;
  await run.goshala.register(sup, { requestKey: k('ani'), tag: 'CALF-0001', species: 'calf', sex: 'male', source: 'born', arrivedOn: addDays(today, -20), shed: 'SHED1' });
  await run.goshala.recordEvent(sup, { animal: cow.id, type: 'move', day: addDays(today, -5), shed: 'SHED2' });
  await run.goshala.logFeed(sup, { day: addDays(today, -2), shed: 'SHED2', item: 'green-fodder', quantityKg: 60 });
  await run.goshala.logProduce(sup, { day: addDays(today, -2), shed: 'SHED2', kind: 'milk', quantity: 14.5 });
  await run.goshala.sponsor(acct, { requestKey: k('spn'), sponsorName: 'Synthetic Sponsor (demo)', sponsorPhone: '9000030003', amount: 3000, mode: 'cash', animal: cow.id, months: 12 });
  // 7. Scholarships: an approved scheme, an application verified by a different person and awarded by a third.
  const scheme = (await run.scholarships.proposeScheme(o, { requestKey: k('sch'), code: 'MERIT', name: 'Synthetic merit scholarship (demo)', description: 'Support for deserving students of the temple community (synthetic)', budget: 20000, maxAward: 10000, incomeCeiling: 200000,
    classes: 'Class 10\nPUC 1', windowFrom: addDays(today, -5), windowTo: addDays(today, 25) })).scheme;
  await run.scholarships.decideScheme(ap, { scheme: scheme.id, decision: 'approve', reason: 'Seeded: scheme approved (synthetic)' });
  const app = (await run.scholarships.apply(desk, { scheme: scheme.id, requestKey: k('app'), applicantName: 'Synthetic Applicant (demo)', dob: '2010-04-04', guardianName: 'Synthetic Guardian', guardianPhone: '9000030004', school: 'Synthetic High School', className: 'Class 10', income: 120000,
    docs: [{ type: 'income-certificate', ref: 'SYN-INC-DEMO' }, { type: 'school-letter', ref: 'SYN-SCH-DEMO' }] })).application;
  await run.scholarships.verify(sup, { application: app.id, outcome: 'verified', note: 'Seeded: documents checked (synthetic)' });
  await run.scholarships.award(ap, { application: app.id, amount: 8000, payee: 'institution', reason: 'Seeded: meets the criteria (synthetic)' });
  await run.scholarships.disburse(acct, { application: app.id, amount: 8000, mode: 'bank-transfer' });
  await publish({ kind: 'scheme', id: scheme.id }, 'Merit scholarship', 'ಪ್ರತಿಭಾ ವಿದ್ಯಾರ್ಥಿವೇತನ');
  // 8. Affiliated charity: link checked (simulated), reviewed by a different person, public card.
  const aff = (await run.content.saveAffiliate(o, { requestKey: k('aff'), code: 'TRUST1', name: 'Synthetic Charitable Hospital Trust (demo)', kind: 'hospital', operatedBy: 'trust', registrationRef: 'SYN-REG-DEMO', linkUrl: 'https://charity.example.org/info',
    services: 'Visitor information\nHealth awareness camps', summary_en: 'Information about the trust-run hospital; clinical records stay with the hospital', summary_kn: 'ಟ್ರಸ್ಟ್ ನಡೆಸುವ ಆಸ್ಪತ್ರೆಯ ಮಾಹಿತಿ; ವೈದ್ಯಕೀಯ ದಾಖಲೆಗಳು ಆಸ್ಪತ್ರೆಯಲ್ಲೇ ಇರುತ್ತವೆ' })).affiliate;
  await run.content.checkLink(sup, { affiliate: aff.id });
  await run.content.reviewAffiliate(ap, { affiliate: aff.id, decision: 'approve', reason: 'Seeded: registration and link verified (synthetic)' });
  await publish({ kind: 'affiliate', id: aff.id }, 'Charitable hospital trust', 'ಧರ್ಮಾರ್ಥ ಆಸ್ಪತ್ರೆ ಟ್ರಸ್ಟ್');
  return { temples: temples.slice(0, 2).map(t => t.id), hall: hall.id, course: course.id, scheme: scheme.id };
}

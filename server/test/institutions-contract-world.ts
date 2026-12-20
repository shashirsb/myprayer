// The Temple institutions world (module 19) shared by the role contract (test/institutions-ui-contract.test.ts) and the local screen preview: a test temple with
// every service in every state a screen can show (halls proposed, active and with a price change waiting; programmes requested, confirmed and held; a
// publication waiting to be cleared and one cleared; a class open with students and one in draft; animals with an event waiting; schemes proposed and
// approved with applications received, verified and awarded; partner institutions waiting for review and reviewed; public notices in draft and published)
// and a signed-in session for every role that opens those pages. Synthetic data only. Clock: Sunday 2027-01-10 10:00 IST at the start.
import { demoGrantApprover, demoModuleAdmin } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { institutionalWorld } from './institutional-world.ts';

export type Names = Map<string, string>;
const SHA = 'b'.repeat(64);
const cardTexts = { title_kn: 'ಪ್ರಕಟಣೆ', summary_kn: 'ದೇವಾಲಯದ ಸಂಕ್ಷಿಪ್ತ ವಿವರ ಸಾರ್ವಜನಿಕರಿಗಾಗಿ', title_en: 'Temple notice', summary_en: 'A short public description for devotees' };

export async function institutionsContractWorld(options: { env?: Record<string, string> } = {}) {
  const f = await institutionalWorld({ ...(options.env ? { env: options.env } : {}), activate: { mantapa: ['a', 'b'], publications: ['a', 'b'], education: ['a', 'b'], goshala: ['a', 'b'], scholarships: ['a', 'b'], affiliates: ['a', 'b'] } });
  const { ok, req, p, w, h, day, key, hall } = f;
  const names: Names = new Map();
  const n = (id: string, label: string) => { names.set(id, '{' + label + '}'); return id; };

  // ---- Halls: one waiting for approval, two active, one of them with a new price waiting. ----
  const hallActive = await hall({ code: 'HALL-A', name: 'Main kalyana mantapa' }); n(hallActive.id, 'hall active');
  const hallPrice = await hall({ code: 'HALL-B', name: 'Small hall' }); n(hallPrice.id, 'hall price change');
  await ok(req('/v1/institutional/halls/tariff', p.officer.a, { hall: hallPrice.id, tariff: 25000, reason: 'Costs went up this year' }), 200);
  const hallNew = (await ok(req('/v1/institutional/halls', p.officer.a, { requestKey: key('hal'), code: 'HALL-C', name: 'Garden hall', capacity: 200, tariff: 12000 }))).hall as { id: string }; n(hallNew.id, 'hall proposed');

  // ---- Programmes: a wedding waiting for its advance, a cultural evening confirmed (card in draft), one soon to be held and one cancelled. ----
  const wedding = await f.booked(hallActive, { day: day(10) }); n(wedding.id, 'programme requested');
  const concert = await f.booked(hallActive, { kind: 'cultural', title: 'Bhajan evening', day: day(12), start: '17:00', end: '20:00', guests: 80 }); n(concert.id, 'programme confirmed');
  await ok(req('/v1/institutional/programmes/payments', p.accountant.a, { programme: concert.id, kind: 'advance', amount: 20000, mode: 'cash' }), 200);
  const past = await f.booked(hallActive, { day: day(3), start: '06:00', end: '10:00', title: 'Naming ceremony' }); n(past.id, 'programme to hold');
  await ok(req('/v1/institutional/programmes/payments', p.accountant.a, { programme: past.id, kind: 'advance', amount: 20000, mode: 'cash' }), 200);
  const called = await f.booked(hallActive, { day: day(20), title: 'Called off function' }); n(called.id, 'programme cancelled');
  await ok(req('/v1/institutional/programmes/cancel', p.officer.a, { programme: called.id, reason: 'The family changed the date' }), 200);

  // ---- Publications: one waiting for clearing, one cleared. ----
  const media = { kind: 'audio', language: 'kn', author: 'Synthetic Author', summary: 'Recorded stotras sung by the temple choir', mediaName: 'stotra.mp3', mediaMime: 'audio/mpeg', mediaSizeBytes: 4_000_000, mediaSha256: SHA };
  const rights = (id: string) => req('/v1/institutional/publications/rights', p.officer.a, { publication: id, basis: 'owner-permission', holder: 'Synthetic Choir Trust', evidenceRef: 'SYN-PERM-001', grantedOn: w.today, expiresOn: day(200) });
  const pubDraft = (await ok(req('/v1/institutional/publications', p.officer.a, { requestKey: key('pub'), title: 'Stotra collection', ...media }))).publication as { id: string }; n(pubDraft.id, 'publication draft');
  await ok(rights(pubDraft.id), 200);
  const pubDone = (await ok(req('/v1/institutional/publications', p.officer.a, { requestKey: key('pub'), title: 'Temple history booklet', ...media, mediaSha256: 'c'.repeat(64) }))).publication as { id: string }; n(pubDone.id, 'publication cleared');
  await ok(rights(pubDone.id), 200);
  await ok(req('/v1/institutional/publications/clear', p.approver.a, { publication: pubDone.id, decision: 'clear', reason: 'Permission verified' }), 200);

  // ---- Classes: one open with students (attendance and a certificate waiting), one in draft. ----
  const classBody = { language: 'sa', level: 'beginner', startDay: day(-21), endDay: day(60), capacity: 5, weekday: 0, start: '07:00', end: '08:00', teacherName: 'Synthetic Teacher', teacherPersonId: 'demo-priest' };
  const courseOpen = (await ok(req('/v1/institutional/courses', p.officer.a, { requestKey: key('crs'), code: 'VED-1', title: 'Vedic recitation', ...classBody }))).course as { id: string }; n(courseOpen.id, 'class open');
  await ok(req('/v1/institutional/courses/status', p.officer.a, { course: courseOpen.id, status: 'open' }), 200);
  const courseDraft = (await ok(req('/v1/institutional/courses', p.officer.a, { requestKey: key('crs'), code: 'VED-2', title: 'Evening stotra class', ...classBody }))).course as { id: string }; n(courseDraft.id, 'class draft');
  const stud = (await ok(req('/v1/institutional/enrolments', p.helpdesk.a, { course: courseOpen.id, requestKey: key('enr'), studentName: 'Synthetic Student One', dob: '2005-03-04' }))).enrolment as { id: string };
  await ok(req('/v1/institutional/enrolments', p.helpdesk.a, { course: courseOpen.id, requestKey: key('enr'), studentName: 'Synthetic Student Two', dob: '2004-05-06' }));
  await ok(req('/v1/institutional/attendance', p.teacher.a, { course: courseOpen.id, day: day(0), marks: { [stud.id]: 'present' } }), 200);
  await ok(req('/v1/institutional/certificates', p.officer.a, { enrolment: stud.id }), 200);

  // ---- Goshala: an animal with a death waiting for a second person, one plain animal, feed and a sponsorship. ----
  const cow = { species: 'cow', sex: 'female', source: 'donated', arrivedOn: day(-30), shed: 'SHED1' };
  const animalWaiting = (await ok(req('/v1/institutional/animals', p.supervisor.a, { requestKey: key('ani'), tag: 'COW-1', name: 'Gauri', ...cow }))).animal as { id: string }; n(animalWaiting.id, 'animal event waiting');
  await ok(req('/v1/institutional/animals/events', p.supervisor.a, { animal: animalWaiting.id, type: 'death', day: day(0), reason: 'Old age, found in the shed' }), 200);
  const animalPlain = (await ok(req('/v1/institutional/animals', p.supervisor.a, { requestKey: key('ani'), tag: 'COW-2', name: 'Nandini', ...cow }))).animal as { id: string }; n(animalPlain.id, 'animal plain');
  await ok(req('/v1/institutional/feed', p.supervisor.a, { day: day(0), shed: 'SHED1', item: 'green-fodder', quantityKg: 80 }));
  await req('/v1/institutional/sponsorships', p.accountant.a, { requestKey: key('spn'), animal: animalPlain.id, sponsorName: 'Synthetic Sponsor', sponsorPhone: '9000033333', amount: 1200, mode: 'cash', period: 'month' });

  // ---- Scholarships: a scheme waiting for approval, an approved one with applications received, verified, awarded and paid. ----
  const schemeBody = { description: 'Support for deserving students of the temple community', budget: 20000, maxAward: 15000, incomeCeiling: 200000, classes: 'Class 10\nPUC 1', windowFrom: day(-1), windowTo: day(30) };
  const schemeNew = (await ok(req('/v1/institutional/schemes', p.officer.a, { requestKey: key('sch'), code: 'SCH-NEW', name: 'Sports scholarship', ...schemeBody }))).scheme as { id: string }; n(schemeNew.id, 'scheme proposed');
  const schemeOpen0 = (await ok(req('/v1/institutional/schemes', p.officer.a, { requestKey: key('sch'), code: 'SCH-MERIT', name: 'Merit scholarship', ...schemeBody }))).scheme as { id: string }; n(schemeOpen0.id, 'scheme approved');
  await ok(req('/v1/institutional/schemes/decide', p.approver.a, { scheme: schemeOpen0.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  const apply = async (name: string) => (await ok(req('/v1/institutional/applications', p.helpdesk.a, { scheme: schemeOpen0.id, requestKey: key('app'), applicantName: name, dob: '2010-06-01', guardianName: 'Synthetic Guardian', guardianPhone: '9000022222',
    school: 'Synthetic High School', className: 'Class 10', income: 120000, docType1: 'income-certificate', docRef1: 'SYN-INC-1', docType2: 'school-letter', docRef2: 'SYN-SCH-1' }))).application as { id: string };
  const appReceived = await apply('Synthetic Applicant One'); n(appReceived.id, 'application received');
  const appVerified = await apply('Synthetic Applicant Two'); n(appVerified.id, 'application verified');
  await ok(req('/v1/institutional/applications/verify', p.supervisor.a, { application: appVerified.id, outcome: 'verified', note: 'Documents checked' }), 200);
  const appAwarded = await apply('Synthetic Applicant Three'); n(appAwarded.id, 'application awarded');
  await ok(req('/v1/institutional/applications/verify', p.supervisor.a, { application: appAwarded.id, outcome: 'verified', note: 'Documents checked' }), 200);
  await ok(req('/v1/institutional/applications/award', p.approver.a, { application: appAwarded.id, amount: 5000, payee: 'institution', reason: 'Meets the criteria' }), 200);

  // ---- Partner institutions: one waiting for its review, one reviewed. ----
  const aff = (code: string, name: string) => ({ requestKey: key('aff'), code, name, kind: 'hospital', operatedBy: 'trust', registrationRef: 'SYN-REG-77', linkUrl: 'https://hospital.example.org/info', services: 'Visitor information\nHealth awareness camps',
    summary_kn: 'ಟ್ರಸ್ಟ್ ನಡೆಸುವ ಆಸ್ಪತ್ರೆಯ ಮಾಹಿತಿ ಇಲ್ಲಿದೆ', summary_en: 'Information about the trust-run hospital' });
  const affNew = (await ok(req('/v1/institutional/affiliates', p.officer.a, aff('CHR-1', 'Charitable hospital')))).affiliate as { id: string }; n(affNew.id, 'partner waiting');
  await ok(req('/v1/institutional/affiliates/check', p.supervisor.a, { affiliate: affNew.id }), 200);
  const affDone = (await ok(req('/v1/institutional/affiliates', p.officer.a, aff('CHR-2', 'Trust dispensary')))).affiliate as { id: string }; n(affDone.id, 'partner reviewed');
  await ok(req('/v1/institutional/affiliates/check', p.supervisor.a, { affiliate: affDone.id }), 200);
  await ok(req('/v1/institutional/affiliates/review', p.approver.a, { affiliate: affDone.id, decision: 'approve', reason: 'Registration and link verified' }), 200);

  // ---- Public notices: one waiting for a second person, one published. ----
  const cardWaiting = (await ok(req('/v1/institutional/cards', p.officer.a, { requestKey: key('crd'), source: { kind: 'programme', id: concert.id }, ...cardTexts }))).card as { id: string }; n(cardWaiting.id, 'card draft');
  const cardLive = (await ok(req('/v1/institutional/cards', p.officer.a, { requestKey: key('crd'), source: { kind: 'publication', id: pubDone.id }, ...cardTexts }))).card as { id: string };
  await ok(req('/v1/institutional/cards/publish', p.approver.a, { card: cardLive.id }), 200); n(cardLive.id, 'card published');

  // ---- The programme three days away is now in the past: it waits to be marked as held. ----
  await f.jump(4 * 86_400_000);

  // ---- The roles of a one-line, EO-final temple, like the laptop temple. ----
  w.minute();
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  const seat = (login: string, role: string) => { const a = { ...assignmentFor(role, place, h.clock().getTime(), true, true), id: role + '@final' }; h.accounts.get(login)!.assignments.push(a); return a.id; };
  const finalOfficer = await h.signIn(demoGrantApprover, seat(demoGrantApprover, 'executive-officer'));
  const supervisorFinal = await h.signIn(demoModuleAdmin, seat(demoModuleAdmin, 'module-supervisor'));
  w.minute();
  const sessions: Record<string, string> = {
    finalOfficer, supervisorFinal, officer: p.officer.a, approver: p.approver.a, supervisor: p.supervisor.a, accountant: p.accountant.a, helpdesk: p.helpdesk.a, teacher: p.teacher.a, teacher2: p.teacher2.a,
    otherOfficer: p.officer.b, ministry1: p.ministry1, ministry2: p.ministry2, state: p.state, operator: p.operator, regApprover: p.regApprover, ruleDecider: p.ruleDecider,
  };
  const records = { hallActive, hallPrice, hallNew, wedding, concert, past, called, pubDraft, pubDone, courseOpen, courseDraft, animalWaiting, animalPlain, schemeNew, schemeOpen: schemeOpen0, appReceived, appVerified, appAwarded, affNew, affDone, cardWaiting, cardLive };
  return { f, h, w, names, sessions, records, temple: w.temple('a'), today: w.today, code: w.code('a') };
}
export type InstitutionsWorld = Awaited<ReturnType<typeof institutionsContractWorld>>;

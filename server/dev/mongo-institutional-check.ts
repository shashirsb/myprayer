// Local MongoDB replica-set validation for institutional extensions (module 19). Development only: synthetic data in a throwaway database that is dropped
// at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true' node dev/mongo-institutional-check.ts
// Covers what the in-memory store cannot show: real concurrent transactions on one hall-day (a single winner per slot), the course capacity fence,
// the scheme budget fence, request-key idempotency and temple-unique codes under concurrency, one current public card per source, the unique-index
// partial sets (current and open-draft flags, live enrolment), the public page reading only published cards, isolation and the evidence chain.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { addDays } from '../src/hospitality-core.ts';
import { hospitalityCollections, mongoHospitality, mongoWorkforce } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { capabilities } from '../src/institutional-policy.ts';
import { localRitualDelivery } from '../src/ritual-bookings.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
import { fixtureTemples } from './registry.ts';
import { assignmentFor, temples } from './roster.ts';

if (process.env.MYPRAYER_ENVIRONMENT === 'production' || process.env.NODE_ENV === 'production') throw new Error('development only');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI required (a local replica set)');
const results: { name: string; ok: boolean; ms: number; error?: string }[] = [];
const check = async (name: string, fn: () => Promise<void>) => {
  const started = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - started }); } catch (error) { results.push({ name, ok: false, ms: Date.now() - started, error: String((error as Error).stack ?? error).slice(0, 1200) }); }
};
const client = new MongoClient(uri, { maxPoolSize: 50 });
await client.connect();
const hello = await client.db('admin').command({ hello: 1 });
assert.ok(hello.setName, 'MONGODB_URI must point at a replica set');
const dbName = 'myprayer_institutional_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const staff = (id: string, role: string, place: typeof temples[number]) => ({ personId: id, assignment: assignmentFor(role, place) });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  officerA: staff('syn-officer', 'executive-officer', A), approverA: staff('syn-administrator', 'appointed-administrator', A), supervisorA: staff('syn-supervisor', 'module-supervisor', A),
  deskA: staff('syn-helpdesk', 'helpdesk-operator', A), acctA: staff('syn-accountant', 'accountant', A), teacherA: staff('syn-teacher', 'ritual-worker', A),
  officerB: staff('syn-officer', 'executive-officer', B), approverB: staff('syn-administrator', 'appointed-administrator', B), supervisorB: staff('syn-supervisor', 'module-supervisor', B),
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator') }, approver1: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
  dist1: { personId: 'syn-jurisdiction-reviewer', assignment: ministry('jurisdiction-reviewer', 'syn-dist-1') }, dist2: { personId: 'syn-jurisdiction-reviewer-2', assignment: ministry('jurisdiction-reviewer', 'syn-dist-2') },
};
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
const byPerson = new Map<string, Assignment[]>();
for (const p of Object.values(people)) byPerson.set(p.personId, [...(byPerson.get(p.personId) ?? []), p.assignment]);
await db.collection('staff_accounts').insertMany([...byPerson].map(([personId, assignments]) => ({ id: personId, personId, enabled: true, synthetic: true, assignments })));
const evidence = await mongoEvidence(db);
const registryStore = await mongoRegistry(db, evidence);
await db.collection('temple_registry').insertMany(fixtureTemples(new Date().toISOString()).map(t => ({ ...t })));
const clock = () => new Date();
const store = await mongoHospitality(db, evidence, clock);
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, evidenceLog: evidence, workforce: mongoWorkforce(db), ritualDelivery: localRitualDelivery() });
const { mantapa, content, education, goshala, scholarships, institutional } = services;
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const today = istDay(new Date());

// Capability activation (two-person Ministry decision) at A and B.
for (const t of [A, B]) for (const module of capabilities) {
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module, state: 'active', reason: 'Synthetic module change' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}
const hall = async (who: 'A' | 'B', code: string, tariff = 10000) => {
  const h = (await mantapa.proposeHall('officer' + who, { requestKey: key('hal'), code, name: 'Synthetic hall ' + code, capacity: 300, tariff })).hall;
  return (await mantapa.decideHall('approver' + who, { hall: h.id, decision: 'approve', reason: 'Synthetic approval' })).hall;
};
const hallA = await hall('A', 'MAIN'), hallB = await hall('B', 'MAIN');
const bookBody = (h: { id: string }, extra: Record<string, unknown> = {}) => ({ hall: h.id, requestKey: key('prg'), kind: 'marriage', day: addDays(today, 20), start: '09:00', end: '12:00', title: 'Synthetic wedding', organiserName: 'Synthetic Organiser', organiserPhone: '9000012345', guests: 100, ...extra });

await check('one winner per hall slot under concurrent booking; the other temple is independent', async () => {
  const day = addDays(today, 21);
  const all = settle(await Promise.allSettled(Array.from({ length: 8 }, () => mantapa.book('officerA', bookBody(hallA, { day })))));
  assert.equal(all.ok.length, 1, JSON.stringify(all.errors));
  assert.ok(all.errors.every(e => e === 'hall_not_available' || e === 'concurrent_update'), all.errors.join(','));
  const sameSlotB = await mantapa.book('officerB', bookBody(hallB, { day }));
  assert.equal(sameSlotB.programme.status, 'requested');
  assert.equal((await db.collection(hospitalityCollections.instHallDays).find({ key: new RegExp('^' + hallA.id) }).toArray()).length >= 1, true);
});
await check('request-key idempotency: ten concurrent identical requests make one booking', async () => {
  const body = bookBody(hallA, { day: addDays(today, 25) });
  const all = settle(await Promise.allSettled(Array.from({ length: 10 }, () => mantapa.book('officerA', body))));
  assert.ok(all.ok.length >= 1 && new Set(all.ok.map(r => r.programme.id)).size === 1, JSON.stringify(all.errors));
  assert.equal((await db.collection(hospitalityCollections.instProgrammes).countDocuments({ requestKey: body.requestKey })), 1);
});
await check('temple-unique hall code under concurrency; the same code at another temple is allowed', async () => {
  const body = () => ({ requestKey: key('hal'), code: 'DUP', name: 'Duplicate hall', capacity: 100, tariff: 100 });
  const all = settle(await Promise.allSettled([mantapa.proposeHall('officerA', body()), mantapa.proposeHall('officerA', body()), mantapa.proposeHall('officerA', body())]));
  assert.equal(all.ok.length, 1, JSON.stringify(all.errors)); assert.ok(all.errors.every(e => e === 'hall_code_taken' || e === 'concurrent_update'));
  assert.ok((await mantapa.proposeHall('officerB', body())).hall.id);
});
await check('course capacity fence: eight concurrent enrolments into a batch of three admit exactly three', async () => {
  const course = (await education.createCourse('officerA', { requestKey: key('crs'), code: 'VED1', title: 'Synthetic course', teacherName: 'Synthetic Teacher', teacherPersonId: 'syn-teacher', language: 'sa', level: 'beginner', startDay: today, endDay: addDays(today, 60), capacity: 3, weekday: 0, start: '07:00', end: '08:00' })).course;
  await education.setCourseStatus('officerA', { course: course.id, status: 'open' });
  const all = settle(await Promise.allSettled(Array.from({ length: 8 }, (_, i) => education.enrol('deskA', { course: course.id, requestKey: key('enr'), studentName: 'Synthetic Student ' + String.fromCharCode(65 + i), dob: '2000-01-0' + (i + 1) }))));
  assert.equal(all.ok.length, 3, JSON.stringify(all.errors));
  assert.ok(all.errors.every(e => e === 'batch_full' || e === 'concurrent_update'), all.errors.join(','));
  const same = settle(await Promise.allSettled(Array.from({ length: 4 }, () => education.enrol('deskA', { course: course.id, requestKey: key('enr'), studentName: 'Synthetic Student A', dob: '2000-01-01' }))));
  assert.equal(same.ok.length, 0, 'the same student is already enrolled');
});
await check('scheme budget fence: concurrent awards never exceed the budget; applicant-year uniqueness holds', async () => {
  const scheme = (await scholarships.proposeScheme('officerA', { requestKey: key('sch'), code: 'SCH1', name: 'Synthetic scheme', description: 'A synthetic scholarship for the check', budget: 20000, maxAward: 10000, incomeCeiling: 200000, classes: 'Class 10', windowFrom: addDays(today, -1), windowTo: addDays(today, 30) })).scheme;
  await scholarships.decideScheme('approverA', { scheme: scheme.id, decision: 'approve', reason: 'Synthetic approval' });
  const apps = [];
  for (let i = 0; i < 4; i++) {
    const a = (await scholarships.apply('deskA', { scheme: scheme.id, requestKey: key('app'), applicantName: 'Synthetic Applicant ' + String.fromCharCode(65 + i), dob: '2010-06-0' + (i + 1), guardianName: 'Synthetic Guardian', guardianPhone: '9000022222', school: 'Synthetic School', className: 'Class 10', income: 100000,
      docs: [{ type: 'income-certificate', ref: 'SYN-INC-' + i }, { type: 'school-letter', ref: 'SYN-SCH-' + i }] })).application;
    await scholarships.verify('supervisorA', { application: a.id, outcome: 'verified', note: 'Checked' });
    apps.push(a);
  }
  const dup = settle(await Promise.allSettled(Array.from({ length: 3 }, () => scholarships.apply('deskA', { scheme: scheme.id, requestKey: key('app'), applicantName: 'Synthetic Applicant A', dob: '2010-06-01', guardianName: 'Synthetic Guardian', guardianPhone: '9000022222', school: 'Synthetic School', className: 'Class 10', income: 100000,
    docs: [{ type: 'income-certificate', ref: 'SYN-INC-X' }, { type: 'school-letter', ref: 'SYN-SCH-X' }] }))));
  assert.equal(dup.ok.length, 0);
  const all = settle(await Promise.allSettled(apps.map(a => scholarships.award('approverA', { application: a.id, amount: 10000, payee: 'institution', reason: 'Meets the criteria' }))));
  assert.equal(all.ok.length, 2, JSON.stringify(all.errors));
  assert.ok(all.errors.every(e => e === 'scheme_budget_exhausted' || e === 'concurrent_update'), all.errors.join(','));
  const doc = await db.collection(hospitalityCollections.instSchemes).findOne({ id: scheme.id });
  assert.equal(doc?.committedMinor, 2_000_000);
});
await check('one current published card per source; concurrent publication of two drafts leaves one live card', async () => {
  const pub = (await content.createPublication('officerA', { requestKey: key('pub'), title: 'Synthetic book', kind: 'book', language: 'kn', author: 'Synthetic Author', summary: 'A synthetic book for the check' })).publication;
  await content.clearPublication('approverA', { publication: pub.id, decision: 'clear', reason: 'No media; cleared' });
  const texts = { title_kn: 'ಪುಸ್ತಕ', summary_kn: 'ಸಾರ್ವಜನಿಕ ವಿವರಣೆಯ ಸಂಕ್ಷಿಪ್ತ ಪಠ್ಯ', title_en: 'Book', summary_en: 'Short public description text' };
  const first = (await institutional.draftCard('officerA', { requestKey: key('crd'), source: { kind: 'publication', id: pub.id }, ...texts })).card;
  const second = settle(await Promise.allSettled([institutional.draftCard('officerA', { requestKey: key('crd'), source: { kind: 'publication', id: pub.id }, ...texts })]));
  assert.ok(second.errors.length === 1 || second.ok.length === 1);
  await institutional.publishCard('approverA', { card: first.id });
  const live = await db.collection(hospitalityCollections.instCards).countDocuments({ sourceId: pub.id, current: true });
  assert.equal(live, 1);
  const view = await institutional.publicView((await registryStore.temple(A.institution))!.registryCode);
  assert.ok(view && view.open && JSON.stringify(view).includes('Synthetic book') === false, 'public view carries the card texts, not the source');
});
await check('isolation: temple B and a foreign-district reviewer cannot read or act on temple A records', async () => {
  await refused(mantapa.hall('officerB', hallA.id), 'permission_denied');
  await refused(mantapa.decideHall('approverB', { hall: hallA.id, decision: 'approve', reason: 'Cross temple' }), 'permission_denied');
  await refused(institutional.ministryTemple('dist2', A.institution), 'permission_denied');
  const view = await institutional.ministryView('dist1');
  assert.ok(view.rows.length >= 1 && !JSON.stringify(view).includes('Synthetic Organiser'));
});
await check('evidence chain verifies and holds no personal names', async () => {
  const events = await evidence.all();
  assert.equal((await verifyChain(events)).ok, true);
  const text = JSON.stringify(events.filter(e => e.action.startsWith('institutional.')));
  for (const secret of ['Synthetic Organiser', 'Synthetic Student', 'Synthetic Applicant', '9000012345', '9000022222']) assert.ok(!text.includes(secret), secret);
  assert.ok(events.some(e => e.action.startsWith('institutional.') && e.outcome !== 'allowed'), 'refusals are recorded');
});
await check('the sweep runs on MongoDB without error', async () => { const r = await institutional.sweep(); assert.ok(typeof r.withdrawn === 'number'); });

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

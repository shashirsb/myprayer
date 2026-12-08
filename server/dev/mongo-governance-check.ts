// Local MongoDB replica-set validation for Staff & Governance (module 17). Development only: synthetic data in a throwaway database that is
// dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-governance-check.ts
// Covers what the in-memory store cannot show: real concurrent transactions on request keys (one case, order, resolution, shift, budget, payroll
// or delegation however many retries race), a case decided once with one order number and its directions created once, one vote per member,
// one signature, one attendance record per worker and shift, a full shift with racing assignments, gap-free numbering, the workforce read from
// staff_accounts, temple isolation, free text kept out of evidence, and the evidence chain.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { addDays } from '../src/hospitality-core.ts';
import { hospitalityCollections, mongoHospitality, mongoWorkforce } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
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
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - started }); } catch (error) { results.push({ name, ok: false, ms: Date.now() - started, error: String((error as Error).stack ?? error).slice(0, 900) }); }
};
const client = new MongoClient(uri, { maxPoolSize: 50 });
await client.connect();
const hello = await client.db('admin').command({ hello: 1 });
assert.ok(hello.setName, 'MONGODB_URI must point at a replica set');
const dbName = 'myprayer_governance_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  operator: { personId: 'p-operator', assignment: ministry('registry-operator') },
  approver1: { personId: 'p-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
  secretariat: { personId: 'p-secretariat', assignment: ministry('department-secretariat') },
  reviewer: { personId: 'p-reviewer', assignment: ministry('jurisdiction-reviewer', 'syn-dist-1') },
  commissioner: { personId: 'p-commissioner', assignment: ministry('hrice-commissioner') },
  commissioner2: { personId: 'p-commissioner-2', assignment: ministry('hrice-commissioner') },
  parishat0: { personId: 'p-parishat-0', assignment: ministry('state-parishat-member') },
  parishat1: { personId: 'p-parishat-1', assignment: ministry('state-parishat-member') },
  parishat2: { personId: 'p-parishat-2', assignment: ministry('state-parishat-member') },
  officerA: { personId: 'p-officer', assignment: assignmentFor('executive-officer', A) },
  officerB: { personId: 'p-officer', assignment: assignmentFor('executive-officer', B) },
  adminA: { personId: 'p-admin', assignment: assignmentFor('appointed-administrator', A) },
  grantA: { personId: 'p-grant', assignment: assignmentFor('grant-approver', A) },
  supervisorA: { personId: 'p-supervisor', assignment: assignmentFor('module-supervisor', A) },
  supervisorB: { personId: 'p-supervisor', assignment: assignmentFor('module-supervisor', B) },
  accountantA: { personId: 'p-accountant', assignment: assignmentFor('accountant', A) },
  chairA: { personId: 'p-chair', assignment: assignmentFor('committee-chair', A) },
  member0A: { personId: 'p-member-0', assignment: assignmentFor('committee-member', A) },
  member1A: { personId: 'p-member-1', assignment: assignmentFor('committee-member', A) },
  trusteeA: { personId: 'p-trustee', assignment: assignmentFor('trustee', A) },
  auditorA: { personId: 'p-auditor', assignment: assignmentFor('auditor', A) },
  staffA: { personId: 'p-staff', assignment: assignmentFor('housekeeper', A) },
  staffB: { personId: 'p-staff', assignment: assignmentFor('housekeeper', B) },
};
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
const byPerson = new Map<string, Assignment[]>();
for (const p of Object.values(people)) byPerson.set(p.personId, [...(byPerson.get(p.personId) ?? []), p.assignment]);
await db.collection('staff_accounts').insertMany([...byPerson].map(([personId, assignments]) => ({ id: personId, personId, enabled: true, synthetic: true, assignments })));
const evidence = await mongoEvidence(db);
const registryStore = await mongoRegistry(db, evidence);
await db.collection('temple_registry').insertMany(fixtureTemples(new Date().toISOString()).map(t => ({ ...t })));
let offset = 0;
const clock = () => new Date(Date.now() + offset);
const store = await mongoHospitality(db, evidence, clock);
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, evidenceLog: evidence, workforce: mongoWorkforce(db), ritualDelivery: localRitualDelivery() });
const gov = services.governance, cases = gov.cases, st = services.staffing;
const C = hospitalityCollections;
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const today = istDay(new Date());
const tomorrow = addDays(today, 1);

for (const t of [A, B]) {
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module: 'governance', state: 'active', reason: 'Synthetic module change' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}
const draftBody = (kind = 'management-dispute') => ({ requestKey: key('case'), temple: A.institution, kind, subject: 'Synthetic dispute (mongo check)', summary: 'Synthetic summary for the mongo check.' });

await check('workforce from staff_accounts: reviewers and committee candidates of the temple only', async () => {
  const c = await gov.choices('secretariat', { temple: A.institution });
  assert.ok(c.reviewers.some(r => r.personId === 'p-reviewer'));
  assert.ok(!c.reviewers.some(r => r.personId === 'p-secretariat'));
});
await check('concurrent drafts: one case per request key; distinct keys get gap-free numbers', async () => {
  const body = draftBody();
  const same = settle(await Promise.allSettled(Array.from({ length: 6 }, () => cases.draft('secretariat', body))));
  assert.equal(same.errors.length, 0);
  assert.equal(new Set(same.ok.map(x => x.case.id)).size, 1);
  assert.equal(await db.collection(C.govCases).countDocuments({ requestKey: body.requestKey }), 1);
  const many = settle(await Promise.allSettled(Array.from({ length: 6 }, () => cases.draft('secretariat', draftBody()))));
  assert.equal(many.errors.length, 0);
  const seqs = (await db.collection(C.govCases).find({ stateScope: 'syn-state' }).toArray()).map(x => x.seq).sort((a, b) => a - b);
  assert.deepEqual(seqs, seqs.map((_, i) => i + 1));
});
await check('a case is decided once: racing decisions give one order number and one set of directions', async () => {
  const c = (await cases.draft('secretariat', draftBody())).case;
  await cases.route('secretariat', { requestKey: key('r'), case: c.id, reviewer: 'p-reviewer' });
  await cases.review('reviewer', { requestKey: key('rv'), case: c.id, findings: 'Synthetic findings for the mongo check.', recommendation: 'direct' });
  const body = { requestKey: key('dec'), case: c.id, outcome: 'direct', orderText: 'Synthetic order for the mongo check.', directions: 'Do the first thing | 10 | temple\nDo the second thing | 20 | temple' };
  const sameKey = settle(await Promise.allSettled(Array.from({ length: 5 }, () => cases.decide('commissioner', body))));
  assert.equal(sameKey.errors.length, 0);
  assert.equal(new Set(sameKey.ok.map(x => x.case.decision!.orderNumber)).size, 1);
  assert.equal(await db.collection(C.govDirections).countDocuments({ sourceId: c.id }), 2);
  const other = settle(await Promise.allSettled([cases.decide('commissioner2', { ...body, requestKey: key('dec') }), cases.decide('commissioner', { ...body, requestKey: key('dec') })]));
  assert.equal(other.ok.length, 0, 'a decided case cannot be decided again');
  assert.equal(await db.collection(C.govDirections).countDocuments({ sourceId: c.id }), 2);
});
// Committee: constituted by a case with parishat advice (racing advice votes count once per member).
const committeeCase = (await cases.draft('secretariat', draftBody('committee-constitution'))).case;
await check('parishat advice: racing duplicate votes count once; the decision constitutes one committee', async () => {
  await cases.route('secretariat', { requestKey: key('r'), case: committeeCase.id, reviewer: 'p-reviewer' });
  await cases.review('reviewer', { requestKey: key('rv'), case: committeeCase.id, findings: 'Synthetic findings supporting the committee.', recommendation: 'approve' });
  const dup = settle(await Promise.allSettled(Array.from({ length: 5 }, () => cases.advise('parishat0', { case: committeeCase.id, vote: 'for' }))));
  assert.equal(dup.ok.length + dup.errors.length, 5);
  const afterOne = await db.collection(C.govCases).findOne({ id: committeeCase.id });
  assert.equal(afterOne!.advice.votes.length, 1);
  await Promise.all([cases.advise('parishat1', { case: committeeCase.id, vote: 'for' }), cases.advise('parishat2', { case: committeeCase.id, vote: 'for' })]);
  const decided = await cases.decide('commissioner', { requestKey: key('dec'), case: committeeCase.id, outcome: 'approve', orderText: 'Synthetic order constituting the committee.', termMonths: '12',
    members: 'p-chair|chair\np-member-0|member\np-member-1|member\np-trustee|trustee' });
  assert.ok(decided.case.decision!.committeeId);
  assert.equal(await db.collection(C.govCommittees).countDocuments({ institution: A.institution, live: true }), 1);
});
let resolution: { id: string };
await check('resolution: members vote concurrently, the last vote closes it once, and racing signatures leave one signature', async () => {
  resolution = (await gov.proposeResolution('officerA', { requestKey: key('res'), kind: 'routine', title: 'Synthetic plan (mongo check)', text: 'Synthetic resolution adopting the plan.' })).resolution;
  const votes = settle(await Promise.allSettled([gov.vote('chairA', { resolution: resolution.id, vote: 'for' }), gov.vote('member0A', { resolution: resolution.id, vote: 'for' }),
    gov.vote('member1A', { resolution: resolution.id, vote: 'recused', interest: 'Synthetic interest' }), gov.vote('trusteeA', { resolution: resolution.id, vote: 'for' })]));
  assert.equal(votes.errors.length, 0, votes.errors.join());
  const r = await db.collection(C.govResolutions).findOne({ id: resolution.id });
  assert.equal(r!.votes.length, 4); assert.equal(r!.status, 'passed'); assert.equal(r!.tally.recused, 1);
  const signed = settle(await Promise.allSettled(Array.from({ length: 4 }, () => gov.sign('chairA', { resolution: resolution.id }))));
  assert.equal(signed.errors.length, 0, signed.errors.join());
  assert.equal((await db.collection(C.govResolutions).findOne({ id: resolution.id }))!.status, 'effective');
  await refused(gov.sign('trusteeA', { resolution: resolution.id }), 'resolution_not_passed');
});
await check('court order and directions: racing recording is one order; compliance reported and verified once; a stay pauses the deadline', async () => {
  const body = { requestKey: key('co'), temple: A.institution, court: 'Synthetic High Court', courtCaseNumber: 'WP 1/2026', kind: 'interim', orderDate: today, parties: 'Synthetic parties', summary: 'Synthetic order for the mongo check.', directions: 'Produce the accounts | 10 | temple' };
  const r = settle(await Promise.allSettled(Array.from({ length: 5 }, () => cases.recordCourtOrder('secretariat', body))));
  assert.equal(r.errors.length, 0);
  assert.equal(new Set(r.ok.map(x => x.order.id)).size, 1);
  assert.equal(await db.collection(C.govDirections).countDocuments({ sourceId: r.ok[0].order.id }), 1);
  const dir = r.ok[0].directions[0];
  const reports = settle(await Promise.allSettled(Array.from({ length: 4 }, () => cases.report('officerA', { direction: dir.id, text: 'Synthetic compliance recorded.' }))));
  assert.equal(reports.errors.length, 0);
  assert.equal((await db.collection(C.govDirections).findOne({ id: dir.id }))!.reports.length, 1);
  await refused(cases.verify('officerA', { direction: dir.id, outcome: 'accepted', note: 'Self verification' }), 'permission_denied');
  await cases.verify('reviewer', { direction: dir.id, outcome: 'accepted', note: 'Evidence seen and accepted' });
  assert.equal((await db.collection(C.govDirections).findOne({ id: dir.id }))!.status, 'verified');
});
// Staffing.
const workers: { id: string }[] = [];
await check('workers: racing registrations with one code leave one worker; a volunteer needs induction before a shift', async () => {
  const body = { requestKey: key('w'), code: 'STF1', name: 'Synthetic staff', category: 'staff', person: 'p-staff' };
  const r = settle(await Promise.allSettled(Array.from({ length: 5 }, () => st.registerWorker('officerA', body))));
  assert.equal(r.errors.length, 0);
  assert.equal(await db.collection(C.staffWorkers).countDocuments({ institution: A.institution, code: 'STF1' }), 1);
  workers.push(r.ok[0].worker);
  const vol = (await st.registerWorker('officerA', { requestKey: key('w'), code: 'VOL1', name: 'Synthetic volunteer', category: 'volunteer' })).worker;
  workers.push(vol);
  const shift = (await st.createShift('supervisorA', { requestKey: key('sh'), date: tomorrow, start: '06:00', end: '10:00', post: 'Gate', capacity: 1, needsInduction: 'true' })).shift;
  await refused(st.assignWorker('supervisorA', { shift: shift.id, worker: vol.id }), 'worker_not_eligible');
  await st.recordInduction('supervisorA', { worker: vol.id, topics: 'Synthetic orientation' });
  await st.assignWorker('supervisorA', { shift: shift.id, worker: vol.id });
});
await check('shifts: racing assignments to a full shift place one worker; the same worker is never on two overlapping shifts', async () => {
  const shift = (await st.createShift('supervisorA', { requestKey: key('sh'), date: addDays(today, 2), start: '06:00', end: '10:00', post: 'Prasada hall', capacity: 1 })).shift;
  const extra = [];
  for (let i = 0; i < 4; i++) extra.push((await st.registerWorker('officerA', { requestKey: key('w'), code: 'VOLX' + i, name: 'Synthetic volunteer ' + i, category: 'volunteer' })).worker);
  const r = settle(await Promise.allSettled(extra.map(w => st.assignWorker('supervisorA', { shift: shift.id, worker: w.id }))));
  assert.equal(r.ok.length, 1);
  assert.equal(new Set(r.errors).size <= 2, true, r.errors.join());
  assert.equal((await db.collection(C.staffShifts).findOne({ id: shift.id }))!.assigned.length, 1);
  const overlap = (await st.createShift('supervisorA', { requestKey: key('sh'), date: addDays(today, 2), start: '08:00', end: '12:00', post: 'Queue', capacity: 2 })).shift;
  const placed = extra.find(w => (r.ok[0].shift.assigned as { workerId: string }[]).some(a => a.workerId === w.id))!;
  await refused(st.assignWorker('supervisorA', { shift: overlap.id, worker: placed.id }), 'rest_or_overlap');
});
await check('attendance: racing records leave one per worker and shift; corrections keep the original; export locks the period', async () => {
  // A shift yesterday is not creatable; the shift is created today and attendance recorded after it starts (clock moved).
  const shift = (await st.createShift('supervisorA', { requestKey: key('sh'), date: today, start: '00:00', end: '01:00', post: 'Early gate', capacity: 2 })).shift;
  await st.assignWorker('supervisorA', { shift: shift.id, worker: workers[0].id });
  await st.publishShift('supervisorA', { shift: shift.id });
  const body = { requestKey: key('att'), shift: shift.id, worker: workers[0].id, status: 'present' };
  const r = settle(await Promise.allSettled(Array.from({ length: 6 }, () => st.recordAttendance('supervisorA', body))));
  assert.equal(r.errors.length, 0, r.errors.join());
  assert.equal(await db.collection(C.staffAttendance).countDocuments({ shiftId: shift.id, workerId: workers[0].id }), 1);
  const att = r.ok[0].attendance;
  const fix = settle(await Promise.allSettled(Array.from({ length: 4 }, () => st.correctAttendance('supervisorA', { attendance: att.id, status: 'late', minutes: '30', reason: 'Gate log shows a late arrival' }))));
  assert.equal(fix.errors.length, 0, fix.errors.join());
  const doc = (await db.collection(C.staffAttendance).findOne({ id: att.id }))!;
  assert.equal(doc.corrections.length, 1); assert.equal(doc.corrections[0].from.status, 'present');
  // Payroll for the period after the day ends: proposed once however many race; approval locks the attendance.
  offset = 2 * 86_400_000 + 3_600_000;
  const prop = { requestKey: key('pay'), from: today, to: today };
  const pr = settle(await Promise.allSettled(Array.from({ length: 4 }, () => st.proposePayroll('accountantA', prop))));
  assert.equal(pr.errors.length, 0, pr.errors.join());
  assert.equal(await db.collection(C.staffPayroll).countDocuments({ institution: A.institution }), 1);
  await refused(st.decidePayroll('accountantA', { payroll: pr.ok[0].payroll.id, decision: 'approve', note: 'Self approval' }), 'permission_denied');
  const issued = await st.decidePayroll('adminA', { payroll: pr.ok[0].payroll.id, decision: 'approve', note: 'Totals checked' });
  assert.equal(issued.payroll.status, 'issued');
  await refused(st.correctAttendance('supervisorA', { attendance: att.id, status: 'present', minutes: '60', reason: 'Correction after the export' }), 'period_exported');
  offset = 0;
});
await check('delegations: racing overlapping proposals leave one; approval is independent; a revocation is final', async () => {
  const body = { requestKey: key('del'), delegate: 'p-staff', actions: 'slot.configure', from: today, to: addDays(today, 30), instrumentKind: 'order', instrumentReference: 'SYN-ORD-9', instrumentDate: today, reason: 'Synthetic acting arrangement for the check' };
  const r = settle(await Promise.allSettled([st.proposeDelegation('officerA', body), st.proposeDelegation('officerA', { ...body, requestKey: key('del') })]));
  assert.equal(r.ok.length, 1, r.errors.join());
  const d = r.ok[0].delegation;
  await refused(st.decideDelegation('officerA', { delegation: d.id, decision: 'approve', note: 'Self approval' }), 'permission_denied');
  const approved = await st.decideDelegation('grantA', { delegation: d.id, decision: 'approve', note: 'Instrument checked' });
  assert.equal(approved.delegation.status, 'active');
  assert.equal(await st.delegationAllows(A.institution, 'p-staff', 'slot.configure', new Date()), true);
  await st.revokeDelegation('officerA', { delegation: d.id, reason: 'Officer returned early' });
  assert.equal(await st.delegationAllows(A.institution, 'p-staff', 'slot.configure', new Date()), false);
});
await check('budgets: racing proposals for a period leave one pending; approval by another person; revision supersedes', async () => {
  const body = { period: 'FY2026-27', from: '2027-04-01', to: '2028-03-31', reason: 'Synthetic annual budget', lines: 'SAL | Salaries | 120000\nMNT | Maintenance | 80000' };
  const r = settle(await Promise.allSettled(Array.from({ length: 4 }, () => st.proposeBudget('officerA', { ...body, requestKey: key('bud') }))));
  assert.equal(r.ok.length, 1, r.errors.join());
  assert.equal(await db.collection(C.staffBudgets).countDocuments({ institution: A.institution, status: 'proposed' }), 1);
  await refused(st.decideBudget('officerA', { budget: r.ok[0].budget.id, decision: 'approve', note: 'Self approval' }), 'permission_denied');
  await st.decideBudget('adminA', { budget: r.ok[0].budget.id, decision: 'approve', note: 'Within the temple own limit' });
  const rev = await st.proposeBudget('officerA', { ...body, requestKey: key('bud'), lines: 'SAL | Salaries | 125000\nMNT | Maintenance | 80000', reason: 'Synthetic small revision' });
  await st.decideBudget('adminA', { budget: rev.budget.id, decision: 'approve', note: 'Minor revision' });
  assert.equal(await db.collection(C.staffBudgets).countDocuments({ institution: A.institution, status: 'approved' }), 1);
  assert.equal(await db.collection(C.staffBudgets).countDocuments({ institution: A.institution, status: 'superseded' }), 1);
});
await check('meetings: racing holds record one meeting; versioned minutes; racing signatures leave one; racing follow-ups and completions', async () => {
  const m = (await gov.scheduleMeeting('officerA', { requestKey: key('mtg'), date: today, venue: 'Synthetic hall', agenda: 'Plan\nRotas' })).meeting;
  const present = 'p-chair,p-member-0,p-trustee';
  const holds = settle(await Promise.allSettled(Array.from({ length: 4 }, () => gov.holdMeeting('officerA', { meeting: m.id, present, minutes: 'Synthetic minutes of the meeting.' }))));
  assert.equal(holds.ok.length, 1, 'one hold wins'); assert.ok(holds.errors.every(e => e === 'meeting_already_recorded'), holds.errors.join());
  await gov.reviseMinutes('officerA', { meeting: m.id, minutes: 'Synthetic minutes, second version.' });
  const signed = settle(await Promise.allSettled(Array.from({ length: 4 }, () => gov.signMinutes('chairA', { meeting: m.id }))));
  assert.equal(signed.errors.length, 0, signed.errors.join());
  const doc = await db.collection(C.govMeetings).findOne({ id: m.id });
  assert.equal(doc!.minutes.length, 2); assert.equal(doc!.minutesSigned.version, 2); assert.equal(doc!.history.filter((h: { action: string }) => h.action === 'minutes_signed').length, 1);
  await refused(gov.reviseMinutes('officerA', { meeting: m.id, minutes: 'Edited after signature, refused.' }), 'minutes_signed');
  const fu = settle(await Promise.allSettled(['One', 'Two', 'Three'].map(x => gov.addFollowUp('officerA', { meeting: m.id, text: 'Synthetic follow-up ' + x, owner: 'p-member-0', dueOn: tomorrow }))));
  assert.equal(fu.errors.length, 0, fu.errors.join());
  assert.equal((await db.collection(C.govMeetings).findOne({ id: m.id }))!.followUps.length, 3, 'racing follow-ups all land');
});
await check('isolation: temple B sees none of temple A\'s governance or staffing records', async () => {
  const b = await gov.overview('officerB');
  assert.equal(b.cases.length, 0); assert.equal(b.resolutions.length, 0); assert.equal(b.orders.length, 0);
  const s = await st.overview('officerB');
  assert.equal(s.workers.length, 0); assert.equal(s.budgets.length, 0); assert.equal(s.delegations.length, 0);
  await assert.rejects(gov.resolution('officerB', resolution.id), (e: unknown) => e instanceof AccessError && (e.status === 403 || e.status === 404), 'another temple cannot read the resolution');
});
await check('evidence chain verifies; allowed events match the records; no free text or names in evidence', async () => {
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const count = (action: string) => events.filter(e => e.action === action && e.outcome === 'allowed' && !e.detail?.replayed).length;
  assert.equal(count('governance.case.draft'), await db.collection(C.govCases).countDocuments({}));
  assert.equal(count('governance.resolution.propose'), await db.collection(C.govResolutions).countDocuments({}));
  assert.equal(count('staffing.shift.create'), await db.collection(C.staffShifts).countDocuments({}));
  assert.equal(count('staffing.budget.propose'), await db.collection(C.staffBudgets).countDocuments({}));
  const text = JSON.stringify(events.filter(e => /^(governance|staffing)\./.test(e.action)));
  for (const secret of ['Synthetic dispute', 'Synthetic staff', 'Synthetic volunteer', 'Synthetic findings', 'Synthetic interest', 'acting arrangement']) assert.equal(text.includes(secret), false, 'leaked: ' + secret);
  assert.ok(events.filter(e => /^(governance|staffing)\./.test(e.action) && e.outcome === 'denied').length >= 3);
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

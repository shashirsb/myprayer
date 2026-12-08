// Local MongoDB replica-set validation for festival control (module 13). Development only: synthetic data in a throwaway database that is dropped
// at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-festival-check.ts
// With CLICKHOUSE_URL (localhost only), CLICKHOUSE_USER and CLICKHOUSE_PASSWORD set, the evidence outbox is also forwarded through the production
// sink into a scratch ClickHouse database and the festival events are reconciled with MongoDB (per temple, action and outcome).
// Covers what the in-memory store cannot show: real concurrent transactions on request keys and the temple-unique festival code, the plan's version
// fence (concurrent amendments), the person-day fence across two temples (one person, overlapping shifts, concurrent assignment), one held state per
// zone, concurrent incident acknowledgement and escalation sweeps (deduplicated notifications), one current notice per topic, concurrent review
// submission and decision, the workforce read from staff_accounts, isolation and the evidence chain.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { clickhouseSink, martDdl, readMart } from '../src/clickhouse.ts';
import { forwardOutbox, reconcileMart, verifyChain } from '../src/evidence.ts';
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
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - started }); } catch (error) { results.push({ name, ok: false, ms: Date.now() - started, error: String((error as Error).stack ?? error).slice(0, 1200) }); }
};
const client = new MongoClient(uri, { maxPoolSize: 50 });
await client.connect();
const hello = await client.db('admin').command({ hello: 1 });
assert.ok(hello.setName, 'MONGODB_URI must point at a replica set');
const dbName = 'myprayer_festival_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  officerA: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', A) },
  approverA: { personId: 'syn-appointed-administrator', assignment: assignmentFor('appointed-administrator', A) },
  controlA: { personId: 'syn-festival-control', assignment: assignmentFor('module-supervisor', A) },
  control2A: { personId: 'syn-festival-control-2', assignment: assignmentFor('module-supervisor', A) },
  marshalA: { personId: 'syn-marshal', assignment: assignmentFor('crowd-worker', A) },
  marshal2A: { personId: 'syn-marshal-2', assignment: assignmentFor('crowd-worker', A) },
  officerB: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', B) },
  approverB: { personId: 'syn-appointed-administrator', assignment: assignmentFor('appointed-administrator', B) },
  controlB: { personId: 'syn-festival-control', assignment: assignmentFor('module-supervisor', B) },
  marshalB: { personId: 'syn-marshal', assignment: assignmentFor('crowd-worker', B) },
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator') },
  approver1: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
  dist1: { personId: 'syn-jurisdiction-reviewer', assignment: ministry('jurisdiction-reviewer', 'syn-dist-1') },
  dist2: { personId: 'syn-jurisdiction-reviewer-2', assignment: ministry('jurisdiction-reviewer', 'syn-dist-2') },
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
const fes = services.festival, ops = services.festivalOps, rev = services.festivalReview;
const C = hospitalityCollections;
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const today = istDay(new Date());
const start = addDays(today, 4), end = addDays(today, 5);
const at = (day: string, hhmm: string) => { offset = Date.parse(`${day}T${hhmm}:00+05:30`) - Date.now(); };

// Module activation (two-person Ministry decision) at A and B.
for (const t of [A, B]) {
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module: 'festivals', state: 'active', reason: 'Synthetic module change' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}
const plan = async (who: 'A' | 'B', code: string) => {
  const o = 'officer' + who, ap = 'approver' + who;
  let f = (await fes.create(o, { requestKey: key('fes'), code, name: 'Synthetic festival ' + code, startDay: start, endDay: end, reason: 'Synthetic festival' })).festival;
  const add = async (section: string, fields: Record<string, unknown>) => { f = (await fes.amend(o, { festival: f.id, section, version: f.version, ...fields })).festival; };
  await add('zones', { code: 'GATE1', name: 'East gate', kind: 'gate', capacity: 600 });
  await add('zones', { code: 'HALL1', name: 'Mantapa', kind: 'hall', capacity: 400, accessible: 'true' });
  await add('routes', { code: 'RT1', name: 'Step-free route', from: 'East gate', to: 'Sanctum', stepFree: 'true', wheelchairs: 2, assistancePoint: 'Help desk' });
  await add('contacts', { desk: 'Control room', name: 'Control officer', phone: '9000010001', hours: '24 hours' });
  await add('contacts', { desk: 'Medical', name: 'First aid', phone: '9000010002', hours: '06:00-22:00' });
  await add('shuttles', { code: 'SH1', name: 'Shuttle', stops: 'Parking\nGate', departures: '09:00', capacity: 10, accessible: 'true' });
  await add('processions', { day: start, name: 'Ratha yatra', start: '16:00', end: '18:00', route: 'Gate\nStreet\nTemple', diversion: 'Gate\nLane\nTemple', marshal: 'syn-marshal' });
  await fes.submit(o, { festival: f.id, version: f.version });
  await fes.decidePlan(ap, { festival: f.id, decision: 'approve', note: 'Synthetic approval' });
  return f;
};
const fa = await plan('A', 'FES-A'), fb = await plan('B', 'FES-B');
at(addDays(start, -1), '10:00');
await fes.goLive('controlA', { festival: fa.id }); await fes.goLive('controlB', { festival: fb.id });
const shiftBody = (f: { id: string }, startT: string, endT: string, extra: Record<string, unknown> = {}) => ({ festival: f.id, requestKey: key('shf'), day: start, start: startT, end: endT, postKind: 'zone', postRef: 'GATE1', staffKind: 'crowd-worker', headcount: 3, ...extra });

await check('workforce from staff_accounts: marshals and control room of the temple only', async () => {
  const c = await fes.choices('controlA');
  assert.deepEqual([...new Set(c.staff.map(x => x.personId))].sort(), ['syn-executive-officer', 'syn-marshal', 'syn-marshal-2'].filter(x => x !== 'syn-executive-officer'));
});
await check('concurrent create: one plan per request key; the temple-unique code is taken once', async () => {
  const body = { requestKey: key('fes'), code: 'FES-C', name: 'Synthetic concurrent', startDay: start, endDay: start, reason: 'Synthetic' };
  const same = settle(await Promise.allSettled(Array.from({ length: 6 }, () => fes.create('officerA', body))));
  assert.equal(same.errors.length, 0); assert.equal(new Set(same.ok.map(x => x.festival.id)).size, 1); assert.equal(same.ok.filter(x => !x.replayed).length, 1);
  const codes = settle(await Promise.allSettled(Array.from({ length: 5 }, () => fes.create('officerA', { ...body, requestKey: key('fes'), code: 'FES-D' }))));
  assert.equal(codes.ok.length, 1); assert.deepEqual([...new Set(codes.errors)], ['festival_code_taken']);
  assert.equal(await db.collection(C.festivals).countDocuments({ institution: A.institution, code: { $in: ['FES-C', 'FES-D'] } }), 2);
  await fes.create('officerB', { ...body, requestKey: key('fes'), code: 'FES-C' });   // the same code at another temple is a different plan
});
await check('plan version fence: concurrent amendments of one version, one wins; no lost update', async () => {
  const draft = (await fes.create('officerA', { requestKey: key('fes'), code: 'FES-V', name: 'Synthetic fence', startDay: start, endDay: start, reason: 'Synthetic' })).festival;
  const out = settle(await Promise.allSettled(['GATE1', 'HALL1', 'Q1', 'CAR1'].map(code => fes.amend('officerA', { festival: draft.id, section: 'zones', version: draft.version, code, name: 'Zone ' + code, kind: 'ground', capacity: 100 }))));
  assert.equal(out.ok.length, 1); assert.deepEqual([...new Set(out.errors)], ['festival_changed_meanwhile']);
  const stored = (await db.collection(C.festivals).findOne({ id: draft.id }))!;
  assert.equal(stored.zones.length, 1); assert.equal(stored.version, draft.version + 1);
});
await check('person-day fence: one person cannot hold overlapping shifts at one temple or two; concurrent assignment lets one succeed', async () => {
  const s1 = (await ops.createShift('controlA', shiftBody(fa, '07:00', '11:00'))).shift, s2 = (await ops.createShift('controlA', shiftBody(fa, '09:00', '12:00', { postRef: 'HALL1' }))).shift;
  const sb = (await ops.createShift('controlB', shiftBody(fb, '08:00', '12:00'))).shift;
  const race = settle(await Promise.allSettled([ops.assign('controlA', { shift: s1.id, person: 'syn-marshal' }), ops.assign('controlA', { shift: s2.id, person: 'syn-marshal' }), ops.assign('controlB', { shift: sb.id, person: 'syn-marshal' })]));
  assert.equal(race.ok.length, 1, race.errors.join()); assert.ok(race.errors.every(e => ['person_unavailable', 'person_unavailable_elsewhere'].includes(e)), race.errors.join());
  const days = await db.collection(C.festivalStaffDays).find({ personId: 'syn-marshal', day: start }).toArray();
  assert.equal(days.length, 1); assert.equal(days[0].slots.length, 1);
  const assigned = await db.collection(C.festivalShifts).countDocuments({ 'assignees.personId': 'syn-marshal', day: start });
  assert.equal(assigned, 1);
});
await check('headcount: concurrent assignment into a one-seat shift fills it once', async () => {
  const s = (await ops.createShift('controlA', shiftBody(fa, '13:00', '15:00', { headcount: 1 }))).shift;
  const out = settle(await Promise.allSettled([ops.assign('controlA', { shift: s.id, person: 'syn-marshal-2' }), ops.assign('control2A', { shift: s.id, person: 'syn-marshal' })]));
  assert.equal(out.ok.length, 1); assert.ok(out.errors.every(e => ['shift_full', 'person_unavailable', 'person_unavailable_elsewhere', 'rest_period_too_short'].includes(e)), out.errors.join());
  assert.equal((await db.collection(C.festivalShifts).findOne({ id: s.id }))!.assignees.length, 1);
});
await check('queue actions: concurrent hold of one zone is recorded once; counts replay by request key', async () => {
  at(start, '09:00');
  const holds = settle(await Promise.allSettled(Array.from({ length: 5 }, () => ops.queueAction('controlA', { festival: fa.id, requestKey: key('qa'), zone: 'GATE1', action: 'hold-entry', reason: 'Crowd pressure at the gate' }))));
  assert.equal(holds.ok.length, 1); assert.deepEqual([...new Set(holds.errors)], ['already_held']);
  const body = { festival: fa.id, requestKey: key('cnt'), zone: 'GATE1', count: 560 };
  const counts = settle(await Promise.allSettled(Array.from({ length: 5 }, () => ops.count('controlA', body))));
  assert.equal(counts.errors.length, 0); assert.equal(counts.ok.filter(x => !x.replayed).length, 1);
  assert.equal(await db.collection(C.festivalCounts).countDocuments({ requestKey: body.requestKey }), 1);
  assert.equal(counts.ok[0].count.level, 'red');
});
await check('incidents: concurrent acknowledgement once; concurrent sweeps escalate each level once with deduplicated notifications', async () => {
  const inc = (await ops.reportIncident('marshalA', { festival: fa.id, requestKey: key('inc'), category: 'medical', severity: 'critical', zone: 'GATE1', description: 'A devotee fainted at the gate (synthetic)' })).incident;
  offset += 6 * 60_000;
  await Promise.all(Array.from({ length: 4 }, () => services.sweep()));
  assert.equal((await db.collection(C.festivalIncidents).findOne({ id: inc.id }))!.escalation.level, 1);
  assert.equal(await db.collection(C.ritualNotifications).countDocuments({ subjectId: inc.id, kind: 'incident_escalated' }), await db.collection(C.ritualNotifications).countDocuments({ subjectId: inc.id, kind: 'incident_escalated', channel: 'in-app' }) + await db.collection(C.ritualNotifications).countDocuments({ subjectId: inc.id, kind: 'incident_escalated', channel: 'sms' }));
  const keys = (await db.collection(C.ritualNotifications).find({ subjectId: inc.id, kind: 'incident_escalated' }).toArray()).map(x => x.dedupeKey);
  assert.equal(new Set(keys).size, keys.length, 'no duplicate notification keys');
  const acks = settle(await Promise.allSettled([ops.incidentStep('controlA', { incident: inc.id }, 'acknowledge'), ops.incidentStep('control2A', { incident: inc.id }, 'acknowledge'), ops.incidentStep('controlA', { incident: inc.id }, 'acknowledge')]));
  assert.equal(acks.ok.length, 1, acks.errors.join()); assert.ok(acks.errors.length === 2);
  assert.equal((await db.collection(C.festivalIncidents).findOne({ id: inc.id }))!.ack.late, true);
});
await check('notices: concurrent publication of one draft publishes once; one current notice per topic; a revision supersedes it', async () => {
  const draft = (n: string) => ops.draftNotice('controlA', { festival: fa.id, requestKey: key('ntc'), topic: 'PARKING', title_kn: 'ಪಾರ್ಕಿಂಗ್ ' + n, body_kn: 'ವಾಹನ ನಿಲುಗಡೆ ಮಾಹಿತಿ ' + n + ' ಇಲ್ಲಿದೆ', title_en: 'Parking ' + n, body_en: 'Parking information revision ' + n + ' here.' });
  const one = (await draft('one')).notice;
  await refused(draft('two'), 'notice_draft_already_open');
  const first = settle(await Promise.allSettled([ops.publishNotice('officerA', { notice: one.id }), ops.publishNotice('officerA', { notice: one.id }), ops.publishNotice('officerA', { notice: one.id })]));
  assert.equal(first.ok.length, 1, first.errors.join()); assert.deepEqual([...new Set(first.errors)], ['notice_not_draft']);
  const two = (await draft('two')).notice;
  assert.equal(two.revision, 2);
  const second = settle(await Promise.allSettled([ops.publishNotice('officerA', { notice: two.id }), ops.publishNotice('officerA', { notice: two.id })]));
  assert.equal(second.ok.length, 1);
  assert.equal(await db.collection(C.festivalNotices).countDocuments({ festivalId: fa.id, topic: 'PARKING', current: true }), 1);
  assert.deepEqual((await db.collection(C.festivalNotices).find({ festivalId: fa.id, topic: 'PARKING' }).toArray()).map(x => x.revision + ':' + x.status).sort(), ['1:superseded', '2:published']);
});
await check('review: one review per festival; concurrent submission and decision; checksum fixed', async () => {
  await ops.incidentStep('controlA', { incident: (await db.collection(C.festivalIncidents).findOne({ festivalId: fa.id }))!.id, note: 'Attended by first aid' }, 'resolve');
  await fes.close('controlA', { festival: fa.id, note: 'Closed early for the check', early: 'yes' });
  const body = { festival: fa.id, requestKey: key('rev'), summary: 'The festival ran safely and the gate was held once (synthetic check).', findings: `Add a marshal | syn-marshal | ${addDays(today, 30)}` };
  const saves = settle(await Promise.allSettled([rev.saveReview('officerA', body), rev.saveReview('officerA', body), rev.saveReview('officerA', { ...body, requestKey: key('rev') })]));
  assert.ok(saves.ok.length >= 1, saves.errors.join()); assert.equal(await db.collection(C.festivalReviews).countDocuments({ festivalId: fa.id }), 1, 'one review per festival');
  const id = saves.ok[0].review.id;
  const submits = settle(await Promise.allSettled([rev.submitReview('officerA', { review: id }), rev.submitReview('officerA', { review: id })]));
  assert.equal(submits.ok.length, 1); assert.ok(submits.errors.length === 1);
  const stored = (await db.collection(C.festivalReviews).findOne({ id }))!;
  assert.match(stored.checksum, /^[0-9a-f]{64}$/);
  const decisions = settle(await Promise.allSettled([rev.decideReview('approverA', { review: id, decision: 'approve', note: 'Approved after review' }), rev.decideReview('approverA', { review: id, decision: 'return', note: 'Returned after review' })]));
  assert.equal(decisions.ok.length, 1);
  assert.ok(['approved', 'returned'].includes((await db.collection(C.festivalReviews).findOne({ id }))!.status));
});
await check('isolation: another temple reads and changes nothing; Ministry sees its own jurisdiction, counts only', async () => {
  await refused(ops.detail('controlB', fa.id), 'permission_denied');
  await refused(ops.createShift('controlB', shiftBody(fa, '16:00', '18:00')), 'permission_denied');
  await refused(fes.amend('officerB', { festival: fa.id, section: 'contacts', desk: 'X', name: 'Someone', phone: '9000011111', hours: 'All', version: 1 }), 'permission_denied');
  assert.deepEqual((await fes.overview('officerB')).festivals.map(f => f.id).sort(), (await db.collection(C.festivals).find({ institution: B.institution }).toArray()).map(f => f.id).sort());
  const v1 = await ops.ministryView('dist1');
  assert.ok(v1.rows.some(r => r.temple.id === A.institution && r.festivals > 0));
  const v2 = await ops.ministryView('dist2');
  assert.ok(!v2.rows.some(r => r.temple.id === A.institution));
  await refused(ops.ministryTemple('dist2', A.institution), 'permission_denied');
  const t = JSON.stringify(await ops.ministryTemple('dist1', A.institution));
  assert.ok(!t.includes('syn-marshal') && !t.includes('9000010001') && !t.includes('fainted'));
});
await check('evidence chain verifies; every festival write has its allowed event, linked by record', async () => {
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const count = (action: string) => events.filter(e => e.action === action && e.outcome === 'allowed' && !e.detail?.replayed).length;
  assert.equal(count('festival.create'), await db.collection(C.festivals).countDocuments({}));
  assert.equal(count('festival.shift.create'), await db.collection(C.festivalShifts).countDocuments({}));
  assert.equal(count('festival.incident.report'), await db.collection(C.festivalIncidents).countDocuments({}));
  assert.equal(count('festival.notice.draft'), await db.collection(C.festivalNotices).countDocuments({}));
  assert.ok(events.filter(e => e.action.startsWith('festival.') && e.outcome === 'denied').length >= 5);
});

const chUrl = process.env.CLICKHOUSE_URL;
if (chUrl) await check('local ClickHouse mart: festival events reconcile with MongoDB per temple, action and outcome', async () => {
  if (!['127.0.0.1', 'localhost'].includes(new URL(chUrl).hostname)) throw new Error('local ClickHouse only');
  const user = process.env.CLICKHOUSE_USER ?? 'default', password = process.env.CLICKHOUSE_PASSWORD ?? '';
  const chDb = 'myprayer_festival_mart_' + Date.now();
  const auth = 'Basic ' + Buffer.from(user + ':' + password).toString('base64');
  const sql = async (query: string, database?: string) => {
    const url = new URL(chUrl); url.searchParams.set('query', query); if (database) url.searchParams.set('database', database);
    const r = await fetch(url, { method: 'POST', headers: { authorization: auth } }); const text = await r.text();
    if (!r.ok) throw new Error('clickhouse ' + r.status + ': ' + text.slice(0, 300)); return text;
  };
  const endpoint = (() => { const u = new URL(chUrl); u.searchParams.set('database', chDb); return u.toString(); })();
  await sql('CREATE DATABASE ' + chDb);
  try {
    await sql(martDdl, chDb);
    const sink = clickhouseSink(endpoint, user, password, fetch, true);
    for (;;) { const r = await forwardOutbox(evidence, sink, 100); if (r.failed) throw new Error(String(r.error)); if (!r.sent) break; }
    const events = await evidence.all();
    const final = await readMart(endpoint, user, password, true);
    const recon = reconcileMart(events, final);
    assert.deepEqual([recon.missing, recon.duplicates, recon.altered, final.length], [[], 0, [], events.length]);
    const rowsOf = (text: string) => text.split('\n').filter(Boolean).map(l => JSON.parse(l));
    const groups = rowsOf(await sql("SELECT institution, action, outcome, count() AS n FROM myprayer_audit_events FINAL WHERE action LIKE 'festival.%' GROUP BY institution, action, outcome FORMAT JSONEachRow", chDb));
    const mongoGroups = (await db.collection('staff_evidence').aggregate([{ $match: { action: { $regex: '^festival\\.' } } },
      { $group: { _id: { i: '$institution', a: '$action', o: '$outcome' }, n: { $sum: 1 } } }]).toArray()).map(r => `${r._id.i ?? 'none'}|${r._id.a}|${r._id.o}|${r.n}`).sort();
    assert.deepEqual(groups.map(r => `${r.institution ?? 'none'}|${r.action}|${r.outcome}|${r.n}`).sort(), mongoGroups);
    assert.ok(groups.some(r => r.outcome === 'denied') && groups.some(r => r.action === 'festival.incident.escalate'));
    console.log(JSON.stringify({ clickhouse: (await sql('SELECT version()')).trim(), martEvents: final.length, festivalGroups: groups.length,
      denied: groups.filter(r => r.outcome === 'denied').reduce((s, r) => s + Number(r.n), 0), allowed: groups.filter(r => r.outcome === 'allowed').reduce((s, r) => s + Number(r.n), 0) }));
  } finally { await sql('DROP DATABASE IF EXISTS ' + chDb).catch(() => undefined); }
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

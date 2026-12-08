// Local MongoDB replica-set validation for devotee support and grievances (module 10). Development only: synthetic data in a throwaway
// database that is dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-grievances-check.ts
// With CLICKHOUSE_URL (localhost only), CLICKHOUSE_USER and CLICKHOUSE_PASSWORD set, the evidence outbox is also forwarded through the production
// sink into a scratch ClickHouse database, grievance events are reconciled with MongoDB, and the mart is searched for complaint text and contacts.
// Covers what the in-memory store cannot show: real concurrent transactions on one case (racing assignments, responses and resolutions with
// the same seen version), concurrent submissions with one request key and with distinct keys (unique indexes on reference and key), a forced
// interleaving of a response paused before commit while a reassignment arrives, concurrent wrong access codes (lockout without touching the
// case version), isolation, Ministry jurisdiction and restricted detail, and the evidence chain without complaint text or contact details.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { forwardOutbox, reconcileMart, verifyChain } from '../src/evidence.ts';
import { clickhouseSink, martDdl, readMart } from '../src/clickhouse.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { hospitalityCollections, mongoHospitality } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import { fixtureTemples } from './registry.ts';
import { assignmentFor, state, temples } from './roster.ts';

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
const dbName = 'myprayer_grievance_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => ({ ...assignmentFor(role, { institution: state, ...(jurisdiction ? { jurisdiction } : {}) }), id: role + '@' + (jurisdiction ?? 'state') });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  deskA: { personId: 'syn-helpdesk', assignment: assignmentFor('helpdesk-operator', A) },
  officerA: { personId: 'syn-grievance-officer', assignment: assignmentFor('grievance-officer', A) },
  officerA2: { personId: 'syn-grievance-officer-2', assignment: assignmentFor('grievance-officer', A) },
  deskB: { personId: 'syn-helpdesk-b', assignment: assignmentFor('helpdesk-operator', B) },
  officerB: { personId: 'syn-grievance-officer-b', assignment: assignmentFor('grievance-officer', B) },
  operator: { personId: 'syn-registry-operator', assignment: assignmentFor('registry-operator', { institution: state }) },
  approver1: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
  dist1: { personId: 'syn-jurisdiction-reviewer', assignment: ministry('jurisdiction-reviewer', 'syn-dist-1') },
  dist2: { personId: 'syn-jurisdiction-reviewer-2', assignment: ministry('jurisdiction-reviewer', 'syn-dist-2') },
};
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
const workforce = async (institution: string) => Object.values(people).filter(p => p.assignment.institution === institution)
  .map(p => ({ personId: p.personId, enabled: true, assignments: [p.assignment] }));
let armed: { reached: () => void; release: Promise<void> } | null = null;
const pause = () => {
  let reached!: () => void, release!: () => void;
  const at = new Promise<void>(r => { reached = r; });
  armed = { reached: () => reached(), release: new Promise<void>(r => { release = r; }) };
  return { at, release: () => release() };
};
const evidence = await mongoEvidence(db);
const registryStore = await mongoRegistry(db, evidence);
await db.collection('temple_registry').insertMany(fixtureTemples(new Date().toISOString()).map(t => ({ ...t })));
let offsetHours = 0;
const clock = () => new Date(Date.now() + offsetHours * 3_600_000);
const store = await mongoHospitality(db, evidence, clock, { async beforeCommit() { const a = armed; if (a) { armed = null; a.reached(); await a.release; } } });
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, evidenceLog: evidence, workforce, grievanceKey: Buffer.alloc(32, 7) } as never);
const g = services.grievances;
const C = hospitalityCollections as Record<string, string>;
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const codeA = (await registryStore.temple(A.institution))!.registryCode, codeB = (await registryStore.temple(B.institution))!.registryCode;
const secretText = 'SYNTHETIC-SECRET-TEXT the prasada counter closed early and nobody explained why';
const secretPhone = '9876501234';
const officerKey = (s: string) => people[s].personId + '|' + people[s].assignment.id;
const caseOf = async (reference: string) => (await db.collection(C.grievances).findOne({ number: reference }))!;
const assignTo = async (id: string, officer = 'officerA', desk = 'deskA', priority = 'normal') => {
  const c = await caseOf((await db.collection(C.grievances).findOne({ id }))!.number);
  return g.assign(desk, { case: id, version: c.version, category: c.category, priority, assignee: officerKey(officer) });
};

// Activate the module at A and B through the two-person Ministry decision.
for (const t of [A, B]) {
  offsetHours = -20; // synthetic assignments are valid from 24 h ago
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module: 'grievances', state: 'active', reason: 'Check: grievances pilot' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Check: approved locally' });
  offsetHours = 0;
}

let journeyId = '';
await check('journey on a replica set: Kannada public intake, replay, help-desk intake, assign, respond, resolve, private status with the resolution', async () => {
  const k = key('pub');
  const body = { requestKey: k, language: 'kn', category: 'prasada', description: 'ಪ್ರಸಾದ ಕೌಂಟರ್ ಬೇಗ ಮುಚ್ಚಲಾಯಿತು. ' + secretText, name: 'ಸಂಶ್ಲೇಷಿತ ಭಕ್ತ', contactKind: 'phone', contact: secretPhone, consent: 'yes' };
  const first = await g.submitPublic(codeA, body);
  const again = await g.submitPublic(codeA, body);
  assert.deepEqual([again.reference, again.accessCode, again.replayed], [first.reference, first.accessCode, true]);
  assert.match(first.reference, /\/GRV\/\d{6}$/);
  const raw = await caseOf(first.reference);
  assert.ok(!JSON.stringify(raw).includes(first.accessCode) && !JSON.stringify(raw).includes(first.accessCode.replace(/-/g, '')), 'access code never stored');
  const desk = await g.recordForDevotee('deskA', { requestKey: key('desk'), channel: 'help-desk', language: 'en', category: 'cleanliness', description: 'Washrooms near the north gate were not cleaned (synthetic).' });
  assert.notEqual(desk.reference, first.reference);
  await refused(g.statusCheck(undefined, { reference: first.reference, accessCode: 'AAAA-AAAA-AAAA' }), 'not_found');
  const assigned = await assignTo(raw.id);
  await refused(g.respond('officerA2', { case: raw.id, version: assigned.case.version, requestKey: key('rsp'), text: 'Not my case, should be refused.' }), 'not_case_assignee');
  const responded = await g.respond('officerA', { case: raw.id, version: assigned.case.version, requestKey: key('rsp'), text: 'The counter now stays open until 1 pm; the supervisor checks it daily.' });
  await g.resolve('officerA', { case: raw.id, version: responded.case.version, requestKey: key('res'), outcome: 'resolved', summary: 'Counter hours extended and verified on two days.' });
  const status = await g.statusCheck(undefined, { reference: first.reference.toLowerCase(), accessCode: first.accessCode });
  assert.equal(status.status, 'resolved');
  assert.equal(status.resolution?.outcome, 'resolved');
  assert.ok(!JSON.stringify(status).includes(secretPhone) && !JSON.stringify(status).includes('SYNTHETIC-SECRET'), 'status shows no complaint text or contact');
  journeyId = raw.id;
});
await check('concurrent submissions: one request key gives one case; distinct keys get distinct sequential references (unique indexes)', async () => {
  const k = key('pub');
  const body = { requestKey: k, language: 'en', category: 'darshan', description: 'Queue display showed the wrong time (synthetic race).' };
  const same = settle(await Promise.allSettled(Array.from({ length: 6 }, () => g.submitPublic(codeA, body))));
  assert.equal(new Set(same.ok.map(r => r.reference)).size, 1, same.errors.join(','));
  assert.ok(same.errors.every(e => e === 'concurrent_change_retry'), same.errors.join(','));
  assert.equal(await db.collection(C.grievances).countDocuments({ institution: A.institution, requestKey: k }), 1);
  const many = settle(await Promise.allSettled(Array.from({ length: 10 }, (_, i) => g.submitPublic(codeA, { requestKey: key('pub'), language: 'en', category: 'other', description: 'Synthetic parallel complaint number ' + i }))));
  assert.ok(many.ok.length >= 8, many.errors.join(','));
  assert.equal(new Set(many.ok.map(r => r.reference)).size, many.ok.length, 'no duplicate references');
  const indexes = await db.collection(C.grievances).indexes();
  for (const k2 of [{ institution: 1, number: 1 }, { institution: 1, requestKey: 1 }]) assert.ok(indexes.some(i => i.unique && JSON.stringify(i.key) === JSON.stringify(k2)), 'unique ' + JSON.stringify(k2));
});
await check('racing status changes on one case (real transactions): one assignment, one response, one resolution per seen version', async () => {
  const r = await g.submitPublic(codeA, { requestKey: key('pub'), language: 'en', category: 'donations', description: 'Receipt named a different seva (synthetic race).' });
  const c = await caseOf(r.reference);
  const assigns = settle(await Promise.allSettled(['officerA', 'officerA2', 'officerA', 'officerA2'].map(o => g.assign('deskA', { case: c.id, version: c.version, category: c.category, priority: 'high', assignee: officerKey(o) }))));
  const winners = assigns.ok.filter(x => !x.replayed);
  assert.equal(winners.length, 1, 'exactly one assignment from the seen version: ' + assigns.errors.join(','));
  assert.ok(assigns.errors.every(e => e === 'case_changed' || e === 'concurrent_change_retry'), assigns.errors.join(','));
  const after = await caseOf(r.reference);
  assert.equal(after.version, c.version + 1);
  const owner = Object.keys(people).find(s => people[s].personId === after.assignee.personId && s.startsWith('officerA'))!;
  const responses = settle(await Promise.allSettled([1, 2, 3, 4].map(i => g.respond(owner, { case: c.id, version: after.version, requestKey: key('rsp'), text: 'Racing response number ' + i + ' (synthetic).' }))));
  assert.equal(responses.ok.length, 1, responses.errors.join(','));
  assert.ok(responses.errors.every(e => ['case_changed', 'case_already_responded', 'concurrent_change_retry'].includes(e)), responses.errors.join(','));
  const rk = key('res');
  const v = (await caseOf(r.reference)).version;
  const resolves = settle(await Promise.allSettled([1, 2, 3].map(() => g.resolve(owner, { case: c.id, version: v, requestKey: rk, outcome: 'resolved', summary: 'Receipt corrected and re-issued (synthetic).' }))));
  assert.equal(resolves.ok.filter(x => !x.replayed).length, 1, resolves.errors.join(','));
  assert.ok(resolves.errors.every(e => e === 'concurrent_change_retry'), resolves.errors.join(','));
  const final = await caseOf(r.reference);
  assert.deepEqual([final.status, final.version, final.history.filter((h: { action: string }) => h.action === 'responded').length], ['resolved', c.version + 3, 1]);
  await refused(g.assign('deskA', { case: c.id, version: final.version, category: c.category, priority: 'high', assignee: officerKey('officerA') }), 'case_resolved');
});
await check('forced interleaving: a response paused before commit while a reassignment with the old version arrives; the reassignment is re-checked and refused', async () => {
  const r = await g.submitPublic(codeA, { requestKey: key('pub'), language: 'en', category: 'darshan', description: 'Barricades blocked wheelchair access (synthetic interleave).' });
  const c = await caseOf(r.reference);
  const assigned = await assignTo(c.id);
  const gate = pause();
  const response = g.respond('officerA', { case: c.id, version: assigned.case.version, requestKey: key('rsp'), text: 'Barricades moved; a volunteer now guides wheelchair users (synthetic).' });
  await gate.at;
  const reassign = g.assign('deskA', { case: c.id, version: assigned.case.version, category: c.category, priority: 'urgent', assignee: officerKey('officerA2') }).then(() => 'ok', (e: Error) => e.message);
  await new Promise(res => setTimeout(res, 300));
  gate.release();
  await response;
  assert.equal(await reassign, 'case_already_responded');
  const final = await caseOf(r.reference);
  assert.deepEqual([final.status, final.assignee.personId, final.priority], ['responded', people.officerA.personId, 'normal']);
});
await check('concurrent wrong access codes lock the reference without changing the case version; the right code is then refused while locked', async () => {
  const r = await g.submitPublic(codeA, { requestKey: key('pub'), language: 'en', category: 'other', description: 'Lockout check complaint (synthetic).' });
  const before = await caseOf(r.reference);
  const wrong = settle(await Promise.allSettled(Array.from({ length: 8 }, (_, i) => g.statusCheck(undefined, { reference: r.reference, accessCode: 'WRNG-CODE-' + String(i).padStart(4, 'X') }))));
  assert.equal(wrong.ok.length, 0);
  assert.ok(wrong.errors.every(e => e === 'not_found' || e === 'status_check_locked'), wrong.errors.join(','));
  const lock = await db.collection(C.grievanceChecks).findOne({ id: before.id });
  assert.ok(lock && lock.failures >= 5 && lock.lockedUntil, JSON.stringify(lock));
  await refused(g.statusCheck(undefined, { reference: r.reference, accessCode: r.accessCode }), 'status_check_locked');
  assert.equal((await caseOf(r.reference)).version, before.version, 'status checks never touch the case version');
  const assigned = await assignTo(before.id);
  assert.equal(assigned.case.version, before.version + 1, 'staff action unaffected by the lockout');
});
await check('temple isolation; Ministry sees overdue cases only in its district, with restricted detail and action-only history', async () => {
  offsetHours = -200;
  const late = await g.submitPublic(codeB, { requestKey: key('pub'), language: 'kn', category: 'accommodation', description: 'ವಸತಿ ಕೊಠಡಿಯಲ್ಲಿ ನೀರು ಇರಲಿಲ್ಲ. ' + secretText, contactKind: 'phone', contact: secretPhone, consent: 'yes' });
  const lateCase = await caseOf(late.reference);
  offsetHours = -20;
  await assignTo(lateCase.id, 'officerB', 'deskB');
  offsetHours = 0;
  await refused(g.caseDetail('deskB', journeyId), 'permission_denied');
  await refused(g.assign('deskB', { case: journeyId, version: 1, category: 'prasada', priority: 'normal', assignee: officerKey('officerB') }), 'permission_denied');
  await refused(g.respond('officerB', { case: lateCase.id === journeyId ? '' : journeyId, version: 1, requestKey: key('rsp'), text: 'Cross temple response attempt.' }), 'permission_denied');
  await refused(g.statusCheck(codeA, { reference: late.reference, accessCode: late.accessCode }), 'not_found');
  assert.ok(!(await g.overview('deskB')).cases.some(c => c.id === journeyId));
  const m1 = await g.ministryView('dist1');
  const rowB = m1.rows.find(r => r.temple.id === B.institution)!;
  assert.ok(rowB.overdue.some(c => c.id === lateCase.id));
  const drill = await g.ministryCase('dist1', lateCase.id);
  const text = JSON.stringify({ m1, drill });
  assert.ok(!text.includes('SYNTHETIC-SECRET') && !text.includes(secretPhone) && !text.includes('ನೀರು'), 'no complaint text or contact for the Ministry');
  assert.ok(drill.history.some(h => h.action === 'grievance.case.submit') && drill.history.some(h => h.action === 'grievance.case.assign'));
  assert.ok(drill.history.every(h => !('detail' in h) && !('actor' in h)));
  assert.deepEqual((await g.ministryView('dist2')).rows.map(r => r.temple.id), ['syn-temple-c']);
  await refused(g.ministryCase('dist2', lateCase.id), 'permission_denied');
  const foreign = await db.collection('staff_evidence').find({ institution: B.institution, action: { $regex: '^grievance\\.' }, outcome: 'denied' }).toArray();
  assert.ok(foreign.length >= 3 && foreign.every(e => e.detail?.crossTenant && !e.record), JSON.stringify(foreign.map(e => [e.action, e.reason])));
});
await check('evidence chain verifies; every case has its intake event; no complaint text, name or contact anywhere in evidence', async () => {
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const count = (action: string) => events.filter(e => e.action === action && e.outcome === 'allowed' && !e.detail?.replayed).length;
  assert.equal(count('grievance.case.submit') + count('grievance.case.record'), await db.collection(C.grievances).countDocuments({}));
  assert.equal(count('grievance.case.resolve'), await db.collection(C.grievances).countDocuments({ status: 'resolved' }));
  const all = JSON.stringify(await db.collection('staff_evidence').find({}).toArray());
  for (const s of ['SYNTHETIC-SECRET', secretPhone, 'ಸಂಶ್ಲೇಷಿತ ಭಕ್ತ', 'ನೀರು', 'Washrooms near']) assert.ok(!all.includes(s), 'evidence contains ' + s);
  assert.ok(events.filter(e => e.action.startsWith('grievance.') && e.outcome === 'denied').length >= 10);
  assert.ok(events.some(e => e.action === 'grievance.case.submit' && e.actorType === 'anonymous'));
});

const chUrl = process.env.CLICKHOUSE_URL;
if (chUrl) await check('local ClickHouse mart: grievance events reconcile with MongoDB per temple, action and outcome; no complaint text or contact in the mart', async () => {
  if (!['127.0.0.1', 'localhost'].includes(new URL(chUrl).hostname)) throw new Error('local ClickHouse only');
  const user = process.env.CLICKHOUSE_USER ?? 'default', password = process.env.CLICKHOUSE_PASSWORD ?? '';
  const chDb = 'myprayer_grievance_mart_' + Date.now();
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
    const groups = rowsOf(await sql("SELECT institution, action, outcome, count() AS n FROM myprayer_audit_events FINAL WHERE action LIKE 'grievance.%' GROUP BY institution, action, outcome FORMAT JSONEachRow", chDb));
    const mongoGroups = (await db.collection('staff_evidence').aggregate([{ $match: { action: { $regex: '^grievance\\.' } } },
      { $group: { _id: { i: '$institution', a: '$action', o: '$outcome' }, n: { $sum: 1 } } }]).toArray()).map(r => `${r._id.i ?? 'none'}|${r._id.a}|${r._id.o}|${r.n}`).sort();
    assert.deepEqual(groups.map(r => `${r.institution ?? 'none'}|${r.action}|${r.outcome}|${r.n}`).sort(), mongoGroups);
    const dump = await sql('SELECT * FROM myprayer_audit_events FINAL FORMAT JSONEachRow', chDb);
    for (const s of ['SYNTHETIC-SECRET', secretPhone, 'ಸಂಶ್ಲೇಷಿತ', 'ನೀರು']) assert.ok(!dump.includes(s), 'mart contains ' + s);
    console.log(JSON.stringify({ clickhouse: (await sql('SELECT version()')).trim(), martEvents: final.length, grievanceGroups: groups.length,
      denied: groups.filter(r => r.outcome === 'denied').reduce((s, r) => s + Number(r.n), 0), allowed: groups.filter(r => r.outcome === 'allowed').reduce((s, r) => s + Number(r.n), 0) }));
  } finally { await sql('DROP DATABASE IF EXISTS ' + chDb).catch(() => undefined); }
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

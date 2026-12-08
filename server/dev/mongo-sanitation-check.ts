// Local MongoDB replica-set validation for cleanliness and sanitation (module 12). Development only: synthetic data in a throwaway database
// that is dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-sanitation-check.ts
// With CLICKHOUSE_URL (localhost only), CLICKHOUSE_USER and CLICKHOUSE_PASSWORD set, the evidence outbox is also forwarded through the
// production sink into a scratch ClickHouse database and the sanitation events are reconciled with MongoDB (per temple, action and outcome).
// Covers what the in-memory store cannot show: real concurrent transactions (write conflicts retried by the driver) on request keys, one live
// round per area and start (partial unique index), concurrent inspections of one round, concurrent completion and reassignment of an action,
// a forced interleaving of a record paused before commit while the round is reassigned, the critical-failure room hold and its release
// with the room-type fence, concurrent escalation sweeps (deduplicated notifications), the workforce read from staff_accounts, isolation and
// the evidence chain.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { clickhouseSink, martDdl, readMart } from '../src/clickhouse.ts';
import { forwardOutbox, reconcileMart, verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { addDays } from '../src/hospitality-core.ts';
import { hospitalityCollections, mongoHospitality, mongoWorkforce } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { memoryObjectStore } from '../src/object-store.ts';
import { localRitualDelivery } from '../src/ritual-bookings.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
import { fixtureTemples } from './registry.ts';
import { assignmentFor, temples } from './roster.ts';
import { syntheticPhoto } from './sanitation-demo.ts';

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
const dbName = 'myprayer_sanitation_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  officerA: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', A) },
  adminA: { personId: 'syn-appointed-administrator', assignment: assignmentFor('appointed-administrator', A) },
  supervisorA: { personId: 'syn-sanitation-supervisor', assignment: assignmentFor('module-supervisor', A) },
  inspectorA: { personId: 'syn-sanitation-inspector', assignment: assignmentFor('module-supervisor', A) },
  inspector2A: { personId: 'syn-sanitation-inspector-2', assignment: assignmentFor('module-supervisor', A) },
  inspector3A: { personId: 'syn-accommodation-supervisor', assignment: assignmentFor('accommodation-supervisor', A) },
  cleanerA: { personId: 'syn-cleaner', assignment: assignmentFor('housekeeper', A) },
  cleaner2A: { personId: 'syn-cleaner-2', assignment: assignmentFor('housekeeper', A) },
  officerB: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', B) },
  adminB: { personId: 'syn-appointed-administrator', assignment: assignmentFor('appointed-administrator', B) },
  supervisorB: { personId: 'syn-sanitation-supervisor', assignment: assignmentFor('module-supervisor', B) },
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator') },
  approver1: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
  dist1: { personId: 'syn-jurisdiction-reviewer', assignment: ministry('jurisdiction-reviewer', 'syn-dist-1') },
  dist2: { personId: 'syn-jurisdiction-reviewer-2', assignment: ministry('jurisdiction-reviewer', 'syn-dist-2') },
};
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
const byPerson = new Map<string, Assignment[]>();
for (const p of Object.values(people)) byPerson.set(p.personId, [...(byPerson.get(p.personId) ?? []), p.assignment]);
await db.collection('staff_accounts').insertMany([...byPerson].map(([personId, assignments]) => ({ id: personId, personId, enabled: true, synthetic: true, assignments })));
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
// The clock can be moved forward (rounds start tomorrow at 06:00 IST; escalation).
let offset = 0;
const clock = () => new Date(Date.now() + offset);
const store = await mongoHospitality(db, evidence, clock, { async beforeCommit() { const a = armed; if (a) { armed = null; a.reached(); await a.release; } } });
const images = memoryObjectStore();
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, evidenceLog: evidence, images, workforce: mongoWorkforce(db), ritualDelivery: localRitualDelivery() });
const m = services.sanitation;
const C = hospitalityCollections;
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const today = istDay(new Date());
const tomorrow = addDays(today, 1);
const at = (day: string, hhmm: string) => { offset = Date.parse(`${day}T${hhmm}:00+05:30`) - Date.now(); };

// Module activation (two-person Ministry decision), approved checklists, areas (A's block linked to a room).
for (const t of [A, B]) {
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module: 'sanitation', state: 'active', reason: 'Synthetic module change' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}
for (const [officer, admin] of [['officerA', 'adminA'], ['officerB', 'adminB']]) {
  const { checklist } = await m.draftChecklist(officer, { requestKey: key('chk'), code: 'ROOMS', title: 'Rooms block (synthetic)', items: 'Corridors swept; photo\nNo pest activity; critical\nLinen store tidy', reason: 'Synthetic first version' });
  await m.decideChecklist(admin, { checklist: checklist.id, decision: 'approve', note: 'Synthetic approval' });
}
const facility = await services.accommodation.createFacility('officerA', { code: 'SYN-CHK', name: 'Synthetic guest house', location: 'North gate' });
const roomType = await services.accommodation.createRoomType('officerA', { facility: facility.id, code: 'SYN-CHK-DBL', name: 'Double room', units: '2', maxGuests: '2', charge: 'free' });
const room = await services.housekeeping.registerRoom('officerA', { roomType: roomType.id, label: '301' });
const { area } = await m.createArea('officerA', { requestKey: key('area'), code: 'BLOCK-1', name: 'Guest house block', category: 'accommodation', location: 'North gate', checklistCode: 'ROOMS', rooms: [room.id] });
const { area: areaB } = await m.createArea('officerB', { requestKey: key('area'), code: 'BLOCK-1', name: 'Guest house block', category: 'accommodation', location: 'East gate', checklistCode: 'ROOMS' });
const cleaner = async (person = 'syn-cleaner') => { const c = (await m.choices('supervisorA')).cleaners.find(x => x.personId === person)!; return c.personId + '|' + c.assignmentId; };
const owner = async (person = 'syn-cleaner') => { const c = (await m.choices('supervisorA')).owners.find(x => x.personId === person)!; return c.personId + '|' + c.assignmentId; };
const record = async (roundId: string, who = 'cleanerA') => {
  await m.attachEvidence(who, { purpose: 'completion', round: roundId, item: 'i1' }, 'image/jpeg', syntheticPhoto(++n));
  return m.submit(who, { round: roundId, requestKey: key('sub'), 'done.i1': 'yes', 'done.i2': 'yes', 'done.i3': 'yes' });
};
const passAll = (roundId: string) => ({ round: roundId, requestKey: key('ins'), 'result.i1': 'pass', 'result.i2': 'pass', 'result.i3': 'pass' });

await check('workforce from staff_accounts: cleaners and owners of the temple only', async () => {
  const c = await m.choices('supervisorA');
  assert.deepEqual(c.cleaners.map(x => x.personId), ['syn-cleaner', 'syn-cleaner-2']);
  assert.ok(c.owners.some(o => o.personId === 'syn-sanitation-supervisor'));
  assert.ok(!c.cleaners.some(x => x.personId === 'syn-executive-officer'));
});
await check('concurrent scheduling: one live round per area and start (partial unique index); same request key retried returns the same rounds', async () => {
  const body = { area: area.id, repeat: 'once', date: tomorrow, times: '06:00', dueMinutes: '60' };
  const r = settle(await Promise.allSettled(Array.from({ length: 6 }, () => m.schedule('supervisorA', { ...body, requestKey: key('sch') }))));
  assert.equal(r.ok.length, 1); assert.deepEqual([...new Set(r.errors)], ['round_exists']);
  assert.equal(await db.collection(C.sanitationRounds).countDocuments({ areaId: area.id, day: tomorrow, start: '06:00', live: true }), 1);
  const same = { ...body, times: '07:00', requestKey: key('sch') };
  const retries = settle(await Promise.allSettled(Array.from({ length: 5 }, () => m.schedule('supervisorA', same))));
  assert.equal(retries.errors.length, 0);
  assert.equal(new Set(retries.ok.map(x => x.rounds[0].id)).size, 1);
  assert.equal(await db.collection(C.sanitationSeries).countDocuments({ requestKey: same.requestKey }), 1);
  // A cancelled round frees its slot.
  await m.cancel('supervisorA', { round: r.ok[0].rounds[0].id, category: 'scheduled-in-error', reason: 'Synthetic cancellation' });
  await m.schedule('supervisorA', { ...body, requestKey: key('sch') });
});
await check('forced interleaving: a record paused before commit while the round is reassigned is retried and refused; nothing half-written', async () => {
  const { rounds: [r] } = await m.schedule('supervisorA', { requestKey: key('sch'), area: area.id, date: tomorrow, times: '08:00', dueMinutes: '60', assignee: await cleaner() });
  at(tomorrow, '08:10');
  await m.attachEvidence('cleanerA', { purpose: 'completion', round: r.id, item: 'i1' }, 'image/jpeg', syntheticPhoto(++n));
  const p = pause();
  const submitting = m.submit('cleanerA', { round: r.id, requestKey: key('sub'), 'done.i1': 'yes', 'done.i2': 'yes', 'done.i3': 'yes' });
  await p.at;
  const reassigning = m.assign('supervisorA', { round: r.id, assignee: await cleaner('syn-cleaner-2') });
  p.release();
  const [s, a] = await Promise.allSettled([submitting, reassigning]);
  const stored = (await db.collection(C.sanitationRounds).findOne({ id: r.id }))!;
  if (s.status === 'fulfilled') { assert.equal(stored.status, 'submitted'); assert.equal(a.status, 'rejected'); }
  else { assert.equal((s.reason as Error).message, 'round_reassigned'); assert.equal(stored.status, 'scheduled'); assert.equal(stored.assignee.personId, 'syn-cleaner-2');
    assert.equal(await db.collection(C.sanitationEvidence).countDocuments({ roundId: r.id, status: 'linked' }), 0, 'the photo stays unlinked'); }
  offset = 0;
});
await check('concurrent inspections of one round: exactly one recorded, one set of corrective actions, rooms held once', async () => {
  const { rounds: [r] } = await m.schedule('supervisorA', { requestKey: key('sch'), area: area.id, date: tomorrow, times: '09:00', dueMinutes: '60', assignee: await cleaner() });
  at(tomorrow, '09:10');
  await record(r.id);
  const fail = { 'result.i1': 'pass', 'result.i2': 'fail', 'result.i3': 'pass', 'owner.i2': await owner(), 'itemNote.i2': 'Cockroaches seen (synthetic)' };
  const out = settle(await Promise.allSettled(['inspectorA', 'inspector2A', 'inspector3A', 'inspectorA'].map(who => m.inspect(who, { round: r.id, requestKey: key('ins'), ...fail }))));
  assert.equal(out.ok.length, 1); assert.ok(out.errors.every(e => e === 'round_not_awaiting_inspection'), out.errors.join());
  const stored = (await db.collection(C.sanitationRounds).findOne({ id: r.id }))!;
  assert.equal(stored.inspections.length, 1); assert.equal(stored.status, 'action_required');
  assert.equal(await db.collection(C.sanitationActions).countDocuments({ roundId: r.id }), 1);
  const held = (await db.collection(C.rooms).findOne({ id: room.id }))!;
  assert.equal(held.sanitationHold.roundId, r.id);
  // Completion and reassignment race: one wins.
  const action = (await db.collection(C.sanitationActions).findOne({ roundId: r.id }))!;
  await m.attachEvidence('cleanerA', { purpose: 'corrective', action: action.id }, 'image/jpeg', syntheticPhoto(++n));
  const race = await Promise.allSettled([m.completeAction('cleanerA', { action: action.id, note: 'Pest control done (synthetic)' }),
    m.reassignAction('supervisorA', { action: action.id, owner: await owner('syn-cleaner-2'), reason: 'Synthetic reassignment' })]);
  const fresh = (await db.collection(C.sanitationActions).findOne({ id: action.id }))!;
  assert.ok((race[0].status === 'fulfilled' && race[1].status === 'rejected' && fresh.status === 'done') || (race[1].status === 'fulfilled' && race[0].status === 'rejected' && fresh.owner.personId === 'syn-cleaner-2'));
  if (fresh.status !== 'done') {
    await m.attachEvidence('cleaner2A', { purpose: 'corrective', action: action.id }, 'image/jpeg', syntheticPhoto(++n));
    await m.completeAction('cleaner2A', { action: action.id, note: 'Pest control done (synthetic)' });
  }
  // Two reinspections at once: one closes the round and releases the room exactly once.
  for (const who of ['inspectorA', 'inspector2A']) await m.attachEvidence(who, { purpose: 'reinspection', round: r.id, item: 'i2' }, 'image/jpeg', syntheticPhoto(++n));
  const rei = settle(await Promise.allSettled(['inspectorA', 'inspector2A'].map(who => m.reinspect(who, { round: r.id, requestKey: key('rei'), 'result.i2': 'pass' }))));
  assert.equal(rei.ok.length, 1); assert.deepEqual(rei.errors, ['round_already_closed']);
  const released = (await db.collection(C.rooms).findOne({ id: room.id }))!;
  assert.equal(released.sanitationHold, undefined);
  assert.equal(released.history.filter((h: { action: string }) => h.action === 'sanitation_hold_released').length, 1);
  offset = 0;
});
await check('retries of record and inspection replay; a reused key with other content is refused', async () => {
  const { rounds: [r] } = await m.schedule('supervisorA', { requestKey: key('sch'), area: area.id, date: tomorrow, times: '10:00', dueMinutes: '60', assignee: await cleaner() });
  at(tomorrow, '10:10');
  await m.attachEvidence('cleanerA', { purpose: 'completion', round: r.id, item: 'i1' }, 'image/jpeg', syntheticPhoto(++n));
  const body = { round: r.id, requestKey: key('sub'), 'done.i1': 'yes', 'done.i2': 'yes', 'done.i3': 'yes' };
  const subs = settle(await Promise.allSettled(Array.from({ length: 4 }, () => m.submit('cleanerA', body))));
  assert.equal(subs.errors.length, 0); assert.equal(subs.ok.filter(x => !x.replayed).length, 1);
  await refused(m.submit('cleanerA', { ...body, note: 'other' }), 'request_key_reused');
  const ins = passAll(r.id);
  const inspections = settle(await Promise.allSettled(Array.from({ length: 4 }, () => m.inspect('inspectorA', ins))));
  assert.equal(inspections.errors.length, 0); assert.equal(inspections.ok.filter(x => !x.replayed).length, 1);
  assert.equal((await db.collection(C.sanitationRounds).findOne({ id: r.id }))!.status, 'closed');
  offset = 0;
});
await check('concurrent escalation sweeps: each level once, notifications deduplicated by key', async () => {
  const { rounds: [r] } = await m.schedule('supervisorA', { requestKey: key('sch'), area: area.id, date: tomorrow, times: '11:00', dueMinutes: '30', assignee: await cleaner() });
  at(tomorrow, '12:30');   // due 11:30 + 30 grace = 12:00; level 1 at 12:30
  await Promise.all([m.sweep(), m.sweep(), m.sweep()]);
  const stored = (await db.collection(C.sanitationRounds).findOne({ id: r.id }))!;
  assert.equal(stored.escalation.level, 1);
  const notes = await db.collection(C.ritualNotifications).find({ module: 'sanitation', kind: 'escalation', subjectId: r.id }).toArray();
  assert.ok(notes.length >= 2);
  assert.equal(new Set(notes.map(x => x.dedupeKey)).size, notes.length);
  assert.equal((await evidence.all()).filter(e => e.action === 'sanitation.round.escalate' && e.record === r.id).length, 1);
  offset = 0;
});
await check('isolation: temple B and another district are refused; Ministry sees counts without names', async () => {
  const any = (await db.collection(C.sanitationRounds).findOne({ institution: A.institution }))!;
  await refused(m.round('supervisorB', any.id), 'permission_denied');
  await refused(m.schedule('supervisorB', { requestKey: key('sch'), area: area.id, date: tomorrow, times: '13:00', dueMinutes: '60' }), 'permission_denied');
  assert.deepEqual((await m.overview('supervisorB')).rounds, []);
  const v1 = await m.ministryView('dist1');
  assert.ok(v1.rows.some(r => r.temple.id === A.institution && r.rounds > 0));
  const v2 = await m.ministryView('dist2');
  assert.ok(!v2.rows.some(r => r.temple.id === A.institution));
  await refused(m.ministryTemple('dist2', A.institution), 'permission_denied');
  const t = await m.ministryTemple('dist1', A.institution);
  assert.ok(!JSON.stringify(t).includes('syn-cleaner'));
  assert.ok(areaB.id);
});
await check('evidence chain verifies; every sanitation write has its allowed event, linked by record', async () => {
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const count = (action: string) => events.filter(e => e.action === action && e.outcome === 'allowed' && !e.detail?.replayed).length;
  assert.equal(count('sanitation.area.create'), await db.collection(C.sanitationAreas).countDocuments({}));
  assert.equal(count('sanitation.round.schedule'), await db.collection(C.sanitationSeries).countDocuments({}));
  assert.equal(count('sanitation.action.open'), await db.collection(C.sanitationActions).countDocuments({}));
  assert.equal(count('sanitation.evidence.attach'), await db.collection(C.sanitationEvidence).countDocuments({}));
  assert.ok(events.filter(e => e.action.startsWith('sanitation.') && e.outcome === 'denied').length >= 4);
});

const chUrl = process.env.CLICKHOUSE_URL;
if (chUrl) await check('local ClickHouse mart: sanitation events reconcile with MongoDB per temple, action and outcome', async () => {
  if (!['127.0.0.1', 'localhost'].includes(new URL(chUrl).hostname)) throw new Error('local ClickHouse only');
  const user = process.env.CLICKHOUSE_USER ?? 'default', password = process.env.CLICKHOUSE_PASSWORD ?? '';
  const chDb = 'myprayer_sanitation_mart_' + Date.now();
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
    const groups = rowsOf(await sql("SELECT institution, action, outcome, count() AS n FROM myprayer_audit_events FINAL WHERE action LIKE 'sanitation.%' GROUP BY institution, action, outcome FORMAT JSONEachRow", chDb));
    const mongoGroups = (await db.collection('staff_evidence').aggregate([{ $match: { action: { $regex: '^sanitation\\.' } } },
      { $group: { _id: { i: '$institution', a: '$action', o: '$outcome' }, n: { $sum: 1 } } }]).toArray()).map(r => `${r._id.i ?? 'none'}|${r._id.a}|${r._id.o}|${r.n}`).sort();
    assert.deepEqual(groups.map(r => `${r.institution ?? 'none'}|${r.action}|${r.outcome}|${r.n}`).sort(), mongoGroups);
    assert.ok(groups.some(r => r.outcome === 'denied') && groups.some(r => r.action === 'sanitation.round.reinspect'));
    console.log(JSON.stringify({ clickhouse: (await sql('SELECT version()')).trim(), martEvents: final.length, sanitationGroups: groups.length,
      denied: groups.filter(r => r.outcome === 'denied').reduce((s, r) => s + Number(r.n), 0), allowed: groups.filter(r => r.outcome === 'allowed').reduce((s, r) => s + Number(r.n), 0) }));
  } finally { await sql('DROP DATABASE IF EXISTS ' + chDb).catch(() => undefined); }
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

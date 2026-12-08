// Local MongoDB replica-set validation for Government Oversight (module 18). Development only: synthetic data in a throwaway database that is dropped
// at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true' node dev/mongo-oversight-check.ts
// Covers what the in-memory store cannot show: real concurrent transactions. One live flag per record however many scans race, gap-free flag numbers,
// one response and one set of remediation steps per request key, one escalation per flag and notification however many sweeps race, one closure,
// one export per request key, one approval, exactly the permitted number of downloads with one checksum, one visit per request key, the officers read
// from staff_accounts, district and temple isolation, free text kept out of evidence, and the evidence chain.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
const dbName = 'myprayer_oversight_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  operator: { personId: 'p-operator', assignment: ministry('registry-operator') },
  approver1: { personId: 'p-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
  deputy: { personId: 'p-deputy', assignment: ministry('deputy-commissioner', 'syn-dist-1') },
  deputy2: { personId: 'p-deputy-2', assignment: ministry('deputy-commissioner', 'syn-dist-2') },
  assistant: { personId: 'p-assistant', assignment: ministry('assistant-commissioner', 'syn-dist-1') },
  auditor: { personId: 'p-auditor', assignment: ministry('ministry-auditor', 'syn-dist-1') },
  commissioner: { personId: 'p-commissioner', assignment: ministry('hrice-commissioner') },
  inspector: { personId: 'p-inspector', assignment: ministry('inspector', 'syn-dist-1') },
  officerA: { personId: 'p-officer', assignment: assignmentFor('executive-officer', A) },
  officerB: { personId: 'p-officer', assignment: assignmentFor('executive-officer', B) },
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
const ov = services.oversight, exp = services.oversightExports;
const C = hospitalityCollections;
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const today = () => istDay(clock());
const rent = (institution: string, jurisdiction: string, late: number, tag: string) => store.transact(async tx => {
  await tx.insert('rentDemands', { id: randomUUID(), institution, jurisdiction, number: 'SYN/RD/' + tag, seq: ++n, requestKey: 'rent-' + tag + '-' + Date.now(), leaseId: 'lease-' + tag, leaseNumber: 'L-' + tag, propertyId: 'p-' + tag,
    propertyNumber: 'P-' + tag, period: '2026-12', dueOn: addDays(today(), -late), amountMinor: 300000, receivedMinor: 0, receiptIds: [], status: 'open', raisedBy: 'synthetic', raisedAt: clock().toISOString(), version: 1, synthetic: true } as never);
});

for (const t of [A, B]) {
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module: 'oversight', state: 'active', reason: 'Synthetic module change' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}
for (let i = 1; i <= 4; i++) await rent(A.institution, 'syn-dist-1', 40 + i * 5, 'A' + i);
for (let i = 1; i <= 2; i++) await rent(B.institution, 'syn-dist-1', 50 + i, 'B' + i);

await check('racing scans: one live flag per record, flag numbers gap-free, the executive officer told once per flag', async () => {
  const r = settle(await Promise.allSettled(Array.from({ length: 8 }, (_, i) => ov.scan(i % 2 ? 'deputy' : 'commissioner', {}))));
  assert.equal(r.errors.length, 0, r.errors.join());
  assert.equal(await db.collection(C.ovFlags).countDocuments({ institution: A.institution }), 4);
  assert.equal(await db.collection(C.ovFlags).countDocuments({ institution: B.institution }), 2);
  assert.equal(await db.collection(C.ovFlags).countDocuments({ live: true }), 6);
  const seqs = (await db.collection(C.ovFlags).find({ institution: A.institution }).toArray()).map(f => f.seq).sort((x, y) => x - y);
  assert.deepEqual(seqs, [1, 2, 3, 4], 'gap-free numbering');
  assert.equal(await db.collection(C.ritualNotifications).countDocuments({ module: 'oversight', kind: 'flag_raised', channel: 'in-app', recipient: 'p-officer' }), 6, 'one in-app notification per flag');
});
await check('racing responses: one response and one set of steps per request key; a changed answer is refused', async () => {
  const flag = (await db.collection(C.ovFlags).find({ institution: A.institution }).sort({ seq: 1 }).toArray())[0];
  const k = key('resp');
  const body = { flag: flag.id, requestKey: k, text: 'Synthetic response: arrears are being collected this week.', remediation: 'Collect the arrears | 5\nReceipt the payment | 9' };
  const r = settle(await Promise.allSettled(Array.from({ length: 6 }, () => ov.respond('officerA', body))));
  assert.equal(r.errors.length, 0, r.errors.join());
  assert.equal(r.ok.filter(x => !x.replayed).length, 1, 'one real response');
  assert.equal(await db.collection(C.ovRemediations).countDocuments({ flagId: flag.id }), 2);
  assert.equal((await db.collection(C.ovFlags).findOne({ id: flag.id }))!.responses.length, 1);
  await refused(ov.respond('officerB', body), 'permission_denied');
});
await check('racing sweeps: each unanswered flag moves up once per period, each officer notified once', async () => {
  offset += 8 * 86_400_000;
  const r = settle(await Promise.allSettled(Array.from({ length: 6 }, () => ov.sweep())));
  assert.equal(r.errors.length, 0, r.errors.join());
  assert.equal(r.ok.reduce((s, x) => s + x.escalated, 0), 5, 'five flags are unanswered; the responded one stays');
  assert.equal(await db.collection(C.ovFlags).countDocuments({ level: 1 }), 5);
  assert.equal((await db.collection(C.ovFlags).find({ level: 1 }).toArray()).every(f => f.escalations.length === 1), true);
  const flag = (await db.collection(C.ovFlags).find({ level: 1 }).toArray())[0];
  assert.equal(await db.collection(C.ritualNotifications).countDocuments({ module: 'oversight', kind: 'flag_escalated', channel: 'in-app', recipient: 'p-deputy', subjectId: flag.id }), 1, 'the district officer is told once');
});
await check('racing manual escalation and acknowledgement by officers inside their scope; a district-2 officer is refused', async () => {
  const flag = (await db.collection(C.ovFlags).find({ level: 1 }).sort({ seq: 1 }).toArray())[0];
  await refused(ov.escalate('deputy2', { flag: flag.id, note: 'Synthetic escalation by another district' }), 'permission_denied');
  const r = settle(await Promise.allSettled(Array.from({ length: 4 }, () => ov.acknowledge('deputy', { flag: flag.id, note: 'Synthetic acknowledgement note' }))));
  assert.equal(r.errors.length, 0, r.errors.join());
  const doc = (await db.collection(C.ovFlags).findOne({ id: flag.id }))!;
  assert.ok(doc.acknowledgements.length >= 1);
});
await check('racing closure: one closure by an officer other than the responder; the repeat replays; unverified steps hold it', async () => {
  const responded = (await db.collection(C.ovFlags).findOne({ status: 'responded' }))!;
  await refused(ov.close('commissioner', { flag: responded.id, outcome: 'resolved', note: 'Synthetic closure with open steps' }), 'remediation_unverified');
  for (const s of await db.collection(C.ovRemediations).find({ flagId: responded.id }).toArray()) {
    await ov.reportRemediation('officerA', { remediation: s.id, text: 'Synthetic report: done and documented on site.' });
  }
  const steps = await db.collection(C.ovRemediations).find({ flagId: responded.id }).toArray();
  const v = settle(await Promise.allSettled(Array.from({ length: 3 }, () => ov.scheduleVisit('deputy', { flag: responded.id, requestKey: 'visit-check-fixed-key-1', scheduledOn: today(), inspector: 'p-inspector', remediations: steps.map(s => s.id) }))));
  assert.equal(v.errors.length, 0, v.errors.join());
  assert.equal(await db.collection(C.ovVisits).countDocuments({ flagId: responded.id }), 1, 'one visit per request key');
  const visit = (await db.collection(C.ovVisits).findOne({ flagId: responded.id }))!;
  await refused(ov.recordVisit('deputy', { visit: visit.id, outcome: 'satisfactory', note: 'Synthetic visit note', results: '' }), 'permission_denied');
  const results = steps.map(s => `${s.id} | verified | Seen on site`).join('\n');
  const rec = settle(await Promise.allSettled(Array.from({ length: 3 }, () => ov.recordVisit('inspector', { visit: visit.id, outcome: 'satisfactory', note: 'Synthetic visit note: all seen', results }))));
  assert.equal(rec.errors.length, 0, rec.errors.join());
  const c = settle(await Promise.allSettled(Array.from({ length: 4 }, () => ov.close('commissioner', { flag: responded.id, outcome: 'resolved', note: 'Synthetic closure after verification' }))));
  assert.equal(c.errors.length, 0, c.errors.join());
  assert.equal(c.ok.filter(x => !x.replayed).length, 1);
  assert.equal((await db.collection(C.ovFlags).findOne({ id: responded.id }))!.status, 'closed');
  assert.equal((await db.collection(C.ovFlags).findOne({ id: responded.id }))!.live, undefined, 'a closed flag no longer holds the live slot');
});
await check('exports: one request per key, one approval, a requester-only download limited to two with one checksum, rows from one district only', async () => {
  const body = { requestKey: key('exp'), kind: 'flags', purpose: 'Synthetic audit of overdue rent flags' };
  const r = settle(await Promise.allSettled(Array.from({ length: 5 }, () => exp.request('auditor', body))));
  assert.equal(r.errors.length, 0, r.errors.join());
  assert.equal(await db.collection(C.ovExports).countDocuments({}), 1);
  const x = r.ok[0].export;
  await refused(exp.decide('auditor', { export: x.id, outcome: 'approved', note: 'Synthetic self approval' }), 'permission_denied');
  const d = settle(await Promise.allSettled(['deputy', 'deputy', 'commissioner'].map(who => exp.decide(who, { export: x.id, outcome: 'approved', note: 'Synthetic approval' }))));
  assert.ok(d.ok.length >= 1);
  assert.ok(['approved', 'generated'].includes((await db.collection(C.ovExports).findOne({ id: x.id }))!.status));
  assert.equal((await db.collection(C.ovExports).findOne({ id: x.id }))!.history.filter((h: { action: string }) => h.action === 'approved').length, 1, 'one approval');
  await refused(exp.download('deputy', x.id), 'export_not_yours');
  const dl = settle(await Promise.allSettled(Array.from({ length: 5 }, () => exp.download('auditor', x.id))));
  assert.equal(dl.ok.length, 2, 'exactly the permitted downloads: ' + dl.errors.join());
  assert.equal(new Set(dl.ok.map(f => f.sha256)).size, 1, 'one checksum');
  assert.ok(dl.errors.every(e => e === 'download_limit_reached'), dl.errors.join());
  const lines = dl.ok[0].content.trim().split('\n');
  assert.equal(lines.length - 1, 6, 'the six flags of district 1, one of them closed');
  assert.ok(!dl.ok[0].content.includes('p-deputy') && !dl.ok[0].content.includes('p-officer'), 'no actors in the file');
});
await check('isolation: another district\'s officer sees none of district 1\'s flags or exports; a temple sees only its own', async () => {
  const view = services.oversightViews;
  const d2 = await view.list('deputy2', {});
  assert.equal(d2.total, 0);
  const one = (await db.collection(C.ovFlags).findOne({}))!;
  await assert.rejects(view.detail('deputy2', one.id), (e: unknown) => e instanceof AccessError && e.status === 403);
  const b = await view.list('officerB', {});
  assert.ok(b.flags.every(f => f.institution === B.institution));
  assert.equal((await view.dashboard('deputy')).totals.flags, 6);
  assert.equal((await view.dashboard('commissioner')).totals.flags, 6);
  assert.equal((await view.dashboard('deputy2')).totals.flags, 0);
  await refused(exp.request('deputy2', { requestKey: key('exp'), kind: 'flags', purpose: 'Synthetic cross-district export', temple: A.institution }), 'temple_out_of_scope');
});
await check('evidence chain verifies; allowed events match the records; no free text in evidence', async () => {
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const count = (action: string) => events.filter(e => e.action === action && e.outcome === 'allowed' && !e.detail?.replayed).length;
  assert.equal(count('oversight.flag.raise'), await db.collection(C.ovFlags).countDocuments({}));
  assert.equal(count('oversight.flag.escalate'), 5 + 0 * 1 + (await db.collection(C.ovFlags).find({}).toArray()).reduce((s, f) => s + f.escalations.filter((e: { reason: string }) => e.reason === 'manual').length, 0));
  const text = JSON.stringify(events.filter(e => /^oversight\./.test(e.action)));
  for (const secret of ['arrears are being collected', 'Synthetic closure after verification', 'Synthetic visit note', 'Synthetic acknowledgement note', 'Synthetic audit of overdue rent', 'documented on site']) assert.equal(text.includes(secret), false, 'free text in evidence: ' + secret);
  assert.ok(events.filter(e => /^oversight\./.test(e.action) && e.outcome === 'denied').length >= 3);
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

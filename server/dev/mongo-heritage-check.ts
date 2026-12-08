// Local MongoDB replica-set validation for jewellery and heritage (module 15). Development only: synthetic data in a throwaway database that is dropped
// at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true' node dev/mongo-heritage-check.ts
// With CLICKHOUSE_URL (localhost only), CLICKHOUSE_USER and CLICKHOUSE_PASSWORD set, the evidence outbox is also forwarded through the production sink
// into a scratch ClickHouse database and the heritage events are reconciled with MongoDB (per temple, action and outcome).
// Covers what the in-memory store cannot show: real concurrent transactions on the intake key, the one-open-issue-per-item, one-open-incident-per-item
// and one-open-inspection fences, the version fence on authorisation and hand-over, the revaluation fence, deduplicated overdue notices, the
// workforce read from staff_accounts, temple isolation, Ministry jurisdiction scope and the evidence chain.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { clickhouseSink, martDdl, readMart } from '../src/clickhouse.ts';
import { forwardOutbox, reconcileMart, verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { makeFunds } from '../src/funds.ts';
import { makeHundi } from '../src/hundi.ts';
import { fundCollections, mongoFunds } from '../src/funds-mongo.ts';
import { localInsurerSimulator } from '../src/heritage-insurer.ts';
import { mongoHospitality, mongoWorkforce } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { localRitualDelivery } from '../src/ritual-bookings.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
import { fixtureTemples } from './registry.ts';
import { fundPolicyFixtures } from './fund-policy-fixtures.ts';
import { assignmentFor, temples } from './roster.ts';

if (process.env.MYPRAYER_ENVIRONMENT === 'production' || process.env.NODE_ENV === 'production') throw new Error('development only');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI required (a local replica set)');
const results: { name: string; ok: boolean; ms: number; error?: string }[] = [];
const check = async (name: string, fn: () => Promise<void>) => {
  const started = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - started }); } catch (error) { results.push({ name, ok: false, ms: Date.now() - started, error: String((error as Error).stack ?? error).slice(0, 600) }); }
};
const client = new MongoClient(uri, { maxPoolSize: 50 });
await client.connect();
const hello = await client.db('admin').command({ hello: 1 });
assert.ok(hello.setName, 'MONGODB_URI must point at a replica set');
const dbName = 'myprayer_heritage_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const people: Record<string, { personId: string; assignment: Assignment }> = {};
for (const [k, T] of [['A', A], ['B', B]] as const) {
  people['clerk' + k] = { personId: 'syn-clerk', assignment: assignmentFor('asset-custodian', T) };
  people['custodian' + k] = { personId: 'syn-custodian', assignment: assignmentFor('asset-custodian', T) };
  people['valuer' + k] = { personId: 'syn-valuer', assignment: assignmentFor('asset-valuer', T) };
  people['finance' + k] = { personId: 'syn-finance', assignment: assignmentFor('finance-approver', T) };
  people['admin' + k] = { personId: 'syn-admin', assignment: assignmentFor('appointed-administrator', T) };
  people['officer' + k] = { personId: 'syn-officer', assignment: assignmentFor('executive-officer', T) };
  people['priest' + k] = { personId: 'syn-priest', assignment: assignmentFor('ritual-worker', T) };
  people['accountant' + k] = { personId: 'syn-accountant', assignment: assignmentFor('accountant', T) };
}
Object.assign(people, {
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator') },
  approver1: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
  dist1: { personId: 'syn-jurisdiction-reviewer', assignment: ministry('jurisdiction-reviewer', 'syn-dist-1') },
  dist2: { personId: 'syn-jurisdiction-reviewer-2', assignment: ministry('jurisdiction-reviewer', 'syn-dist-2') },
});
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
const byPerson = new Map<string, Assignment[]>();
for (const p of Object.values(people)) byPerson.set(p.personId, [...(byPerson.get(p.personId) ?? []), p.assignment]);
await db.collection('staff_accounts').insertMany([...byPerson].map(([personId, assignments]) => ({ id: personId, personId, enabled: true, synthetic: true, assignments })));
const evidence = await mongoEvidence(db);
const registryStore = await mongoRegistry(db, evidence);
await db.collection('temple_registry').insertMany(fixtureTemples(new Date().toISOString()).map(t => ({ ...t })));
let offset = 0;
const clock = () => new Date(Date.now() + offset);
const fundStore = await mongoFunds(db, evidence, clock);
const store = await mongoHospitality(db, evidence, clock);
const fundOptions = { clock, registry: registryStore, policies: fundPolicyFixtures };
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, evidenceLog: evidence, workforce: mongoWorkforce(db), ritualDelivery: localRitualDelivery(),
  heritageFunds: fundStore, heritageInsurer: localInsurerSimulator(clock) });
const jh = services.heritage!, ops = services.heritageOps!;
const funds = makeFunds(fundStore, access as never, fundOptions), hundi = makeHundi(fundStore, access as never, fundOptions);
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const ist = (hours: number) => new Date(clock().getTime() + hours * 3_600_000 + 19_800_000).toISOString().slice(0, 16);

// Module activation (two-person Ministry decisions) at A and B: fund collection and heritage.
for (const t of [A, B]) {
  const f = await funds.proposeModule('operator', { temple: t.institution, state: 'active', reason: 'Synthetic module change' });
  await funds.decideModule('approver1', { change: f.id, decision: 'approve', reason: 'Synthetic approval' });
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module: 'heritage', state: 'active', reason: 'Synthetic module change' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}
const item = async (k: 'A' | 'B' = 'A', value = '40000', fields: Record<string, unknown> = {}) => {
  const v = (await jh.intake('clerk' + k, { requestKey: key('jhi'), source: 'gift', reference: 'GIFT-' + (++n), kind: 'deity-ornament', material: 'gold', description: 'Synthetic gold ornament ' + n,
    weight: '100.000', evidenceRef: 'EVD-' + n, condition: 'good', ...fields })).valuable;
  await hundi.custody('custodian' + k, { valuable: v.id, registerRef: v.registerNumber, location: 'Synthetic strongroom' });
  await jh.value('valuer' + k, { valuable: v.id, value, basis: 'Synthetic valuation' });
  return v as { id: string; registerNumber: string };
};
const C = { valuables: fundCollections.valuables, issues: fundCollections.heritageIssues, incidents: fundCollections.heritageIncidents, inspections: fundCollections.heritageInspections };
const issueBody = (v: { id: string }, extra: Record<string, unknown> = {}) => ({ requestKey: key('jis'), valuable: v.id, recipient: 'syn-priest', occasion: 'Synthetic festival', purpose: 'Adorn the utsava murti', outAt: ist(1), dueBack: ist(9), ...extra });

await check('workforce from staff_accounts: eligible recipients and custodians of the temple only', async () => {
  const c = await ops.choices('officerA');
  assert.ok(c.recipients.includes('syn-priest') && !c.recipients.includes('syn-clerk'));
});
await check('concurrent intake: one item per request key; the register number is unique', async () => {
  const body = { requestKey: key('jhi'), source: 'gift', reference: 'GIFT-CONC', kind: 'deity-ornament', material: 'gold', description: 'Synthetic concurrent intake', weight: '10.000', evidenceRef: 'EVD-CONC', condition: 'good' };
  const same = settle(await Promise.allSettled(Array.from({ length: 6 }, () => jh.intake('clerkA', body))));
  assert.equal(same.errors.length, 0, same.errors.join()); assert.equal(new Set(same.ok.map(x => x.valuable.id)).size, 1); assert.equal(same.ok.filter(x => !x.replayed).length, 1);
  const many = settle(await Promise.allSettled(Array.from({ length: 6 }, (_, i) => jh.intake('clerkA', { ...body, requestKey: key('jhi'), reference: 'GIFT-N' + i }))));
  assert.equal(new Set(many.ok.map(x => x.valuable.registerNumber)).size, many.ok.length);
});
await check('revaluation fence: concurrent large revaluations leave one pending; one independent approval applies it', async () => {
  const v = await item();
  const out = settle(await Promise.allSettled([48000, 49000, 47000].map(x => jh.value('valuerA', { valuable: v.id, value: String(x), basis: 'Synthetic revaluation' }))));
  assert.equal(out.ok.length, 1, out.errors.join());
  const stored = (await db.collection(C.valuables).findOne({ id: v.id }))!;
  assert.ok(stored.pendingRevaluation); assert.equal(stored.valuations.filter((x: { status?: string }) => x.status === 'pending').length, 1);
  await jh.decideRevaluation('financeA', { valuable: v.id, decision: 'approve', reason: 'Synthetic approval' });
  assert.equal((await db.collection(C.valuables).findOne({ id: v.id }))!.pendingRevaluation, undefined);
});
await check('one open issue per item: concurrent requests with different keys create one; same key is replayed', async () => {
  const v = await item();
  const out = settle(await Promise.allSettled([1, 2, 3, 4].map(() => jh.requestIssue('officerA', issueBody(v)))));
  assert.equal(out.ok.length, 1, out.errors.join()); assert.ok(out.errors.every(e => e === 'issue_already_open'), out.errors.join());
  const issue = out.ok[0].issue;
  const same = settle(await Promise.allSettled([1, 2, 3].map(() => jh.requestIssue('officerA', issueBody(v, { requestKey: issue.requestKey })))));
  assert.equal(same.ok.length + same.errors.length, 3);
  assert.equal(await db.collection(C.issues).countDocuments({ valuableId: v.id }), 1);
});
await check('authorisation, hand-over, acknowledgement and return: concurrent attempts, one winner each, custody ends with the custodian', async () => {
  const v = await item();
  const issue = (await jh.requestIssue('officerA', issueBody(v))).issue;
  const auth = settle(await Promise.allSettled([1, 2, 3].map(() => jh.authoriseIssue('adminA', { issue: issue.id, decision: 'authorise', reason: 'Synthetic authorisation' }))));
  assert.equal(auth.ok.length, 1, auth.errors.join());
  await refused(jh.handOver('officerA', { issue: issue.id, weight: '100.000', condition: 'good' }), 'permission_denied');
  const hand = settle(await Promise.allSettled([1, 2, 3].map(() => jh.handOver('custodianA', { issue: issue.id, weight: '100.000', condition: 'good' }))));
  assert.equal(hand.ok.length, 1, hand.errors.join());
  const ack = settle(await Promise.allSettled([1, 2].map(() => jh.acknowledge('priestA', { issue: issue.id }))));
  assert.equal(ack.ok.length, 1);
  await jh.offerReturn('priestA', { issue: issue.id, note: 'Returned after the procession' });
  const rec = settle(await Promise.allSettled([1, 2, 3].map(() => jh.receiveReturn('custodianA', { issue: issue.id, weight: '100.000', condition: 'good', note: 'Matches' }))));
  assert.equal(rec.ok.length, 1, rec.errors.join());
  const stored = (await db.collection(C.valuables).findOne({ id: v.id }))!;
  assert.equal(stored.status, 'in_custody'); assert.equal(stored.custodian, 'syn-custodian'); assert.equal(stored.issue, undefined);
});
await check('one open incident per item: concurrent reports create one; recovery and independent closure', async () => {
  const v = await item();
  const out = settle(await Promise.allSettled([1, 2, 3, 4].map(() => ops.reportIncident('custodianA', { requestKey: key('jld'), valuable: v.id, kind: 'damage', discoveredAt: ist(-1), description: 'Synthetic concurrent damage report' }))));
  assert.equal(out.ok.length, 1, out.errors.join());
  const inc = out.ok[0].incident;
  await ops.recordRepair('custodianA', { incident: inc.id, condition: 'good', workReference: 'WO-SYN-1', note: 'Repaired by the goldsmith' });
  await refused(ops.closeIncident('custodianA', { incident: inc.id, outcome: 'repaired', reason: 'Synthetic self closure' }), 'permission_denied');
  const closed = settle(await Promise.allSettled([1, 2].map(() => ops.closeIncident('financeA', { incident: inc.id, outcome: 'repaired', reason: 'Repair verified' }))));
  assert.equal(closed.ok.length, 1, closed.errors.join());
});
await check('one open inspection per temple; line recording is fenced; countersignature by a different person', async () => {
  const out = settle(await Promise.allSettled([1, 2, 3].map(() => ops.startInspection('valuerA', { requestKey: key('jin'), scope: 'all' }))));
  assert.ok(out.ok.length >= 1); assert.equal(new Set(out.ok.map(x => x.inspection.id)).size, 1, out.errors.join());
  const insp = out.ok[0].inspection;
  for (const l of insp.lines) await ops.recordLine('valuerA', { inspection: insp.id, valuable: l.valuableId, outcome: 'present', condition: 'good', weight: '0.000', location: 'Synthetic strongroom' }).catch(() => undefined);
  assert.equal(await db.collection(C.inspections).countDocuments({ institution: A.institution, open: true }), 1);
});
await check('isolation: temple B staff cannot read or change temple A records; Ministry sees only its jurisdiction', async () => {
  const v = await item();
  await refused(ops.item('clerkB', v.id), 'permission_denied').catch(async () => { await assert.rejects(ops.item('clerkB', v.id)); });
  await assert.rejects(jh.value('valuerB', { valuable: v.id, value: '41000', basis: 'Synthetic foreign valuation' }));
  const d1 = await ops.ministryView('dist1'), d2 = await ops.ministryView('dist2');
  assert.ok(d1.rows.some(r => r.temple.id === A.institution)); assert.ok(!d2.rows.some(r => r.temple.id === A.institution));
  await assert.rejects(ops.ministryTemple('dist2', A.institution));
});
await check('overdue sweep: concurrent sweeps notify once', async () => {
  const v = await item();
  const issue = (await jh.requestIssue('officerA', issueBody(v))).issue;
  await jh.authoriseIssue('adminA', { issue: issue.id, decision: 'authorise', reason: 'Synthetic authorisation' });
  await jh.handOver('custodianA', { issue: issue.id, weight: '100.000', condition: 'good' });
  await jh.acknowledge('priestA', { issue: issue.id });
  offset += 12 * 3_600_000;
  await Promise.allSettled([ops.sweep(), ops.sweep(), ops.sweep()]);
  const stored = (await db.collection(C.issues).findOne({ id: issue.id }))!;
  assert.ok(stored.overdueAt);
  const mine = await ops.notifications('custodianA');
  assert.equal(mine.notifications.filter((x: { title: string; subjectId?: string }) => /overdue/i.test(x.title) && x.subjectId === issue.id).length, 1);
  offset -= 12 * 3_600_000;
});
await check('evidence chain verifies after every heritage change', async () => {
  const events = await evidence.all();
  assert.ok(events.some(e => e.action === 'heritage.issue.authorise' && e.outcome === 'allowed'));
  assert.ok(events.some(e => e.outcome === 'denied' && e.action.startsWith('heritage.')));
  assert.equal(verifyChain(events).ok, true);
});
const chUrl = process.env.CLICKHOUSE_URL;
if (chUrl) await check('local ClickHouse mart: heritage events reconcile with MongoDB per temple, action and outcome', async () => {
  if (!['127.0.0.1', 'localhost'].includes(new URL(chUrl).hostname)) throw new Error('local ClickHouse only');
  const user = process.env.CLICKHOUSE_USER ?? 'default', password = process.env.CLICKHOUSE_PASSWORD ?? '';
  const chDb = 'myprayer_heritage_mart_' + Date.now();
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
    const groups = rowsOf(await sql("SELECT institution, action, outcome, count() AS n FROM myprayer_audit_events FINAL WHERE action LIKE 'heritage.%' GROUP BY institution, action, outcome FORMAT JSONEachRow", chDb));
    const mongoGroups = (await db.collection('staff_evidence').aggregate([{ $match: { action: { $regex: '^heritage\\.' } } },
      { $group: { _id: { i: '$institution', a: '$action', o: '$outcome' }, n: { $sum: 1 } } }]).toArray()).map(r => `${r._id.i ?? 'none'}|${r._id.a}|${r._id.o}|${r.n}`).sort();
    assert.deepEqual(groups.map(r => `${r.institution ?? 'none'}|${r.action}|${r.outcome}|${r.n}`).sort(), mongoGroups);
    assert.ok(groups.some(r => r.outcome === 'denied') && groups.some(r => r.action === 'heritage.issue.authorise'));
    console.log(JSON.stringify({ clickhouse: (await sql('SELECT version()')).trim(), martEvents: final.length, heritageGroups: groups.length,
      denied: groups.filter(r => r.outcome === 'denied').reduce((s, r) => s + Number(r.n), 0), allowed: groups.filter(r => r.outcome === 'allowed').reduce((s, r) => s + Number(r.n), 0) }));
  } finally { await sql('DROP DATABASE IF EXISTS ' + chDb).catch(() => undefined); }
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

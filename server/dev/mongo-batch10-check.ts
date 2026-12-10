// Local MongoDB replica-set validation for pre-GCP batch 10 (M05-02 fund variance notices, M19-02 institutional notices and media files).
// Development only: synthetic data in a throwaway database dropped at the end; SMS only through the local simulator; media in the local private
// S3-compatible store when MYPRAYER_OBJECT_STORE_* is set (dev/local-s3.sh), otherwise the in-process store.
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true' node dev/mongo-batch10-check.ts
// Covers what the in-memory store cannot show: the unique dedupe index under concurrent sweeps (fund and institutional notices once each), consent
// recorded in the booking's transaction, delivery through the simulator with retries, two racing media uploads (one wins, the loser's object is
// deleted), private storage (anonymous read refused), retention erasure, isolation and the evidence chain.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { AccessError } from '../src/access.ts';
import { verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { mongoFunds } from '../src/funds-mongo.ts';
import type { FundAlert } from '../src/funds-store.ts';
import { addDays } from '../src/hospitality-core.ts';
import { hospitalityCollections, mongoHospitality, mongoWorkforce } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { capabilities } from '../src/institutional-policy.ts';
import { memoryObjectStore, s3ConfigFromEnv, s3ObjectStore } from '../src/object-store.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import { localSmsProvider } from '../src/sanitation-simulators.ts';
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
const dbName = 'myprayer_batch10_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));
const s3Config = s3ConfigFromEnv(process.env, true);
const objects = s3Config ? s3ObjectStore(s3Config) : memoryObjectStore();
if (s3Config) await (objects as ReturnType<typeof s3ObjectStore>).ensureBucket();

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const staff = (id: string, role: string, place: typeof temples[number]) => ({ personId: id, assignment: assignmentFor(role, place) });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  officerA: staff('syn-officer', 'executive-officer', A), approverA: staff('syn-administrator', 'appointed-administrator', A), acctA: staff('syn-accountant', 'accountant', A),
  financeA: staff('syn-finance', 'finance-approver', A), supervisorA: staff('syn-supervisor', 'module-supervisor', A),
  officerB: staff('syn-officer-b', 'executive-officer', B), financeB: staff('syn-finance-b', 'finance-approver', B),
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator') }, approver1: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
  minFinance: { personId: 'syn-ministry-finance', assignment: ministry('ministry-finance-reviewer') },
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
const funds = await mongoFunds(db, evidence, clock);
const sms = localSmsProvider(clock);
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, evidenceLog: evidence, workforce: mongoWorkforce(db), ritualDelivery: sms, images: objects, heritageFunds: funds });
const { mantapa, content, institutional, institutionalNotices, institutionalMedia } = services;
const fundNotices = services.fundNotices!;
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const today = istDay(new Date());
const notices = (filter: Record<string, unknown>) => db.collection(hospitalityCollections.ritualNotifications).find(filter).toArray();
for (const t of [A, B]) for (const module of capabilities) {
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module, state: 'active', reason: 'Synthetic module change' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}

await check('fund notices: concurrent sweeps notify each alert change once (unique dedupe index), escalation reaches Ministry finance oversight', async () => {
  const at = new Date().toISOString();
  const alert: FundAlert = { id: randomUUID(), institution: A.institution, jurisdiction: A.jurisdiction, sourceKey: 'remittance:' + randomUUID(), source: { kind: 'remittance_variance', id: randomUUID(), ref: 'DEP-MONGO-1' },
    amountMinor: -1_500_000, level: 'ministry', status: 'open', open: true, raisedAt: at, escalatedAt: at, synthetic: true };
  await funds.transact(async tx => { await tx.insert('alerts', alert); return true; });
  const runs = await Promise.all(Array.from({ length: 5 }, () => fundNotices.sweep()));
  const total = runs.reduce((s, r) => s + r.queued, 0);
  const rows = await notices({ module: 'funds', subjectId: alert.id });
  assert.equal(rows.length, total, 'every insert counted once');
  assert.equal(new Set(rows.map(r => r.dedupeKey)).size, rows.length);
  assert.ok(rows.some(r => r.kind === 'alert_raise' && r.recipient === 'syn-finance'));
  assert.ok(rows.some(r => r.kind === 'alert_escalate' && r.recipient === 'syn-ministry-finance'));
  assert.ok(!rows.some(r => r.recipient === 'syn-finance-b'), 'temple B finance is not told about temple A');
  assert.equal((await fundNotices.sweep()).queued, 0);
  const inbox = await fundNotices.inbox('minFinance');
  assert.ok(inbox.notifications.every(x => x.kind === 'alert_escalate') && inbox.notifications.length >= 1);
  assert.equal((await fundNotices.inbox('financeB')).notifications.length, 0);
});

await check('institutional notices: concurrent sweeps notify once; consent is recorded with the booking; devotee SMS delivered by the simulator with retry', async () => {
  const proposed = (await mantapa.proposeHall('officerA', { requestKey: key('hal'), code: 'HMON', name: 'Synthetic hall', capacity: 200, tariff: 10000 })).hall;
  await Promise.all(Array.from({ length: 4 }, () => institutionalNotices.sweep()));
  const hallRows = await notices({ module: 'institutional', subjectId: proposed.id });
  assert.ok(hallRows.length >= 2 && new Set(hallRows.map(r => r.dedupeKey)).size === hallRows.length);
  assert.ok(hallRows.every(r => r.recipient !== 'syn-officer'));
  const hall = (await mantapa.decideHall('approverA', { hall: proposed.id, decision: 'approve', reason: 'Synthetic approval' })).hall;
  const prg = (await mantapa.book('officerA', { hall: hall.id, requestKey: key('prg'), kind: 'cultural', day: addDays(today, 20), start: '17:00', end: '20:00', title: 'Synthetic concert',
    organiserName: 'Synthetic Organiser', organiserPhone: '9000055555', guests: 100, smsConsent: 'on' })).programme as { id: string };
  const doc = await db.collection(hospitalityCollections.instProgrammes).findOne({ id: prg.id });
  assert.ok(doc?.consentKey, 'consent key stored on the booking');
  assert.equal(await db.collection(hospitalityCollections.noticeConsents).countDocuments({ key: doc!.consentKey }), 1);
  await mantapa.recordPayment('acctA', { programme: prg.id, kind: 'advance', amount: 2500, mode: 'cash' });
  await services.rituals.sweep();   // staff SMS queued above go out first
  sms.script('transient');
  const swept = await Promise.all([institutionalNotices.sweep(), institutionalNotices.sweep()]);
  assert.equal(swept.reduce((s, r) => s + r.devotee, 0), 1);
  await services.rituals.sweep();
  let row = (await notices({ module: 'institutional', subjectId: prg.id, consentKey: doc!.consentKey }))[0];
  assert.equal(row.status, 'pending'); assert.equal(row.lastError, 'sms_provider_unavailable');
  await db.collection(hospitalityCollections.ritualNotifications).updateOne({ id: row.id }, { $set: { nextAttemptAt: new Date(0).toISOString() } });
  await services.rituals.sweep();
  row = (await notices({ id: row.id }))[0];
  assert.equal(row.status, 'sent');
  assert.ok(sms.inspect(A.institution).some(m => m.key === row.id && m.to.startsWith('SIM+000-')));
});

await check('media: two racing uploads to one publication leave one stored file and no orphan; private storage; staff and public reads; retention erasure', async () => {
  const pub = (await content.createPublication('officerA', { requestKey: key('pub'), title: 'Synthetic booklet', kind: 'book', language: 'kn', author: 'Synthetic Author', summary: 'A synthetic booklet for the check' })).publication;
  const file = (seed: string) => Buffer.concat([Buffer.from('%PDF-1.7\n% ' + seed + '\n'), Buffer.alloc(3000, 0x20), Buffer.from('\n%%EOF\n')]);
  const q = (k: string) => new URLSearchParams({ publication: pub.id, requestKey: k, name: 'booklet.pdf' });
  const raced = await Promise.allSettled([institutionalMedia.upload('officerA', q(key('med')), 'application/pdf', file('one')), institutionalMedia.upload('officerA', q(key('med')), 'application/pdf', file('two'))]);
  const won = raced.filter(r => r.status === 'fulfilled');
  assert.equal(won.length, 1, JSON.stringify(raced.map(r => r.status === 'rejected' ? (r.reason as Error).message : 'ok')));
  const stored = (await db.collection(hospitalityCollections.instPublications).findOne({ id: pub.id }))!.media;
  assert.match(stored.stored.key, /^institutional-media\/v1\/[0-9a-f-]{36}\.bin$/);
  if (s3Config) assert.equal(await (objects as ReturnType<typeof s3ObjectStore>).anonymousStatus(stored.stored.key), 403, 'bucket is private');
  else assert.equal([...(objects as ReturnType<typeof memoryObjectStore>).objects.keys()].filter(k => k.startsWith('institutional-media/')).length, 1, 'the losing upload\'s object was deleted');
  const got = await institutionalMedia.read('supervisorA', pub.id);
  assert.equal(createHash('sha256').update(got.body).digest('hex'), stored.sha256);
  await refused(institutionalMedia.read('officerB', pub.id), 'permission_denied');
  // Public download only through a published card of the cleared publication.
  await content.clearPublication('approverA', { publication: pub.id, decision: 'clear', reason: 'No permission needed: temple authored' }).catch(async () => {
    await content.recordRights('officerA', { publication: pub.id, basis: 'temple-authored', holder: 'Synthetic Temple Trust', evidenceRef: 'SYN-PERM-9', grantedOn: today, expiresOn: addDays(today, 100) });
    await content.clearPublication('approverA', { publication: pub.id, decision: 'clear', reason: 'Permission verified' });
  });
  const texts = { title_kn: 'ಪುಸ್ತಕ', summary_kn: 'ಸಾರ್ವಜನಿಕ ವಿವರಣೆಯ ಸಂಕ್ಷಿಪ್ತ ಪಠ್ಯ', title_en: 'Booklet', summary_en: 'Short public description of the booklet' };
  const card = (await institutional.draftCard('officerA', { requestKey: key('crd'), source: { kind: 'publication', id: pub.id }, ...texts })).card;
  assert.equal(await institutionalMedia.publicRead(card.id), null);
  await institutional.publishCard('approverA', { card: card.id });
  assert.ok(await institutionalMedia.publicRead(card.id));
  // Withdraw and erase (retention set to 0 days through a stored-version-free shortcut: the record's withdrawal time is moved back a year).
  await content.withdrawPublication('officerA', { publication: pub.id, reason: 'Superseded edition' });
  assert.equal(await institutionalMedia.publicRead(card.id), null);
  const p = await db.collection(hospitalityCollections.instPublications).findOne({ id: pub.id });
  const history = p!.history.map((h: { action: string; at: string }) => h.action === 'withdrawn' ? { ...h, at: new Date(Date.now() - 400 * 86_400_000).toISOString() } : h);
  await db.collection(hospitalityCollections.instPublications).updateOne({ id: pub.id }, { $set: { history } });
  assert.equal((await institutionalMedia.sweep()).erased, 1);
  assert.equal(await objects.exists(stored.stored.key), false);
});

await check('evidence chain verifies and holds no devotee numbers or names', async () => {
  const events = await evidence.all();
  assert.equal((await verifyChain(events)).ok, true);
  const text = JSON.stringify(events);
  for (const secret of ['9000055555', 'Synthetic Organiser']) assert.ok(!text.includes(secret), secret);
  assert.ok(events.some(e => e.action === 'funds.notice.queue') && events.some(e => e.action === 'institutional.notice.queue') && events.some(e => e.action === 'institutional.notice.devotee'));
  assert.ok(events.some(e => e.action === 'institutional.publication.media.upload') && events.some(e => e.action === 'institutional.publication.media.erase'));
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

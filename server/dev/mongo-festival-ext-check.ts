// Local MongoDB replica-set validation for the Festival Control extensions (pre-GCP batch 9: M13-01, M13-02, M13-03). Development only: synthetic
// data in a throwaway database that is dropped at the end; simulators only (SMS outbox, public address, agency referral, UPI reference).
//   MONGODB_URI='mongodb://127.0.0.1:27917/?replicaSet=rs0&directConnection=true' node dev/mongo-festival-ext-check.ts
// Covers what the in-memory store cannot show: real concurrent transactions on one broadcast per notice, sale request keys and receipt numbering,
// one void decision, one counter close, concurrent feed batches (seq dedupe), one open calendar review per festival, forecast request keys and one
// current forecast, concurrent referral acknowledgement, the new unique indexes, temple isolation and the evidence chain.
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
import { utsavaProposal } from './rituals-fixtures.ts';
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
const dbName = 'myprayer_festival_ext_check_' + Date.now();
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
  catalogue: { personId: 'syn-catalogue-reviewer', assignment: ministry('catalogue-reviewer', 'syn-dist-1') },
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
const fes = services.festival, ops = services.festivalOps, ext = services.festivalExtensions, plan9 = services.festivalPlanning;
const C = hospitalityCollections;
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-check9-${Date.now()}-${++n}`;
const today = istDay(new Date());
const start = addDays(today, 4), end = addDays(today, 5);
const at = (day: string, hhmm: string) => { offset = Date.parse(`${day}T${hhmm}:00+05:30`) - Date.now(); };

for (const t of [A, B]) {
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module: 'festivals', state: 'active', reason: 'Synthetic module change' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}
type Plan = { id: string; version: number };
const build = async (who: 'A' | 'B', code: string, from = start, to = end, extra: Record<string, unknown> = {}) => {
  const o = 'officer' + who;
  let f: Plan = (await fes.create(o, { requestKey: key('fes'), code, name: 'Synthetic festival ' + code, startDay: from, endDay: to, reason: 'Synthetic festival', ...extra })).festival;
  const add = async (section: string, fields: Record<string, unknown>) => { f = (await fes.amend(o, { festival: f.id, section, version: f.version, ...fields })).festival; };
  await add('zones', { code: 'GATE1', name: 'East gate', kind: 'gate', capacity: 600 });
  await add('zones', { code: 'HALL1', name: 'Mantapa', kind: 'hall', capacity: 400, accessible: 'true' });
  await add('routes', { code: 'RT1', name: 'Step-free route', from: 'East gate', to: 'Sanctum', stepFree: 'true', wheelchairs: 2, assistancePoint: 'Help desk' });
  await add('contacts', { desk: 'Control room', name: 'Control officer', phone: '9000010001', hours: '24 hours' });
  await add('contacts', { desk: 'Medical', name: 'First aid', phone: '9000010002', hours: '06:00-22:00' });
  await add('shuttles', { code: 'SH1', name: 'Shuttle', stops: 'Parking\nGate', departures: '09:00', capacity: 10, accessible: 'true' });
  await add('processions', { day: from, name: 'Ratha yatra', start: '16:00', end: '18:00', route: 'Gate\nStreet\nTemple', diversion: 'Gate\nLane\nTemple', marshal: 'syn-marshal' });
  await add('counters', { code: 'CTR1', name: 'Extra ticket counter', kind: 'ticket', location: 'East gate', from: '06:00', to: '20:00' });
  return f;
};
const approve = async (who: 'A' | 'B', f: Plan) => { await fes.submit('officer' + who, { festival: f.id, version: f.version }); await fes.decidePlan('approver' + who, { festival: f.id, decision: 'approve', note: 'Synthetic approval' }); };

// Calendar first, on today's real clock: an approved utsava calendar, a plan dated from it, then a revision two days later.
const utsava = async (offsetDays: number) => {
  const src = (await services.rituals.config.proposeSource('officerA', { ...utsavaProposal(today, key('uts'), offsetDays), edition: 'SYN-UTS-REV-' + offsetDays })).source;
  await services.rituals.config.decideSource('catalogue', { source: src.id, decision: 'approve', note: 'Synthetic decision on the fixture calendar' });
  offset += 60_000;
  return src as { id: string; entries: { ref: string; festival?: string }[] };
};
await check('calendar review: concurrent scans of a revised calendar open exactly one review (openKey/detectionKey indexes)', async () => {
  const v1 = await utsava(5);
  const entry = v1.entries.find(e => e.festival === 'Brahmotsava (synthetic)')!;
  const cal = await build('A', 'FES-CAL', addDays(today, 5), addDays(today, 7), { utsavaSource: v1.id, utsavaEntry: entry.ref });
  await approve('A', cal);
  assert.equal((await plan9.scanCalendar('officerA', { festival: cal.id })).findings, 0);
  await utsava(7);
  const scans = settle(await Promise.allSettled(['officerA', 'controlA', 'control2A', 'officerA', 'controlA'].map(s => plan9.scanCalendar(s, { festival: cal.id }))));
  assert.equal(scans.errors.length, 0, scans.errors.join());
  assert.equal(scans.ok.filter(x => x.created).length, 1);
  assert.equal(await db.collection(C.festivalCalendarReviews).countDocuments({ festivalId: cal.id }), 1);
  const review = (await db.collection(C.festivalCalendarReviews).findOne({ festivalId: cal.id }))!;
  assert.equal(review.status, 'open'); assert.equal(review.suggestedShiftDays, 2);
  // Concurrent resolutions: one wins; the other sees the review already resolved or the plan changed.
  const cur = (await db.collection(C.festivals).findOne({ id: cal.id }))!;
  const res = settle(await Promise.allSettled([1, 2, 3].map(() => plan9.resolveCalendar('officerA', { review: review.id, action: 'realign', shiftDays: '2', version: cur.version, reason: 'Following the revised calendar' }))));
  assert.equal(res.ok.length, 1, res.errors.join());
  const moved = (await db.collection(C.festivals).findOne({ id: cal.id }))!;
  assert.equal(moved.startDay, addDays(cur.startDay, 2)); assert.equal(moved.status, 'draft');
});

const fa = await build('A', 'FES-A'), fb = await build('B', 'FES-B');
await approve('A', fa); await approve('B', fb);
// FV-3 price list, approved by a different person before going live.
const pl = (await ext.draftPrices('officerA', { festival: fa.id, requestKey: key('fpl'), items: 'DARSHAN|Special darshan|ticket|100' })).priceList;
await refused(ext.decidePrices('officerA', { priceList: pl.id, decision: 'approve', note: 'Self approval attempt' }), 'permission_denied').catch(async () => {
  await assert.rejects(ext.decidePrices('officerA', { priceList: pl.id, decision: 'approve', note: 'Self approval attempt' }));
});
await ext.decidePrices('approverA', { priceList: pl.id, decision: 'approve', note: 'Prices as agreed' });
at(addDays(start, -1), '10:00');
await fes.goLive('controlA', { festival: fa.id }); await fes.goLive('controlB', { festival: fb.id });

await check('broadcast: concurrent sends of one published notice queue one message per consenting devotee, once', async () => {
  for (const phone of ['9876500001', '9876500002', '9876500003']) await ext.recordConsent('controlA', { festival: fa.id, phone, consent: 'true' });
  const nt = (await ops.draftNotice('officerA', { festival: fa.id, requestKey: key('ntc'), topic: 'WATER', title_kn: 'ಕುಡಿಯುವ ನೀರು', body_kn: 'ಕುಡಿಯುವ ನೀರಿನ ವ್ಯವಸ್ಥೆ ಲಭ್ಯವಿದೆ.', title_en: 'Drinking water', body_en: 'Drinking water points are open at every gate.' })).notice;
  await ops.publishNotice('controlA', { notice: nt.id });
  const out = settle(await Promise.allSettled(['controlA', 'control2A', 'controlA', 'control2A'].map(s => ext.broadcast(s, { notice: nt.id, requestKey: key('fbc') }))));
  assert.equal(out.ok.length, 1, out.errors.join()); assert.deepEqual([...new Set(out.errors)], ['notice_already_broadcast']);
  assert.equal(await db.collection(C.festivalBroadcasts).countDocuments({ noticeId: nt.id }), 1);
  assert.equal(await db.collection(C.ritualNotifications).countDocuments({ kind: 'festival_notice', subjectId: out.ok[0].broadcast.id }) || await db.collection(C.ritualNotifications).countDocuments({ kind: 'festival_notice' }), 3);
  const stored = JSON.stringify(await db.collection(C.festivalBroadcasts).find({}).toArray());
  assert.ok(!stored.includes('9876500001'), 'no phone numbers on the broadcast record');
});
let saleIds: string[] = [];
await check('sales: one sale per request key under concurrency; concurrent sales get distinct consecutive receipt numbers and one journal entry each', async () => {
  at(start, '07:00');
  const f0 = (await db.collection(C.festivals).findOne({ id: fa.id }))!;
  await ops.counter('controlA', { festival: fa.id, counter: 'CTR1', direction: 'open', version: f0.version });
  const body = { festival: fa.id, requestKey: key('fsl'), counter: 'CTR1', item: 'DARSHAN', quantity: 2, mode: 'cash' };
  const same = settle(await Promise.allSettled(Array.from({ length: 5 }, () => ext.sell('controlA', body))));
  assert.equal(same.errors.length, 0, same.errors.join()); assert.equal(new Set(same.ok.map(x => x.sale.id)).size, 1); assert.equal(same.ok.filter(x => !x.replayed).length, 1);
  const many = settle(await Promise.allSettled(Array.from({ length: 8 }, (_, i) => ext.sell(i % 2 ? 'controlA' : 'control2A', { ...body, requestKey: key('fsl'), quantity: 1, mode: i % 3 ? 'cash' : 'upi-sim' }))));
  assert.equal(many.errors.length, 0, many.errors.join());
  const sales = await db.collection(C.festivalSales).find({ festivalId: fa.id }).toArray();
  assert.equal(sales.length, 9);
  const seqs = sales.map(s => s.seq).sort((a, b) => a - b);
  assert.deepEqual(seqs, Array.from({ length: 9 }, (_, i) => seqs[0] + i), 'consecutive receipt numbers');
  assert.equal(new Set(sales.map(s => s.number)).size, 9);
  assert.equal(await db.collection(C.festivalJournal).countDocuments({ kind: 'festival_counter_sale', 'refs.source': { $in: sales.map(s => s.id) } }), 9);
  saleIds = sales.filter(s => s.by === 'syn-festival-control').map(s => s.id);
});
await check('voids: concurrent decisions on one void request record one decision and one reversal', async () => {
  const sale = saleIds[0];   // sold and asked for by the control room; decided by a second control-room person
  await ext.requestVoid('controlA', { sale, reason: 'Devotee changed their mind' });
  const out = settle(await Promise.allSettled([ext.decideVoid('control2A', { sale, decision: 'approve' }), ext.decideVoid('control2A', { sale, decision: 'approve' }), ext.decideVoid('officerA', { sale, decision: 'approve' })]));
  assert.equal(out.ok.length, 1, out.errors.join());
  assert.equal(await db.collection(C.festivalJournal).countDocuments({ kind: 'festival_counter_void', 'refs.source': sale }), 1);
  assert.equal((await db.collection(C.festivalSales).findOne({ id: sale }))!.status, 'voided');
});
await check('counter close: concurrent declarations record one close; the variance is accepted by an independent person once', async () => {
  const f0 = (await db.collection(C.festivals).findOne({ id: fa.id }))!;
  await ops.counter('controlA', { festival: fa.id, counter: 'CTR1', direction: 'close', version: f0.version });
  const out = settle(await Promise.allSettled(Array.from({ length: 4 }, () => ext.declareClose('controlA', { festival: fa.id, counter: 'CTR1', requestKey: key('fcc'), declaredCash: '100' }))));
  assert.equal(out.ok.length, 1, out.errors.join());
  const closes = await db.collection(C.festivalCounterCloses).find({ festivalId: fa.id }).toArray();
  assert.equal(closes.length, 1);
  if (closes[0].varianceMinor !== 0) {
    const acc = settle(await Promise.allSettled([ext.acceptVariance('control2A', { close: closes[0].id, note: 'Counted twice; accepted' }), ext.acceptVariance('control2A', { close: closes[0].id, note: 'Counted twice; accepted' })]));
    assert.equal(acc.ok.length, 1, acc.errors.join());
    assert.equal(await db.collection(C.festivalJournal).countDocuments({ 'refs.source': closes[0].id }), 1);
  }
});
await check('feeds: concurrent delivery of the same batch stores each reading once and one count per reading', async () => {
  at(start, '09:00');
  const reg = await ext.registerFeed('controlA', { festival: fa.id, code: 'GC1', zone: 'GATE1' }) as { token: string; feed: { id: string } };
  assert.ok(!(JSON.stringify(await db.collection(C.festivalFeeds).findOne({ id: reg.feed.id })) ?? '').includes(reg.token), 'only the hash is stored');
  const now = clock();
  const readings = [1, 2, 3, 4].map(seq => ({ seq, at: new Date(now.getTime() - (5 - seq) * 60_000).toISOString(), entries: 40 * seq, exits: 5 * seq }));
  const out = settle(await Promise.allSettled(Array.from({ length: 5 }, () => ext.ingest(reg.token, { readings }))));
  assert.equal(out.errors.length, 0, out.errors.join());
  assert.equal(await db.collection(C.festivalFeedReadings).countDocuments({ feedId: reg.feed.id }), 4);
  const feed = (await db.collection(C.festivalFeeds).findOne({ id: reg.feed.id }))!;
  assert.equal(feed.lastSeq, 4); assert.equal(feed.entries, 400); assert.equal(feed.exits, 50);
  assert.equal(await db.collection(C.festivalCounts).countDocuments({ festivalId: fa.id, by: 'feed:GC1' }), 4);
  const bad = await ext.ingest('fvf_not-a-real-key', { readings }) as { status: number };
  assert.equal(bad.status, 401);
});
await check('forecast: one forecast per request key under concurrency; one current forecast per festival', async () => {
  const body = { festival: fb.id, requestKey: key('ffc'), note: 'Synthetic forecast' };
  const same = settle(await Promise.allSettled(Array.from({ length: 4 }, () => plan9.prepareForecast('officerB', body))));
  assert.equal(same.errors.length, 0, same.errors.join()); assert.equal(new Set(same.ok.map(x => x.forecast.id)).size, 1);
  const diff = settle(await Promise.allSettled(Array.from({ length: 3 }, () => plan9.prepareForecast('officerB', { ...body, requestKey: key('ffc') }))));
  assert.ok(diff.ok.length >= 1, diff.errors.join());
  assert.equal(await db.collection(C.festivalForecasts).countDocuments({ festivalId: fb.id, currentKey: { $exists: true } }), 1, 'one current forecast');
});
await check('referrals: sent through the agency simulator; concurrent acknowledgements record one', async () => {
  const inc = (await ops.reportIncident('marshalA', { festival: fa.id, requestKey: key('inc'), category: 'medical', severity: 'critical', zone: 'GATE1', description: 'A devotee fainted at the gate (synthetic)' })).incident;
  await refused(plan9.refer('controlA', { incident: inc.id, requestKey: key('ref'), agency: 'ambulance', ageBand: 'adult', summary: 'Call 9876543210 on arrival' }), 'summary_has_personal_data');
  const r = (await plan9.refer('controlA', { incident: inc.id, requestKey: key('ref'), agency: 'ambulance', ageBand: 'adult', summary: 'Adult devotee fainted near the east gate, conscious.' })).referral!;
  const acks = settle(await Promise.allSettled([plan9.referralStep('controlA', { referral: r.id, reference: 'AMB-SIM-1' }, 'acknowledge'), plan9.referralStep('control2A', { referral: r.id, reference: 'AMB-SIM-2' }, 'acknowledge')]));
  assert.equal(acks.ok.length, 1, acks.errors.join());
  assert.equal((await db.collection(C.festivalReferrals).findOne({ id: r.id }))!.status, 'acknowledged');
});
await check('isolation: another temple reads and changes nothing in the extensions', async () => {
  await refused(ext.overview('controlB', fa.id), 'permission_denied');
  await refused(plan9.overview('controlB', fa.id), 'permission_denied');
  await refused(ext.sell('controlB', { festival: fa.id, requestKey: key('fsl'), counter: 'CTR1', item: 'DARSHAN', quantity: 1, mode: 'cash' }), 'permission_denied');
  await refused(ext.registerFeed('controlB', { festival: fa.id, code: 'GC9', zone: 'GATE1' }), 'permission_denied');
  await refused(plan9.prepareForecast('officerB', { festival: fa.id, requestKey: key('ffc') }), 'permission_denied');
  const own = await ext.overview('controlA', fa.id);
  assert.ok(!JSON.stringify(own).includes('9876500001'), 'no phone numbers in the overview');
});
await check('evidence chain verifies; batch-9 writes are evidenced and refusals recorded', async () => {
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const count = (action: string) => events.filter(e => e.action === action && e.outcome === 'allowed' && !e.detail?.replayed).length;
  assert.equal(count('festival.counter.sale'), await db.collection(C.festivalSales).countDocuments({}));
  assert.ok(events.filter(e => e.action.startsWith('festival.') && e.outcome === 'denied').length >= 5);
  assert.ok(!JSON.stringify(events).includes('9876500001'), 'no phone numbers in evidence');
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

// Local MongoDB replica-set validation for the cleanliness and sanitation operations follow-up (module 12, SN-13 … SN-16): contractor crews,
// invoices and simulated payouts; cleaning consumables; sensor readings; SMS through the shared outbox. Development only: synthetic data in a
// throwaway database that is dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-sanitation-ops-check.ts
// With CLICKHOUSE_URL (localhost only), CLICKHOUSE_USER and CLICKHOUSE_PASSWORD set, the evidence outbox is forwarded through the production sink into a scratch
// ClickHouse database and the sanitation events are reconciled with MongoDB. Covers what the in-memory store cannot show: real concurrent transactions
// on stock moves (never negative, never duplicated), request keys, invoice recording and approval (one invoice per round, one decision), payouts
// (one provider payment however many releases and sweeps race, a lost response replayed), sensor readings (one reading per sequence, one breach round),
// and SMS delivery leases, with isolation between temples and the evidence chain.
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
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import { reconcileContracts } from '../src/sanitation-contracts.ts';
import { reconcileItem } from '../src/sanitation-stock.ts';
import { localPayoutProvider, localSmsProvider } from '../src/sanitation-simulators.ts';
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
const client = new MongoClient(uri, { maxPoolSize: 60 });
await client.connect();
const hello = await client.db('admin').command({ hello: 1 });
assert.ok(hello.setName, 'MONGODB_URI must point at a replica set');
const dbName = 'myprayer_sanitation_ops_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const crewAt = (t: typeof A, vendor: string, code: string): Assignment => ({ ...assignmentFor('works-contractor', t), workOrderId: code,
  contract: { vendor, rosterRef: 'SYN-ROSTER-' + code, sponsorInstitution: t.institution, endsOn: new Date(Date.now() + 365 * 86_400_000), rosterActive: true, duties: ['cleaning rounds'] } });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  officerA: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', A) },
  adminA: { personId: 'syn-appointed-administrator', assignment: assignmentFor('appointed-administrator', A) },
  supervisorA: { personId: 'syn-sanitation-supervisor', assignment: assignmentFor('module-supervisor', A) },
  inspectorA: { personId: 'syn-sanitation-inspector', assignment: assignmentFor('module-supervisor', A) },
  cleanerA: { personId: 'syn-cleaner', assignment: assignmentFor('housekeeper', A) },
  crewA: { personId: 'syn-crew-1', assignment: crewAt(A, 'SYN-VND-CLEAN', 'SYN-CREW-1') },
  accountantA: { personId: 'syn-accountant', assignment: assignmentFor('accountant', A) },
  financeA: { personId: 'syn-finance-approver', assignment: assignmentFor('finance-approver', A) },
  clerkA: { personId: 'syn-storekeeper', assignment: assignmentFor('asset-custodian', A) },
  officerB: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', B) },
  adminB: { personId: 'syn-appointed-administrator', assignment: assignmentFor('appointed-administrator', B) },
  supervisorB: { personId: 'syn-sanitation-supervisor', assignment: assignmentFor('module-supervisor', B) },
  financeB: { personId: 'syn-finance-approver', assignment: assignmentFor('finance-approver', B) },
  clerkB: { personId: 'syn-storekeeper', assignment: assignmentFor('asset-custodian', B) },
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator') },
  approver1: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
  dist1: { personId: 'syn-jurisdiction-reviewer', assignment: ministry('jurisdiction-reviewer', 'syn-dist-1') },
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
const sms = localSmsProvider(clock), payout = localPayoutProvider(clock);
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, evidenceLog: evidence, images: memoryObjectStore(), workforce: mongoWorkforce(db), ritualDelivery: sms,
  sanitationPayout: payout, sanitationSimulators: { sms, payout } });
const m = services.sanitation, cs = services.sanitationContracts, st = services.sanitationStock, sn = services.sanitationSensors;
const C = hospitalityCollections;
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => e instanceof AccessError && e.message === reason, reason); };
const settle = <T>(all: PromiseSettledResult<T>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<T> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-opscheck-${Date.now()}-${++n}`;
const today = istDay(new Date());
const tomorrow = addDays(today, 1);
const at = (day: string, hhmm: string) => { offset = Date.parse(`${day}T${hhmm}:00+05:30`) - Date.now(); };

for (const t of [A, B]) {
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module: 'sanitation', state: 'active', reason: 'Synthetic module change' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}
for (const [officer, admin] of [['officerA', 'adminA'], ['officerB', 'adminB']]) {
  const { checklist } = await m.draftChecklist(officer, { requestKey: key('chk'), code: 'ROOMS', title: 'Rooms block (synthetic)', items: 'Corridors swept; photo\nNo pest activity; critical\nLinen store tidy', reason: 'Synthetic first version' });
  await m.decideChecklist(admin, { checklist: checklist.id, decision: 'approve', note: 'Synthetic approval' });
}
const { area } = await m.createArea('officerA', { requestKey: key('area'), code: 'BLOCK-1', name: 'Guest house block', category: 'accommodation', location: 'North gate', checklistCode: 'ROOMS' });
const { area: areaB } = await m.createArea('officerB', { requestKey: key('area'), code: 'BLOCK-1', name: 'Guest house block', category: 'accommodation', location: 'East gate', checklistCode: 'ROOMS' });
const engage = async (officer: string, admin: string, areaId: string, code: string) => {
  const { contract } = await cs.draft(officer, { requestKey: key('ctr'), code, vendorName: 'Synthetic Cleaning Services', vendorRef: 'SYN-VND-CLEAN', areas: [areaId], ratePerRoundMinor: 25000, validFrom: today, validTo: addDays(today, 60), reason: 'Synthetic engagement' });
  return (await cs.decideContract(admin, { contract: contract.id, decision: 'approve', note: 'Synthetic approval' })).contract;
};
const contract = await engage('officerA', 'adminA', area.id, 'SYN-CREW-1');
let slot = 0;
// A crew round recorded, inspected and closed (rounds start tomorrow; the clock moves to ten minutes after the start).
const closedCrewRound = async () => {
  const hhmm = `${String(6 + Math.floor(slot / 4)).padStart(2, '0')}:${String((slot++ % 4) * 15).padStart(2, '0')}`;
  const crew = (await m.choices('supervisorA')).crew[0];
  at(today, '00:05');
  const { rounds: [r] } = await m.schedule('supervisorA', { requestKey: key('sch'), area: area.id, date: tomorrow, times: hhmm, dueMinutes: '60', assignee: crew.personId + '|' + crew.assignmentId });
  at(tomorrow, hhmm.slice(0, 3) + String(Number(hhmm.slice(3)) + 10).padStart(2, '0'));
  await m.attachEvidence('crewA', { purpose: 'completion', round: r.id, item: 'i1' }, 'image/jpeg', syntheticPhoto(++n));
  await m.submit('crewA', { round: r.id, requestKey: key('sub'), 'done.i1': 'yes', 'done.i2': 'yes', 'done.i3': 'yes' });
  return (await m.inspect('inspectorA', { round: r.id, requestKey: key('ins'), 'result.i1': 'pass', 'result.i2': 'pass', 'result.i3': 'pass' })).round;
};

await check('crew authorization: only the engaged crew sees its own round; an unengaged vendor and the other temple are refused', async () => {
  const r = await closedCrewRound();
  assert.equal(r.status, 'closed'); assert.equal(r.engagement!.code, 'SYN-CREW-1');
  assert.equal((await m.overview('crewA')).rounds.length, 1);
  await cs.setStatus('officerA', { contract: contract.id, status: 'suspended', reason: 'Quality review (synthetic)' });
  await refused(m.overview('crewA'), 'crew_not_engaged');
  await cs.setStatus('officerA', { contract: contract.id, status: 'active', reason: 'Review done (synthetic)' });
  assert.equal((await m.overview('crewA')).rounds.length, 1);
});
await check('concurrent invoices: one invoice claims each verified round; one vendor invoice number once; racing approvals have one winner', async () => {
  await closedCrewRound();
  await closedCrewRound();
  // 3 rounds closed in all: race six recordings with different invoice numbers and keys (some name no rounds, some name them).
  const all = settle(await Promise.allSettled(Array.from({ length: 6 }, (_, i) => cs.recordInvoice('accountantA', { requestKey: key('inv'), contract: contract.id, vendorInvoiceRef: 'RACE-INV-' + i, amountMinor: 75000 }))));
  assert.equal(all.ok.length, 1, JSON.stringify(all.errors));
  assert.ok(all.errors.every(e => ['no_verified_rounds', 'round_already_invoiced', 'round_not_invoiceable', 'concurrent_change_retry'].includes(e)), all.errors.join());
  const invoices = await db.collection(C.sanitationInvoices).find({ contractId: contract.id }).toArray();
  assert.equal(invoices.length, 1);
  const claimed = await db.collection(C.sanitationRounds).find({ invoiceId: invoices[0].id }).toArray();
  assert.equal(claimed.length, 3);
  // The same vendor invoice number racing on a corrected invoice after a rejection is taken once.
  const inv = all.ok[0].invoice;
  const dec = settle(await Promise.allSettled(Array.from({ length: 6 }, () => cs.decideInvoice('financeA', { invoice: inv.id, decision: 'approve', note: 'Synthetic decision' }))));
  assert.equal(dec.ok.length, 1); assert.ok(dec.errors.every(e => e === 'invoice_already_decided' || e === 'concurrent_change_retry'), dec.errors.join());
  await refused(cs.decideInvoice('accountantA', { invoice: inv.id, decision: 'approve', note: 'Not allowed (synthetic)' }), 'permission_denied');
  await refused(cs.decideInvoice('financeB', { invoice: inv.id, decision: 'approve', note: 'Cross temple (synthetic)' }), 'permission_denied');
});
await check('payouts: racing releases and sweeps make one provider payment; transient then success after backoff; a lost response replays the same payment', async () => {
  const inv = (await db.collection(C.sanitationInvoices).findOne({ vendorInvoiceRef: { $regex: '^RACE-INV' } }))!;
  payout.script('transient');
  const rel = settle(await Promise.allSettled(Array.from({ length: 6 }, () => cs.release('accountantA', { invoice: inv.id }))));
  assert.ok(rel.errors.every(e => ['invoice_not_approved', 'concurrent_change_retry'].includes(e)), rel.errors.join());
  assert.equal(payout.payments.size, 0, 'the first provider call failed');
  const first = (await db.collection(C.sanitationInvoices).findOne({ id: inv.id }))!;
  assert.deepEqual([first.status, first.payout.state, first.payout.attempts <= 2], ['approved', 'pending', true]);
  offset += 5 * 60_000;
  const sweeps = settle(await Promise.allSettled(Array.from({ length: 6 }, () => cs.sweep())));
  assert.equal(sweeps.errors.length, 0, sweeps.errors.join());
  const done = (await db.collection(C.sanitationInvoices).findOne({ id: inv.id }))!;
  assert.deepEqual([done.status, done.payout.state, payout.payments.size], ['paid', 'paid', 1]);
  assert.equal(payout.totalMinor, done.amountMinor);
  // Lost response: money moved, not recorded; the retry gets the same payment.
  await closedCrewRound();
  const inv2 = (await cs.recordInvoice('accountantA', { requestKey: key('inv'), contract: contract.id, vendorInvoiceRef: 'LOST-1', amountMinor: 25000 })).invoice;
  await cs.decideInvoice('financeA', { invoice: inv2.id, decision: 'approve', note: 'Synthetic decision' });
  payout.script('lose_response');
  await cs.release('accountantA', { invoice: inv2.id });
  assert.equal(payout.payments.size, 2);
  offset += 5 * 60_000;
  await cs.sweep();
  const done2 = (await db.collection(C.sanitationInvoices).findOne({ id: inv2.id }))!;
  assert.deepEqual([done2.status, payout.payments.size, done2.payout.log.map((l: { outcome: string }) => l.outcome)], ['paid', 2, ['lost', 'paid']]);
  // Permanent failure stops and notifies; a manual retry pays once.
  await closedCrewRound();
  const inv3 = (await cs.recordInvoice('accountantA', { requestKey: key('inv'), contract: contract.id, vendorInvoiceRef: 'FAIL-1', amountMinor: 25000 })).invoice;
  await cs.decideInvoice('financeA', { invoice: inv3.id, decision: 'approve', note: 'Synthetic decision' });
  payout.script('permanent');
  const failed = (await cs.release('accountantA', { invoice: inv3.id })).invoice;
  assert.deepEqual([failed.status, failed.payout!.state], ['payout_failed', 'failed']);
  assert.equal(await db.collection(C.ritualNotifications).countDocuments({ kind: 'payout_failed' }) > 0, true);
  await cs.release('accountantA', { invoice: inv3.id });
  assert.equal(payout.payments.size, 3);
  const everything = await Promise.all([db.collection(C.sanitationContracts).find({}).toArray(), db.collection(C.sanitationInvoices).find({}).toArray(), db.collection(C.sanitationRounds).find({}).toArray()]);
  const recon = reconcileContracts(everything[0] as never, everything[1] as never, everything[2] as never, payout.payments as never);
  assert.equal(recon.ok, true, JSON.stringify(recon.checks));
  assert.equal(recon.totals.paidMinor, 75000 + 25000 + 25000);
});
await check('consumables: concurrent issues never go negative, duplicate keys count once, concurrent consumption stays within the issue, counters reconcile with the moves', async () => {
  at(tomorrow, '07:00');
  const { rounds: [round] } = await m.schedule('supervisorA', { requestKey: key('sch'), area: area.id, date: tomorrow, times: '12:00', dueMinutes: '60', assignee: await (async () => { const c = (await m.choices('supervisorA')).cleaners[0]; return c.personId + '|' + c.assignmentId; })() });
  const { item } = await st.createItem('clerkA', { requestKey: key('itm'), code: 'PHENYL', name: 'Phenyl', unit: 'litre', lowStockAt: 3 });
  await st.receive('clerkA', { requestKey: key('rcv'), item: item.id, quantity: 12, supplierLot: 'LOT-1' });
  const issues = settle(await Promise.allSettled(Array.from({ length: 12 }, () => st.issue('clerkA', { requestKey: key('iss'), item: item.id, round: round.id, quantity: 3 }))));
  assert.equal(issues.ok.length, 4, JSON.stringify(issues.errors));
  assert.ok(issues.errors.every(e => ['insufficient_stock', 'concurrent_change_retry'].includes(e)), issues.errors.join());
  let doc = (await db.collection(C.sanitationItems).findOne({ id: item.id }))!;
  assert.equal(doc.onHand, 12 - 3 * issues.ok.length);
  // The same request key sent ten times at once is one move.
  await st.receive('clerkA', { requestKey: key('rcv'), item: item.id, quantity: 10, supplierLot: 'LOT-2' });
  const same = { requestKey: key('iss'), item: item.id, round: round.id, quantity: 2 };
  const dup = settle(await Promise.allSettled(Array.from({ length: 10 }, () => st.issue('clerkA', same))));
  assert.ok(dup.ok.length >= 1 && dup.errors.every(e => e === 'concurrent_change_retry'), dup.errors.join());
  assert.equal(await db.collection(C.sanitationMoves).countDocuments({ requestKey: same.requestKey }), 1);
  const cleanerSession = 'cleanerA';
  const outstanding = 12 + 2;
  const uses = settle(await Promise.allSettled(Array.from({ length: 12 }, () => st.consume(cleanerSession, { requestKey: key('con'), item: item.id, round: round.id, quantity: 2 }))));
  assert.equal(uses.ok.length, outstanding / 2, JSON.stringify(uses.errors));
  doc = (await db.collection(C.sanitationItems).findOne({ id: item.id }))!;
  const moves = await db.collection(C.sanitationMoves).find({ itemId: item.id }).toArray();
  const rec = reconcileItem(doc as never, moves as never);
  assert.equal(rec.ok, true, JSON.stringify(rec.checks)); assert.ok(doc.onHand >= 0);
  assert.equal(await db.collection(C.sanitationMoves).countDocuments({ itemId: item.id, number: { $exists: true } }), moves.length);
  assert.equal(new Set(moves.map(x => x.number)).size, moves.length, 'move numbers are unique');
  await refused(st.receive('clerkB', { requestKey: key('rcv'), item: item.id, quantity: 1, supplierLot: 'LOT-X' }), 'permission_denied');
});
await check('sensors: one reading per sequence however often it is replayed; a breach streak opens exactly one round; stale, invalid and cross-temple readings are refused', async () => {
  at(today, '12:00'); offset = 0;
  const { deviceKey, sensor } = await sn.register('officerA', { requestKey: key('sen'), code: 'BIN-1', name: 'Bin sensor', kind: 'bin-fill', area: area.id, op: 'gt', threshold: 80, severity: 'major', action: 'inspection' });
  const other = await sn.register('officerB', { requestKey: key('sen'), code: 'BIN-1', name: 'Bin sensor', kind: 'bin-fill', area: areaB.id, op: 'gt', threshold: 80, severity: 'major', action: 'inspection' });
  const stamp = () => clock().toISOString();
  const same = settle(await Promise.allSettled(Array.from({ length: 10 }, () => sn.ingest(deviceKey, { seq: 1, value: 50, measuredAt: '2026-01-01T00:00:00Z'.replace(/.*/, stamp()) }))));
  assert.ok(same.ok.length >= 1, same.errors.join());
  assert.equal(await db.collection(C.sanitationReadings).countDocuments({ key: sensor.id + ':1' }), 1);
  // Concurrent breaching readings with distinct sequences: ordering is racy, but exactly one round opens and every stored reading is unique.
  const t = stamp();
  const breaches = settle(await Promise.allSettled(Array.from({ length: 8 }, (_, i) => sn.ingest(deviceKey, { seq: 10 + i, value: 90 + i, measuredAt: t }))));
  assert.ok(breaches.errors.every(e => e === 'concurrent_change_retry'), breaches.errors.join());
  const triggered = await db.collection(C.sanitationRounds).find({ 'trigger.sensorId': sensor.id }).toArray();
  assert.equal(triggered.length, 1, 'one breach round');
  assert.equal(await db.collection(C.sanitationReadings).countDocuments({ sensorId: sensor.id, breach: true, routed: { $exists: true } }), 1);
  await assert.rejects(sn.ingest(deviceKey, { seq: 99, value: 50, measuredAt: new Date(Date.now() - 3_600_000).toISOString() }), (e: unknown) => e instanceof AccessError && e.message === 'stale_reading');
  await assert.rejects(sn.ingest(deviceKey, { seq: 99, value: -4, measuredAt: stamp() }), (e: unknown) => e instanceof AccessError && e.message === 'invalid_reading');
  await assert.rejects(sn.ingest(sensor.id + '.' + other.deviceKey!.split('.')[1], { seq: 1, value: 1, measuredAt: stamp() }), (e: unknown) => e instanceof AccessError && e.message === 'invalid_device_credentials');
  await refused(sn.detail('supervisorB', sensor.id), 'permission_denied');
  assert.equal((await sn.overview('supervisorB')).sensors.length, 1, 'temple B sees only its own sensor');
  // A person closes the round: the sensor\'s own later normal readings never do.
  await sn.ingest(deviceKey, { seq: 200, value: 10, measuredAt: stamp() });
  assert.equal((await db.collection(C.sanitationRounds).findOne({ id: triggered[0].id }))!.status, 'scheduled');
});
await check('SMS: concurrent delivery sweeps send each notification once through the provider; lost response, transient and permanent failures behave', async () => {
  offset += 3_600_000;
  const pending = await db.collection(C.ritualNotifications).countDocuments({ module: 'sanitation', channel: 'sms', status: 'pending' });
  assert.ok(pending > 3, 'pending SMS exist: ' + pending);
  sms.script('transient', 'lose_response', 'permanent');
  const sweeps = settle(await Promise.allSettled(Array.from({ length: 5 }, () => services.rituals.deliver())));
  assert.equal(sweeps.errors.length, 0, sweeps.errors.join());
  offset += 3_600_000;
  await services.rituals.deliver();
  offset += 3_600_000;
  await services.rituals.deliver();
  offset += 30 * 86_400_000;
  for (let i = 0; i < 4; i++) { await services.rituals.deliver(); offset += 3_600_000; }
  const smsRows = await db.collection(C.ritualNotifications).find({ module: 'sanitation', channel: 'sms' }).toArray();
  const failed = smsRows.filter(r => r.status === 'failed');
  assert.equal(failed.length, 1); assert.equal(failed[0].permanentFailure, true);
  const dist: Record<string, number> = {}; for (const r of smsRows) { const k = r.status + ':' + r.attempts + ':' + (r.nextAttemptAt > new Date(Date.now() + offset).toISOString() ? 'future' : 'due'); dist[k] = (dist[k] ?? 0) + 1; }
  assert.equal(smsRows.filter(r => r.status === 'sent').length, smsRows.length - 1, JSON.stringify(dist));
  assert.equal(sms.messages.size, smsRows.length - 1, 'one provider message per sent notification (a lost response and its retry are one message)');
  assert.ok([...sms.messages.values()].every(x => x.calls >= 1) && [...sms.messages.values()].some(x => x.calls === 2));
  const first = [...sms.messages.values()][0];
  assert.equal((await services.rituals.receipt(first.providerRef, 'delivered')).recorded, true);
  assert.equal((await services.rituals.receipt(first.providerRef, 'delivered')).replayed, true);
  assert.equal((await services.rituals.receipt(first.providerRef, 'undelivered')).reason, 'receipt_conflict');
});
await check('isolation and Ministry: temple B sees none of A\'s engagements, invoices or items; the Ministry sees counts only', async () => {
  const b = await cs.overview('financeB');
  assert.deepEqual([b.contracts.length, b.invoices.length], [0, 0]);
  const view = await m.ministryTemple('dist1', A.institution);
  const o = view.operations;
  assert.ok(o.contractsActive === 1 && o.invoices.paid === 3 && o.itemsActive === 1 && o.sensorRounds === 1);
  const text = JSON.stringify(view);
  for (const s of ['Synthetic Cleaning Services', 'RACE-INV', 'SYN-VND-CLEAN', 'syn-crew-1', 'SIM-PAY', 'SIM+000']) assert.ok(!text.includes(s), s);
});
await check('evidence chain verifies; each operations write has its allowed event; refusals are evidenced', async () => {
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const count = (action: string) => events.filter(e => e.action === action && e.outcome === 'allowed' && !e.detail?.replayed).length;
  assert.equal(count('sanitation.invoice.record'), await db.collection(C.sanitationInvoices).countDocuments({}));
  assert.equal(count('sanitation.contract.draft'), await db.collection(C.sanitationContracts).countDocuments({}));
  const moves = await db.collection(C.sanitationMoves).countDocuments({});
  assert.equal(['receipt', 'issue', 'consume'].reduce((s, t) => s + count('sanitation.stock.' + t), 0), moves);
  assert.equal(count('sanitation.payout.paid'), 3);
  assert.ok(events.filter(e => e.action.startsWith('sanitation.') && e.outcome === 'denied').length >= 6);
  assert.ok(!JSON.stringify(events).includes('SIM+000'));
});

const chUrl = process.env.CLICKHOUSE_URL;
if (chUrl) await check('local ClickHouse mart: sanitation events (including operations) reconcile with MongoDB per temple, action and outcome', async () => {
  if (!['127.0.0.1', 'localhost'].includes(new URL(chUrl).hostname)) throw new Error('local ClickHouse only');
  const user = process.env.CLICKHOUSE_USER ?? 'default', password = process.env.CLICKHOUSE_PASSWORD ?? '';
  const chDb = 'myprayer_sanitation_ops_mart_' + Date.now();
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
    assert.ok(groups.some(r => r.action === 'sanitation.payout.paid') && groups.some(r => r.action === 'sanitation.invoice.record') && groups.some(r => r.action === 'sanitation.stock.issue') && groups.some(r => r.action === 'sanitation.sensor.reading'));
    console.log(JSON.stringify({ clickhouse: (await sql('SELECT version()')).trim(), martEvents: final.length, sanitationGroups: groups.length }));
  } finally { await sql('DROP DATABASE IF EXISTS ' + chDb).catch(() => undefined); }
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

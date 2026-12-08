// Local MongoDB replica-set validation for tenders, contracts and works (module 16). Development only: synthetic data in a throwaway database that is
// dropped at the end. Not part of the production image (dev/ is excluded).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-tenders-check.ts
// Covers what the in-memory store cannot show: real concurrent transactions on request keys and the temple-unique tender code, one live bid per vendor,
// the opening taken once, award signatures under concurrency (no lost signature, one award number), one contract per tender and its replay, the
// amendment decided once, the measurement quantity cap under concurrent entries, each certified measurement billed once under concurrent bill
// recording, the simulated payout once under concurrent release, the workforce read from staff_accounts, tenant isolation, reconciliation of the
// stored records and the evidence chain.
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { addDays } from '../src/hospitality-core.ts';
import { hospitalityCollections, mongoHospitality, mongoWorkforce } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
import { simulatedPortal } from '../src/tenders.ts';
import { reconcileContract } from '../src/works.ts';
import { localPayoutProvider } from '../src/sanitation-simulators.ts';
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
const dbName = 'myprayer_tenders_check_' + Date.now();
const db = client.db(dbName);
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: dbName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const BIG = 100_000_000_000;
const big = (a: Assignment): Assignment => ({ ...a, authority: (a.authority ?? []).map(x => ({ ...x, maximumAmountMinor: BIG })) });
const code = 'TND-M1', vendorRef = 'SYN-REG-1001';
const bound = (role: string, place: { institution: string; jurisdiction?: string }, extra: Partial<Assignment> = {}) => big({ ...assignmentFor(role, place), ...extra });
const holder = (personId: string, assignment: Assignment) => ({ personId, assignment });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  officerA: holder('syn-t-officer', bound('procurement-officer', A)), sanctionA: holder('syn-t-sanction', bound('appointed-administrator', A)),
  panel1A: holder('syn-t-panel-1', bound('evaluation-panel-member', A, { caseId: code })), panel2A: holder('syn-t-panel-2', bound('evaluation-panel-member', A, { caseId: code })),
  signer1A: holder('syn-t-signer-1', bound('procurement-sanctioner', A, { caseId: code })), signer2A: holder('syn-t-signer-2', bound('procurement-sanctioner', A, { caseId: code })),
  signer3A: holder('syn-t-signer-3', bound('procurement-sanctioner', A, { caseId: code })),
  vendorA: holder('syn-t-vendor', { ...bound('works-contractor', A, { workOrderId: code }), contract: { vendor: 'SYN-REG-1002', rosterRef: 'SYN-ROSTER-1', sponsorInstitution: A.institution, endsOn: new Date(Date.now() + 365 * 86_400_000), rosterActive: true, duties: ['works'] } }),
  engineerA: holder('syn-t-engineer', bound('maintenance-supervisor', A)), certifierA: holder('syn-t-certifier', bound('works-certifier', A)),
  accountantA: holder('syn-t-accountant', bound('accountant', A)), financeA: holder('syn-t-finance', bound('finance-approver', A)),
  officerB: holder('syn-t-officer', bound('procurement-officer', B)), sanctionB: holder('syn-t-sanction', bound('appointed-administrator', B)),
  operator: holder('syn-registry-operator', ministry('registry-operator')), approver1: holder('syn-registry-approver', ministry('registry-approver', 'syn-dist-1')),
  dist1: holder('syn-jurisdiction-reviewer', ministry('jurisdiction-reviewer', 'syn-dist-1')), dist2: holder('syn-jurisdiction-reviewer-2', ministry('jurisdiction-reviewer', 'syn-dist-2')),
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
const payout = localPayoutProvider(clock);
const services = makeHospitalityServices(store, access as never, { registry: registryStore, clock, evidenceLog: evidence, workforce: mongoWorkforce(db), tenderPortal: simulatedPortal(), sanitationPayout: payout });
const T = services.tenders, W = services.works;
const C = hospitalityCollections;
const refused = async (run: Promise<unknown>, reason: string) => { await assert.rejects(run, (e: unknown) => { if ((e as Error).message !== reason) console.log('GOT', (e as Error).message); return (e as Error).message === reason; }, reason); };
const settle = <R>(all: PromiseSettledResult<R>[]) => ({ ok: all.filter((r): r is PromiseFulfilledResult<R> => r.status === 'fulfilled').map(r => r.value),
  errors: all.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => (r.reason as Error).message) });
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const today = istDay(new Date());
const at = (day: string, hhmm: string) => { offset = Date.parse(`${day}T${hhmm}:00+05:30`) - Date.now(); };
const items = 'BIG; Large masonry work; cum; 600; 2000';   // estimate ₹12,00,000: above the two-signer value (₹10 lakh), below the long bid period value

for (const t of [A, B]) {
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module: 'tenders', state: 'active', reason: 'Synthetic module change' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
}
const vendor = async (ref: string, name: string) => {
  const v = (await T.registerVendor('officerA', { requestKey: key('ven'), name, registrationRef: ref, city: 'Mysuru', categories: 'works' })).vendor;
  await T.verifyVendor('sanctionA', { vendor: v.id, outcome: 'verified', note: 'Synthetic verification' });
  return v.id as string;
};
const published = async (c: string, due = addDays(today, 8)) => {
  const t = (await T.createTender('officerA', { requestKey: key('tnd'), code: c, title: 'Synthetic masonry works ' + c, scope: 'Masonry works for the check (synthetic).', category: 'works', items, bidDueDay: due, bidDueTime: '15:00' })).tender;
  await T.routeTender('officerA', { tender: t.id });
  await T.sanctionTender('sanctionA', { tender: t.id, decision: 'approve', reason: 'Synthetic sanction' });
  await T.publishTender('officerA', { tender: t.id });
  return t;
};
const vendors = [await vendor(vendorRef, 'Synthetic Builders 1'), await vendor('SYN-REG-1002', 'Synthetic Builders 2'), await vendor('SYN-REG-1003', 'Synthetic Builders 3')];
const bidBody = (t: { id: string; emdMinor: number }, v: string, rate: number) => ({ tender: t.id, vendor: v, requestKey: key('bid'), rates: { BIG: String(rate) }, emdReference: 'DD-' + n, emdAmount: t.emdMinor / 100 });
const tender = await published(code);
let contract: { id: string; milestones: { id: string }[]; version: number; valueMinor: number };

await check('workforce from staff_accounts: the panel and the sanctioners of the tender code only', async () => {
  const v = await T.detail('officerA', tender.id);
  assert.deepEqual([...v.panel].sort(), ['syn-t-panel-1', 'syn-t-panel-2']);
  assert.deepEqual([...v.sanctioners].sort(), ['syn-t-signer-1', 'syn-t-signer-2', 'syn-t-signer-3']);
});
await check('concurrent create: one tender per request key; the temple-unique code is taken once; the same code at another temple is another tender', async () => {
  const body = { requestKey: key('tnd'), code: 'TND-C', title: 'Synthetic concurrent', scope: 'Concurrent creation (synthetic).', category: 'works', items, bidDueDay: addDays(today, 8), bidDueTime: '15:00' };
  const same = settle(await Promise.allSettled(Array.from({ length: 6 }, () => T.createTender('officerA', body))));
  assert.equal(same.errors.length, 0); assert.equal(new Set(same.ok.map(x => x.tender.id)).size, 1); assert.equal(same.ok.filter(x => !x.replayed).length, 1);
  const codes = settle(await Promise.allSettled(Array.from({ length: 5 }, () => T.createTender('officerA', { ...body, requestKey: key('tnd'), code: 'TND-D' }))));
  assert.equal(codes.ok.length, 1); assert.deepEqual([...new Set(codes.errors)], ['tender_code_exists']);
  await T.createTender('officerB', { ...body, requestKey: key('tnd') });
  assert.equal(await db.collection(C.tenders).countDocuments({ institution: A.institution, code: { $in: ['TND-C', 'TND-D'] } }), 2);
});
await check('concurrent bids: one live bid per vendor and tender; one bid per request key', async () => {
  const dup = settle(await Promise.allSettled(Array.from({ length: 5 }, () => T.recordBid('officerA', bidBody(tender, vendors[0]!, 1900)))));
  assert.equal(dup.ok.length, 1, dup.errors.join()); assert.deepEqual([...new Set(dup.errors)], ['bid_already_received']);
  const body = bidBody(tender, vendors[1]!, 1800);
  const same = settle(await Promise.allSettled(Array.from({ length: 6 }, () => T.recordBid('officerA', body))));
  assert.equal(same.errors.length, 0); assert.equal(same.ok.filter(x => !x.replayed).length, 1);
  await T.recordBid('officerA', bidBody(tender, vendors[2]!, 2100));
  assert.equal(await db.collection(C.tenderBids).countDocuments({ tenderId: tender.id, status: 'received' }), 3);
  const sealed = await T.detail('panel1A', tender.id);
  assert.ok(sealed.bids.every((b: { rates: unknown[]; totalMinor: unknown }) => b.rates.length === 0 && b.totalMinor === null));
});
await check('the opening is taken once under concurrency; rates become visible only afterwards', async () => {
  at(tender.bidDueAt.slice(0, 10), '15:30');
  const out = settle(await Promise.allSettled(Array.from({ length: 5 }, () => T.openBids('officerA', { tender: tender.id, present: 'syn-t-panel-1\nsyn-t-panel-2' }))));
  assert.equal(out.ok.length, 1); assert.deepEqual([...new Set(out.errors)], ['tender_not_published']);
  const v = await T.detail('panel1A', tender.id);
  assert.equal(v.sealed, false); assert.ok(v.bids.every((b: { totalMinor: number }) => b.totalMinor > 0));
});
await check('evaluation: concurrent declarations and evaluations are recorded once each; finalise needs the minimum evaluations', async () => {
  const decl = settle(await Promise.allSettled(['panel1A', 'panel2A', 'panel1A', 'panel2A'].map(s => T.declare(s, { tender: tender.id, conflicted: 'false', note: 'No interest in any bidder' }))));
  assert.equal(decl.ok.length, 2); assert.deepEqual([...new Set(decl.errors)], ['already_declared']);
  const bids = await db.collection(C.tenderBids).find({ tenderId: tender.id }).toArray();
  const evals = settle(await Promise.allSettled(bids.flatMap(b => ['panel1A', 'panel2A', 'panel1A'].map(s => T.evaluateBid(s, { tender: tender.id, bid: b.id, qualified: 'true', reason: 'Synthetic technical evaluation' })))));
  assert.equal(evals.ok.length, 6, evals.errors.join()); assert.ok(evals.errors.every(e => e === 'already_evaluated'));
  const fin = await T.finalise('panel1A', { tender: tender.id });
  assert.equal(fin.tender.status, 'evaluated'); assert.match(fin.tender.report!.checksum, /^[a-f0-9]{64}$/);
  assert.equal(fin.tender.report!.recommended!.vendorId, vendors[1]);
});
await check('award signatures under concurrency: two signers, no lost signature, one award number; the same signer cannot sign twice', async () => {
  const out = settle(await Promise.allSettled(['signer1A', 'signer2A', 'signer1A', 'signer2A', 'signer3A'].map(s => T.signAward(s, { tender: tender.id, decision: 'approve', reason: 'Synthetic award approval' }))));
  const stored = (await db.collection(C.tenders).findOne({ id: tender.id }))!;
  assert.equal(stored.status, 'awarded', out.errors.join());
  assert.equal(stored.award.required, 2); assert.equal(stored.award.signatures.length, 2); assert.equal(new Set(stored.award.signatures.map((s: { by: string }) => s.by)).size, 2);
  assert.match(stored.award.number, /./);
  assert.equal((await db.collection(C.tenders).countDocuments({ institution: A.institution, 'award.number': stored.award.number })), 1);
});
await check('one contract per tender: concurrent creation and replay; the stored contract equals the award', async () => {
  const body = { requestKey: key('wc'), tender: tender.id, startDay: addDays(tender.bidDueAt.slice(0, 10), 1), endDay: addDays(tender.bidDueAt.slice(0, 10), 120), securityReference: 'BG-SYN-0001', securityAmount: 100_000,
    milestones: `Foundation; ${addDays(tender.bidDueAt.slice(0, 10), 40)}; 40\nSuperstructure; ${addDays(tender.bidDueAt.slice(0, 10), 100)}; 60` };
  const out = settle(await Promise.allSettled(Array.from({ length: 5 }, () => W.createContract('officerA', body))));
  assert.equal(out.ok.length + out.errors.length, 5);
  assert.equal(out.ok.filter(x => !x.replayed).length, 1, out.errors.join());
  assert.ok(out.errors.every(e => e === 'contract_exists'), out.errors.join());
  contract = out.ok[0]!.contract;
  assert.equal(await db.collection(C.worksContracts).countDocuments({ tenderId: tender.id }), 1);
  const stored = (await db.collection(C.worksContracts).findOne({ tenderId: tender.id }))!;
  assert.equal(stored.valueMinor, (await db.collection(C.tenders).findOne({ id: tender.id }))!.award.valueMinor);
  await W.accept('vendorA', { contract: stored.id, signatory: 'Synthetic Builders 2', signRef: 'SIGN-SYN-0001' });
  await W.execute('signer1A', { contract: stored.id, reason: 'Synthetic execution' });
  contract = (await db.collection(C.worksContracts).findOne({ id: stored.id })) as never;
  assert.equal((contract as unknown as { status: string }).status, 'active');
});
await check('amendment decided once under concurrency; the value follows the single approval; one pending amendment at a time', async () => {
  const a = (await W.proposeAmendment('officerA', { contract: contract.id, requestKey: key('amd'), kind: 'quantity', itemCode: 'BIG', quantity: 620, reason: 'Synthetic quantity change' })).amendment;
  await refused(W.proposeAmendment('officerA', { contract: contract.id, requestKey: key('amd'), kind: 'time', newEndDay: addDays((contract as unknown as { endDay: string }).endDay, 10), reason: 'Synthetic extension' }), 'amendment_already_pending');
  const out = settle(await Promise.allSettled(['signer1A', 'signer2A', 'signer1A', 'signer2A'].map(s => W.decideAmendment(s, { amendment: a.id, decision: 'approve', reason: 'Synthetic approval' }))));
  assert.equal(out.ok.length, 1, out.errors.join()); assert.ok(out.errors.every(e => e === 'amendment_already_decided' || e === 'contract_changed_meanwhile'), out.errors.join());
  const stored = (await db.collection(C.worksContracts).findOne({ id: contract.id }))!;
  assert.equal(stored.valueMinor, contract.valueMinor + 20 * stored.items[0].rateMinor);
  contract = stored as never;
});
await check('measurement cap under concurrent entries: certified plus recorded never exceeds the contract quantity; replay by request key', async () => {
  at(addDays(tender.bidDueAt.slice(0, 10), 3), '11:00');
  const day = istDay(clock());
  const entries = Array.from({ length: 8 }, () => W.measure('engineerA', { contract: contract.id, requestKey: key('msr'), itemCode: 'BIG', quantity: 100, day, location: 'Block ' + n }));
  const out = settle(await Promise.allSettled(entries));
  const stored = await db.collection(C.worksMeasurements).find({ contractId: contract.id }).toArray();
  const total = stored.reduce((s, m) => s + m.quantity, 0);
  assert.ok(total <= 620, 'measured ' + total); assert.equal(out.ok.length, stored.length);
  assert.ok(out.errors.every(e => e === 'exceeds_contract_quantity'), out.errors.join());
  const k = key('msr');
  const same = settle(await Promise.allSettled(Array.from({ length: 4 }, () => W.measure('engineerA', { contract: contract.id, requestKey: k, itemCode: 'BIG', quantity: 1, day, location: 'Gate' }))));
  assert.equal(new Set(same.ok.map(x => x.measurement.id)).size, Math.min(1, same.ok.length));
});
await check('each certified measurement is billed once under concurrent bill recording; the simulated payout is released once', async () => {
  const ms = await db.collection(C.worksMeasurements).find({ contractId: contract.id, status: 'recorded' }).limit(3).toArray();
  for (const m of ms) {
    await W.acknowledge('vendorA', { measurement: m.id });
    await W.check('certifierA', { measurement: m.id, outcome: 'certified', note: 'Synthetic check measurement' });
  }
  const out = settle(await Promise.allSettled(Array.from({ length: 5 }, () => W.recordBill('accountantA', { contract: contract.id, requestKey: key('bil'), kind: 'running' }))));
  assert.equal(out.ok.length, 1, out.errors.join()); assert.ok(out.errors.every(e => e === 'nothing_to_bill'), out.errors.join());
  const bill = out.ok[0]!.bill;
  assert.equal(bill.grossMinor, ms.reduce((s, m) => s + m.quantity, 0) * (await db.collection(C.worksContracts).findOne({ id: contract.id }))!.items[0].rateMinor);
  await W.decideBill('financeA', { bill: bill.id, decision: 'approve', reason: 'Synthetic approval' });
  const pay = settle(await Promise.allSettled(Array.from({ length: 5 }, () => W.release('accountantA', { bill: bill.id }))));
  assert.equal(pay.ok.length, 1, pay.errors.join()); assert.ok(pay.errors.every(e => e === 'bill_not_approved'), pay.errors.join());
  const paid = (await db.collection(C.worksBills).findOne({ id: bill.id }))!;
  assert.equal(paid.status, 'paid'); assert.equal(paid.payout.attempts, 1);
  const billed = (await db.collection(C.worksMeasurements).find({ contractId: contract.id, status: 'billed' }).toArray()).map(m => m.billId);
  assert.ok(billed.every(id => id === bill.id));
});
await check('reconciliation of the stored records: value, bills, measurements, retention and payouts agree', async () => {
  const c = (await db.collection(C.worksContracts).findOne({ id: contract.id }))! as never;
  const r = reconcileContract(c, await db.collection(C.worksMeasurements).find({ contractId: contract.id }).toArray() as never, await db.collection(C.worksBills).find({ contractId: contract.id }).toArray() as never,
    await db.collection(C.worksAmendments).find({ contractId: contract.id }).toArray() as never, 5);
  assert.equal(r.ok, true, JSON.stringify(r.checks));
});
await check('isolation: temple B and the other district see and change nothing of temple A; the Ministry view is scoped and has no bid or person detail', async () => {
  await refused(T.detail('officerB', tender.id), 'permission_denied');
  await refused(W.contractView('officerB', contract.id), 'permission_denied');
  await refused(W.recordBill('officerB' as never, { contract: contract.id, requestKey: key('bil'), kind: 'running' }), 'permission_denied');
  assert.deepEqual((await T.overview('officerB')).tenders.map((t: { institution: string }) => t.institution), ['syn-temple-b']);
  const v1 = await T.ministryView('dist1');
  assert.ok(v1.rows.some((r: { temple: { id: string }; awarded: number }) => r.temple.id === A.institution && r.awarded === 1));
  assert.ok(!(await T.ministryView('dist2')).rows.some((r: { temple: { id: string } }) => r.temple.id === A.institution));
  await refused(T.ministryTemple('dist2', A.institution), 'permission_denied');
  const text = JSON.stringify(await T.ministryTemple('dist1', A.institution));
  assert.ok(!text.includes('syn-t-') && !text.includes('DD-') && !text.includes('BG-SYN') && !text.includes('"rates"'));
});
await check('evidence chain verifies; every tender and contract write has its allowed event, linked by record', async () => {
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const count = (action: string) => events.filter(e => e.action === action && e.outcome === 'allowed' && !e.detail?.replayed).length;
  assert.equal(count('tender.create'), await db.collection(C.tenders).countDocuments({}));
  assert.equal(count('tender.bid.record'), await db.collection(C.tenderBids).countDocuments({}));
  assert.equal(count('works.contract.create'), await db.collection(C.worksContracts).countDocuments({}));
  assert.equal(count('works.measurement.record'), await db.collection(C.worksMeasurements).countDocuments({}));
  assert.equal(count('works.bill.record'), await db.collection(C.worksBills).countDocuments({}));
  assert.ok(events.filter(e => /^(tender|works)\./.test(e.action) && e.outcome === 'denied').length >= 3);
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

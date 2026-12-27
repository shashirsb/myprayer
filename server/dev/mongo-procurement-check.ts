// Pre-GCP batch 4: procurement, tender market and maintenance bills over MongoDB transactions and unique indexes (development only).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true' node dev/mongo-procurement-check.ts
// Checks: racing orders for one indent (one live order), racing order approvals (budget committed once), racing supplier invoices with the same
// reference (one recorded), racing payment releases (one payout, one payment posting, balanced journal), racing onboarding records (one open),
// racing maintenance bills for one work order (one live bill) and racing reworks (one open, the bill held once), the module gates, temple isolation
// and the evidence chain. Synthetic data in a throwaway database that is dropped at the end.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { addDays } from '../src/hospitality-core.ts';
import { hospitalityCollections, mongoHospitality, mongoWorkforce } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { WorkOrder } from '../src/hospitality-store.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import { localPayoutProvider } from '../src/sanitation-simulators.ts';
import { istDay } from '../src/settlement.ts';
import { simulatedPortal } from '../src/tenders.ts';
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
const db = client.db('myprayer_procurement_check_' + Date.now());
console.log(JSON.stringify({ mongo: (await client.db('admin').command({ buildInfo: 1 })).version, replicaSet: hello.setName, database: db.databaseName }));

const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const work = 'syn-wo-cooling@temple-a';
const holder = (personId: string, assignment: Assignment) => ({ personId, assignment });
const people: Record<string, { personId: string; assignment: Assignment }> = {
  kitchenA: holder('syn-p-kitchen', assignmentFor('kitchen-lead', A)), approverA: holder('syn-p-approver', assignmentFor('appointed-administrator', A)),
  buyerA: holder('syn-p-buyer', assignmentFor('procurement-officer', A)), buyer2A: holder('syn-p-buyer-2', assignmentFor('procurement-officer', A)),
  keeperA: holder('syn-p-keeper', assignmentFor('asset-custodian', A)), accountantA: holder('syn-p-accountant', assignmentFor('accountant', A)),
  accountant2A: holder('syn-p-accountant-2', assignmentFor('accountant', A)), financeA: holder('syn-p-finance', assignmentFor('finance-approver', A)),
  supervisorA: holder('syn-p-supervisor', assignmentFor('maintenance-supervisor', A)), supervisor2A: holder('syn-p-supervisor-2', assignmentFor('maintenance-supervisor', A)),
  contractorA: holder('syn-p-contractor', { ...assignmentFor('works-contractor', A), workOrderId: work, contract: { vendor: 'Synthetic Cooling Services', rosterRef: 'SYN-ROSTER-COOL', sponsorInstitution: A.institution,
    endsOn: new Date(Date.now() + 365 * 86_400_000), rosterActive: true, duties: ['repair and maintenance of temple assets'] } }),
  accountantB: holder('syn-p-accountant', assignmentFor('accountant', B)), buyerB: holder('syn-p-buyer', assignmentFor('procurement-officer', B)),
  operator: holder('syn-registry-operator', ministry('registry-operator')), approver1: holder('syn-registry-approver', ministry('registry-approver', 'syn-dist-1')),
};
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
const byPerson = new Map<string, Assignment[]>();
for (const p of Object.values(people)) byPerson.set(p.personId, [...(byPerson.get(p.personId) ?? []), p.assignment]);
await db.collection('staff_accounts').insertMany([...byPerson].map(([personId, assignments]) => ({ id: personId, personId, enabled: true, synthetic: true, assignments })));
const evidence = await mongoEvidence(db);
const registryStore = await mongoRegistry(db, evidence);
await db.collection('temple_registry').insertMany(fixtureTemples(new Date().toISOString()).map(t => ({ ...t })));
const store = await mongoHospitality(db, evidence);
const payout = localPayoutProvider(() => new Date());
const services = makeHospitalityServices(store, access as never, { registry: registryStore, evidenceLog: evidence, workforce: mongoWorkforce(db), tenderPortal: simulatedPortal(), sanitationPayout: payout });
const P = services.procurement, M = services.maintenanceBills;
const C = hospitalityCollections;
let n = 0;
const key = (p: string) => `${p}-check-${Date.now()}-${++n}`;
const today = istDay(new Date());
const settle = async <R>(runs: Promise<R>[]) => { const all = await Promise.allSettled(runs); return { ok: all.flatMap(r => r.status === 'fulfilled' ? [r.value as Awaited<R>] : []),
  errors: all.flatMap(r => r.status === 'rejected' ? [(r.reason as Error).message] : []) }; };
const activate = async (t: typeof A | typeof B, module: string) => {
  const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module, state: 'active', reason: 'Synthetic module change' });
  await services.accommodation.core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
};
for (const m of ['tenders', 'prasada', 'procurement', 'maintenance']) await activate(A, m);
await activate(B, 'tenders');

// Fixtures through the services: a verified goods vendor, an ingredient, a budget, an approved indent and one quotation.
const vendor = (await services.tenders.registerVendor('buyerA', { requestKey: key('ven'), name: 'Synthetic Supplies 1', registrationRef: 'SYN-REG-3001', city: 'Mysuru', categories: 'goods' })).vendor;
await services.tenders.verifyVendor('approverA', { vendor: vendor.id, outcome: 'verified', note: 'Synthetic verification' });
const rice = await services.kitchen.createIngredient('kitchenA', { code: 'RICE', name: 'Synthetic rice', unit: 'g' });
const budget = (await P.recordBudget('accountantA', { requestKey: key('bgt'), head: 'KITCHEN', name: 'Kitchen provisions', amount: 40000 })).budget;
await P.decideBudget('approverA', { budget: budget.id, decision: 'approve', reason: 'Synthetic allotment approval' });
const indent = (await P.raiseIndent('kitchenA', { requestKey: key('ind'), budget: budget.id, purpose: 'Anna dana rice for the week', requiredBy: addDays(today, 10), lines: `ingredient:${rice.id}; 10000; 0.50` })).indent;
await P.decideIndent('approverA', { indent: indent.id, decision: 'approve', reason: 'Synthetic indent approval' });
const quote = (await P.recordQuote('buyerA', { requestKey: key('qot'), indent: indent.id, vendor: vendor.id, quoteRef: 'Q-SYN-0001', conflict: 'none', validUntil: addDays(today, 20), rates: { 1: '0.50' } })).quote;
let orderId = '', invoiceId = '';

await check('eight racing orders for one indent by two buyers: exactly one live order', async () => {
  const r = await settle([1, 2, 3, 4, 5, 6, 7, 8].map(i => P.prepareOrder(i % 2 ? 'buyerA' : 'buyer2A', { requestKey: key('po'), indent: indent.id, quote: quote.id })));
  assert.equal(r.ok.length, 1, r.errors.join(','));
  assert.ok(r.errors.every(e => e === 'order_already_open_for_indent'), r.errors.join(','));
  assert.equal(await db.collection(C.procOrders).countDocuments({ indentId: indent.id, live: true }), 1);
  orderId = r.ok[0]!.order.id;
});
await check('four racing approvals of the order: approved once, the budget committed once, one purchase request', async () => {
  const r = await settle([1, 2, 3, 4].map(() => P.decideOrder('approverA', { order: orderId, decision: 'approve', reason: 'Single quotation below the value' })));
  assert.equal(r.ok.length, 1, r.errors.join(','));
  const b = await store.get('procBudgets', budget.id);
  const o = await store.get('procOrders', orderId);
  assert.equal(b!.committedMinor, o!.grossMinor);
  assert.equal(o!.lines.filter(l => l.requestId).length, 1);
  await services.stores.receive('keeperA', { request: o!.lines[0]!.requestId, requestKey: key('grn'), supplier: 'Synthetic Supplies 1', supplierRef: 'DC-SYN-1', supplierLot: 'RL-1', receivedQty: 10000, acceptedQty: 10000, rejectedQty: 0 });
});
await check('six racing invoices with one supplier reference: one recorded (unique per vendor and reference)', async () => {
  const r = await settle([1, 2, 3, 4, 5, 6].map(i => P.recordInvoice(i % 2 ? 'accountantA' : 'accountant2A', { requestKey: key('inv'), order: orderId, vendorInvoiceRef: 'SI-SYN-RACE', invoiceDay: today, lines: '1=10000@0.50+250' })));
  assert.equal(r.ok.length, 1, r.errors.join(','));
  assert.ok(r.errors.every(e => e === 'duplicate_invoice'), r.errors.join(','));
  assert.equal(r.ok[0]!.invoice.status, 'matched');
  invoiceId = r.ok[0]!.invoice.id;
  await P.decideInvoice('financeA', { invoice: invoiceId, decision: 'approve', reason: 'Three-way match clean' });
});
await check('four racing payment releases: one payout, one payment posting, the journal balanced', async () => {
  const before = payout.payments.size;
  const r = await settle([1, 2, 3, 4].map(i => P.releasePayment(i % 2 ? 'accountantA' : 'accountant2A', { invoice: invoiceId })));
  assert.ok(r.ok.length >= 1, r.errors.join(','));
  assert.equal(payout.payments.size - before, 1);
  assert.equal((await store.get('procInvoices', invoiceId))!.status, 'paid');
  const journal = await db.collection(C.procJournal).find({ institution: A.institution }).toArray();
  assert.deepEqual(journal.map(e => e.kind).sort(), ['supplier_invoice', 'supplier_payment']);
  for (const e of journal) assert.equal(e.lines.reduce((s: number, l: { debitMinor: number }) => s + l.debitMinor, 0), e.lines.reduce((s: number, l: { creditMinor: number }) => s + l.creditMinor, 0));
});
await check('racing onboarding records for one vendor: one open record', async () => {
  const body = () => ({ requestKey: key('onb'), vendor: vendor.id, pan: 'AAAPZ0000Z', gstin: '29AAAPZ0000Z1Z0', labourLicenceRef: 'LAB-SYN-0001', labourLicenceUntil: addDays(today, 300),
    insuranceRef: 'INS-SYN-0001', insuranceUntil: addDays(today, 300), bankAccount: '123456781234', ifsc: 'SYNB0000001' });
  const r = await settle([1, 2, 3, 4].map(i => P.recordOnboarding(i % 2 ? 'buyerA' : 'buyer2A', body())));
  assert.equal(r.ok.length, 1, r.errors.join(','));
  assert.ok(r.errors.every(e => e === 'onboarding_already_open'), r.errors.join(','));
  assert.equal(await db.collection(C.procOnboarding).countDocuments({ vendorId: vendor.id, open: true }), 1);
});

// Maintenance: a closed work order assigned to the contractor (synthetic fixture inserted directly; Module 8's photo flow is covered by its own check).
const closedAt = new Date().toISOString();
const wo: WorkOrder = { id: randomUUID(), institution: A.institution, jurisdiction: A.jurisdiction, number: 'TR-SYN-A/WO/900001', seq: 900001, requestKey: key('wo'), fingerprint: 'fixture',
  assetId: randomUUID(), assetNumber: 'TR-SYN-A/AST/900001', assetName: 'Kitchen refrigerator', location: 'Main kitchen',
  fault: { description: 'Not cooling (synthetic)', severity: 'high', reportedBy: 'syn-p-kitchen', reportedRole: 'kitchen-lead', reportedAt: closedAt, evidenceIds: [] }, dueBy: closedAt, status: 'closed',
  assignee: { personId: 'syn-p-contractor', role: 'works-contractor', assignmentId: people.contractorA!.assignment.id, kind: 'contractor', vendor: 'Synthetic Cooling Services', workOrderRef: work, assignedBy: 'syn-p-supervisor', at: closedAt },
  previousAssignees: [], repair: { summary: 'Thermostat replaced (synthetic)', conditionAfter: 'good', by: 'syn-p-contractor', role: 'works-contractor', at: closedAt, evidenceIds: [] }, reworks: [],
  signOff: { outcome: 'approved', by: 'syn-p-certifier', role: 'works-certifier', at: closedAt, note: 'Synthetic sign-off', authorityReference: 'SYN-AUTH' }, closedAt, version: 3, history: [],
  policy: { version: 'fixture', source: 'fixture' }, synthetic: true };
await store.transact(tx => tx.insert('workOrders', wo));
let billId = '';
await check('six racing maintenance bills for one work order: one live bill; another contractor and temple B are refused', async () => {
  const r = await settle([1, 2, 3, 4, 5, 6].map(i => M.submit('contractorA', { workOrder: wo.id, requestKey: key('mb'), vendorInvoiceRef: 'INV-SYN-' + i, labour: 4000, materials: 1000 })));
  assert.equal(r.ok.length, 1, r.errors.join(','));
  assert.ok(r.errors.every(e => e === 'bill_already_open_for_work_order'), r.errors.join(','));
  billId = r.ok[0]!.bill.id;
  await assert.rejects(M.submit('buyerA', { workOrder: wo.id, requestKey: key('mb'), vendorInvoiceRef: 'INV-SYN-X', labour: 1, materials: 0 }));
  await assert.rejects(M.verify('accountantB', { bill: billId, note: 'Other temple' }));
  await M.verify('supervisorA', { bill: billId, note: 'Matches the repair record' });
});
await check('racing reworks by two supervisors: one open rework; the bill is held once and approval is refused while held', async () => {
  const r = await settle([1, 2, 3, 4].map(i => M.raiseRework(i % 2 ? 'supervisorA' : 'supervisor2A', { workOrder: wo.id, requestKey: key('rw'), description: 'Cooling failed again (synthetic)' })));
  assert.equal(r.ok.length, 1, r.errors.join(','));
  assert.equal(await db.collection(C.maintReworks).countDocuments({ workOrderId: wo.id, open: true }), 1);
  assert.ok((await store.get('maintBills', billId))!.held);
  await assert.rejects(M.decide('financeA', { bill: billId, decision: 'approve', reason: 'Pay it' }), (e: Error) => e.message === 'bill_on_hold_for_rework');
});
await check('temple isolation: temple B reads none of temple A\'s procurement', async () => {
  await assert.rejects(P.order('accountantB', orderId), (e: Error) => e.message === 'not_found');
  const b = await P.overview('buyerB');
  assert.equal(b.orders.length + b.invoices.length + b.journal.length, 0);
});
await check('module gates: temple B has neither procurement nor maintenance; writes are refused', async () => {
  await assert.rejects(P.recordBudget('accountantB', { requestKey: key('bgt'), head: 'KITCHEN', name: 'Kitchen', amount: 1000 }), (e: Error) => e.message === 'procurement_module_not_active');
});
await check('evidence chain verifies; allowed events match the records; refusals are on the chain', async () => {
  const events = await evidence.all();
  assert.equal(verifyChain(events).ok, true);
  const count = (action: string) => events.filter(e => e.action === action && e.outcome === 'allowed' && !e.detail?.replayed).length;
  assert.equal(count('procurement.order.prepare'), await db.collection(C.procOrders).countDocuments({}));
  assert.equal(count('maintenance.bill.submit'), await db.collection(C.maintBills).countDocuments({}));
  assert.equal(count('maintenance.rework.raise'), await db.collection(C.maintReworks).countDocuments({}));
  assert.ok(events.filter(e => /^(procurement|maintenance)\./.test(e.action) && e.outcome === 'denied').length >= 3);
});

await db.dropDatabase();
await client.close();
console.log(JSON.stringify({ results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

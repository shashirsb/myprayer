// EO approvals are visible, slice C (2026-12-20): Assets and maintenance, Staff and governance. For every decision the Executive Officer of an
// EO-final temple holds and a worker or administrator can raise: the item page shows the decision control, the module's own page lists it, the
// bell and the work list carry it, the counts agree, and the EO can really decide it. Amounts are above ₹50,000 where the item has one.
import assert from 'node:assert/strict';
import test from 'node:test';
import { assignmentFor } from '../dev/roster.ts';
import { demoAccessAdmin, demoApprover, demoGrantApprover, demoAssetCustodian, demoSecondCounter, demoGovAuditor, demoCleaner, demoSanitationAccountant, demoSanitationSupervisor } from '../dev/demo.ts';
import { assetsWorld, jpeg } from './assets-world.ts';
import { eoWorld, withEo } from './eo-world.ts';

const decideForm = (text: string, action: string) => assert.ok(text.includes('action="' + action + '"') || text.includes(action), 'the page has the control for ' + action);
const inBell = async (w: Awaited<ReturnType<typeof eoWorld>>, id: string) => (await w.bell()).filter(x => x.href.includes(id));
const inWork = async (w: Awaited<ReturnType<typeof eoWorld>>, id: string) => (await w.work()).approvals.filter(x => x.href.includes(id));

async function staffWorld() {
  const w = await eoWorld({ activate: { accommodation: [], prasada: [], governance: ['a', 'b'] } });
  const { h } = w;
  w.minute();
  const accountant = await h.signIn(demoSanitationAccountant, 'accountant@temple-a');
  const supervisor = await h.signIn(demoSanitationSupervisor, 'module-supervisor@temple-a');
  // PB-1: the administrator prepares budgets; the EO approves them.
  w.minute();
  const adminSeat = { ...assignmentFor('appointed-administrator', { institution: 'syn-temple-a', jurisdiction: 'syn-dist-1' }, h.clock().getTime()), id: 'appointed-administrator@proposer' };
  h.accounts.get(demoGrantApprover)!.assignments.push(adminSeat);
  const admin = await h.signIn(demoGrantApprover, adminSeat.id);
  const post = (path: string, who: string, body: Record<string, unknown> = {}) => h.request(path, who, { requestKey: w.next('k'), ...body });
  return { w, h, accountant, supervisor, admin, post };
}

test('Staff: a delegation proposed by the officer waits for the EO in page, bell and item, and the EO approves it', async () => {
  const g = await staffWorld(), { w, h } = g;
  const d = (await w.ok(g.post('/v1/staffing/delegations', w.officer.a, { delegate: demoCleaner, actions: 'slot.configure', from: w.today, to: w.day(30),
    instrumentKind: 'order', instrumentReference: 'SYN-ORD-1', instrumentDate: w.today, reason: 'Synthetic acting arrangement during leave' }))).delegation;
  const item = await h.request('/temple/staffing/delegations/' + d.id, w.eo);
  decideForm(item.text, '/v1/staffing/delegations/decide');
  assert.match((await h.request('/temple/staffing', w.eo)).text, new RegExp(d.number));
  assert.equal((await inBell(w, d.id)).length, 1, 'the bell lists the delegation');
  assert.equal((await inWork(w, d.id)).length, 1);
  await w.ok(g.post('/v1/staffing/delegations/decide', w.eo, { delegation: d.id, decision: 'approve', note: 'Instrument checked' }), 200);
  assert.equal((await inBell(w, d.id)).length, 0);
});

test('Staff: a budget proposed by the officer waits for the EO in page, bell and item, and the EO approves it', async () => {
  const g = await staffWorld(), { w, h } = g;
  const b = (await w.ok(g.post('/v1/staffing/budgets', g.admin, { period: 'FY2026-27-Q4', from: '2027-01-01', to: '2027-03-31', reason: 'Synthetic quarterly budget', lines: 'MNT|Maintenance|80000' }))).budget;
  assert.ok(b.totalMinor > 5_000_000);
  const item = await h.request('/temple/staffing/budgets/' + b.id, w.eo);
  decideForm(item.text, '/v1/staffing/budgets/decide');
  assert.match((await h.request('/temple/staffing', w.eo)).text, new RegExp(b.number));
  assert.equal((await inBell(w, b.id)).length, 1, 'the bell lists the budget');
  assert.equal((await inWork(w, b.id)).length, 1);
  await w.ok(g.post('/v1/staffing/budgets/decide', w.eo, { budget: b.id, decision: 'approve', note: 'Within the temple limit' }), 200);
  assert.equal((await inBell(w, b.id)).length, 0);
});

test('Staff: a payroll run proposed by the accountant waits for the EO in page, bell and item, and the EO approves it', async () => {
  const g = await staffWorld(), { w, h } = g;
  const st = (path: string, who: string, body: Record<string, unknown> = {}) => g.post('/v1/staffing/' + path, who, body);
  const worker = (await w.ok(st('workers', w.officer.a, { code: 'STF1', name: 'Synthetic STF1', category: 'staff', person: demoCleaner }))).worker;
  const sh = (await w.ok(st('shifts', g.supervisor, { date: w.today, start: '06:00', end: '10:00', post: 'Gate queue', capacity: 3 }))).shift;
  await w.ok(st('shifts/assign', g.supervisor, { shift: sh.id, worker: worker.id }), 200);
  await w.ok(st('shifts/publish', g.supervisor, { shift: sh.id }), 200);
  await w.ok(st('attendance', g.supervisor, { shift: sh.id, worker: worker.id, status: 'present' }));
  h.advance(86_400_000 + 60_000); h.resetSessions(); w.minute();
  const accountant = await h.signIn(demoSanitationAccountant, 'accountant@temple-a');
  const eo = await h.signIn(demoApprover, w.seat.id);
  const p = (await w.ok(st('payroll', accountant, { from: w.today, to: w.today }))).payroll;
  const item = await h.request('/temple/staffing/payroll/' + p.id, eo);
  decideForm(item.text, '/v1/staffing/payroll/decide');
  assert.match((await h.request('/temple/staffing', eo)).text, new RegExp(p.number));
  assert.equal((await w.bell(eo)).filter(x => x.href.includes(p.id)).length, 1, 'the bell lists the payroll run');
  assert.equal((await w.work(eo)).approvals.filter(x => x.href.includes(p.id)).length, 1);
  await w.ok(st('payroll/decide', eo, { payroll: p.id, decision: 'approve', note: 'Totals checked against the roster' }), 200);
  assert.equal((await w.bell(eo)).filter(x => x.href.includes(p.id)).length, 0);
});

test('Staff: a contract-labour budget proposed by the officer waits for the EO in page, bell and item, and the EO approves it', async () => {
  const g = await staffWorld(), { w, h } = g;
  const b = (await w.ok(g.post('/v1/contract-labour/budgets', g.admin, { period: 'FY2026-27', from: '2027-01-01', to: '2027-03-31', amount: '200000',
    rates: 'CLEAN | Cleaner | 750', reason: 'Synthetic contract labour budget' }))).budget;
  const item = await h.request('/temple/staffing/labour/' + b.id, w.eo);
  decideForm(item.text, '/v1/contract-labour/budgets/decide');
  assert.match((await h.request('/temple/staffing', w.eo)).text, new RegExp(b.number));
  assert.equal((await inBell(w, b.id)).length, 1, 'the bell lists the contract-labour budget');
  assert.equal((await inWork(w, b.id)).length, 1);
  await w.ok(g.post('/v1/contract-labour/budgets/decide', w.eo, { budget: b.id, decision: 'approve', note: 'Within the temple limit' }), 200);
  assert.equal((await inBell(w, b.id)).length, 0);
});

test('Staff: a payroll file the pay office rejected waits for the EO to settle in page, bell and work list, and the EO settles it', async () => {
  const g = await staffWorld(), { w, h } = g;
  const st = (path: string, who: string, body: Record<string, unknown> = {}) => g.post('/v1/staffing/' + path, who, body);
  const worker = (await w.ok(st('workers', w.officer.a, { code: 'STF1', name: 'Synthetic STF1', category: 'staff', person: demoCleaner }))).worker;
  const sh = (await w.ok(st('shifts', g.supervisor, { date: w.today, start: '06:00', end: '10:00', post: 'Gate queue', capacity: 3 }))).shift;
  await w.ok(st('shifts/assign', g.supervisor, { shift: sh.id, worker: worker.id }), 200);
  await w.ok(st('shifts/publish', g.supervisor, { shift: sh.id }), 200);
  await w.ok(st('attendance', g.supervisor, { shift: sh.id, worker: worker.id, status: 'present' }));
  h.advance(86_400_000 + 60_000); h.resetSessions(); w.minute();
  const accountant = await h.signIn(demoSanitationAccountant, 'accountant@temple-a');
  const eo = await h.signIn(demoApprover, w.seat.id);
  const p = (await w.ok(st('payroll', accountant, { from: w.today, to: w.today }))).payroll;
  await w.ok(st('payroll/decide', eo, { payroll: p.id, decision: 'approve', note: 'Totals checked against the roster' }), 200);
  h.hospitality.payrollReceiverSim!.script('reject:STF1');
  const t = (await w.ok(h.request('/v1/governance-automation/payroll/send', accountant, { payroll: p.id }), 201)).transmission;
  assert.equal(t.status, 'exception');
  const page = await h.request('/temple/governance-automation', eo);
  decideForm(page.text, '/v1/governance-automation/payroll/resolve');
  assert.equal((await w.bell(eo)).filter(x => x.href.includes(t.id)).length, 1, 'the bell lists the payroll exception');
  assert.equal((await w.work(eo)).approvals.filter(x => x.href.includes(t.id)).length, 1);
  await w.ok(h.request('/v1/governance-automation/payroll/resolve', eo, { transmission: t.id, note: 'Receiver corrected the bank details; resent in the next file' }), 200);
  assert.equal((await w.bell(eo)).filter(x => x.href.includes(t.id)).length, 0);
});

// ---- Assets and maintenance ----
async function assetEo() {
  const a = await assetsWorld();
  const eo = await withEo(a.w);
  const { h } = a, ok = a.w.ok;
  const contractor = 'demo-contractor|works-contractor@temple-a';
  // An asset in custody, a fault, the repair given out by the supervisor and done by the contractor (not yet signed off).
  const repaired = async (name: string) => {
    const asset = (await ok(h.request('/v1/assets/register', a.sessions.custodian, { requestKey: a.w.next('ast'), name, category: 'electrical', location: 'Store', condition: 'good', make: 'Synthetic', serialNumber: 'SYN-' + a.w.next('s').slice(-6) }))).asset;
    await ok(h.request('/v1/assets/custody', a.sessions.custodian, { asset: asset.id, custodian: 'demo-operator', reason: 'Uses it daily' }), 200);
    const order = (await ok(h.request('/v1/assets/faults', a.sessions.reporter, { asset: asset.id, requestKey: a.w.next('wo'), description: 'Stopped working this morning', severity: 'high' }))).workOrder;
    await ok(h.request('/v1/assets/work-orders/assign', a.sessions.supervisor, { workOrder: order.id, assignee: contractor }), 200);
    await h.raw('/v1/assets/evidence?purpose=repair&workOrder=' + order.id, a.sessions.contractor, jpeg(5));
    await ok(h.request('/v1/assets/work-orders/repair', a.sessions.contractor, { workOrder: order.id, summary: 'Replaced the worn part and tested it', conditionAfter: 'good' }), 200);
    return { asset, order };
  };
  return { ...a, eo, repaired };
}
type AssetEo = Awaited<ReturnType<typeof assetEo>>;
const bellCount = async (x: AssetEo, prefix: string) => (await x.eo.bell()).filter(b => b.href.startsWith(prefix)).length;

test('Assets: a repair the supervisor gave out waits for the EO\'s sign-off in page, bell and item, and the EO signs it off', async () => {
  const x = await assetEo(), { h, eo } = x, ok = x.w.ok;
  const { order } = await x.repaired('Water pump 5 HP');
  const item = await h.request('/temple/assets/work-orders/' + order.id, eo.eo);
  decideForm(item.text, '/v1/assets/work-orders/sign-off');
  const page = await h.request('/temple/assets', eo.eo);
  assert.match(page.text, new RegExp(order.number));
  assert.equal((await inBell(eo, order.id)).length, 1, 'the bell lists the repair');
  assert.equal((await inWork(eo, order.id)).length, 1);
  const row = (await eo.work()).rows.find(r => r.label === 'Repairs to check and sign off');
  assert.equal(row?.count, await bellCount(x, '/temple/assets/work-orders/'), 'the count on the page equals the bell');
  const signed = await ok(h.request('/v1/assets/work-orders/sign-off', eo.eo, { workOrder: order.id, decision: 'approve', note: 'Checked, runs fine' }), 200);
  assert.equal(signed.workOrder.status, 'closed');
  assert.equal((await inBell(eo, order.id)).length, 0);
});

const LIFE = '/temple/assets/lifecycle';
async function valued(x: AssetEo, name: string, amount: string) {
  const { h } = x, ok = x.w.ok;
  const asset = (await ok(h.request('/v1/assets/register', x.sessions.custodian, { requestKey: x.w.next('ast'), name, category: 'electrical', location: 'Store', condition: 'good', make: 'Synthetic', serialNumber: 'SYN-' + x.w.next('s').slice(-6) }))).asset;
  await ok(h.request('/v1/assets/custody', x.sessions.custodian, { asset: asset.id, custodian: 'demo-operator', reason: 'Uses it daily' }), 200);
  const valuation = (await ok(h.request('/v1/assets/valuations', x.sessions.valuer, { asset: asset.id, requestKey: x.w.next('val'), amount, valuedOn: '2027-01-01', basis: 'Synthetic replacement cost report' }))).valuation;
  return { asset, valuation };
}

test('Assets: a valuation of ₹1,00,000 waits for the EO in page, bell and item, and the EO approves it', async () => {
  const x = await assetEo(), { h, eo } = x, ok = x.w.ok;
  const { valuation } = await valued(x, 'Brass lamp set', '100000');
  assert.equal(valuation.status, 'pending');
  const item = await h.request(LIFE + '/valuations/' + valuation.id, eo.eo);
  decideForm(item.text, '/v1/assets/valuations/decide');
  assert.match((await h.request(LIFE, eo.eo)).text, new RegExp(valuation.number));
  assert.equal((await inBell(eo, valuation.id)).length, 1, 'the bell lists the valuation');
  assert.equal((await inWork(eo, valuation.id)).length, 1);
  await ok(h.request('/v1/assets/valuations/decide', eo.eo, { valuation: valuation.id, decision: 'approve', note: 'Checked the report' }), 200);
  assert.equal((await inBell(eo, valuation.id)).length, 0);
});

test('Assets: a disposal of an asset worth ₹1,50,000 waits for the EO in page, bell and item, and the EO approves it', async () => {
  const x = await assetEo(), { h, eo } = x, ok = x.w.ok;
  const { asset, valuation } = await valued(x, 'Silver chariot', '150000');
  await ok(h.request('/v1/assets/valuations/decide', eo.eo, { valuation: valuation.id, decision: 'approve', note: 'Checked the report' }), 200);
  const disposal = (await ok(h.request('/v1/assets/disposals', x.sessions.custodian, { asset: asset.id, requestKey: x.w.next('dsp'), method: 'write-off', reason: 'Beyond economic repair' }))).disposal;
  assert.ok(disposal.bookValueMinor > 5_000_000, 'book value above ₹50,000');
  const item = await h.request(LIFE + '/disposals/' + disposal.id, eo.eo);
  decideForm(item.text, '/v1/assets/disposals/decide');
  assert.match((await h.request(LIFE, eo.eo)).text, new RegExp(disposal.number));
  assert.equal((await inBell(eo, disposal.id)).length, 1, 'the bell lists the disposal');
  assert.equal((await inWork(eo, disposal.id)).length, 1);
  await ok(h.request('/v1/assets/disposals/decide', eo.eo, { disposal: disposal.id, decision: 'approve', note: 'Checked the asset' }), 200);
  assert.equal((await inBell(eo, disposal.id)).length, 0);
});

test('Assets: a transfer to another temple of an asset worth ₹1,20,000 waits for the EO in page, bell and item, and the EO approves it', async () => {
  const x = await assetEo(), { h, eo } = x, ok = x.w.ok;
  const { asset, valuation } = await valued(x, 'Generator 40 kVA', '120000');
  await ok(h.request('/v1/assets/valuations/decide', eo.eo, { valuation: valuation.id, decision: 'approve', note: 'Checked the report' }), 200);
  const transfer = (await ok(h.request('/v1/assets/transfers', x.sessions.custodian, { asset: asset.id, requestKey: x.w.next('trf'), type: 'temple', toTemple: x.w.temple('b'), toLocation: 'Temple B store', reason: 'Surplus at temple A' }))).transfer;
  assert.ok(transfer.bookValueMinor > 5_000_000, 'book value above ₹50,000');
  const item = await h.request(LIFE + '/transfers/' + transfer.id, eo.eo);
  decideForm(item.text, '/v1/assets/transfers/decide');
  assert.match((await h.request(LIFE, eo.eo)).text, new RegExp(transfer.number));
  assert.equal((await inBell(eo, transfer.id)).length, 1, 'the bell lists the transfer');
  assert.equal((await inWork(eo, transfer.id)).length, 1);
  await ok(h.request('/v1/assets/transfers/decide', eo.eo, { transfer: transfer.id, decision: 'approve', note: 'Checked the asset' }), 200);
  assert.equal((await inBell(eo, transfer.id)).length, 0);
});

test('Maintenance: a contractor bill of ₹1,16,000 verified by the supervisor waits for the EO in page, bell and item, and the EO approves it', async () => {
  const x = await assetEo(), { h, eo } = x, ok = x.w.ok;
  const { order } = await x.repaired('Chiller unit');
  await ok(h.request('/v1/assets/work-orders/sign-off', x.sessions.certifier, { workOrder: order.id, decision: 'approve', note: 'Checked, runs fine' }), 200);
  const bill = (await ok(h.request('/v1/maintenance/bills', x.sessions.contractor, { workOrder: order.id, requestKey: x.w.next('mb'), vendorInvoiceRef: 'INV-SYN-CHILL-1', labour: 80000, materials: 20000 }))).bill;
  assert.ok(bill.payableMinor > 5_000_000, 'payable above ₹50,000');
  await ok(h.request('/v1/maintenance/bills/verify', x.sessions.supervisor, { bill: bill.id, note: 'Matches the repair record' }), 200);
  const page = await h.request('/temple/assets/bills', eo.eo);
  decideForm(page.text, '/v1/maintenance/bills/decide');
  assert.match(page.text, new RegExp(bill.number));
  assert.equal((await inBell(eo, bill.id)).length, 1, 'the bell lists the bill');
  assert.equal((await inWork(eo, bill.id)).length, 1);
  await ok(h.request('/v1/maintenance/bills/decide', eo.eo, { bill: bill.id, decision: 'approve', reason: 'Verified against the repair' }), 200);
  assert.equal((await inBell(eo, bill.id)).length, 0);
});

test('Governance: an audit objection answered by the temple waits for the EO to close in page, bell and item, and the EO closes it', async () => {
  const g = await staffWorld(), { w, h } = g;
  const auditor = await h.signIn(demoGovAuditor, 'auditor@temple-a');
  const f = (await w.ok(h.request('/v1/governance/findings', auditor, { requestKey: w.next('f'), category: 'receipts', severity: 'moderate', text: 'Synthetic receipts register not reconciled for a week.', amount: '150000' }))).finding;
  await w.ok(h.request('/v1/governance/findings/respond', w.officer.a, { finding: f.id, text: 'Synthetic reconciliation completed and attached.' }), 200);
  const item = await h.request('/temple/governance/findings/' + f.id, w.eo);
  decideForm(item.text, '/v1/governance/findings/close');
  const page = await h.request('/temple/governance/objections', w.eo);   // one page per job: objections have their own page
  assert.match(page.text, new RegExp(f.number));
  assert.equal((await inBell(w, f.id)).length, 1, 'the bell lists the answered objection');
  assert.equal((await inWork(w, f.id)).length, 1);
  await w.ok(h.request('/v1/governance/findings/close', w.eo, { finding: f.id, outcome: 'close', note: 'Reconciliation checked against the register' }), 200);
  assert.equal((await inBell(w, f.id)).length, 0);
});

test('Staff: a new staff access request from the access administrator waits for the EO in page, bell and item, and the EO approves it', async () => {
  const g = await staffWorld(), { w, h } = g;
  const admin = await h.signIn(demoAccessAdmin, 'access-administrator@temple-a');
  const r = await h.request('/v1/roster/propose', admin, { key: 'roster-visible-1', account: demoSecondCounter, role: 'volunteer', permissions: ['visitor.directions'], validUntil: new Date(h.clock().getTime() + 86_400_000).toISOString() });
  assert.equal(r.status, 200, r.text);
  const request = r.json().requestId, key = encodeURIComponent(request);
  const page = await h.request('/temple/staff', w.eo);
  assert.ok(page.text.includes('name="request" value="' + request + '"'));
  assert.match(page.text, /data-form="roster-approve"/);
  assert.equal((await inBell(w, key)).length, 1, 'the bell lists the staff access request');
  assert.equal((await inWork(w, key)).length, 1);
  const row = (await w.work()).rows.find(x => x.label === 'Pending user approvals');
  assert.equal(row?.count, (await w.bell()).filter(x => x.href.startsWith('/temple/staff#')).length, 'the count on the page equals the bell');
  assert.equal((await h.request('/v1/roster/approve', w.eo, { request })).json().state, 'approved');
  assert.equal((await inBell(w, key)).length, 0);
});

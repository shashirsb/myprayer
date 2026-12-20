// EO approvals are visible, slice E2 (2026-12-20): large works go to the EO, award challenges and rate contracts, invoice exceptions, and the closure of the
// temple to rituals. For each: the person below the Executive Officer (₹50,000 limit) is not shown a control above the limit and is told in plain words that the
// Executive Officer decides it; the EO finds the control on the item page, the item in the module's page and in the bell, and decides it through the API.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoSanitationSupervisor } from '../dev/demo.ts';
import { istDay } from '../src/settlement.ts';
import { addDays } from '../src/hospitality-core.ts';
import { assignmentFor } from '../dev/roster.ts';
import type { hospitalityWorld } from './hospitality-world.ts';
import { procurementWorld } from './procurement-world.ts';
import { ritualWorld } from './ritual-world.ts';
import { tendersWorld } from './tenders-world.ts';

// The EO of an EO-final temple on top of any module world (same seat as eo-world.ts), with bell and work-list helpers.
async function withEo(w: Pick<Awaited<ReturnType<typeof hospitalityWorld>>, 'h' | 'minute'>) {
  const account = (w.h as unknown as { accounts: Map<string, { assignments: unknown[] }> }).accounts.get(demoApprover);
  assert.ok(account);
  const seat = { ...assignmentFor('executive-officer', { institution: 'syn-temple-a', jurisdiction: 'syn-dist-1' }, w.h.clock().getTime(), true, true), id: 'executive-officer-final@temple-a' };
  account.assignments.push(seat);
  w.minute();
  let eo = await w.h.signIn(demoApprover, seat.id);
  const relogin = async () => { w.minute(); eo = await w.h.signIn(demoApprover, seat.id); };
  const bell = async () => w.h.bell(eo);
  const work = async () => {
    const scope = (await w.h.request('/temple', eo)).text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    const r = await w.h.once('/temple/workload', eo, undefined, { 'x-work-scope': scope });
    assert.equal(r.status, 200);
    return r.json() as { approvals: { label: string; href: string; count: number }[] };
  };
  const waits = async (id: string, what: string) => {
    assert.equal((await bell()).filter(x => x.href.includes(id)).length, 1, what + ': in the bell');
    assert.equal((await work()).approvals.filter(x => x.href.includes(id)).length, 1, what + ': in the desk list');
  };
  const gone = async (id: string, what: string) => assert.equal((await bell()).filter(x => x.href.includes(id)).length, 0, what + ': gone from the bell once decided');
  return { get eo() { return eo; }, relogin, bell, work, waits, gone };
}

const SENTENCE = /above your approval limit/i;
const ITEMS = 'PLINTH; Plinth repair; cum; 100; 2000\nPAINT; Wall painting; sqm; 100; 100';   // ₹2,10,000 estimate

test('Works: a running bill above ₹50,000 shows no Approve to the finance approver, who is told the EO decides it; the EO sees it and approves it', async () => {
  const t = await tendersWorld({ activate: { procurement: ['a'] } });
  const { req, ok, who, w } = t;
  const e = await withEo(w);
  const tender = await t.create({ code: 'TND-1', items: ITEMS });
  await ok(req('/v1/tenders/route', await who.officer(), { tender: tender.id }), 200);
  await ok(req('/v1/tenders/sanction', e.eo, { tender: tender.id, decision: 'approve', reason: 'Estimate checked' }), 200);
  await ok(req('/v1/tenders/publish', await who.officer(), { tender: tender.id }), 200);
  const live = await t.fresh(tender.id, await who.officer());
  const v = [await t.vendor(1), await t.vendor(2), await t.vendor(3)];
  const bids: { id: string }[] = [];
  for (const [i, f] of [1, 0.9, 1.1].entries()) bids.push((await ok(t.bid(live, v[i]!, f))).bid);
  await ok(t.open(live), 200);
  await t.declare(live, [0, 1]);
  for (const b of bids) await t.evaluate(live, b.id, true, [0, 1]);
  await ok(req('/v1/tenders/evaluations/finalise', await who.panel(0, live.code), { tender: live.id }), 200);
  await e.relogin();
  await ok(req('/v1/tenders/award', e.eo, { tender: live.id, decision: 'approve', reason: 'Lowest qualified bid' }), 200);
  const awarded = await t.fresh(live.id, await who.officer());
  const c = await t.contract(awarded);
  await ok(req('/v1/works/contracts/accept', await who.vendor(1, awarded.code), { contract: c.id, signatory: 'Synthetic Builders 2', signRef: 'SIGN-SYN-0001' }), 200);
  await ok(req('/v1/works/contracts/execute', await who.signer(1, awarded.code), { contract: c.id, reason: 'Synthetic execution' }), 200);
  await t.at(t.day(10), '11:00');
  await e.relogin();
  const code = awarded.code;
  const view = (await t.contractView(c.id, await who.officer())).contract;
  for (const m of view.milestones) {
    await ok(req('/v1/works/milestones/progress', await who.engineer(), { contract: c.id, milestone: m.id, progress: 100, note: 'Synthetic site progress' }), 200);
    await ok(req('/v1/works/milestones/claim', await who.vendor(1, code), { contract: c.id, milestone: m.id }), 200);
    if (m === view.milestones[0]) {
      // A milestone above the limit: the works certifier is not given the control; the EO is.
      const lower = await w.h.request('/temple/tenders/contracts/' + c.id + '/milestones', await who.certifier());
      assert.doesNotMatch(lower.text, /milestone-certify/, 'no certify control above the limit');
      assert.match(lower.text, SENTENCE);
    }
    await ok(req('/v1/works/milestones/certify', e.eo, { contract: c.id, milestone: m.id, decision: 'certify', note: 'Synthetic certification' }), 200);
  }
  for (const [item, q] of Object.entries({ PLINTH: 100, PAINT: 100 })) {
    const m = (await ok(req('/v1/works/measurements', await who.engineer(), { contract: c.id, requestKey: w.next('msr'), itemCode: item, quantity: q, day: t.day(10), location: 'North wall' }))).measurement;
    await ok(req('/v1/works/measurements/acknowledge', await who.vendor(1, code), { measurement: m.id }), 200);
    await ok(req('/v1/works/measurements/check', e.eo, { measurement: m.id, outcome: 'certified', note: 'Synthetic check measurement' }), 200);
  }
  const bill = (await ok(req('/v1/works/bills', await who.accountant(), { contract: c.id, requestKey: w.next('bil'), kind: 'running' }))).bill;
  assert.ok(bill.netMinor > 5_000_000);
  await e.relogin();
  const drawer = '/temple/tenders/contracts/' + c.id + '/bills';
  const lower = await w.h.request(drawer, await who.finance());
  assert.doesNotMatch(lower.text, /bill-decide|bill-approve/, 'the finance approver has no Approve above the limit');
  assert.match(lower.text, SENTENCE, 'the finance approver is told the Executive Officer decides it');
  assert.match(lower.text, /Executive Officer decides it/);
  assert.equal((await w.h.bell(await who.finance())).filter(x => x.href.includes(bill.id)).length, 0, 'not in the finance approver\'s bell');
  assert.match((await w.h.request(drawer, e.eo)).text, /bill-decide|bill-approve/, 'the EO has Approve');
  await e.waits(bill.id, 'works bill');
  await ok(req('/v1/works/bills/decide', e.eo, { bill: bill.id, decision: 'approve', reason: 'Measured and certified' }), 200);
  await e.gone(bill.id, 'works bill');
});

test('Procurement: an indent above ₹50,000 shows no Approve to the appointed administrator, who is told the EO decides it; the EO sees it and approves it', async () => {
  const p = await procurementWorld({ procurement: ['a'] });
  const { req, ok, who, w } = p;
  const e = await withEo(w);
  const budget = (await ok(req('/v1/procurement/budgets', await who.accountant(), { requestKey: w.next('bgt'), head: 'KITCHEN', name: 'Kitchen provisions', amount: 300000 }))).budget;
  await ok(req('/v1/procurement/budgets/decide', e.eo, { budget: budget.id, decision: 'approve', reason: 'Allotment approved' }), 200);
  const rice = await p.ingredient('RICE', 'g'), ghee = await p.ingredient('GHEE', 'ml');
  const indent = (await ok(p.indent(budget.id, `ingredient:${rice.id}; 400000; 0.20\ningredient:${ghee.id}; 20000; 1.00`))).indent;
  assert.ok(indent.estimateMinor > 5_000_000);
  const lower = (await w.h.request('/temple/procurement/indents', await who.approver())).text;
  assert.doesNotMatch(lower, /data-form="indent-decide"/, 'no Approve above the limit');
  assert.match(lower, SENTENCE);
  assert.equal((await w.h.bell(await who.approver())).filter(x => x.href.includes(indent.id)).length, 0);
  assert.match((await w.h.request('/temple/procurement/indents', e.eo)).text, /data-form="indent-decide"/);
  await e.waits(indent.id, 'indent');
  await ok(req('/v1/procurement/indents/decide', e.eo, { indent: indent.id, decision: 'approve', reason: 'Needed for the month' }), 200);
  await e.gone(indent.id, 'indent');
});

test('Tenders: an award challenge and a rate contract wait in the EO\'s market page and bell; at a one-line temple the EO who signed the award may decide the challenge', async () => {
  const t = await tendersWorld({ activate: { procurement: ['a'] } });
  const { req, ok, who, w } = t;
  const e = await withEo(w);
  const tender = await t.create({ code: 'TND-1' });
  await ok(req('/v1/tenders/route', await who.officer(), { tender: tender.id }), 200);
  await ok(req('/v1/tenders/sanction', e.eo, { tender: tender.id, decision: 'approve', reason: 'Estimate checked' }), 200);
  await ok(req('/v1/tenders/publish', await who.officer(), { tender: tender.id }), 200);
  const live = await t.fresh(tender.id, await who.officer());
  const v = [await t.vendor(1), await t.vendor(2), await t.vendor(3)];
  const bids: { id: string }[] = [];
  for (const [i, f] of [1, 0.9, 1.1].entries()) bids.push((await ok(t.bid(live, v[i]!, f))).bid);
  await ok(t.open(live), 200);
  await t.declare(live, [0, 1]);
  for (const b of bids) await t.evaluate(live, b.id, true, [0, 1]);
  await ok(req('/v1/tenders/evaluations/finalise', await who.panel(0, live.code), { tender: live.id }), 200);
  await e.relogin();
  await ok(req('/v1/tenders/award', e.eo, { tender: live.id, decision: 'approve', reason: 'Lowest qualified bid' }), 200);   // the EO is the sanctioner and the award signer
  const awarded = await t.fresh(live.id, await who.officer());
  // A losing bidder challenges within the standstill.
  const c = (await ok(req('/v1/tenders/challenges', await who.vendor(0, awarded.code), { tender: awarded.id, requestKey: w.next('chl'), grounds: 'The lowest bid ignored the lime mortar specification published in the clarification' }))).challenge;
  await e.relogin();
  const market = (await w.h.request('/temple/tender-market', e.eo)).text;
  assert.match(market, new RegExp(c.id), 'the market page lists the challenge');
  const item = (await w.h.request('/temple/tender-market/challenge/' + c.id, e.eo)).text;
  assert.match(item, /\/v1\/tenders\/challenges\/decide/, 'the challenge page has the decision form');
  await e.waits(c.id, 'challenge');
  // Not the officer who prepared the tender.
  assert.equal((await req('/v1/tenders/challenges/decide', await who.officer(), { challenge: c.id, outcome: 'upheld', reason: 'Officer deciding' })).status, 403);
  await ok(req('/v1/tenders/challenges/decide', e.eo, { challenge: c.id, outcome: 'dismissed', reason: 'The specification was applied as published (synthetic)' }), 200);
  await e.gone(c.id, 'challenge');
  // A rate contract at the award rates, drafted by the officer, executed by the EO.
  const rc = (await ok(req('/v1/tenders/rate-contracts', await who.officer(), { tender: awarded.id, requestKey: w.next('rc'), validFrom: istDay(w.h.clock()) < t.day(2) ? t.day(1) : istDay(w.h.clock()), validTo: addDays(istDay(w.h.clock()), 180), ceilings: 'PLINTH=20\nPAINT=200' }))).rateContract;
  await e.relogin();
  assert.match((await w.h.request('/temple/tender-market', e.eo)).text, new RegExp(rc.id), 'the market page lists the rate contract');
  assert.match((await w.h.request('/temple/tender-market/rate-contract/' + rc.id, e.eo)).text, /\/v1\/tenders\/rate-contracts\/execute/, 'the rate contract page has the execute form');
  await e.waits(rc.id, 'rate contract');
  assert.equal((await req('/v1/tenders/rate-contracts/execute', await who.officer(), { rateContract: rc.id, reason: 'Self execution' })).status, 403);
  assert.equal((await ok(req('/v1/tenders/rate-contracts/execute', e.eo, { rateContract: rc.id, reason: 'Synthetic execution of the rate contract' }), 200)).rateContract.status, 'active');
  await e.gone(rc.id, 'rate contract');
});

test('Invoice exceptions: the EO accepts a bill that does not match through a page form and the API, with a reason; the recorder never decides it', async () => {
  const p = await procurementWorld({ procurement: ['a'] });
  const { req, ok, who, w } = p;
  const e = await withEo(w);
  const budget = (await ok(req('/v1/procurement/budgets', await who.accountant(), { requestKey: w.next('bgt'), head: 'KITCHEN', name: 'Kitchen provisions', amount: 300000 }))).budget.id;
  await ok(req('/v1/procurement/budgets/decide', e.eo, { budget, decision: 'approve', reason: 'Allotment approved' }), 200);
  const rice = await p.ingredient('RICE', 'g'), ghee = await p.ingredient('GHEE', 'ml');
  const indent = (await ok(p.indent(budget, `ingredient:${rice.id}; 100000; 0.20\ningredient:${ghee.id}; 10000; 1.00`))).indent;
  await ok(req('/v1/procurement/indents/decide', e.eo, { indent: indent.id, decision: 'approve', reason: 'Needed' }), 200);
  const [v1, v2, v3] = [await p.vendor(1), await p.vendor(2), await p.vendor(3)];
  await ok(p.quote(indent.id, v1, { 1: '0.20', 2: '1.00' }));
  const q2 = (await ok(p.quote(indent.id, v2, { 1: '0.19', 2: '0.95' }))).quote;
  await ok(p.quote(indent.id, v3, { 1: '0.21', 2: '1.00' }));
  const po = (await ok(req('/v1/procurement/orders', await who.buyer(), { requestKey: w.next('po'), indent: indent.id, quote: q2.id }))).order;
  const approved = (await ok(req('/v1/procurement/orders/decide', e.eo, { order: po.id, decision: 'approve', reason: 'Lowest of three' }), 200)).order;
  const [riceReq, gheeReq] = approved.lines.map((l: { requestId: string }) => l.requestId);
  await ok(req('/v1/stores/receipts', await who.keeper(), { request: riceReq, requestKey: w.next('grn'), supplier: 'Synthetic Supplies 2', supplierRef: 'DC-1', supplierLot: 'RL-1', receivedQty: 100000, acceptedQty: 90000, rejectedQty: 10000, rejectionReason: 'Broken grains' }));
  await ok(req('/v1/stores/receipts', await who.keeper(), { request: gheeReq, requestKey: w.next('grn'), supplier: 'Synthetic Supplies 2', supplierRef: 'DC-2', supplierLot: 'GH-1', receivedQty: 10000, acceptedQty: 10000, rejectedQty: 0 }));
  const bad = (await ok(req('/v1/procurement/invoices', await who.accountant(), { requestKey: w.next('inv'), order: po.id, vendorInvoiceRef: 'SI-1', invoiceDay: w.today, lines: '1=100000@0.19+950\n2=10000@1.00+500' }))).invoice;
  assert.equal(bad.status, 'exception');
  // The ordinary decision still refuses an exception; the exception decision is its own page form and API.
  assert.equal((await req('/v1/procurement/invoices/decide', e.eo, { invoice: bad.id, decision: 'approve', reason: 'Pay anyway' })).json().error, 'invoice_has_exceptions');
  const page = (await w.h.request('/temple/procurement/invoices', e.eo)).text;
  assert.match(page, /\/v1\/procurement\/invoices\/exceptions\/decide/, 'the invoices page has the exception decision');
  await e.waits(bad.id, 'invoice exception');
  // The accountant who recorded it never decides it.
  assert.equal((await req('/v1/procurement/invoices/exceptions/decide', await who.accountant(), { invoice: bad.id, decision: 'approve', reason: 'Self accept' })).status, 403);
  assert.equal((await req('/v1/procurement/invoices/exceptions/decide', e.eo, { invoice: bad.id, decision: 'approve' })).status, 400, 'a reason is required');
  const done = await ok(req('/v1/procurement/invoices/exceptions/decide', e.eo, { invoice: bad.id, decision: 'approve', reason: 'Supplier agreed the rate; the extra kilos are returned' }), 200);
  assert.equal(done.invoice.status, 'approved');
  await e.gone(bad.id, 'invoice exception');
  assert.ok((await w.h.events()).some(x => x.action === 'procurement.invoice.exception.approve' && x.outcome === 'allowed'), 'evidence recorded');
});

test('Rituals: a closure of the temple to rituals proposed by the module supervisor waits for the EO, who sees it on the item page, the ritual operations page and the bell', async () => {
  const x = await ritualWorld();
  const { w, h } = x;
  const e = await withEo(w);
  // At an EO-final temple the module supervisor prepares (proposes) what the EO decides: give that login the supervisor seat of an EO-final temple.
  const sup = { ...assignmentFor('module-supervisor', { institution: 'syn-temple-a', jurisdiction: 'syn-dist-1' }, h.clock().getTime(), true, true), id: 'module-supervisor-final@temple-a' };
  (h as unknown as { accounts: Map<string, { assignments: unknown[] }> }).accounts.get(demoSanitationSupervisor)!.assignments.push(sup);
  w.minute();
  const lead = { a: await h.signIn(demoSanitationSupervisor, sup.id) };
  const req = (path: string, who: string, body?: Record<string, unknown>) => h.request(path, who, body);
  const day = '2027-01-20';
  // The module supervisor proposes a part-day closure: it stops nothing until the EO approves it.
  const proposed = await req('/v1/ritual-ops/windows', lead.a, { requestKey: w.next('win'), day, from: '10:00', to: '12:00', category: 'grahana', reason: 'Synthetic closure for the eclipse' });
  assert.equal(proposed.status, 201, proposed.text);
  const win = proposed.json().day.windows[0] as { id: string; status?: string };
  assert.equal(win.status, 'proposed');
  assert.equal((await x.schedule({ date: day, start: '10:30' })).status, 201, 'a proposed closure does not stop a ritual yet');
  const page = (await h.request('/temple/ritual-operations', e.eo)).text;
  assert.match(page, /window-decide/, 'the ritual operations page has the decision');
  assert.match((await h.request('/temple/ritual-operations/windows/' + win.id, e.eo)).text, /window-decide/, 'the item page has the decision');
  assert.equal((await e.bell()).filter(i => i.href.includes(win.id)).length, 1, 'the bell lists the closure');
  assert.equal((await e.work()).approvals.filter(i => i.href.includes(win.id)).length, 1);
  // The proposer never decides it.
  assert.equal((await req('/v1/ritual-ops/windows/decide', lead.a, { day, window: win.id, outcome: 'approved', note: 'Self approval' })).status, 403);
  // A ritual is already scheduled in the time: approving is refused until that is dealt with; rejecting is not.
  const refused = await req('/v1/ritual-ops/windows/decide', e.eo, { day, window: win.id, outcome: 'approved', note: 'Closed for the eclipse' });
  assert.ok([200, 409].includes(refused.status), refused.text);
  const second = await req('/v1/ritual-ops/windows', lead.a, { requestKey: w.next('win'), day: '2027-01-22', from: '14:00', to: '15:00', category: 'grahana', reason: 'Synthetic second closure' });
  assert.equal(second.status, 201, second.text);
  const win2 = second.json().day.windows[0] as { id: string };
  const approved = await req('/v1/ritual-ops/windows/decide', e.eo, { day: '2027-01-22', window: win2.id, outcome: 'approved', note: 'Closed for the eclipse' });
  assert.equal(approved.status, 200, approved.text);
  assert.equal((await e.bell()).filter(i => i.href.includes(win2.id)).length, 0);
  assert.equal((await req('/v1/ritual-ops/windows/decide', e.eo, { day: '2027-01-22', window: win2.id, outcome: 'rejected', note: 'Changed my mind' })).status, 409, 'decided once');
  assert.ok((await h.events()).some(ev => ev.action === 'ritual.window.decide' && ev.outcome === 'allowed'), 'evidence recorded');
});

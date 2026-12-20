// EO approvals are visible, part B (2026-12-20): prasada and meals (rates, held online refunds, room blocks) and procurement (purchase requests, stock
// adjustments, vendor checks, tender sanction and award, works bills). For each approval a worker or administrator raises, the Executive Officer of an
// EO-final temple finds the Approve control on the item, the item in the module's own page and in the approval bell, and can really decide it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoAssetCustodian, demoContractor, demoFinanceApprover, demoLogin, demoMaintenanceSupervisor, demoWorksCertifier } from '../dev/demo.ts';
import { encodeJpeg } from '../src/receipt-image-process.ts';
import { assignmentFor } from '../dev/roster.ts';
import { eoWorld } from './eo-world.ts';
import { procurementWorld } from './procurement-world.ts';
import { tendersWorld } from './tenders-world.ts';

type World = Awaited<ReturnType<typeof eoWorld>>;
const inBell = async (w: World, id: string) => (await w.bell()).filter(x => x.href.includes(id));
const inWork = async (w: World, id: string) => (await w.work()).approvals.filter(x => x.href.includes(id));

test('Rooms: a room rate and a room block raised by the temple officer wait in the EO\'s page and bell, and the EO can decide them', async () => {
  const w = await eoWorld();
  const { h, ok, eo } = w;
  const { paid } = await w.rooms('a', 3);
  // A new room rate, well above ₹50,000 a night is not realistic, so the rate is ordinary; the block has no amount.
  const rate = (await ok(w.proposeRate('a', 'accommodation', paid.id, '700'))).rate;
  const block = (await ok(h.request('/v1/accommodation/blocks', w.officer.a, { roomType: paid.id, from: w.day(1), to: w.day(3), units: 1, reason: 'Roof repair' }))).block;
  const page = await h.request('/temple/accommodation', eo);
  assert.equal(page.status, 200);
  assert.match(page.text, /rate-approve/, 'the room rate has Approve');
  assert.match(page.text, /block-approve/, 'the room block has Approve');
  assert.equal((await inBell(w, rate.id)).length, 1, 'rate in the bell');
  assert.equal((await inBell(w, block.id)).length, 1, 'block in the bell');
  assert.equal((await inWork(w, rate.id)).length, 1);
  assert.equal((await inWork(w, block.id)).length, 1);
  await ok(h.request('/v1/accommodation/blocks/decide', eo, { block: block.id, decision: 'approve', reason: 'Approved by the EO' }), 200);
  await ok(h.request('/v1/hospitality/rates/decide', eo, { rate: rate.id, decision: 'approve', reason: 'Approved by the EO' }), 200);
  assert.equal((await inBell(w, block.id)).length + (await inBell(w, rate.id)).length, 0);
});

test('Meals and prasada: a meal rate raised by the temple officer waits in the EO\'s page and bell, and the EO can approve it', async () => {
  const w = await eoWorld();
  const { h, ok, eo } = w;
  const free = (await ok(h.request('/v1/prasada/offerings', w.officer.a, { code: 'LADDU-EO', name: 'Laddu prasada', kind: 'prasada', unit: 'packet', charge: 'paid', perReservationLimit: 10 }))).offering;
  const rate = (await ok(w.proposeRate('a', 'prasada', free.id, '25'))).rate;
  const page = await h.request('/temple/prasada', eo);
  assert.equal(page.status, 200);
  assert.match(page.text, /rate-approve/, 'the meal rate has Approve');
  assert.equal((await inBell(w, rate.id)).length, 1);
  assert.equal((await inWork(w, rate.id)).length, 1);
  await ok(h.request('/v1/hospitality/rates/decide', eo, { rate: rate.id, decision: 'approve', reason: 'Approved by the EO' }), 200);
  assert.equal((await inBell(w, rate.id)).length, 0);
});

test('Held online refunds (room and meal): once the finance check is given the refund waits in the EO\'s accounts page and bell, and the EO can approve it', async () => {
  const w = await eoWorld();
  const { h, ok, eo } = w;
  const r = await w.rooms('a', 2);
  const b = (await ok(w.book('a', r.paid.id, { checkIn: w.day(1), checkOut: w.day(2), payment: { mode: 'online' } }))).booking;
  await ok(h.request('/v1/hospitality/payments/simulate', w.desk.a, { order: b.payment.orderId, outcome: 'captured' }), 200);
  await ok(h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: b.id, reason: 'Guest changed plans' }), 200);
  const finance = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  await ok(h.request('/v1/hospitality/payments/refund-check', finance, { order: b.payment.orderId }), 200);
  const page = await h.request('/temple/hospitality-accounts', eo);
  assert.equal(page.status, 200);
  assert.match(page.text, /hospitality-refund-approve|Approve and send refund/, 'the held refund has Approve');
  assert.equal((await inBell(w, b.payment.orderId)).length, 1, 'the held refund is in the bell');
  await ok(h.request('/v1/hospitality/payments/refund-decide', eo, { order: b.payment.orderId, decision: 'approve' }), 200);
  assert.equal((await inBell(w, b.payment.orderId)).length, 0);
});

test('Counter refunds (room cancelled after a cash payment): the refund waits for the EO after the finance check, in the accounts page and the bell, and the EO can approve it', async () => {
  const w = await eoWorld();
  const { h, ok, eo } = w;
  const r = await w.rooms('a', 2);
  const accountant = await h.signIn((await import('../dev/demo.ts')).demoLogin, 'accountant@temple-a');
  const b = (await ok(w.book('a', r.paid.id, { checkIn: w.day(1), checkOut: w.day(2) }))).booking;
  await ok(h.request('/v1/accommodation/bookings/cancel', w.desk.a, { booking: b.id, reason: 'Guest changed plans' }), 200);
  const asked = await ok(h.request('/v1/hospitality/accounts/refunds/pay', accountant, { kind: 'booking', target: b.id, via: 'cash' }), 200);
  assert.equal(asked.awaitingApproval, true);
  const [approval] = await h.hospitalityStore.find('refundApprovals', { institution: w.temple('a') }, 10);
  const finance = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  await ok(h.request('/v1/refund-approvals/check', finance, { approval: approval.id }), 200);
  const page = await h.request('/temple/hospitality-accounts', eo);
  assert.match(page.text, /refund-approval-approve|Approve refund/, 'the counter refund has Approve');
  assert.equal((await inBell(w, approval.id)).length, 1, 'the counter refund is in the bell');
  await ok(h.request('/v1/refund-approvals/decide', eo, { approval: approval.id, decision: 'approve' }), 200);
  assert.equal((await inBell(w, approval.id)).length, 0);
});

test('Printed slips: a reprint of a room slip and of a meal coupon asked by the desk waits on the item, in the module page and in the EO\'s bell, and the EO can approve it', async () => {
  const w = await eoWorld();
  const { h, ok, eo } = w;
  const r = await w.rooms('a', 2);
  const b = (await ok(w.book('a', r.paid.id))).booking;
  await ok(h.request('/v1/hospitality/slips/print', w.desk.a, { kind: 'booking', target: b.id, counter: 'syn-counter-01', printer: 'syn-printer-01', requestKey: 'slip-key-000001' }));
  const k = await w.kitchenSetup('a', 10);
  const c = (await ok(w.issue(k.paidSlot.id, 2, { payment: { mode: 'cash' } }, w.cashier))).coupon;
  await h.stepUp(w.cashier, 'print:syn-counter-01');
  await ok(h.request('/v1/hospitality/slips/print', w.cashier, { kind: 'coupon', target: c.id, printer: 'syn-printer-01', requestKey: 'cpn-key-000001' }));
  const rb = (await ok(h.request('/v1/hospitality/slips/reprints', w.desk.a, { kind: 'booking', target: b.id, reason: 'Guest lost the slip' }))).reprint;
  const rc = (await ok(h.request('/v1/hospitality/slips/reprints', w.cashier, { kind: 'coupon', target: c.id, reason: 'Printer smudged the number' }))).reprint;
  assert.match((await h.request('/temple/accommodation/bookings/' + b.id, eo)).text, /slip-reprint-approve/, 'item page: room slip reprint has Approve');
  assert.match((await h.request('/temple/prasada/coupons/' + c.id, eo)).text, /slip-reprint-approve/, 'item page: coupon reprint has Approve');
  assert.equal((await inBell(w, rb.id)).length, 1, 'room slip reprint in the bell');
  assert.equal((await inBell(w, rc.id)).length, 1, 'coupon reprint in the bell');
  await ok(h.request('/v1/hospitality/slips/reprints/decide', eo, { reprint: rb.id, outcome: 'approved', reason: 'Checked' }), 200);
  await ok(h.request('/v1/hospitality/slips/reprints/decide', eo, { reprint: rc.id, outcome: 'approved', reason: 'Checked' }), 200);
  assert.equal((await inBell(w, rb.id)).length + (await inBell(w, rc.id)).length, 0);
});

// The EO of an EO-final temple, signed in on top of a world that was not built with eoWorld (procurement, tenders): the same seat as eo-world.ts.
async function withEo(w: Pick<World, 'h' | 'minute'>) {
  const account = (w.h as unknown as { accounts: Map<string, { assignments: unknown[] }> }).accounts.get(demoApprover);
  assert.ok(account);
  const seat = { ...assignmentFor('executive-officer', { institution: 'syn-temple-a', jurisdiction: 'syn-dist-1' }, w.h.clock().getTime(), true, true), id: 'executive-officer-final@temple-a' };
  account.assignments.push(seat);
  w.minute();
  let eo = await w.h.signIn(demoApprover, seat.id);
  // Sessions end when a test jumps the clock (tenders); sign in again.
  const relogin = async () => { w.minute(); eo = await w.h.signIn(demoApprover, seat.id); };
  const bell = async () => w.h.bell(eo);
  const work = async () => {
    const scope = (await w.h.request('/temple', eo)).text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    const r = await w.h.once('/temple/workload', eo, undefined, { 'x-work-scope': scope });
    assert.equal(r.status, 200);
    return r.json() as { approvals: { label: string; href: string; count: number }[] };
  };
  // The item shows up exactly once in the bell and in the desk's list.
  const waits = async (id: string, what: string) => {
    assert.equal((await bell()).filter(x => x.href.includes(id)).length, 1, what + ': in the bell');
    assert.equal((await work()).approvals.filter(x => x.href.includes(id)).length, 1, what + ': in the desk list');
  };
  const gone = async (id: string, what: string) => assert.equal((await bell()).filter(x => x.href.includes(id)).length, 0, what + ': gone from the bell once decided');
  return { get eo() { return eo; }, relogin, bell, work, waits, gone };
}

test('Procurement: a budget, an indent, an order, a bill and a contractor onboarding above ₹50,000 wait in the EO\'s procurement page and bell, and the EO can decide each', async () => {
  const p = await procurementWorld({ procurement: ['a'] });
  const { req, ok, who, w } = p;
  const e = await withEo(w);
  const page = async (path: string) => (await w.h.request('/temple/procurement' + path, e.eo)).text;
  // Budget ₹3,00,000 recorded by the accountant.
  const budget = (await ok(req('/v1/procurement/budgets', await who.accountant(), { requestKey: w.next('bgt'), head: 'KITCHEN', name: 'Kitchen provisions', amount: 300000 }))).budget;
  await e.waits(budget.id, 'budget');
  assert.match(await page('/budgets'), /data-form="budget-decide"/);
  await ok(req('/v1/procurement/budgets/decide', e.eo, { budget: budget.id, decision: 'approve', reason: 'Allotment approved' }), 200);
  await e.gone(budget.id, 'budget');
  // Indent of ₹1,00,000 by the kitchen lead.
  const rice = await p.ingredient('RICE', 'g'), ghee = await p.ingredient('GHEE', 'ml');
  const indent = (await ok(p.indent(budget.id, `ingredient:${rice.id}; 400000; 0.20\ningredient:${ghee.id}; 20000; 1.00`))).indent;
  assert.ok(indent.estimateMinor > 5_000_000);
  await e.waits(indent.id, 'indent');
  assert.match(await page('/indents'), /data-form="indent-decide"/);
  await ok(req('/v1/procurement/indents/decide', e.eo, { indent: indent.id, decision: 'approve', reason: 'Needed for the month' }), 200);
  await e.gone(indent.id, 'indent');
  // Three quotations, the order prepared by the buyer.
  const [v1, v2, v3] = [await p.vendor(1), await p.vendor(2), await p.vendor(3)];
  await ok(p.quote(indent.id, v1, { 1: '0.20', 2: '1.00' }));
  const q2 = (await ok(p.quote(indent.id, v2, { 1: '0.19', 2: '0.95' }))).quote;
  await ok(p.quote(indent.id, v3, { 1: '0.21', 2: '1.00' }));
  const po = (await ok(req('/v1/procurement/orders', await who.buyer(), { requestKey: w.next('po'), indent: indent.id, quote: q2.id }))).order;
  assert.ok(po.grossMinor > 5_000_000);
  await e.waits(po.id, 'order');
  assert.match(await page('/indents'), /data-form="order-decide"/);
  const approved = (await ok(req('/v1/procurement/orders/decide', e.eo, { order: po.id, decision: 'approve', reason: 'Lowest of three quotations' }), 200)).order;
  await e.gone(po.id, 'order');
  // Goods received, the accountant records the bill, which matches; the EO approves payment.
  const [riceReq, gheeReq] = approved.lines.map((l: { requestId: string }) => l.requestId);
  await ok(req('/v1/stores/receipts', await who.keeper(), { request: riceReq, requestKey: w.next('grn'), supplier: 'Synthetic Supplies 2', supplierRef: 'DC-1', supplierLot: 'RL-1', receivedQty: 400000, acceptedQty: 400000, rejectedQty: 0 }));
  await ok(req('/v1/stores/receipts', await who.keeper(), { request: gheeReq, requestKey: w.next('grn'), supplier: 'Synthetic Supplies 2', supplierRef: 'DC-2', supplierLot: 'GH-1', receivedQty: 20000, acceptedQty: 20000, rejectedQty: 0 }));
  const inv = (await ok(req('/v1/procurement/invoices', await who.accountant(), { requestKey: w.next('inv'), order: po.id, vendorInvoiceRef: 'SI-1', invoiceDay: w.today, lines: '1=400000@0.19+3800\n2=20000@0.95+950' }))).invoice;
  assert.equal(inv.status, 'matched');
  assert.ok(inv.payableMinor > 5_000_000);
  await e.waits(inv.id, 'invoice');
  assert.match(await page('/invoices'), /data-form="invoice-decide"/);
  await ok(req('/v1/procurement/invoices/decide', e.eo, { invoice: inv.id, decision: 'approve', reason: 'Matched' }), 200);
  await e.gone(inv.id, 'invoice');
  // Contractor onboarding recorded by the buyer.
  const vendor = await p.vendor(4, 'a', 'services');
  const onb = (await ok(req('/v1/procurement/onboarding', await who.buyer(), { requestKey: w.next('onb'), vendor, pan: 'AAAPZ0000Z', gstin: '29AAAPZ0000Z1Z0', labourLicenceRef: 'LAB-SYN-0001', labourLicenceUntil: w.day(300),
    insuranceRef: 'INS-SYN-0001', insuranceUntil: w.day(300), bankAccount: '123456781234', ifsc: 'SYNB0000001' }))).onboarding;
  await e.waits(onb.id, 'onboarding');
  assert.match(await page('/onboarding'), /data-form="onboarding-decide"/);
  await ok(req('/v1/procurement/onboarding/decide', e.eo, { onboarding: onb.id, decision: 'approve', reason: 'Documents in order' }), 200);
  await e.gone(onb.id, 'onboarding');
  // The module page's own list: the count of waiting items on the board equals what the bell lists for this module.
  assert.equal((await e.work()).approvals.filter(x => x.href.startsWith('/temple/procurement')).length, 0);
});

test('Stores: a purchase request and a stock count adjustment wait in the EO\'s stores page and bell, and the EO can decide them', async () => {
  const w = await eoWorld({ activate: { prasada: [] } });
  const { h, ok, eo } = w;
  w.minute();
  await (w.setModule as (t: 'a', m: string, s: string) => Promise<void>)('a', 'procurement', 'active');
  const keeper = await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a');
  const maker = await h.signIn(demoLogin, 'executive-officer@temple-a');
  const post = (path: string, who: string, body: Record<string, unknown>) => h.request('/v1/stores/' + path, who, { requestKey: w.next('k'), ...body });
  const first = (await ok(post('requests', maker, { kind: 'electrical', item: 'LED bulb 9W', unit: 'piece', quantity: 40, purpose: 'Main hall lights', requiredBy: w.day(3) }))).request;
  await ok(h.request('/v1/stores/requests/decide', w.rateApprover.a, { request: first.id, decision: 'approve', reason: 'Synthetic decision' }), 200);
  const storesLot = (await ok(post('receipts', keeper, { request: first.id, supplier: 'Synthetic Electricals', supplierRef: 'BILL-9', receivedQty: 40, acceptedQty: 40, rejectedQty: 0 }))).receipt.storesLotId;
  // A purchase request, and a stock count whose difference needs approval.
  const request = (await ok(post('requests', maker, { kind: 'electrical', item: 'Brass lamp wicks', unit: 'piece', quantity: 5000, purpose: 'Temple lamps for the month', requiredBy: w.day(4) }))).request;
  const count = (await ok(post('counts', keeper, { storesLot, location: 'main', counted: 36, reason: 'Four bulbs broken' }))).movement;
  assert.equal(count.status, 'pending_approval');
  assert.match((await h.request('/temple/stores/requests/' + request.id, eo)).text, /request-approve/, 'the request page has Approve');
  const stores = (await h.request('/temple/stores', eo)).text;
  assert.match(stores, /count-approve/, 'the stores page has the count decision');
  assert.equal((await w.bell()).filter(x => x.href.includes(request.id)).length, 1, 'purchase request in the bell');
  assert.equal((await w.bell()).filter(x => x.href.includes(count.id)).length, 1, 'stock adjustment in the bell');
  assert.equal((await w.work()).approvals.filter(x => x.href.includes(request.id) || x.href.includes(count.id)).length, 2);
  await ok(h.request('/v1/stores/requests/decide', eo, { request: request.id, decision: 'approve', reason: 'Needed' }), 200);
  await ok(h.request('/v1/stores/counts/decide', eo, { movement: count.id, decision: 'approve', reason: 'Seen the broken bulbs' }), 200);
  assert.equal((await w.bell()).filter(x => x.href.includes(request.id) || x.href.includes(count.id)).length, 0);
});

test('Tenders: a vendor check, the estimate sanction and the award above ₹50,000 wait in the EO\'s tenders page and bell, and the EO can decide them', async () => {
  const t = await tendersWorld({ activate: { procurement: ['a'] } });
  const { req, ok, who, w } = t;
  const e = await withEo(w);
  const page = async (path = '') => (await w.h.request('/temple/tenders' + path, e.eo)).text;
  // A vendor registered by the officer waits for someone with sanction power who did not register it.
  const vendor = (await ok(req('/v1/tenders/vendors', await who.officer(), { requestKey: w.next('ven'), name: 'Synthetic Builders 9', registrationRef: 'SYN-REG-2099', city: 'Mysuru', categories: 'works' }))).vendor;
  assert.match(await page('/vendors/' + vendor.id), /vendor-verify/, 'the vendor page has the check');
  await e.waits(vendor.id, 'vendor');
  await ok(req('/v1/tenders/vendors/verify', e.eo, { vendor: vendor.id, outcome: 'verified', note: 'Papers checked' }), 200);
  await e.gone(vendor.id, 'vendor');
  // A tender above ₹50,000 routed for sanction: the EO sanctions the estimate.
  const tender = await t.create({ code: 'TND-1', items: 'PLINTH; Plinth repair; cum; 100; 2000\nPAINT; Wall painting; sqm; 100; 100' });
  assert.ok(tender.estimateMinor > 5_000_000);
  await ok(req('/v1/tenders/route', await who.officer(), { tender: tender.id }), 200);
  await e.waits(tender.id, 'tender sanction');
  assert.match(await page('/' + tender.id + '/lifecycle'), /tender-sanction|sanction/i);
  await ok(req('/v1/tenders/sanction', e.eo, { tender: tender.id, decision: 'approve', reason: 'Estimate checked' }), 200);
  await e.gone(tender.id, 'tender sanction');
  // Published, three bids, opened, evaluated: the award waits for the EO.
  await ok(req('/v1/tenders/publish', await who.officer(), { tender: tender.id }), 200);
  const live = await t.fresh(tender.id, await who.officer());
  const v = [await t.vendor(1), await t.vendor(2), await t.vendor(3)];
  const bids: { id: string }[] = [];
  for (const [i, f] of [1, 0.9, 1.1].entries()) bids.push((await ok(t.bid(live, v[i]!, f))).bid);
  await ok(t.open(live), 200);
  await e.relogin();
  await t.declare(live, [0, 1]);
  for (const b of bids) await t.evaluate(live, b.id, true, [0, 1]);
  await ok(req('/v1/tenders/evaluations/finalise', await who.panel(0, live.code), { tender: live.id }), 200);
  const detail = await w.h.request('/v1/tenders/detail?id=' + live.id, e.eo);
  assert.equal(detail.status, 200, detail.text);
  const view = detail.json();
  assert.equal(view.can.award, true, 'the service says the EO may sign the award');
  assert.match(await page('/' + live.id + '/award'), /tender-award/, 'the award page has the signing form');
  await e.waits(live.id, 'award');
  await ok(req('/v1/tenders/award', e.eo, { tender: live.id, decision: 'approve', reason: 'Lowest qualified bid' }), 200);
  await e.gone(live.id, 'award');
  assert.equal((await t.fresh(live.id, await who.officer())).status, 'awarded', 'the EO\'s signature completed the award');
});

test('Works contracts: a running bill and a contract change above ₹50,000 wait in the EO\'s tenders page and bell, and the EO can decide them', async () => {
  const t = await tendersWorld({ activate: { procurement: ['a'] } });
  const { req, ok, who, w } = t;
  const e = await withEo(w);
  const tender = await t.create({ code: 'TND-1', items: 'PLINTH; Plinth repair; cum; 100; 2000\nPAINT; Wall painting; sqm; 100; 100' });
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
  let awarded = await t.fresh(live.id, await who.officer());
  assert.equal(awarded.status, 'awarded');
  const c = await t.contract(awarded);
  await ok(req('/v1/works/contracts/accept', await who.vendor(1, awarded.code), { contract: c.id, signatory: 'Synthetic Builders 2', signRef: 'SIGN-SYN-0001' }), 200);
  await ok(req('/v1/works/contracts/execute', await who.signer(1, awarded.code), { contract: c.id, reason: 'Synthetic execution' }), 200);
  await t.at(t.day(10), '11:00');
  await e.relogin();
  const code = awarded.code;
  const live2 = (await t.contractView(c.id, await who.officer())).contract;
  for (const m of live2.milestones) {
    await ok(req('/v1/works/milestones/progress', await who.engineer(), { contract: c.id, milestone: m.id, progress: 100, note: 'Synthetic site progress' }), 200);
    await ok(req('/v1/works/milestones/claim', await who.vendor(1, code), { contract: c.id, milestone: m.id }), 200);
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
  const drawer = await w.h.request('/temple/tenders/contracts/' + c.id + '/bills', e.eo);
  assert.match(drawer.text, /bill-approve|bill-decide/, 'the bill drawer has Approve');
  await e.waits(bill.id, 'works bill');
  await ok(req('/v1/works/bills/decide', e.eo, { bill: bill.id, decision: 'approve', reason: 'Measured and certified' }), 200);
  await e.gone(bill.id, 'works bill');
  // A change of time proposed by the procurement officer on the same contract.
  const change = (await ok(req('/v1/works/amendments', await who.officer(), { contract: c.id, requestKey: w.next('amd'), kind: 'time', newEndDay: t.day(150), reason: 'Rain delay on site' }))).amendment;
  await e.relogin();
  assert.match((await w.h.request('/temple/tenders/contracts/' + c.id + '/amendments', e.eo)).text, /amendment-decide|amend.*decide|Approve/i, 'the change drawer has Approve');
  await e.waits(change.id, 'contract change');
  await ok(req('/v1/works/amendments/decide', e.eo, { amendment: change.id, decision: 'approve', reason: 'Delay accepted' }), 200);
  await e.gone(change.id, 'contract change');
});

test('Maintenance bills: a contractor\'s repair bill above ₹50,000 waits in the EO\'s procurement page and bell once verified, and the EO can approve it', async () => {
  const w = await eoWorld({ activate: { accommodation: [], prasada: [] } });
  const { h, ok, eo } = w;
  const p = await h.request('/v1/hospitality/module/propose', w.operator, { temple: w.temple('a'), module: 'maintenance', state: 'active', reason: 'Synthetic maintenance billing activation' });
  assert.equal(p.status, 201, p.text);
  await ok(h.request('/v1/hospitality/module/decide', w.approver, { change: p.json().change.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  w.minute();
  const clerk = await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a');
  const supervisor = await h.signIn(demoMaintenanceSupervisor, 'maintenance-supervisor@temple-a');
  const contractor = await h.signIn(demoContractor, 'works-contractor@temple-a');
  w.minute();
  const certifier = await h.signIn(demoWorksCertifier, 'works-certifier@temple-a');
  const jpeg = (seed: number) => encodeJpeg({ width: 320, height: 240, rgb: Uint8Array.from({ length: 320 * 240 * 3 }, (_, i) => ((Math.floor(i / 3) % 320) * 255 / 320 + seed * 37) & 255) }, 85);
  const asset = (await ok(h.request('/v1/assets/register', clerk, { requestKey: w.next('ast'), name: 'Kitchen refrigerator', category: 'kitchen-equipment', location: 'Main kitchen',
    condition: 'good', make: 'Synthetic Cool 450L', serialNumber: 'SYN-FR-000001' }))).asset;
  await ok(h.request('/v1/assets/custody', clerk, { asset: asset.id, custodian: 'demo-operator', reason: 'Kitchen lead uses it daily' }), 200);
  await h.raw('/v1/assets/evidence?purpose=fault&asset=' + asset.id, w.kitchen, jpeg(2));
  const order = (await ok(h.request('/v1/assets/faults', w.kitchen, { asset: asset.id, requestKey: w.next('wo'), description: 'Not cooling below 10 degrees since morning', severity: 'high' }))).workOrder;
  await ok(h.request('/v1/assets/work-orders/assign', supervisor, { workOrder: order.id, assignee: 'demo-contractor|works-contractor@temple-a' }), 200);
  await h.raw('/v1/assets/evidence?purpose=repair&workOrder=' + order.id, contractor, jpeg(3));
  await ok(h.request('/v1/assets/work-orders/repair', contractor, { workOrder: order.id, summary: 'Replaced the thermostat and recharged the gas', conditionAfter: 'good' }), 200);
  await ok(h.request('/v1/assets/work-orders/sign-off', certifier, { workOrder: order.id, decision: 'approve', note: 'Checked: cooling to 4 degrees' }), 200);
  const bill = (await ok(h.request('/v1/maintenance/bills', contractor, { workOrder: order.id, requestKey: w.next('mb'), vendorInvoiceRef: 'INV-SYN-COOL-1', labour: 40000, materials: 20000 }))).bill;
  assert.ok(bill.payableMinor > 5_000_000);
  await ok(h.request('/v1/maintenance/bills/verify', supervisor, { bill: bill.id, note: 'Matches the repair record' }), 200);
  w.minute();
  const eoNow = await h.signIn(demoApprover, w.seat.id);
  const page = await h.request('/temple/assets/bills', eoNow);
  assert.match(page.text, /maint-bill-decide/, 'the bills page has Approve');
  assert.equal((await w.bell(eoNow)).filter(x => x.href.includes(bill.id)).length, 1, 'the maintenance bill is in the bell');
  await ok(h.request('/v1/maintenance/bills/decide', eoNow, { bill: bill.id, decision: 'approve', reason: 'Verified' }), 200);
  assert.equal((await w.bell(eoNow)).filter(x => x.href.includes(bill.id)).length, 0);
});

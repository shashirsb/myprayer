// GK-1 for the whole module (Shashi 2026-12-19): everything the stores and the priced purchase path do for kitchen ingredients also works for
// other goods (bulbs, pooja items...), at a temple with no kitchen module at all. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin, demoSecondCustodian } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import { procurementWorld } from './procurement-world.ts';

test('goods at a temple without prasada: check, return, transfer, count and hand out all work under the procurement module', async () => {
  const w = await hospitalityWorld({ activate: { prasada: [] } });
  w.minute();
  await (w.setModule as (t: 'a', m: string, s: string) => Promise<void>)('a', 'procurement', 'active');
  const keeper = await w.h.signIn(demoLogin, 'asset-custodian@temple-a');
  const keeper2 = await w.h.signIn(demoSecondCustodian, 'asset-custodian@temple-a');
  const eo = await w.h.signIn(demoLogin, 'executive-officer@temple-a');
  const post = (path: string, who: string, body: Record<string, unknown>) => w.h.request('/v1/stores/' + path, who, { requestKey: w.next('k'), ...body });
  const r = (await w.ok(post('requests', eo, { kind: 'electrical', item: 'LED bulb 9W', unit: 'piece', quantity: 40, purpose: 'Main hall lights', requiredBy: w.day(3) }))).request;
  await w.ok(w.h.request('/v1/stores/requests/decide', w.rateApprover.a, { request: r.id, decision: 'approve', reason: 'Synthetic decision' }), 200);
  const storesLot = (await w.ok(post('receipts', keeper2, { request: r.id, supplier: 'Synthetic Electricals', supplierRef: 'BILL-9', receivedQty: 40, acceptedQty: 40, rejectedQty: 0 }))).receipt.storesLotId;
  // Quality check: someone who may raise requests and did not receive the goods; a storekeeper has no power to check.
  assert.equal((await post('qc', keeper, { storesLot, result: 'held', note: 'Two boxes look wet' })).status, 403);
  await w.ok(post('qc', eo, { storesLot, result: 'held', note: 'Two boxes look wet' }));
  assert.equal((await post('issues', keeper, { storesLot, quantity: 1, handedTo: 'Electrician Ravi' })).json().error, 'stores_lot_qc_hold');
  const held = (await w.h.request('/temple/stores', eo)).text;
  assert.match(held, /It cannot be handed out until it is checked again/); assert.doesNotMatch(held, /It cannot go to the kitchen/);
  assert.match((await w.h.request('/temple/stores/lots/' + storesLot, eo)).text, /data-form="qc-record"/);
  assert.doesNotMatch((await w.h.request('/temple/stores/lots/' + storesLot, keeper2)).text, /data-form="qc-record"/);
  await w.ok(post('qc', eo, { storesLot, result: 'passed', note: 'Dry and working' }));
  // Return, transfer between stores, stock count with an approved difference.
  await w.ok(post('returns', keeper, { storesLot, quantity: 2, reason: 'Wrong wattage' }));
  const t = (await w.ok(post('transfers', keeper, { storesLot, quantity: 8, from: 'main', to: 'annexe' }))).movement;
  await w.ok(w.h.request('/v1/stores/transfers/receive', keeper2, { movement: t.id }), 200);
  const c = (await w.ok(post('counts', keeper, { storesLot, location: 'annexe', counted: 7, reason: 'One bulb broken' }))).movement;
  await w.ok(w.h.request('/v1/stores/counts/decide', w.rateApprover.a, { movement: c.id, decision: 'approve', reason: 'Seen the broken bulb' }), 200);
  await w.ok(post('issues', keeper, { storesLot, quantity: 30, handedTo: 'Electrician Ravi, main hall' }));
  await w.ok(post('issues', keeper, { storesLot, quantity: 7, location: 'annexe', handedTo: 'Annexe caretaker' }));
  const v = await w.ok(w.h.request('/v1/stores', keeper), 200);
  assert.equal(v.recon[0].ok, true, JSON.stringify(v.recon[0].checks));
  assert.deepEqual([v.recon[0].accepted, v.recon[0].onHand, v.recon[0].issued, v.recon[0].returned, v.recon[0].countAdjustment], [40, 0, 37, 2, -1]);
  // The request is finished and the trace speaks of hand-outs, not cooking.
  assert.match((await w.h.request('/temple/stores/requests/' + r.id, keeper)).text, /Nothing from this request is left in stores/);
  const trace = (await w.h.request('/temple/stores/lineage?ref=' + encodeURIComponent(r.number), keeper)).text;
  assert.match(trace, /Everything is accounted for/); assert.doesNotMatch(trace, /Cooked batches that used it|Every gram/);
});

test('a kitchen lot is still checked by the kitchen lead only, and still needs prasada', async () => {
  const p = await procurementWorld({ procurement: ['a'] });
  const { w, req, ok, who } = p;
  const rice = await p.ingredient('RICE', 'g');
  const r = (await ok(req('/v1/stores/requests', await who.kitchen(), { requestKey: w.next('pr'), ingredient: rice.id, quantity: 100, purpose: 'Lunch for the day', requiredBy: w.day(3) }))).request;
  await ok(req('/v1/stores/requests/decide', await who.approver(), { request: r.id, decision: 'approve', reason: 'Synthetic decision' }), 200);
  const storesLot = (await ok(req('/v1/stores/receipts', await who.keeper(), { request: r.id, requestKey: w.next('grn'), supplier: 'Synthetic Mills', supplierRef: 'B-1', supplierLot: 'RL-1', receivedQty: 100, acceptedQty: 100, rejectedQty: 0 }))).receipt.storesLotId;
  assert.equal((await req('/v1/stores/qc', await who.exec(), { storesLot, requestKey: w.next('qc'), result: 'passed', note: 'Looks good' })).status, 403);
  await (w.setModule as (t: 'a', m: string, s: string) => Promise<void>)('a', 'prasada', 'suspended');
  assert.equal((await req('/v1/stores/issues', await who.keeper(), { storesLot, requestKey: w.next('iss'), quantity: 1 })).json().error, 'prasada_module_not_active');
});

test('a priced order buys ingredients and other goods together, from the request to the paid bill', async () => {
  const p = await procurementWorld({ procurement: ['a'] });
  const { w, req, ok, who } = p;
  const budgetId = await p.budget(40000), rice = await p.ingredient('RICE', 'g');
  const refused = async (line: string) => (await p.indent(budgetId, line)).json().error;
  assert.equal(await refused('goods:jewels; 1; 10; Ring; piece'), 'invalid_kind');
  assert.equal(await refused('goods:electrical; 1; 10'), 'goods_name_required');
  assert.equal(await refused('goods:electrical; 1; 10; LED bulb 9W; tonne'), 'invalid_unit');
  assert.equal(await refused('goods:electrical; 0; 10; LED bulb 9W; piece'), 'invalid_line');
  assert.equal(await refused('goods:electrical; 1; 10; LED bulb 9W; piece\ngoods:electrical; 2; 10; led  BULB 9w; piece'), 'duplicate_line');
  const form = (await req('/temple/procurement/indents', await who.kitchen())).text;
  assert.match(form, /goods:electrical/); assert.match(form, /data-units=/);
  const indent = (await ok(p.indent(budgetId, `ingredient:${rice.id}; 1000; 0.20\ngoods:electrical; 40; 90; LED bulb 9W; piece`))).indent;
  assert.deepEqual(indent.lines[1].goods, { kind: 'electrical' }); assert.equal(indent.estimateMinor, 20000 + 360000);
  await p.approveIndent(indent.id);
  const q = (await ok(p.quote(indent.id, await p.vendor(1), { 1: '0.20', 2: '90' }))).quote;
  const po = (await ok(req('/v1/procurement/orders', await who.buyer(), { requestKey: w.next('po'), indent: indent.id, quote: q.id }))).order;
  const approved = (await ok(req('/v1/procurement/orders/decide', await who.approver(), { order: po.id, decision: 'approve', reason: 'Within the budget' }), 200)).order;
  const [riceReq, bulbReq] = approved.lines.map((l: { requestId: string }) => l.requestId);
  assert.ok(bulbReq, 'the goods line opened a stores request');
  // A bill before the delivery does not match.
  const early = (await ok(req('/v1/procurement/invoices', await who.accountant(), { requestKey: w.next('inv'), order: po.id, vendorInvoiceRef: 'E-1', invoiceDay: w.today, lines: '2=40@90+180' }))).invoice;
  assert.equal(early.status, 'exception');
  const grn = (request: string, extra: Record<string, unknown>) => who.keeper().then(k => ok(req('/v1/stores/receipts', k, { request, requestKey: w.next('grn'), supplier: 'Synthetic Supplies 1', supplierRef: 'DC-77', rejectedQty: 0, ...extra })));
  const bulbs = (await grn(bulbReq, { receivedQty: 40, acceptedQty: 40 })).receipt;
  assert.deepEqual(bulbs.goods, { kind: 'electrical' });
  await grn(riceReq, { supplierLot: 'RL-7', receivedQty: 1000, acceptedQty: 1000 });
  // The order knows what stores accepted, so the accountant is asked for the bill.
  const board = await ok(req('/v1/procurement', await who.accountant()), 200);
  assert.deepEqual(board.orders.find((o: { id: string }) => o.id === po.id).lines.map((l: { acceptedQty: number }) => l.acceptedQty), [1000, 40]);
  assert.match((await req('/temple/procurement', await who.accountant())).text, new RegExp(`data-work="bill:${indent.number}"`));
  const tax = approved.lines.map((l: { taxMinor: number }) => l.taxMinor / 100);
  const inv = (await ok(req('/v1/procurement/invoices', await who.accountant(), { requestKey: w.next('inv'), order: po.id, vendorInvoiceRef: 'E-2', invoiceDay: w.today, lines: `1=1000@0.20+${tax[0]}\n2=40@90+${tax[1]}` }))).invoice;
  assert.equal(inv.status, 'matched', JSON.stringify(inv.lines));
  const dec = await ok(req('/v1/procurement/invoices/decide', await who.finance(), { invoice: inv.id, decision: 'approve', reason: 'Matches the order' }), 200);
  assert.equal(dec.journal.lines.find((l: { account: string }) => l.account === '1310-DEMO').debitMinor, 380000);
  await ok(req('/v1/procurement/invoices/release', await who.accountant(), { invoice: inv.id }), 200);
  // Bulbs are handed out, never sent to the kitchen.
  const out = await ok(req('/v1/stores/issues', await who.keeper(), { storesLot: bulbs.storesLotId, requestKey: w.next('iss'), quantity: 40, handedTo: 'Electrician Ravi' }));
  assert.equal(out.issue.destination, 'handout'); assert.equal(out.kitchenLot, null);
});

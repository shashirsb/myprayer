// Red Team Phase 7: amending an approved purchase order (reduce a line not yet received): proposed by the buyer, approved by a different person, a new revision, the budget commitment
// released by the difference, the purchase request reduced; never below what was received. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { procurementWorld } from './procurement-world.ts';

test('order amendment: independent approval, new revision, budget released, request reduced, cannot go below received, cannot increase', async () => {
  const p = await procurementWorld({ procurement: ['a'] });
  const { req, ok, who, w } = p;
  const budgetId = await p.budget(40000);
  const rice = await p.ingredient('RICE', 'g');
  const v1 = await p.vendor(1);
  const indent = (await ok(p.indent(budgetId, `ingredient:${rice.id}; 100000; 0.20`))).indent;
  await p.approveIndent(indent.id);
  const q = (await ok(p.quote(indent.id, v1, { 1: '0.20' }))).quote;
  const po = (await ok(req('/v1/procurement/orders', await who.buyer(), { requestKey: w.next('po'), indent: indent.id, quote: q.id }))).order;
  const approved = (await ok(req('/v1/procurement/orders/decide', await who.approver(), { order: po.id, decision: 'approve', reason: 'Within the budget' }), 200)).order;
  const before = (await ok(req('/v1/procurement', await who.accountant()), 200)).budgets.find((b: { id: string }) => b.id === budgetId).committedMinor;
  assert.equal(before, approved.grossMinor);
  // Only the buyer proposes; it must reduce; a reason is needed.
  const amend = async (quantity: number, reason = 'The temple needs less this month', who_ = who.buyer) => req('/v1/procurement/orders/amend', await who_(), { order: po.id, line: 1, quantity, reason });
  assert.equal((await amend(50000, 'The temple needs less this month', who.kitchen)).status, 403);
  assert.equal((await amend(100000)).json().error, 'amendment_must_reduce');
  assert.equal((await amend(50000, 'no')).json().error, 'reason_required');
  const proposed = (await ok(amend(60000), 200)).order;
  assert.equal(proposed.amendments[0].status, 'pending');
  assert.equal((await amend(50000)).json().error, 'amendment_already_pending');
  // The proposer cannot approve; the approver can.
  assert.equal((await req('/v1/procurement/orders/amend/decide', await who.buyer(), { order: po.id, decision: 'approve', reason: 'Self' })).status, 403);
  const done = (await ok(req('/v1/procurement/orders/amend/decide', await who.approver(), { order: po.id, decision: 'approve', reason: 'Agreed with the supplier' }), 200)).order;
  assert.equal(done.revision, 2);
  assert.equal(done.lines[0].quantity, 60000);
  assert.equal(done.grossMinor, approved.grossMinor + proposed.amendments[0].deltaGrossMinor);
  const board = await ok(req('/v1/procurement', await who.accountant()), 200);
  assert.equal(board.budgets.find((b: { id: string }) => b.id === budgetId).committedMinor, done.grossMinor);
  // A receipt of 60,000 completes the (reduced) request; the amendment history is kept.
  const reqId = done.lines[0].requestId;
  await ok(req('/v1/stores/receipts', await who.keeper(), { request: reqId, requestKey: w.next('grn'), supplier: 'Synthetic Supplies', supplierRef: 'DC-AM-1', supplierLot: 'AM-1', receivedQty: 60000, acceptedQty: 60000, rejectedQty: 0 }));
  const after = (await ok(req('/v1/procurement/order?id=' + po.id, await who.accountant()), 200));
  assert.ok(JSON.stringify(after).includes('amendments'));
  // Cannot go below what was received, and a rejected amendment changes nothing.
  assert.equal((await amend(40000)).json().error, 'below_received_or_invoiced');
  assert.equal((await amend(60000)).json().error, 'amendment_must_reduce');
});

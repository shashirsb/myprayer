// Pre-GCP batch 4, M07-01 and M07-03: budget heads, multi-line indents, quotations, priced purchase orders under budget and authority, goods
// receipt through the existing stores path, supplier invoices with the three-way match, exceptions, approval, simulated payment and journal.
// RBAC and independence refusals, the module gate, temple isolation, retries and evidence. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { procurementWorld } from './procurement-world.ts';

test('M07-01/M07-03: indent → quotations → priced order → receipt → three-way matched invoice → payment, with journal and budget', async () => {
  const p = await procurementWorld({ procurement: ['a'] });
  const { req, ok, who, w } = p;
  // The module gate: temple B has not activated procurement.
  assert.equal((await req('/v1/procurement/budgets', await who.accountant('b'), { requestKey: w.next('bgt'), head: 'KITCHEN', name: 'Kitchen', amount: 1000 })).json().error, 'procurement_module_not_active');

  // Budget head: recorded by the accountant, approved by a different person within their instrument (₹50,000); above it is refused.
  const big = (await ok(req('/v1/procurement/budgets', await who.accountant(), { requestKey: w.next('bgt'), head: 'WORKS', name: 'Large works head', amount: 600000 }))).budget;
  assert.equal((await req('/v1/procurement/budgets/decide', await who.approver(), { budget: big.id, decision: 'approve', reason: 'Above my instrument' })).status, 403);
  const budgetId = await p.budget(40000);
  const rice = await p.ingredient('RICE', 'g'), ghee = await p.ingredient('GHEE', 'ml');

  // Indent of two lines (estimate ₹30,000); validation; the raiser cannot approve their own indent; the approver can.
  assert.equal((await p.indent(budgetId, `ingredient:${rice.id}; 0; 0.20`)).json().error, 'invalid_line');
  assert.equal((await p.indent(big.id, `ingredient:${rice.id}; 1000; 0.20`)).json().error, 'budget_not_approved');
  const selfIndent = (await ok(p.indent(budgetId, `ingredient:${rice.id}; 1000; 0.20`, 'a', who.exec))).indent;
  assert.equal((await req('/v1/procurement/indents/decide', await who.selfApprover(), { indent: selfIndent.id, decision: 'approve', reason: 'My own indent' })).json().error, 'self_review_refused');
  const indent = (await ok(p.indent(budgetId, `ingredient:${rice.id}; 100000; 0.20\ningredient:${ghee.id}; 10000; 1.00`))).indent;
  assert.equal(indent.estimateMinor, 3000000);
  assert.equal((await req('/v1/procurement/indents/decide', await who.kitchen(), { indent: indent.id, decision: 'approve', reason: 'No power' })).status, 403);
  await p.approveIndent(indent.id);

  // Quotations from three verified goods vendors; validation and one quote per vendor.
  const [v1, v2, v3] = [await p.vendor(1), await p.vendor(2), await p.vendor(3)];
  assert.equal((await p.quote(indent.id, v1, { 1: '0.20' })).json().error, 'rates_required_for_every_line');
  const q1 = (await ok(p.quote(indent.id, v1, { 1: '0.20', 2: '1.00' }))).quote;
  assert.equal((await p.quote(indent.id, v1, { 1: '0.19', 2: '1.00' })).json().error, 'vendor_already_quoted');
  const q2 = (await ok(p.quote(indent.id, v2, { 1: '0.19', 2: '0.95' }))).quote;
  // With two quotations above the single-quote value the order is refused (PX-3 minimum three).
  assert.equal((await req('/v1/procurement/orders', await who.buyer(), { requestKey: w.next('po'), indent: indent.id, quote: q2.id })).json().error, 'not_enough_quotes');
  await ok(p.quote(indent.id, v3, { 1: '0.21', 2: '1.00' }));
  // Phase 7: a quotation needs the buyer's conflict-of-interest declaration; a declared interest is recorded and the order then needs a written justification.
  const v4 = await p.vendor(4);
  assert.equal((await req('/v1/procurement/quotes', await who.buyer(), { requestKey: w.next('qot'), indent: indent.id, vendor: v4, quoteRef: 'Q-SYN-DECL', validUntil: w.day(20), rates: { 1: '0.30', 2: '1.10' } })).json().error, 'conflict_declaration_required');
  const declared = (await ok(req('/v1/procurement/quotes', await who.buyer(), { requestKey: w.next('qot'), indent: indent.id, vendor: v4, quoteRef: 'Q-SYN-DECL', validUntil: w.day(20), rates: { 1: '0.30', 2: '1.10' }, conflict: 'My cousin works for this supplier' }))).quote;
  assert.deepEqual(declared.conflict, { declared: true, note: 'My cousin works for this supplier' });
  assert.equal((await req('/v1/procurement/orders', await who.buyer(), { requestKey: w.next('po'), indent: indent.id, quote: declared.id })).json().error, 'conflict_needs_justification');
  // Not the lowest without a justification is refused; the lowest is accepted.
  assert.equal((await req('/v1/procurement/orders', await who.buyer(), { requestKey: w.next('po'), indent: indent.id, quote: q1.id })).json().error, 'justification_required');
  const po = (await ok(req('/v1/procurement/orders', await who.buyer(), { requestKey: w.next('po'), indent: indent.id, quote: q2.id }))).order;
  assert.deepEqual([po.netMinor, po.taxMinor, po.grossMinor], [2850000, 142500, 2992500]);   // synthetic GST 5% on goods
  assert.equal(po.source.lowest, true);
  // A second order for the same indent while one is live is refused.
  assert.equal((await req('/v1/procurement/orders', await who.buyer(), { requestKey: w.next('po'), indent: indent.id, quote: q2.id })).json().error, 'order_already_open_for_indent');

  // Order approval: the preparer has no approval power; the indent raiser may not approve; the approver commits the budget and opens two requests.
  assert.equal((await req('/v1/procurement/orders/decide', await who.buyer(), { order: po.id, decision: 'approve', reason: 'Self' })).status, 403);
  const approved = (await ok(req('/v1/procurement/orders/decide', await who.approver(), { order: po.id, decision: 'approve', reason: 'Lowest of three quotations' }), 200)).order;
  assert.equal(approved.lines.filter((l: { requestId?: string }) => l.requestId).length, 2);
  let board = await ok(req('/v1/procurement', await who.accountant()), 200);
  assert.equal(board.budgets.find((b: { id: string }) => b.id === budgetId).committedMinor, 2992500);

  // Budget hard stop: a second order that exceeds what is left is refused at approval.
  const indent2 = (await ok(p.indent(budgetId, `ingredient:${rice.id}; 100000; 0.20`))).indent;
  await p.approveIndent(indent2.id);
  const q4 = (await ok(p.quote(indent2.id, v1, { 1: '0.20' }))).quote;   // ₹20,000 < single-quote value ₹25,000
  const po2 = (await ok(req('/v1/procurement/orders', await who.buyer(), { requestKey: w.next('po'), indent: indent2.id, quote: q4.id }))).order;
  assert.equal((await req('/v1/procurement/orders/decide', await who.approver(), { order: po2.id, decision: 'approve', reason: 'Within budget?' })).json().error, 'budget_exceeded');

  // Goods receipt through the existing stores path against the order's requests: rice 90 kg accepted of 100 kg; ghee in full.
  const [riceReq, gheeReq] = approved.lines.map((l: { requestId: string }) => l.requestId);
  await ok(req('/v1/stores/receipts', await who.keeper(), { request: riceReq, requestKey: w.next('grn'), supplier: 'Synthetic Supplies 2', supplierRef: 'DC-SYN-1', supplierLot: 'RL-PO-1', receivedQty: 100000, acceptedQty: 90000, rejectedQty: 10000, rejectionReason: 'Broken grains above limit' }));
  await ok(req('/v1/stores/receipts', await who.keeper(), { request: gheeReq, requestKey: w.next('grn'), supplier: 'Synthetic Supplies 2', supplierRef: 'DC-SYN-2', supplierLot: 'GH-PO-1', receivedQty: 10000, acceptedQty: 10000, rejectedQty: 0 }));

  // Invoice with exceptions: billed rice above what was accepted and ghee at a different rate. It cannot be approved; it is rejected.
  const bad = (await ok(req('/v1/procurement/invoices', await who.accountant(), { requestKey: w.next('inv'), order: po.id, vendorInvoiceRef: 'SI-SYN-001', invoiceDay: w.today,
    lines: '1=100000@0.19+950\n2=10000@1.00+500' }))).invoice;
  assert.equal(bad.status, 'exception');
  assert.deepEqual(bad.exceptions.sort(), ['quantity_above_accepted', 'rate_differs_from_order']);
  assert.equal((await req('/v1/procurement/invoices/decide', await who.finance(), { invoice: bad.id, decision: 'approve', reason: 'Pay anyway' })).json().error, 'invoice_has_exceptions');
  await ok(req('/v1/procurement/invoices/decide', await who.finance(), { invoice: bad.id, decision: 'reject', reason: 'Supplier to issue a corrected invoice' }), 200);
  // The same supplier invoice reference cannot be recorded twice.
  assert.equal((await req('/v1/procurement/invoices', await who.accountant(), { requestKey: w.next('inv'), order: po.id, vendorInvoiceRef: 'SI-SYN-001', invoiceDay: w.today, lines: '1=90000@0.19+855' })).json().error, 'duplicate_invoice');

  // Corrected invoice: matched; a retry with the same key replays; a second invoice for the same goods no longer matches.
  const body = { requestKey: w.next('inv'), order: po.id, vendorInvoiceRef: 'SI-SYN-002', invoiceDay: w.today, lines: '1=90000@0.19+855\n2=10000@0.95+475' };
  const good = (await ok(req('/v1/procurement/invoices', await who.accountant(), body))).invoice;
  assert.equal(good.status, 'matched');
  assert.equal((await req('/v1/procurement/invoices', await who.accountant(), body)).status, 200);
  const dup = (await ok(req('/v1/procurement/invoices', await who.accountant(), { requestKey: w.next('inv'), order: po.id, vendorInvoiceRef: 'SI-SYN-003', invoiceDay: w.today, lines: '2=10000@0.95+475' }))).invoice;
  assert.deepEqual(dup.exceptions, ['nothing_left_to_invoice']);

  // Approval by the finance approver (the recorder has no approval power), then payment release by the accountant through the simulated payout.
  assert.equal((await req('/v1/procurement/invoices/decide', await who.accountant(), { invoice: good.id, decision: 'approve', reason: 'Self' })).status, 403);
  assert.equal((await req('/v1/procurement/invoices/release', await who.accountant(), { invoice: good.id })).json().error, 'invoice_not_approved');
  const dec = await ok(req('/v1/procurement/invoices/decide', await who.finance(), { invoice: good.id, decision: 'approve', reason: 'Three-way match clean' }), 200);
  assert.ok(dec.journal);
  const paid = await ok(req('/v1/procurement/invoices/release', await who.accountant(), { invoice: good.id }), 200);
  assert.equal(paid.invoice.status, 'paid');
  assert.match(paid.invoice.payout.reference, /\S/);

  board = await ok(req('/v1/procurement', await who.accountant()), 200);
  const b = board.budgets.find((x: { id: string }) => x.id === budgetId);
  assert.equal(b.spentMinor, good.grossMinor);
  assert.equal(b.committedMinor, 2992500 - good.grossMinor);
  assert.equal(board.journal.length, 2);
  assert.equal(board.journalBalanced, true);
  const inv = board.journal.find((e: { kind: string }) => e.kind === 'supplier_invoice');
  assert.deepEqual(inv.lines.map((l: { account: string }) => l.account).sort(), ['1310-DEMO', '1420-DEMO', '2110-DEMO'].sort());

  // Temple isolation: temple B's people cannot see or act on temple A's records.
  assert.equal((await req('/v1/procurement/order?id=' + po.id, await who.accountant('b'))).status, 404);
  assert.equal((await req('/v1/procurement/invoices/decide', await who.finance('b'), { invoice: dup.id, decision: 'reject', reason: 'Not my temple' })).status, 403);
  const lineage = await ok(req('/v1/procurement/order?id=' + po.id, await who.accountant()), 200);
  assert.equal(lineage.receipts.length, 2);
  assert.ok(lineage.events.some((e: { action: string }) => e.action === 'procurement.invoice.pay'));

  // Evidence: allowed and refused procurement actions are on the chain.
  const ev = await p.events();
  for (const a of ['procurement.order.approve', 'procurement.invoice.exception', 'procurement.invoice.match', 'procurement.invoice.approve', 'procurement.invoice.pay']) assert.ok(ev.some(e => e.action === a && e.outcome === 'allowed'), a);
  for (const r of ['self_review_refused', 'budget_exceeded', 'invoice_has_exceptions', 'duplicate_invoice', 'not_enough_quotes', 'justification_required']) assert.ok(ev.some(e => e.outcome === 'denied' && e.reason === r), r);
});

test('M07-01: a payout failure leaves the invoice approved for a retry, and the payment posts once', async () => {
  const p = await procurementWorld({ procurement: ['a'] });
  const { req, ok, who, w, h } = p;
  const budgetId = await p.budget(20000);
  const rice = await p.ingredient('RICE', 'g');
  const indent = (await ok(p.indent(budgetId, `ingredient:${rice.id}; 10000; 0.50`))).indent;
  await p.approveIndent(indent.id);
  const q = (await ok(p.quote(indent.id, await p.vendor(1), { 1: '0.50' }))).quote;
  const po = (await ok(req('/v1/procurement/orders', await who.buyer(), { requestKey: w.next('po'), indent: indent.id, quote: q.id }))).order;
  const approved = (await ok(req('/v1/procurement/orders/decide', await who.approver(), { order: po.id, decision: 'approve', reason: 'Single quote below the value' }), 200)).order;
  await ok(req('/v1/stores/receipts', await who.keeper(), { request: approved.lines[0].requestId, requestKey: w.next('grn'), supplier: 'Synthetic Supplies 1', supplierRef: 'DC-SYN-9', supplierLot: 'RL-PO-9', receivedQty: 10000, acceptedQty: 10000, rejectedQty: 0 }));
  const inv = (await ok(req('/v1/procurement/invoices', await who.accountant(), { requestKey: w.next('inv'), order: po.id, vendorInvoiceRef: 'SI-SYN-9', invoiceDay: w.today, lines: '1=10000@0.50+250' }))).invoice;
  await ok(req('/v1/procurement/invoices/decide', await who.finance(), { invoice: inv.id, decision: 'approve', reason: 'Matched' }), 200);
  const payout = await h.request('/v1/dev/sanitation-simulator', await who.accountant(), { action: 'payout.script', steps: ['transient'] });
  assert.equal(payout.status, 200, payout.text);
  const failed = await ok(req('/v1/procurement/invoices/release', await who.accountant(), { invoice: inv.id }), 200);
  assert.equal(failed.invoice.status, 'payout_failed');
  const retried = await ok(req('/v1/procurement/invoices/release', await who.accountant(), { invoice: inv.id }), 200);
  assert.equal(retried.invoice.status, 'paid');
  assert.equal(retried.invoice.payout.attempts, 2);
  const board = await ok(req('/v1/procurement', await who.accountant()), 200);
  assert.equal(board.journal.filter((e: { kind: string }) => e.kind === 'supplier_payment').length, 1);
  // Released again after payment: refused, nothing posts twice.
  assert.equal((await req('/v1/procurement/invoices/release', await who.accountant(), { invoice: inv.id })).json().error, 'invoice_not_approved');
  // The order is closed once everything is invoiced and paid.
  const o = (await ok(req('/v1/procurement/order?id=' + po.id, await who.accountant()), 200)).order;
  assert.equal(o.status, 'closed');
});

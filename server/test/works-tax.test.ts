// Pre-GCP batch 4, M16-02: synthetic GST and TDS on works bills and their postings to the procurement journal when the temple's procurement
// module is active; and goods bought under an awarded tender go through the M07 order, receipt and three-way invoice match. Rates are PX-7
// demo defaults (GST works 18 %, goods 5 %, TDS works 2 %), not tax advice. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoAssetCustodian, demoLogin } from '../dev/demo.ts';
import { tendersWorld } from './tenders-world.ts';

test('M16-02: a running works bill carries GST and TDS, posts balanced journal entries on approval and payment, and pays the net payable', async () => {
  const x = await tendersWorld({ activate: { procurement: ['a'] } });
  const { ok, req, who, day } = x;
  const a = await x.active();
  const code = a.tender.code, c = a.contract;
  await x.at(day(10), '11:00');
  const m = (await ok(req('/v1/works/measurements', await who.engineer(), { contract: c.id, requestKey: x.w.next('msr'), itemCode: 'PLINTH', quantity: 4, day: day(10), location: 'South wall' }))).measurement;
  await ok(req('/v1/works/measurements/acknowledge', await who.vendor(1, code), { measurement: m.id }), 200);
  await ok(req('/v1/works/measurements/check', await who.certifier(), { measurement: m.id, outcome: 'certified', note: 'Synthetic check measurement' }), 200);
  const bill = (await ok(req('/v1/works/bills', await who.accountant(), { contract: c.id, requestKey: x.w.next('bil'), kind: 'running' }))).bill;
  assert.equal(bill.grossMinor, 720_000);
  assert.equal(bill.retentionMinor, 36_000);
  assert.deepEqual([bill.tax.gstPercent, bill.tax.gstMinor, bill.tax.tdsPercent, bill.tax.tdsMinor], [18, 129_600, 2, 14_400]);
  assert.equal(bill.tax.payableMinor, 720_000 - 36_000 + 129_600 - 14_400);
  await ok(req('/v1/works/bills/decide', await who.finance(), { bill: bill.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  const paid = await ok(req('/v1/works/bills/release', await who.accountant(), { bill: bill.id }), 200);
  assert.equal(paid.bill.status, 'paid');
  const board = await ok(req('/v1/procurement', await who.accountant()), 200);
  assert.equal(board.journalBalanced, true);
  const wb = board.journal.find((e: { kind: string }) => e.kind === 'works_bill'), wp = board.journal.find((e: { kind: string }) => e.kind === 'works_payment');
  const leg = (e: { lines: { account: string; debitMinor: number; creditMinor: number }[] }, acc: string) => e.lines.find(l => l.account === acc);
  assert.equal(leg(wb, '1520-DEMO')!.debitMinor, 720_000);
  assert.equal(leg(wb, '1420-DEMO')!.debitMinor, 129_600);
  assert.equal(leg(wb, '2130-DEMO')!.creditMinor, 36_000);
  assert.equal(leg(wb, '2240-DEMO')!.creditMinor, 14_400);
  assert.equal(leg(wb, '2110-DEMO')!.creditMinor, bill.tax.payableMinor);
  assert.equal(leg(wp, '1110-DEMO')!.creditMinor, bill.tax.payableMinor);
  // The payout went for the payable amount (evidence), and the reconciliation of the contract still holds on the pre-tax net.
  const ev = await x.h.events();
  assert.ok(ev.some(e => e.action === 'works.bill.pay' && e.detail?.payableMinor === bill.tax.payableMinor));
  const view = await x.contractView(c.id, await who.officer());
  assert.equal(view.reconciliation.ok, true, JSON.stringify(view.reconciliation.checks));
  // The accounts page shows the procurement journal read-only beside the other temple journals.
  const accounts = await req('/temple/hospitality-accounts', await who.accountant());
  assert.equal(accounts.status, 200);
  assert.match(accounts.text, /Procurement, works and contractor payments/);
  // Temple B has not activated procurement: its board refuses procurement writes and its journal is empty.
  assert.equal((await ok(req('/v1/procurement', await who.accountant('b')), 200)).journal.length, 0);
});

test('M16-02: goods ordered under an awarded tender are priced at the award rates and pass the three-way match; wrong mapping is refused', async () => {
  const x = await tendersWorld({ activate: { procurement: ['a'], prasada: ['a', 'b'] } });
  const { ok, req, who } = x;
  const a = await x.awarded();
  const kitchen = await x.as(demoLogin, 'kitchen-lead'), keeper = await x.as(demoAssetCustodian, 'asset-custodian');
  const paint = (await ok(req('/v1/kitchen/ingredients', kitchen, { code: 'LAMPOIL', name: 'Synthetic lamp oil', unit: 'piece' }))).ingredient;
  const budget = (await ok(req('/v1/procurement/budgets', await who.accountant(), { requestKey: x.w.next('bgt'), head: 'KITCHEN', name: 'Kitchen provisions', amount: 40000 }))).budget;
  await ok(req('/v1/procurement/budgets/decide', await who.sanction(), { budget: budget.id, decision: 'approve', reason: 'Synthetic allotment approval' }), 200);
  const indent = (await ok(req('/v1/procurement/indents', kitchen, { requestKey: x.w.next('ind'), budget: budget.id, purpose: 'Lamp oil for the month', requiredBy: x.day(10), lines: `ingredient:${paint.id}; 10; 90` }))).indent;
  await ok(req('/v1/procurement/indents/decide', await who.sanction(), { indent: indent.id, decision: 'approve', reason: 'Synthetic indent approval' }), 200);
  const officer = await who.officer();
  assert.equal((await req('/v1/procurement/orders', officer, { requestKey: x.w.next('po'), indent: indent.id, source: 'tender', tender: a.tender.id, items: '1=NOPE' })).json().error, 'items_must_map_to_tender');
  const po = (await ok(req('/v1/procurement/orders', officer, { requestKey: x.w.next('po'), indent: indent.id, source: 'tender', tender: a.tender.id, items: '1=PAINT' }))).order;
  assert.equal(po.source.kind, 'tender');
  assert.equal(po.vendorName, 'Synthetic Builders 2');
  assert.deepEqual([po.netMinor, po.taxMinor], [90_000, 4_500]);
  const approved = (await ok(req('/v1/procurement/orders/decide', await who.sanction(), { order: po.id, decision: 'approve', reason: 'Under the awarded tender rates' }), 200)).order;
  const requestId = approved.lines[0].requestId;
  await ok(req('/v1/stores/receipts', keeper, { request: requestId, requestKey: x.w.next('grn'), supplier: 'Synthetic Builders 2', supplierRef: 'DC-SYN-9', supplierLot: 'LO-1', receivedQty: 10, acceptedQty: 10, rejectedQty: 0 }));
  const inv = (await ok(req('/v1/procurement/invoices', await who.accountant(), { requestKey: x.w.next('inv'), order: po.id, vendorInvoiceRef: 'SI-SYN-T1', invoiceDay: x.w.today, lines: '1=10@95+47.50' }))).invoice;
  assert.equal(inv.status, 'exception');
  assert.deepEqual(inv.exceptions, ['rate_differs_from_order']);
  const good = (await ok(req('/v1/procurement/invoices', await who.accountant(), { requestKey: x.w.next('inv'), order: po.id, vendorInvoiceRef: 'SI-SYN-T2', invoiceDay: x.w.today, lines: '1=10@90+45' }))).invoice;
  assert.equal(good.status, 'matched');
  // Temple B cannot order under temple A's tender.
  assert.equal((await req('/v1/procurement/order?id=' + po.id, await who.accountant('b'))).status, 404);
});

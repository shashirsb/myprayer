// Pre-GCP batch 4, M12-02: sanitation purchasing through procurement and contractor onboarding. With the procurement module active, an
// engagement needs the contractor's approved onboarding (synthetic PAN, GSTIN, labour permit, insurance, simulated bank check; PX-13), sanitation
// invoices and payouts post to the procurement journal with the synthetic GST split (PX-7, PX-8), and consumables are ordered, received into the
// sanitation store and invoiced through the three-way match. Synthetic data only; no real identifiers.
import assert from 'node:assert/strict';
import test from 'node:test';
import { crewVendorRef, demoTenderOfficer } from '../dev/demo.ts';
import { addDays } from '../src/hospitality-core.ts';
import { opsWorld } from './sanitation-ops-world.ts';

test('M12-02: onboarding gates the engagement; invoice and payout post to the journal; consumables ordered, received into the store and matched', async () => {
  const x = await opsWorld();
  const { w, h, ok } = x;
  await w.setModule('a', 'tenders', 'active');
  await (w.setModule as unknown as (t: string, m: string, s: string) => Promise<void>)('a', 'procurement', 'active');
  w.minute();
  const buyer = await h.signIn(demoTenderOfficer, 'procurement-officer@temple-a');
  await x.checklist('a');
  const a1 = await x.area('a');
  // The engagement cannot be approved before the contractor is onboarded.
  const draft = (await ok(h.request('/v1/sanitation/contracts', x.drafter.a, { requestKey: w.next('ctr'), code: x.crewEngagementCode, vendorName: 'Synthetic Cleaning Services', vendorRef: crewVendorRef,
    areas: [a1.id], ratePerRoundMinor: 25000, validFrom: addDays(x.today, -1), validTo: addDays(x.today, 60), reason: 'Synthetic engagement for local verification' }), 201)).contract;
  assert.equal((await h.request('/v1/sanitation/contracts/decide', x.approver.a, { contract: draft.id, decision: 'approve', note: 'Synthetic approval' })).json().error, 'contractor_onboarding_required');
  // Register and verify the contractor as a vendor, then onboard: a failing simulated bank check, then a clean record decided by another person.
  const vendor = (await ok(h.request('/v1/tenders/vendors', buyer, { requestKey: w.next('ven'), name: 'Synthetic Cleaning Services', registrationRef: crewVendorRef, city: 'Mysuru', categories: 'services' }))).vendor;
  await ok(h.request('/v1/tenders/vendors/verify', x.approver.a, { vendor: vendor.id, outcome: 'verified', note: 'Synthetic verification' }), 200);
  const onboarding = (bankAccount: string) => h.request('/v1/procurement/onboarding', buyer, { requestKey: w.next('onb'), vendor: vendor.id, pan: 'AAAPZ0000Z', gstin: '29AAAPZ0000Z1Z0',
    labourLicenceRef: 'LAB-SYN-0001', labourLicenceUntil: addDays(x.today, 300), insuranceRef: 'INS-SYN-0001', insuranceUntil: addDays(x.today, 300), bankAccount, ifsc: 'SYNB0000001' });
  assert.equal((await onboarding('123456780000')).json().error, 'bank_verification_failed');
  const onb = (await ok(onboarding('123456781234'))).onboarding;
  assert.equal(onb.bank.accountLast4, '1234');
  assert.ok(!JSON.stringify(onb).includes('123456781234'), 'the full account number is not stored');
  assert.equal((await h.request('/v1/procurement/onboarding/decide', buyer, { onboarding: onb.id, decision: 'approve', reason: 'Own record' })).status, 403);
  await ok(h.request('/v1/procurement/onboarding/decide', x.approver.a, { onboarding: onb.id, decision: 'approve', reason: 'Documents and bank check in order (synthetic)' }), 200);
  const contract = (await ok(h.request('/v1/sanitation/contracts/decide', x.approver.a, { contract: draft.id, decision: 'approve', note: 'Synthetic approval' }), 200)).contract;
  assert.equal(contract.status, 'active');
  // Crew work → invoice → approval (journal with the GST split) → payout (journal).
  await x.closedCrewRound(a1.id);
  const inv = (await ok(x.invoice(contract.id, 25000, 'VND-INV-P1'), 201)).invoice;
  await ok(x.decideInvoice(inv.id), 200);
  const released = await ok(x.release(inv.id), 200);
  assert.equal(released.invoice.status, 'paid');
  let board = await ok(h.request('/v1/procurement', x.accountant.a), 200);
  assert.equal(board.journalBalanced, true);
  const si = board.journal.find((e: { kind: string }) => e.kind === 'sanitation_invoice');
  const leg = (acc: string) => si.lines.find((l: { account: string }) => l.account === acc);
  assert.deepEqual([leg('5130-DEMO').debitMinor, leg('1420-DEMO').debitMinor, leg('2110-DEMO').creditMinor], [21186, 3814, 25000]);
  assert.ok(board.journal.some((e: { kind: string }) => e.kind === 'sanitation_payment'));

  // Consumables through procurement: budget, indent, a single quotation below the single-quote value, order, receipt into the sanitation store.
  const item = (await ok(h.request('/v1/sanitation/stock/items', x.storekeeper.a, { requestKey: w.next('itm'), code: 'PHENYL', name: 'Phenyl', unit: 'litre', lowStockAt: 5 }), 201)).item;
  const supplier = (await ok(h.request('/v1/tenders/vendors', buyer, { requestKey: w.next('ven'), name: 'Synthetic Supplies 1', registrationRef: 'SYN-REG-3001', city: 'Mysuru', categories: 'goods' }))).vendor;
  await ok(h.request('/v1/tenders/vendors/verify', x.approver.a, { vendor: supplier.id, outcome: 'verified', note: 'Synthetic verification' }), 200);
  const budget = (await ok(h.request('/v1/procurement/budgets', x.accountant.a, { requestKey: w.next('bgt'), head: 'SANITATION', name: 'Sanitation consumables', amount: 20000 }))).budget;
  await ok(h.request('/v1/procurement/budgets/decide', x.approver.a, { budget: budget.id, decision: 'approve', reason: 'Synthetic allotment approval' }), 200);
  const indent = (await ok(h.request('/v1/procurement/indents', x.officer.a, { requestKey: w.next('ind'), budget: budget.id, purpose: 'Phenyl for the toilet blocks', requiredBy: addDays(x.today, 10), lines: `consumable:${item.id}; 20; 150` }))).indent;
  await ok(h.request('/v1/procurement/indents/decide', x.approver.a, { indent: indent.id, decision: 'approve', reason: 'Synthetic indent approval' }), 200);
  const q = (await ok(h.request('/v1/procurement/quotes', buyer, { requestKey: w.next('qot'), indent: indent.id, vendor: supplier.id, quoteRef: 'Q-SYN-0001', conflict: 'none', validUntil: addDays(x.today, 20), rates: { 1: '150' } }))).quote;
  const po = (await ok(h.request('/v1/procurement/orders', buyer, { requestKey: w.next('po'), indent: indent.id, quote: q.id }))).order;
  assert.deepEqual([po.netMinor, po.taxMinor], [300_000, 15_000]);
  await ok(h.request('/v1/procurement/orders/decide', x.approver.a, { order: po.id, decision: 'approve', reason: 'Single quotation below the value' }), 200);
  const receive = (fields: Record<string, unknown>, who = x.storekeeper.a) => h.request('/v1/procurement/consumables/receive', who, { order: po.id, requestKey: w.next('rcv'), line: 1, supplierRef: 'DC-SYN-0001', supplierLot: 'PH-LOT-1', ...fields });
  assert.equal((await receive({ receivedQty: 20, acceptedQty: 18 }, x.storekeeper.b)).status, 403);
  assert.equal((await receive({ receivedQty: 25 })).json().error, 'over_receipt');
  const got = await ok(receive({ receivedQty: 20, acceptedQty: 18 }));
  assert.equal(got.move.onHandAfter, 18);
  assert.match(got.move.number, /\/STK\/\d{6}$/);
  const stock = await ok(h.request('/v1/sanitation/stock', x.storekeeper.a), 200);
  assert.equal(stock.items.find((i: { id: string }) => i.id === item.id).onHand, 18);
  const pinv = (await ok(h.request('/v1/procurement/invoices', x.accountant.a, { requestKey: w.next('inv'), order: po.id, vendorInvoiceRef: 'SI-SYN-PH1', invoiceDay: x.today, lines: '1=18@150+135' }))).invoice;
  assert.equal(pinv.status, 'matched');
  board = await ok(h.request('/v1/procurement', x.accountant.a), 200);
  assert.equal(board.journalBalanced, true);
  const ev = (await h.events()).map(e => e.action + ':' + e.outcome + (e.reason ? ':' + e.reason : ''));
  for (const a of ['procurement.onboarding.record:allowed', 'procurement.onboarding.approve:allowed', 'procurement.consumables.receive:allowed', 'sanitation.contract.approve:allowed']) assert.ok(ev.includes(a), a);
  assert.ok(ev.some(e => e.endsWith(':contractor_onboarding_required')) && ev.some(e => e.endsWith(':bank_verification_failed')));
});

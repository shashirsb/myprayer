// Pre-GCP batch 4, M08-03: maintenance contractor bills on a signed-off work order, behind the separate 'maintenance' activation gate:
// contractor-only submission (bound to the contracted work), ceiling (PX-12), synthetic GST and TDS (PX-7), independent verification and approval,
// simulated payout with a retry, journal postings, and a warranty rework that holds the bill until it is rectified and accepted. Synthetic data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoAssetCustodian, demoContractor, demoFinanceApprover, demoMaintenanceSupervisor, demoSecondContractor, demoTenderAccountant, demoWorksCertifier } from '../dev/demo.ts';
import { encodeJpeg } from '../src/receipt-image-process.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import type { T } from './hospitality-world.ts';

const jpeg = (seed: number) => encodeJpeg({ width: 320, height: 240, rgb: Uint8Array.from({ length: 320 * 240 * 3 }, (_, i) => ((Math.floor(i / 3) % 320) * 255 / 320 + seed * 37) & 255) }, 85);

async function maintenanceWorld(active: T[]) {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [] } });
  const h = w.h;
  for (const t of active) {
    const p = await h.request('/v1/hospitality/module/propose', w.operator, { temple: w.temple(t), module: 'maintenance', state: 'active', reason: 'Synthetic maintenance billing activation' });
    assert.equal(p.status, 201, p.text);
    await w.ok(h.request('/v1/hospitality/module/decide', w.approver, { change: p.json().change.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  }
  w.minute();
  const clerk = await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a');
  const supervisor = await h.signIn(demoMaintenanceSupervisor, 'maintenance-supervisor@temple-a');
  const contractor = await h.signIn(demoContractor, 'works-contractor@temple-a');
  const otherContractor = await h.signIn(demoSecondContractor, 'works-contractor@temple-a');
  const certifier = await h.signIn(demoWorksCertifier, 'works-certifier@temple-a');
  w.minute();
  const accountant = await h.signIn(demoTenderAccountant, 'accountant@temple-a');
  const finance = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  const financeB = await h.signIn(demoFinanceApprover, 'finance-approver@temple-b');
  // A refrigerator repaired by the contractor and signed off by the certifier.
  const closedOrder = async () => {
    const asset = (await w.ok(h.request('/v1/assets/register', clerk, { requestKey: w.next('ast'), name: 'Kitchen refrigerator', category: 'kitchen-equipment', location: 'Main kitchen',
      condition: 'good', make: 'Synthetic Cool 450L', serialNumber: 'SYN-FR-' + w.next('s').slice(-6) }))).asset;
    await w.ok(h.request('/v1/assets/custody', clerk, { asset: asset.id, custodian: 'demo-operator', reason: 'Kitchen lead uses it daily' }), 200);
    await h.raw('/v1/assets/evidence?purpose=fault&asset=' + asset.id, w.kitchen, jpeg(2));
    const order = (await w.ok(h.request('/v1/assets/faults', w.kitchen, { asset: asset.id, requestKey: w.next('wo'), description: 'Not cooling below 10 degrees since morning', severity: 'high' }))).workOrder;
    await w.ok(h.request('/v1/assets/work-orders/assign', supervisor, { workOrder: order.id, assignee: 'demo-contractor|works-contractor@temple-a' }), 200);
    assert.equal((await h.raw('/v1/assets/evidence?purpose=repair&workOrder=' + order.id, contractor, jpeg(3))).status, 201);
    await w.ok(h.request('/v1/assets/work-orders/repair', contractor, { workOrder: order.id, summary: 'Replaced the thermostat and recharged the gas', conditionAfter: 'good' }), 200);
    return { asset, order };
  };
  const signOff = (id: string) => w.ok(h.request('/v1/assets/work-orders/sign-off', certifier, { workOrder: id, decision: 'approve', note: 'Checked: cooling to 4 degrees' }), 200);
  return { w, h, clerk, supervisor, contractor, otherContractor, certifier, accountant, finance, financeB, closedOrder, signOff };
}

test('M08-03: contractor bill → verification → warranty rework hold → acceptance → approval → simulated payout with retry, posted to the journal', async () => {
  const x = await maintenanceWorld(['a']);
  const { w, h } = x;
  const { order } = await x.closedOrder();
  const bill = (body: Record<string, unknown>, who = x.contractor) => h.request('/v1/maintenance/bills', who, { workOrder: order.id, requestKey: w.next('mb'), vendorInvoiceRef: 'INV-SYN-COOL-1', labour: 4000, materials: 1000, ...body });
  // Not before the sign-off; not by another contractor or the supervisor; not above the ceiling.
  assert.equal((await bill({})).json().error, 'work_order_not_signed_off');
  await x.signOff(order.id);
  assert.equal((await bill({}, x.otherContractor)).status, 403);
  assert.equal((await bill({}, x.supervisor)).status, 403);
  assert.equal((await bill({ labour: 600000 })).json().error, 'bill_above_ceiling_use_works_tender');
  const key = w.next('mb');
  const b = (await w.ok(h.request('/v1/maintenance/bills', x.contractor, { workOrder: order.id, requestKey: key, vendorInvoiceRef: 'INV-SYN-COOL-1', labour: 4000, materials: 1000 }))).bill;
  assert.deepEqual([b.netMinor, b.taxMinor, b.tdsMinor, b.payableMinor], [500_000, 90_000, 10_000, 580_000]);
  assert.equal((await w.ok(h.request('/v1/maintenance/bills', x.contractor, { workOrder: order.id, requestKey: key, vendorInvoiceRef: 'INV-SYN-COOL-1', labour: 4000, materials: 1000 }), 200)).replayed, true);
  assert.equal((await bill({ vendorInvoiceRef: 'INV-SYN-COOL-2' })).json().error, 'bill_already_open_for_work_order');
  // Verification by the supervisor (the contractor cannot); approval refused before verification.
  assert.equal((await h.request('/v1/maintenance/bills/decide', x.finance, { bill: b.id, decision: 'approve', reason: 'Too early' })).json().error, 'bill_not_verified');
  assert.equal((await h.request('/v1/maintenance/bills/verify', x.contractor, { bill: b.id, note: 'Self check' })).status, 403);
  await w.ok(h.request('/v1/maintenance/bills/verify', x.supervisor, { bill: b.id, note: 'Matches the repair record' }), 200);
  // Warranty rework: the cooling failed again; the unpaid bill is held.
  const rw = (await w.ok(h.request('/v1/maintenance/reworks', x.supervisor, { workOrder: order.id, requestKey: w.next('rw'), description: 'Cooling failed again after three days' }))).rework;
  assert.equal((await h.request('/v1/maintenance/bills/decide', x.finance, { bill: b.id, decision: 'approve', reason: 'Pay it' })).json().error, 'bill_on_hold_for_rework');
  assert.equal((await h.request('/v1/maintenance/reworks/rectify', x.otherContractor, { rework: rw.id, note: 'Not my order at all' })).status, 403);
  await w.ok(h.request('/v1/maintenance/reworks/rectify', x.contractor, { rework: rw.id, note: 'Replaced the compressor relay (synthetic)' }), 200);
  assert.equal((await h.request('/v1/maintenance/reworks/accept', x.supervisor, { rework: rw.id, note: 'Self acceptance' })).status, 403);
  await w.ok(h.request('/v1/maintenance/reworks/accept', x.certifier, { rework: rw.id, note: 'Cooling steady at 4 degrees for two days' }), 200);
  // Approval by finance (not the verifier), then payout: a scripted transient failure, then a retry.
  assert.equal((await h.request('/v1/maintenance/bills/decide', x.financeB, { bill: b.id, decision: 'approve', reason: 'Other temple' })).status, 403);
  const approved = await w.ok(h.request('/v1/maintenance/bills/decide', x.finance, { bill: b.id, decision: 'approve', reason: 'Verified and rework accepted' }), 200);
  assert.ok(approved.journal);
  assert.equal((await h.request('/v1/maintenance/bills/release', x.finance, { bill: b.id })).status, 403);
  assert.equal((await h.request('/v1/dev/sanitation-simulator', x.accountant, { action: 'payout.script', steps: ['transient'] })).status, 200);
  assert.equal((await w.ok(h.request('/v1/maintenance/bills/release', x.accountant, { bill: b.id }), 200)).bill.status, 'payout_failed');
  const paid = (await w.ok(h.request('/v1/maintenance/bills/release', x.accountant, { bill: b.id }), 200)).bill;
  assert.equal(paid.status, 'paid');
  assert.equal(paid.payout.attempts, 2);
  assert.equal((await h.request('/v1/maintenance/bills/release', x.accountant, { bill: b.id })).json().error, 'bill_not_approved');
  const board = await w.ok(h.request('/v1/procurement', x.accountant), 200);
  assert.equal(board.journalBalanced, true);
  assert.deepEqual(board.journal.map((e: { kind: string }) => e.kind).sort(), ['maintenance_bill', 'maintenance_payment']);
  // Reads: the contractor sees their own bill; the other contractor sees nothing.
  assert.equal((await w.ok(h.request('/v1/maintenance/bills', x.contractor), 200)).bills.length, 1);
  assert.equal((await h.request('/v1/maintenance/bills', x.otherContractor)).status === 403 || (await w.ok(h.request('/v1/maintenance/bills', x.otherContractor), 200)).bills.length === 0, true);
  // After the warranty days (PX-12: 90) no rework can be raised.
  h.advance(92 * 86_400_000); h.resetSessions(); w.minute();
  const sup = await h.signIn(demoMaintenanceSupervisor, 'maintenance-supervisor@temple-a');
  assert.equal((await h.request('/v1/maintenance/reworks', sup, { workOrder: order.id, requestKey: w.next('rw'), description: 'Failed again much later' })).json().error, 'warranty_period_over');
  const ev = await h.events();
  for (const a of ['maintenance.bill.submit', 'maintenance.bill.verify', 'maintenance.rework.raise', 'maintenance.rework.rectify', 'maintenance.rework.accept', 'maintenance.bill.decide', 'maintenance.bill.payout_failed', 'maintenance.bill.pay'])
    assert.ok(ev.some(e => e.action === a && e.outcome === 'allowed'), a);
  for (const r of ['bill_on_hold_for_rework', 'bill_above_ceiling_use_works_tender', 'bill_not_verified', 'warranty_period_over']) assert.ok(ev.some(e => e.outcome === 'denied' && e.reason === r), r);
});

test('M08-03: the maintenance module is a separate gate; without it no bill is accepted', async () => {
  const x = await maintenanceWorld([]);
  const { order } = await x.closedOrder();
  await x.signOff(order.id);
  const r = await x.h.request('/v1/maintenance/bills', x.contractor, { workOrder: order.id, requestKey: x.w.next('mb'), vendorInvoiceRef: 'INV-SYN-COOL-1', labour: 4000, materials: 1000 });
  assert.equal(r.status, 409);
  assert.equal(r.json().error, 'maintenance_module_not_active');
});

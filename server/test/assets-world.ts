// The Assets and maintenance world shared by the role contract (test/assets-ui-contract.test.ts) and the local screen preview
// (dev/browser/assets-preview.ts): a test temple with one record in every state an asset, repair, lifecycle or contractor-bill screen can
// show, and a signed-in session for every role that opens those pages. Synthetic data only.
import { demoAssetCustodian, demoAssetValuer, demoContractor, demoFinanceApprover, demoGrantApprover, demoLogin, demoMaintenanceSupervisor, demoModuleAdmin, demoSecondContractor,
  demoSecondCustodian, demoTenderAccountant, demoWorksCertifier } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { encodeJpeg } from '../src/receipt-image-process.ts';
import { hospitalityWorld } from './hospitality-world.ts';

export type Names = Map<string, string>;
export const jpeg = (seed: number) => encodeJpeg({ width: 320, height: 240, rgb: Uint8Array.from({ length: 320 * 240 * 3 }, (_, i) => ((Math.floor(i / 3) % 320) * 255 / 320 + seed * 37) & 255) }, 85);

export async function assetsWorld() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [] } });
  const { h, ok } = w;
  // Contractor bills (module 'maintenance') need the module open at temple A.
  const p = await ok(h.request('/v1/hospitality/module/propose', w.operator, { temple: w.temple('a'), module: 'maintenance', state: 'active', reason: 'Synthetic maintenance billing activation' }));
  await ok(h.request('/v1/hospitality/module/decide', w.approver, { change: p.change.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  w.minute();
  const clerk = await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a');
  const clerkB = await h.signIn(demoAssetCustodian, 'asset-custodian@temple-b');
  const verifier = await h.signIn(demoSecondCustodian, 'asset-custodian@temple-a');
  const valuer = await h.signIn(demoAssetValuer, 'asset-valuer@temple-a');
  const supervisor = await h.signIn(demoMaintenanceSupervisor, 'maintenance-supervisor@temple-a');
  const contractor = await h.signIn(demoContractor, 'works-contractor@temple-a');
  const otherContractor = await h.signIn(demoSecondContractor, 'works-contractor@temple-a');
  const certifier = await h.signIn(demoWorksCertifier, 'works-certifier@temple-a');
  w.minute();
  const worker = await h.signIn(demoLogin, 'maintenance-worker@temple-a');
  const finance = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  const accountant = await h.signIn(demoTenderAccountant, 'accountant@temple-a');
  w.minute();
  const ministryReviewer = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1');
  const names: Names = new Map();
  const req = h.request;
  const n = (id: string, label: string) => { names.set(id, '{' + label + '}'); return id; };

  // ---- Assets in every register state. ----
  const register = async (label: string, fields: Record<string, unknown> = {}) => {
    const a = (await ok(req('/v1/assets/register', clerk, { requestKey: w.next('ast'), name: 'Kitchen refrigerator', category: 'kitchen-equipment', location: 'Main kitchen',
      condition: 'good', make: 'Synthetic Cool 450L', serialNumber: 'SYN-FR-' + w.next('s').slice(-6), ...fields }))).asset;
    n(a.id, 'asset ' + label); return a;
  };
  const custody = (asset: string, custodian = 'demo-operator') => ok(req('/v1/assets/custody', clerk, { asset, custodian, reason: 'Uses it daily' }), 200);
  const noCustodian = await register('no custodian', { name: 'Brass lamp stand', category: 'furniture', location: 'Main hall' });
  const unverified = await register('not verified', { name: 'Water pump 2 HP', category: 'electrical', location: 'Pump house' }); await custody(unverified.id);
  const verified = await register('verified', { name: 'Diesel generator 25 kVA', category: 'electrical', location: 'Generator room' }); await custody(verified.id);
  await h.raw('/v1/assets/evidence?purpose=verification&asset=' + verified.id, verifier, jpeg(1));
  await ok(req('/v1/assets/verify', verifier, { asset: verified.id, requestKey: w.next('ver'), outcome: 'verified', conditionObserved: 'good', locationObserved: 'Generator room', note: '' }));
  const discrepancy = await register('discrepancy', { name: 'Ceiling fan', category: 'electrical', location: 'Office' }); await custody(discrepancy.id);
  await ok(req('/v1/assets/verify', verifier, { asset: discrepancy.id, requestKey: w.next('ver'), outcome: 'discrepancy', conditionObserved: 'poor', locationObserved: 'Store room', note: 'Found in the store room, blades bent' }));

  // ---- Repairs in every state. ----
  const repairable = async (label: string, fields: Record<string, unknown> = {}) => { const a = await register(label, fields); await custody(a.id); return a; };
  const fault = async (label: string, asset: string, severity = 'high') => {
    await h.raw('/v1/assets/evidence?purpose=fault&asset=' + asset, w.kitchen, jpeg(2));
    const o = (await ok(req('/v1/assets/faults', w.kitchen, { asset, requestKey: w.next('wo'), description: 'Not cooling below 10 degrees since morning', severity }))).workOrder;
    n(o.id, 'order ' + label); return o;
  };
  const assign = (order: string, who = 'demo-contractor|works-contractor@temple-a') => ok(req('/v1/assets/work-orders/assign', supervisor, { workOrder: order, assignee: who }), 200);
  const repair = async (order: string) => {
    await h.raw('/v1/assets/evidence?purpose=repair&workOrder=' + order, contractor, jpeg(3));
    await ok(req('/v1/assets/work-orders/repair', contractor, { workOrder: order, summary: 'Replaced the thermostat and recharged the gas', conditionAfter: 'good' }), 200);
  };
  const reported = await fault('reported', (await repairable('fault reported')).id, 'urgent');
  const assigned = await fault('assigned', (await repairable('being repaired', { name: 'Grinder', location: 'Prasada kitchen' })).id); await assign(assigned.id);
  const repaired = await fault('repaired', (await repairable('repaired', { name: 'Cold room', location: 'Store' })).id); await assign(repaired.id); await repair(repaired.id);
  const closedAsset = await repairable('repair closed', { name: 'Steam boiler', location: 'Annadana kitchen' });
  const closed = await fault('closed', closedAsset.id); await assign(closed.id); await repair(closed.id);
  await ok(req('/v1/assets/work-orders/sign-off', certifier, { workOrder: closed.id, decision: 'approve', note: 'Checked: cooling to 4 degrees' }), 200);

  // ---- Contractor bill on the closed repair (submitted, waiting for verification). ----
  const bill = (await ok(req('/v1/maintenance/bills', contractor, { workOrder: closed.id, requestKey: w.next('mb'), vendorInvoiceRef: 'INV-SYN-COOL-1', labour: 4000, materials: 1000 }))).bill;
  n(bill.id, 'bill submitted');

  // ---- Lifecycle: valuations, disposal, moves, transfer, spares, tag, schedule. ----
  const valuedOk = (await ok(req('/v1/assets/valuations', valuer, { asset: verified.id, requestKey: w.next('val'), amount: '40000', valuedOn: '2024-04-01', basis: 'Synthetic replacement cost report' }))).valuation;
  n(valuedOk.id, 'valuation approved');
  await ok(req('/v1/assets/valuations/decide', finance, { valuation: valuedOk.id, decision: 'approve', note: 'Synthetic decision' }), 200);
  const valuePending = (await ok(req('/v1/assets/valuations', valuer, { asset: unverified.id, requestKey: w.next('val'), amount: '12000', valuedOn: '2024-04-01', basis: 'Synthetic quote' }))).valuation;
  n(valuePending.id, 'valuation pending');
  const disposal = (await ok(req('/v1/assets/disposals', clerk, { asset: discrepancy.id, requestKey: w.next('dsp'), method: 'write-off', reason: 'Blades bent, beyond economic repair' }))).disposal;
  n(disposal.id, 'disposal proposed');
  const moveAsset = await repairable('being moved', { name: 'Steel almirah', category: 'furniture', location: 'Office' });
  const move = (await ok(req('/v1/assets/transfers', clerk, { asset: moveAsset.id, requestKey: w.next('trf'), type: 'location', toLocation: 'Annadana hall', reason: 'Hall renovation' }))).transfer;
  n(move.id, 'move in transit');
  const sendAsset = await repairable('to send away', { name: 'Spare water pump', category: 'electrical', location: 'Store' });
  const transfer = (await ok(req('/v1/assets/transfers', clerk, { asset: sendAsset.id, requestKey: w.next('trf'), type: 'temple', toTemple: w.temple('b'), toLocation: 'Temple B store', reason: 'Surplus at temple A' }))).transfer;
  n(transfer.id, 'transfer proposed');
  const spare = (await ok(req('/v1/assets/spares', clerk, { code: 'OIL-FLT-25', name: 'Oil filter (25 kVA)', unit: 'nos', reorderLevel: 2 }))).spare; n(spare.id, 'spare low');
  await ok(req('/v1/assets/spares/move', clerk, { spare: spare.id, requestKey: w.next('spm'), type: 'receipt', quantity: 1 }));
  const tag = (await ok(req('/v1/assets/tags', clerk, { asset: verified.id }))).tag; n(tag.id, 'tag'); names.set(tag.code, '{tag code}');
  await ok(req('/v1/assets/schedules', supervisor, { asset: verified.id, requestKey: w.next('pms'), task: 'Change oil and filters', intervalDays: 90, firstDueOn: w.day(20) }));

  // ---- The roles a live temple runs on (EO-final, one line of review, like the laptop temple). ----
  w.minute();
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  const seat = (login: string, role: string) => { const a = { ...assignmentFor(role, place, h.clock().getTime(), true, true), id: role + '@final' }; h.accounts.get(login)!.assignments.push(a); return a.id; };
  const admin = await h.signIn(demoModuleAdmin, seat(demoModuleAdmin, 'maintenance-administrator'));
  const finalOfficer = await h.signIn(demoGrantApprover, seat(demoGrantApprover, 'executive-officer'));
  w.minute();
  const sessions: Record<string, string> = {
    admin, officer: w.officer.a, finalOfficer, custodian: clerk, verifier, valuer, supervisor, contractor, otherContractor, certifier, worker, finance, accountant,
    reporter: w.kitchen, auditor: w.auditor, cashier: w.cashier, gate: w.gate, otherCustodian: clerkB,
    operator: w.operator, approver: w.approver, ministryFinance: w.ministryFinance, ministryReviewer,
  };
  const records = { noCustodian, unverified, verified, discrepancy, reported, assigned, repaired, closed, closedAsset, bill, valuedOk, valuePending, disposal, move, transfer, spare, tag, moveAsset, sendAsset };
  return { w, h, names, sessions, records, code: w.code('a'), temple: w.temple('a'), today: w.today, day: w.day };
}

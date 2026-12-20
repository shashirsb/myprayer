// Asset lifecycle (pre-GCP batch 7): M08-01 valuation, depreciation, disposal and transfers; M08-02 preventive schedules and spare parts;
// M08-04 QR tags and evidence retention. Separation of duties and authority limits on the server, temple isolation, retries, the MA-9 … MA-14
// rules through the Ministry approval path (labelled synthetic fixtures) and the production gate. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoAssetCustodian, demoAssetValuer, demoContractor, demoFinanceApprover, demoLogin, demoMaintenanceSupervisor, demoSecondCustodian, demoApprover } from '../dev/demo.ts';
import { memoryHospitality } from '../dev/hospitality.ts';
import { fixtureTemples, memoryRegistry } from '../dev/registry.ts';
import { assignmentFor, temples } from '../dev/roster.ts';
import { assetLifecycleFamily } from '../src/assets-lifecycle-policy.ts';
import { bookValue, financialYear } from '../src/assets-lifecycle.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { encodeJpeg } from '../src/receipt-image-process.ts';
import { hospitalityWorld } from './hospitality-world.ts';

const jpeg = (seed: number) => encodeJpeg({ width: 320, height: 240, rgb: Uint8Array.from({ length: 320 * 240 * 3 }, (_, i) => ((Math.floor(i / 3) % 320) * 255 / 320 + seed * 37) & 255) }, 85);

async function world() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [] } });
  const h = w.h;
  w.minute();
  const clerk = { a: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a'), b: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-b') };
  const clerk2 = await h.signIn(demoSecondCustodian, 'asset-custodian@temple-a');
  const valuer = await h.signIn(demoAssetValuer, 'asset-valuer@temple-a');
  const finance = { a: await h.signIn(demoFinanceApprover, 'finance-approver@temple-a'), b: await h.signIn(demoFinanceApprover, 'finance-approver@temple-b') };
  const clerk2b = await h.signIn(demoSecondCustodian, 'asset-custodian@temple-b');
  w.minute();
  const accountant = await h.signIn(demoLogin, 'accountant@temple-a');
  const supervisor = await h.signIn(demoMaintenanceSupervisor, 'maintenance-supervisor@temple-a');
  const contractor = await h.signIn(demoContractor, 'works-contractor@temple-a');
  const worker = await h.signIn(demoLogin, 'maintenance-worker@temple-a');          // demo-operator
  const selfClerk = await h.signIn(demoLogin, 'asset-custodian@temple-a');           // demo-operator again
  w.minute();
  const admin = await h.signIn(demoApprover, 'appointed-administrator@temple-a');
  const decider = await h.signIn(demoLogin, 'registry-approver@state');
  const req = h.request;
  const register = async (fields: Record<string, unknown> = {}, who = clerk.a) => (await w.ok(req('/v1/assets/register', who, { requestKey: w.next('ast'), name: 'Diesel generator 25 kVA',
    category: 'electrical', location: 'Generator room', condition: 'good', ...fields }))).asset;
  const custody = (asset: string, custodian = 'demo-operator', who = clerk.a) => w.ok(req('/v1/assets/custody', who, { asset, custodian, reason: 'Electrician on duty looks after it' }), 200);
  const value = (asset: string, amount: string, valuedOn = '2024-04-01', who = valuer) => req('/v1/assets/valuations', who, { asset, requestKey: w.next('val'), amount, valuedOn, basis: 'Synthetic replacement cost report' });
  const decideValuation = (valuation: string, decision = 'approve', who = finance.a) => req('/v1/assets/valuations/decide', who, { valuation, decision, note: 'Synthetic decision' });
  const overview = async (who = clerk.a) => w.ok(req('/v1/assets/lifecycle', who), 200);
  const rule = async (id: string, parameters: Record<string, unknown>, jurisdiction = 'syn-dist-1') => {
    const v = (await w.ok(req('/v1/hospitality/rules/propose', w.operator, { rule: id, jurisdiction, text: 'Synthetic fixture text for ' + id + ' (local verification only).', parameters, reason: 'Synthetic fixture' }))).version;
    await w.ok(req('/v1/hospitality/rules/review', w.approver, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
    return (await w.ok(req('/v1/hospitality/rules/decide', decider, { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + id, orderDate: w.today,
      authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision' }), 200)).version;
  };
  const events = async () => (await h.events()).filter(e => e.action.startsWith('assets.'));
  return { w, h, req, clerk, clerk2, clerk2b, valuer, finance, accountant, supervisor, contractor, worker, selfClerk, admin, register, custody, value, decideValuation, overview, rule, events };
}

test('M08-01 valuation and depreciation: independent valuer, approval within the instrument, book value, one run per completed financial year', async () => {
  const x = await world();
  const { w, req } = x;
  const asset = await x.register();
  await x.custody(asset.id);
  // The custodian (demo-operator) holds no valuer power; a valuer cannot value an asset in their own custody.
  await x.custody(asset.id, 'demo-asset-valuer');
  assert.equal((await x.value(asset.id, '40000')).json().error, 'self_valuation_refused');
  await x.custody(asset.id, 'demo-operator');
  assert.equal((await x.value(asset.id, '40000', '2024-04-01', x.clerk.a)).status, 403);
  assert.equal((await x.value(asset.id, '40000', '2099-01-01')).json().error, 'invalid_valuation_date');
  const pending = (await w.ok(x.value(asset.id, '40000'))).valuation;
  assert.equal(pending.status, 'pending');
  // One pending valuation per asset; the asset has no book value until it is approved.
  assert.equal((await x.value(asset.id, '41000')).json().error, 'valuation_already_pending');
  let row = (await x.overview()).assets.find((a: any) => a.id === asset.id);
  assert.equal(row.bookValueMinor, null);
  // The valuer cannot approve; temple B's approver cannot see it; the approver approves (₹40,000 within the synthetic ₹50,000 instrument).
  assert.equal((await x.decideValuation(pending.id, 'approve', x.valuer)).status, 403);
  assert.equal((await x.decideValuation(pending.id, 'approve', x.finance.b)).status, 403);
  await w.ok(x.decideValuation(pending.id), 200);
  assert.equal((await x.decideValuation(pending.id)).json().error, 'valuation_already_decided');
  row = (await x.overview()).assets.find((a: any) => a.id === asset.id);
  assert.equal(row.valuation.amountMinor, 4_000_000);
  assert.equal(row.bookValueMinor, bookValue(row.valuation, w.today));
  assert.ok(row.bookValueMinor < 3_000_000 && row.bookValueMinor > 2_800_000, 'straight line over 10 years from April 2024 (about 2.8 years)');
  // A revaluation above the approver's instrument is refused with the reason.
  const big = (await w.ok(x.value(asset.id, '90000', w.today))).valuation;
  assert.equal(big.kind, 'revaluation');
  assert.equal((await x.decideValuation(big.id)).json().error, 'authority_limit_exceeded');
  await w.ok(x.decideValuation(big.id, 'reject'), 200);

  // Depreciation: the accountant, a completed financial year only, once.
  assert.equal(financialYear(w.today).label, '2026-27');
  assert.equal((await req('/v1/assets/depreciation', x.accountant, { financialYear: '2026-27' })).json().error, 'financial_year_not_ended');
  assert.equal((await req('/v1/assets/depreciation', x.clerk.a, { financialYear: '2025-26' })).status, 403);
  const run = (await w.ok(req('/v1/assets/depreciation', x.accountant, { financialYear: '2025-26' }))).run;
  const line = run.lines.find((l: any) => l.assetId === asset.id);
  assert.equal(line.closingMinor, bookValue(row.valuation, '2026-03-31'));
  assert.equal(line.chargeMinor, line.openingMinor - line.closingMinor);
  assert.ok(Math.abs(line.chargeMinor - 380_000) < 2_000, 'about ₹3,800 a year');
  const again = await w.ok(req('/v1/assets/depreciation', x.accountant, { financialYear: '2025-26' }), 200);
  assert.equal(again.replayed, true);
  assert.equal(again.run.totalChargeMinor, run.totalChargeMinor);
  // Evidence: every step and refusal, with the valuer and approver named.
  const ev = await x.events();
  assert.ok(ev.some(e => e.action === 'assets.valuation.decide' && e.outcome === 'allowed' && e.detail?.valuer === 'demo-asset-valuer'));
  assert.ok(ev.some(e => e.action === 'assets.valuation.record' && e.outcome === 'denied' && e.reason === 'self_valuation_refused'));
  assert.ok(ev.some(e => e.action === 'assets.depreciation.run' && e.outcome === 'allowed' && e.detail?.financialYear === '2025-26'));
});

test('M08-01 disposal and transfers: no disposal with open work, independent approval, moves received by another custodian, temple transfers accepted by the receiving temple', async () => {
  const x = await world();
  const { w, req } = x;
  const asset = await x.register();
  await x.custody(asset.id);
  // Open work blocks disposal.
  const wo = (await w.ok(req('/v1/assets/faults', w.kitchen, { asset: asset.id, requestKey: w.next('wo'), description: 'Does not start on the first attempt', severity: 'normal' }))).workOrder;
  const propose = (fields: Record<string, unknown>, who = x.clerk.a) => req('/v1/assets/disposals', who, { asset: asset.id, requestKey: w.next('dsp'), method: 'write-off', reason: 'Beyond economic repair after flood', ...fields });
  assert.equal((await propose({})).json().error, 'work_order_open');
  assert.equal((await propose({ method: 'scrap', proceeds: '1500' })).json().error, 'proceeds_reference_required');
  assert.equal((await propose({ method: 'teleport' })).json().error, 'invalid_disposal_method');
  void wo;

  // A second asset: valued, tagged, scheduled, then written off with approval.
  const gen = await x.register({ name: 'Water pump 2 HP', category: 'plumbing', location: 'Tank yard' });
  await x.custody(gen.id);
  const v = (await w.ok(x.value(gen.id, '20000'))).valuation;
  await w.ok(x.decideValuation(v.id), 200);
  await w.ok(req('/v1/assets/tags', x.clerk.a, { asset: gen.id }));
  await w.ok(req('/v1/assets/schedules', x.supervisor, { asset: gen.id, requestKey: w.next('pms'), task: 'Grease bearings and check seals', intervalDays: 30, firstDueOn: w.day(20) }));
  const d = (await w.ok(req('/v1/assets/disposals', x.clerk.a, { asset: gen.id, requestKey: w.next('dsp'), method: 'write-off', reason: 'Motor burnt out, beyond repair' }))).disposal;
  assert.ok(d.bookValueMinor > 0);
  assert.equal((await req('/v1/assets/disposals/decide', x.clerk.a, { disposal: d.id, decision: 'approve', note: 'Self approval' })).status, 403);
  assert.equal((await req('/v1/assets/disposals/decide', x.finance.b, { disposal: d.id, decision: 'approve', note: 'Other temple' })).status, 403);
  await w.ok(req('/v1/assets/disposals/decide', x.finance.a, { disposal: d.id, decision: 'approve', note: 'Write-off approved (synthetic)' }), 200);
  let ov = await x.overview();
  const gone = ov.assets.find((a: any) => a.id === gen.id);
  assert.equal(gone.status, 'disposed');
  assert.equal(gone.tag, null, 'the tag is retired with the asset');
  assert.equal(ov.schedules.find((s: any) => s.assetId === gen.id).active, false);
  // A disposed asset takes no new work, custody or valuation, and keeps its number.
  assert.equal((await req('/v1/assets/faults', w.kitchen, { asset: gen.id, requestKey: w.next('wo'), description: 'Still leaking after disposal', severity: 'normal' })).json().error, 'asset_not_in_register');
  assert.equal((await x.value(gen.id, '100')).json().error, 'asset_not_in_register');

  // Location move: dispatched by one custodian, received by another (never the dispatcher).
  const fan = await x.register({ name: 'Ceiling fan set', category: 'electrical', location: 'Dining hall' });
  const move = (await w.ok(req('/v1/assets/transfers', x.clerk.a, { asset: fan.id, requestKey: w.next('trf'), type: 'location', toLocation: 'Annadana hall', reason: 'Hall renovation' }))).transfer;
  assert.equal(move.status, 'in_transit');
  assert.equal((await req('/v1/assets/transfers/receive', x.clerk.a, { transfer: move.id })).json().error, 'self_transfer_refused');
  assert.equal((await req('/v1/assets/transfers/receive', x.clerk.b, { transfer: move.id })).status, 403);
  await w.ok(req('/v1/assets/transfers/receive', x.clerk2, { transfer: move.id }), 200);
  ov = await x.overview();
  assert.equal(ov.assets.find((a: any) => a.id === fan.id).location, 'Annadana hall');

  // Temple transfer: approved by temple A's finance approver, accepted by a custodian of temple B, registered there under B's number.
  const pump = await x.register({ name: 'Pressure washer', category: 'other', location: 'Store room' });
  const pv = (await w.ok(x.value(pump.id, '15000'))).valuation;
  await w.ok(x.decideValuation(pv.id), 200);
  const t = (await w.ok(req('/v1/assets/transfers', x.clerk.a, { asset: pump.id, requestKey: w.next('trf'), type: 'temple', toTemple: w.temple('b'), toLocation: 'Temple B store', reason: 'Surplus at temple A' }))).transfer;
  assert.equal(t.status, 'proposed');
  assert.equal((await req('/v1/assets/transfers/receive', x.clerk2b, { transfer: t.id })).json().error, 'transfer_not_approved');
  assert.equal((await req('/v1/assets/transfers/decide', x.clerk.a, { transfer: t.id, decision: 'approve', note: 'self' })).status, 403);
  await w.ok(req('/v1/assets/transfers/decide', x.finance.a, { transfer: t.id, decision: 'approve', note: 'Transfer approved (synthetic)' }), 200);
  // Temple B sees what it must accept, and nothing else of temple A.
  assert.equal((await req('/v1/assets/transfers/receive', x.clerk.b, { transfer: t.id })).json().error, 'self_transfer_refused', 'the proposer, even at the receiving temple');
  const ovB = await x.overview(x.clerk2b);
  assert.deepEqual(ovB.incoming.map((i: any) => i.number), [t.number]);
  assert.equal(ovB.assets.some((a: any) => a.id === pump.id), false);
  assert.equal((await req('/v1/assets/transfers/receive', x.clerk2, { transfer: t.id })).status, 403, 'a temple A custodian cannot accept for temple B');
  const accepted = await w.ok(req('/v1/assets/transfers/receive', x.clerk2b, { transfer: t.id }), 200);
  assert.match(accepted.asset.number, new RegExp('^' + w.code('b').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/AST/'));
  assert.equal(accepted.asset.transferredFrom.assetNumber, pump.number);
  assert.equal(accepted.asset.valuation.amountMinor, t.bookValueMinor);
  assert.equal((await x.overview()).assets.find((a: any) => a.id === pump.id).status, 'transferred_out');
  // Screens: the lifecycle page and its drawers render for the custodian and the approver; another temple's drawer is not found.
  const pageA = await x.h.request('/temple/assets/lifecycle', x.clerk.a);
  assert.equal(pageA.status, 200);
  // Values and approvals lists the transfer; the lifecycle assets list moved to QR tags (and stays on Values for staff without the register).
  assert.ok(pageA.text.includes('data-transfer-status="' + t.number + ':received"'));
  assert.ok((await x.h.request('/temple/assets/lifecycle/tags', x.clerk.a)).text.includes('data-lifecycle-assets'));
  for (const url of ['/assets/' + fan.id, '/disposals/' + d.id, '/transfers/' + t.id, '/valuations/' + pv.id]) assert.equal((await x.h.request('/temple/assets/lifecycle' + url, x.finance.a)).status, 200, url);
  assert.equal((await x.h.request('/temple/assets/lifecycle/assets/' + fan.id, x.clerk2b)).status, 404);
  assert.ok((await x.h.request('/temple/assets', x.clerk.a)).text.includes('data-asset-lifecycle'));
  const ev = await x.events();
  assert.ok(ev.some(e => e.action === 'assets.transfer.left' && e.institution === w.temple('a')));
  assert.ok(ev.some(e => e.action === 'assets.transfer.receive' && e.institution === w.temple('b') && e.outcome === 'allowed'));
});

test('M08-02 preventive schedules and spares: one work order per due date, open work waits, spares only to assigned orders and never by the assignee', async () => {
  const x = await world();
  const { w, req } = x;
  const asset = await x.register();
  await x.custody(asset.id);
  const schedule = (fields: Record<string, unknown>, who = x.supervisor) => req('/v1/assets/schedules', who, { asset: asset.id, requestKey: w.next('pms'), task: 'Change oil and filters', intervalDays: 90, firstDueOn: w.day(3), ...fields });
  assert.equal((await schedule({ intervalDays: 2 })).json().error, 'invalid_interval');
  assert.equal((await schedule({}, x.clerk.a)).status, 403);
  const s = (await w.ok(schedule({}))).schedule;
  // Generate: due within the 7-day lead time → one preventive work order, due on the schedule date; generating again creates nothing.
  const first = await w.ok(req('/v1/assets/schedules/generate', x.supervisor, {}), 200);
  assert.equal(first.created.length, 1);
  const wo = first.created[0];
  assert.equal(wo.source.module, 'preventive');
  assert.equal(wo.dueBy, w.day(3));
  assert.equal((await w.ok(req('/v1/assets/schedules/generate', x.supervisor, {}), 200)).created.length, 0);
  let ov = await x.overview();
  assert.equal(ov.schedules.find((y: any) => y.id === s.id).nextDueOn, w.day(93));
  // A second schedule on the same asset, due now, waits for the open order.
  await w.ok(schedule({ task: 'Inspect exhaust and battery', intervalDays: 30, firstDueOn: w.today }));
  const waiting = await w.ok(req('/v1/assets/schedules/generate', x.supervisor, {}), 200);
  assert.equal(waiting.created.length, 0);
  assert.deepEqual(waiting.waiting.map((y: any) => y.reason), ['work_order_open']);

  // Spares.
  const spare = (await w.ok(req('/v1/assets/spares', x.clerk.a, { code: 'OIL-FLT-25', name: 'Oil filter (25 kVA)', unit: 'nos', reorderLevel: 2 }))).spare;
  const move = (fields: Record<string, unknown>, who = x.clerk.a) => req('/v1/assets/spares/move', who, { spare: spare.id, requestKey: w.next('spm'), ...fields });
  await w.ok(move({ type: 'receipt', quantity: 4, supplierRef: 'INV-SYN-55' }));
  assert.equal((await move({ type: 'issue', quantity: 1, workOrder: wo.id })).json().error, 'work_order_not_assigned');
  // Assign the order to demo-operator's maintenance-worker assignment: demo-operator (also a custodian) cannot issue to it.
  const choices = await w.ok(req('/v1/assets', x.supervisor), 200);
  void choices;
  await w.ok(req('/v1/assets/work-orders/assign', x.supervisor, { workOrder: wo.id, assignee: 'demo-operator|maintenance-worker@temple-a' }), 200);
  assert.equal((await move({ type: 'issue', quantity: 1, workOrder: wo.id }, x.selfClerk)).json().error, 'self_issue_refused');
  assert.equal((await move({ type: 'issue', quantity: 9, workOrder: wo.id })).json().error, 'insufficient_spares');
  const issued = await w.ok(move({ type: 'issue', quantity: 3, workOrder: wo.id }));
  assert.equal(issued.spare.onHand, 1);
  assert.equal((await move({ type: 'return', quantity: 4, workOrder: wo.id })).json().error, 'return_exceeds_issued');
  await w.ok(move({ type: 'return', quantity: 1, workOrder: wo.id }));
  ov = await x.overview();
  const sp = ov.spares.find((y: any) => y.id === spare.id);
  assert.equal(sp.onHand, 2);
  assert.equal(sp.reorder, true, 'at the reorder level');
  const order = await w.ok(req('/v1/assets/work-order?id=' + wo.id, x.supervisor), 200);
  assert.deepEqual(order.workOrder.spares, [{ spareId: spare.id, code: 'OIL-FLT-25', quantity: 2 }]);
  // Another temple cannot see or move temple A's spares.
  assert.equal((await move({ type: 'receipt', quantity: 1 }, x.clerk.b)).status, 403);
  // Retry: same key and content returns the same movement.
  const key = w.next('spm');
  const r1 = await w.ok(req('/v1/assets/spares/move', x.clerk.a, { spare: spare.id, requestKey: key, type: 'receipt', quantity: 5 }));
  const r2 = await w.ok(req('/v1/assets/spares/move', x.clerk.a, { spare: spare.id, requestKey: key, type: 'receipt', quantity: 5 }), 200);
  assert.equal(r2.move.id, r1.move.id);
  assert.equal((await req('/v1/assets/spares/move', x.clerk.a, { spare: spare.id, requestKey: key, type: 'receipt', quantity: 6 })).json().error, 'request_key_reused');
});

test('M08-04 QR tags and evidence retention: one active tag, reissue with a reason, scans open the asset only for its temple or the assignee, sweep and legal hold', async () => {
  const x = await world();
  const { w, h, req } = x;
  const asset = await x.register();
  await x.custody(asset.id);
  const tag = (await w.ok(req('/v1/assets/tags', x.clerk.a, { asset: asset.id }))).tag;
  assert.match(tag.code, /^MPT-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal((await req('/v1/assets/tags', x.clerk.a, { asset: asset.id })).json().error, 'tag_already_active');
  assert.equal((await req('/v1/assets/tags', x.clerk.a, { asset: asset.id, reissue: true })).json().error, 'reason_required');
  const re = await w.ok(req('/v1/assets/tags', x.clerk.a, { asset: asset.id, reissue: true, reason: 'Label damaged by rain' }));
  assert.equal(re.retired.id, tag.id);
  const code = re.tag.code;
  // Scans: a reader of temple A gets the asset; temple B staff, a retired or an unknown code get the same answer.
  const scan = (c: string, who: string) => req('/v1/assets/tags/scan', who, { code: c });
  const seen = await w.ok(scan(code.toLowerCase(), x.supervisor), 200);
  assert.equal(seen.view, 'reader');
  assert.equal(seen.asset.number, asset.number);
  const refusals = [await scan(code, x.clerk.b), await scan(tag.code, x.clerk.a), await scan('MPT-AAAA-AAAA-AAAA', x.clerk.a)];
  assert.deepEqual(refusals.map(r => [r.status, r.json().error]), [[404, 'tag_not_found'], [404, 'tag_not_found'], [404, 'tag_not_found']]);
  // The contractor assigned to the open order sees the order, not the register.
  const wo = (await w.ok(req('/v1/assets/faults', w.kitchen, { asset: asset.id, requestKey: w.next('wo'), description: 'Smoke from the exhaust on start', severity: 'high' }))).workOrder;
  const contractorAssignment = (await w.ok(req('/v1/assets', x.supervisor), 200)) && 'works-contractor@temple-a';
  await w.ok(req('/v1/assets/work-orders/assign', x.supervisor, { workOrder: wo.id, assignee: 'demo-contractor|' + contractorAssignment }), 200);
  const asAssignee = await w.ok(scan(code, x.contractor), 200);
  assert.deepEqual([asAssignee.view, asAssignee.workOrder.id], ['assignee', wo.id]);
  assert.equal(asAssignee.asset.custodian, undefined);
  // The public page for a scanned tag shows nothing about the asset.
  const pub = await h.request('/asset-tag/' + code);
  assert.equal(pub.status, 200);
  assert.ok(!pub.text.includes(asset.name) && !pub.text.includes(asset.number) && pub.text.includes('data-public-tag'));
  // Printable label: the custodian only.
  assert.equal((await h.request('/temple/assets/lifecycle/tags/' + re.tag.id + '/label.svg', x.clerk.a)).status, 200);
  { const r = await h.request('/temple/assets/lifecycle/tags/' + re.tag.id + '/label.svg', x.clerk.b); assert.equal(r.status, 403, r.text); }

  // Retention: an unused verification upload is purged after 7 days; a legal hold keeps a disposed asset's evidence.
  const up = await h.raw('/v1/assets/evidence?purpose=verification&asset=' + asset.id, x.clerk2, jpeg(3));
  assert.equal(up.status, 201, up.text);
  assert.equal((await w.ok(req('/v1/assets/evidence/sweep', x.clerk.a, {}), 200)).purged, 0);
  h.advance(8 * 86_400_000);   // sessions expire like real ones: sign in again
  h.resetSessions();
  w.minute();
  const clerk = await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a');
  const kitchen = await h.signIn(demoLogin, 'kitchen-lead@temple-a');
  { const r = await req('/v1/assets/evidence/sweep', kitchen, {}); assert.equal(r.status, 403, r.text + ' ' + kitchen); }
  const swept = await w.ok(req('/v1/assets/evidence/sweep', clerk, {}), 200);
  assert.equal(swept.purged, 1);
  assert.equal((await w.ok(req('/v1/assets/evidence/sweep', clerk, {}), 200)).purged, 0, 'idempotent');
  const ov = await w.ok(req('/v1/assets/lifecycle', clerk), 200);
  assert.equal(ov.retention.purged, 1);
  // Legal hold: an administrator with policy approval only.
  const admin = await h.signIn(demoApprover, 'appointed-administrator@temple-a');
  assert.equal((await req('/v1/assets/evidence/hold', clerk, { asset: asset.id, hold: true, reason: 'Insurance claim pending' })).status, 403);
  await w.ok(req('/v1/assets/evidence/hold', admin, { asset: asset.id, hold: true, reason: 'Insurance claim pending' }), 200);
  assert.ok((await w.ok(req('/v1/assets/lifecycle', clerk), 200)).assets.find((a: any) => a.id === asset.id).evidenceHold);
  const ev = (await h.events()).filter(e => e.action === 'assets.evidence.sweep' && e.outcome === 'allowed' && e.detail?.reason === 'unused_upload');
  assert.equal(ev.length, 1);
});

test('MA-9 … MA-14: proposed values with rationale and approver, validated parameters, synthetic approvals change behaviour, production refuses until the department decides', async () => {
  assert.deepEqual(assetLifecycleFamily.ids, ['MA-9', 'MA-10', 'MA-11', 'MA-12', 'MA-13', 'MA-14']);
  for (const r of assetLifecycleFamily.rules) assert.ok(r.rule.length > 40 && r.rationale.length > 20 && r.approver.length > 5, r.id);
  const none = assetLifecycleFamily.settings([], false);
  assert.equal(none.productionReady, false);
  assert.ok(Object.values(none.sources).every(s => s.state === 'demo-default'));
  assert.ok('error' in assetLifecycleFamily.validate('MA-10', { disposalMethods: ['auction'] }), 'write-off must stay possible');
  assert.ok('error' in assetLifecycleFamily.validate('MA-12', { minIntervalDays: 0 }));
  // A synthetic approval is labelled and never production-eligible.
  const synthetic = assetLifecycleFamily.settings([{ rule: 'MA-11', version: 1, status: 'approved', synthetic: true, parameters: { interTempleTransfers: false, transferAcceptDays: 14 } }], true);
  assert.equal(synthetic.settings.interTempleTransfers, true, 'production ignores synthetic approvals');
  assert.equal(assetLifecycleFamily.settings([{ rule: 'MA-11', version: 1, status: 'approved', synthetic: true, parameters: { interTempleTransfers: false } }], false).sources['MA-11'].state, 'approved-synthetic-fixture');

  // Through the Ministry approval path (synthetic fixture): MA-11 turns temple transfers off for district 1.
  const x = await world();
  const { w, req } = x;
  const asset = await x.register();
  assert.equal((await req('/v1/hospitality/rules/propose', w.operator, { rule: 'MA-11', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for MA-11 (local verification only).', parameters: { transferAcceptDays: 0 }, reason: 'Synthetic fixture' })).json().error, 'invalid_parameters');
  await x.rule('MA-11', { interTempleTransfers: false, transferAcceptDays: 14 });
  assert.equal((await req('/v1/assets/transfers', x.clerk.a, { asset: asset.id, requestKey: w.next('trf'), type: 'temple', toTemple: w.temple('b'), toLocation: 'Store', reason: 'Surplus' })).json().error, 'inter_temple_transfers_disabled');
  const ov = await x.overview();
  assert.equal(ov.sources['MA-11'].state, 'approved-synthetic-fixture');
  assert.equal(ov.productionReady, false);

  // Production: every lifecycle write is refused while a rule is undecided by the department.
  const evidence = memoryEvidence();
  const registry = memoryRegistry(evidence, fixtureTemples());
  const store = memoryHospitality(evidence, registry.serial);
  const [A] = temples;
  const actors: Record<string, unknown> = { clerk: { personId: 'syn-clerk', assignment: assignmentFor('asset-custodian', A), synthetic: true } };
  const prod = makeHospitalityServices(store, { activeActor: async (s: string) => actors[s] as never }, { registry, production: true });
  await assert.rejects(prod.assetLifecycle.registerSpare('clerk', { code: 'SPR-1', name: 'Fuse set', unit: 'nos' }), (e: Error) => e.message === 'asset_lifecycle_rules_pending');
});

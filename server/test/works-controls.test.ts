// Module 16: contract creation and execution, amendments, milestones, measurement, bills with retention, completion (TW-7 … TW-12).
import assert from 'node:assert/strict';
import test from 'node:test';
import { tendersWorld } from './tenders-world.ts';
import type { Contract } from './tenders-world.ts';

type Reply = { status: number; text: string; json: () => Record<string, any> };
const refused = async (reply: Promise<Reply> | Reply, status: number, reason: string) => { const r = await reply; assert.equal(r.status, status, r.text); assert.equal(r.json().error, reason, r.text); };

test('the contract follows the award: security, period, milestones and the vendor\'s own acceptance; execution by a different sanctioner', async () => {
  const x = await tendersWorld();
  const { ok, req, who, day } = x;
  const a = await x.awarded();
  const base = { requestKey: x.w.next('wc'), tender: a.tender.id, startDay: day(10), endDay: day(130), securityReference: 'BG-SYN-001', securityAmount: 1350, milestones: 'Plinth; ' + day(60) + '; 50\nPaint; ' + day(120) + '; 50' };
  await refused(req('/v1/works/contracts', await who.exec(), base), 403, 'permission_denied');
  await refused(req('/v1/works/contracts', await who.officer(), { ...base, securityAmount: 100 }), 400, 'performance_security_below_required');
  await refused(req('/v1/works/contracts', await who.officer(), { ...base, endDay: day(900) }), 400, 'contract_period_too_long');
  await refused(req('/v1/works/contracts', await who.officer(), { ...base, milestones: 'Plinth; ' + day(60) + '; 40\nPaint; ' + day(120) + '; 50' }), 400, 'milestone_weights_must_total_100');
  await refused(req('/v1/works/contracts', await who.officer(), { ...base, milestones: 'Plinth; ' + day(500) + '; 100' }), 400, 'invalid_milestones');
  await refused(req('/v1/works/contracts', await who.officer(), { ...base, assetNumber: 'NO-SUCH-ASSET' }), 409, 'asset_not_found');
  const c = (await ok(req('/v1/works/contracts', await who.officer(), base))).contract as Contract;
  assert.equal(c.status, 'draft');
  const again = await req('/v1/works/contracts', await who.officer(), base);
  assert.equal(again.status, 200);
  assert.equal(again.json().replayed, true);
  await refused(req('/v1/works/contracts', await who.officer(), { ...base, requestKey: x.w.next('wc') }), 409, 'contract_exists');
  // Execution needs the vendor's acceptance by its own staff.
  await refused(req('/v1/works/contracts/execute', await who.signer(1, a.tender.code), { contract: c.id, reason: 'Synthetic execution' }), 409, 'vendor_acceptance_required');
  await refused(req('/v1/works/contracts/accept', await who.vendor(0, a.tender.code), { contract: c.id, signatory: 'Other Vendor', signRef: 'SIGN-SYN-0002' }), 403, 'permission_denied');
  await refused(req('/v1/works/contracts/accept', await who.vendor(1, 'TND-2'), { contract: c.id, signatory: 'Wrong Tender', signRef: 'SIGN-SYN-0003' }), 403, 'permission_denied');
  await ok(req('/v1/works/contracts/accept', await who.vendor(1, a.tender.code), { contract: c.id, signatory: 'Synthetic Builders 2', signRef: 'SIGN-SYN-0001' }), 200);
  await refused(req('/v1/works/contracts/execute', await who.officer(), { contract: c.id, reason: 'Synthetic execution' }), 403, 'permission_denied');
  const done = await ok(req('/v1/works/contracts/execute', await who.signer(1, a.tender.code), { contract: c.id, reason: 'Synthetic execution' }), 200);
  assert.equal(done.contract.status, 'active');
  // The other vendor's staff and a sanctioner of another tender cannot read the contract.
  assert.equal((await req('/v1/works/contract?id=' + c.id, await who.vendor(0, a.tender.code))).status, 403);
  assert.equal((await req('/v1/works/contract?id=' + c.id, await who.vendor(1, a.tender.code))).status, 200);
  assert.equal((await req('/v1/works/contract?id=' + c.id, await who.signer(0, 'TND-2'))).status, 403);
});

test('amendments: independent approval, limits on variation and extension, and the contract value follows the approved change', async () => {
  const x = await tendersWorld();
  const { ok, req, who, day } = x;
  const a = await x.active();
  const code = a.tender.code, c = a.contract;
  const propose = async (fields: Record<string, unknown>) => req('/v1/works/amendments', await who.officer(), { contract: c.id, requestKey: x.w.next('amd'), reason: 'Synthetic amendment', ...fields });
  const ext = await propose({ kind: 'time', newEndDay: day(130 + 30) });
  assert.equal(ext.status, 201, ext.text);
  const amendment = ext.json().amendment;
  await refused(req('/v1/works/amendments/decide', await who.officer(), { amendment: amendment.id, decision: 'approve', reason: 'Synthetic' }), 403, 'permission_denied');
  const approved = await ok(req('/v1/works/amendments/decide', await who.signer(0, code), { amendment: amendment.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  assert.equal(approved.contract.endDay, day(160));
  // Variation limit (TW-8: 10 % of the original value): +15 % on the plinth item is refused at approval or proposal.
  const big = await propose({ kind: 'quantity', itemCode: 'PLINTH', quantity: 14 });
  assert.equal(big.status, 409, big.text);
  assert.equal(big.json().error, 'variation_limit_exceeded');
  // The cumulative extension is limited (TW-8: 180 days): 30 approved plus 160 more is refused when proposed.
  const longer = await propose({ kind: 'time', newEndDay: day(160 + 160) });
  assert.equal(longer.status, 409, longer.text);
  assert.equal(longer.json().error, 'extension_limit_exceeded');
  // A proposal can be rejected by a sanctioner (reason recorded) and nothing changes.
  const spare = await propose({ kind: 'time', newEndDay: day(160 + 10) });
  assert.equal(spare.status, 201, spare.text);
  const rejected = await ok(req('/v1/works/amendments/decide', await who.signer(1, code), { amendment: spare.json().amendment.id, decision: 'reject', reason: 'Synthetic rejection' }), 200);
  assert.equal(rejected.amendment.status, 'rejected');
  assert.equal(rejected.contract.endDay, day(160));
  // A small quantity change within the limit changes the value.
  const small = await propose({ kind: 'quantity', itemCode: 'PAINT', quantity: 105 });
  assert.equal(small.status, 201, small.text);
  const after = await ok(req('/v1/works/amendments/decide', await who.signer(1, code), { amendment: small.json().amendment.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  assert.equal(after.contract.valueMinor, a.contract.valueMinor + 5 * 90 * 100);
  assert.equal((await x.contractView(c.id, await who.officer())).reconciliation.ok, true);
});

test('milestones need site progress, the vendor\'s claim and an independent certification; measurement is bounded by the contract quantity', async () => {
  const x = await tendersWorld();
  const { ok, req, who, day } = x;
  const a = await x.active();
  const code = a.tender.code, c = a.contract, [m1] = c.milestones;
  await x.at(day(10), '11:00');
  await refused(req('/v1/works/milestones/claim', await who.vendor(1, code), { contract: c.id, milestone: m1!.id }), 409, 'progress_not_complete');
  await refused(req('/v1/works/milestones/progress', await who.officer(), { contract: c.id, milestone: m1!.id, progress: 100, note: 'Synthetic' }), 403, 'permission_denied');
  await ok(req('/v1/works/milestones/progress', await who.engineer(), { contract: c.id, milestone: m1!.id, progress: 60, note: 'Synthetic progress' }), 200);
  await refused(req('/v1/works/milestones/progress', await who.engineer(), { contract: c.id, milestone: m1!.id, progress: 40, note: 'Synthetic progress back' }), 409, 'progress_cannot_decrease');
  await ok(req('/v1/works/milestones/progress', await who.engineer(), { contract: c.id, milestone: m1!.id, progress: 100, note: 'Synthetic progress' }), 200);
  await refused(req('/v1/works/milestones/claim', await who.vendor(0, code), { contract: c.id, milestone: m1!.id }), 403, 'permission_denied');
  await refused(req('/v1/works/milestones/certify', await who.certifier(), { contract: c.id, milestone: m1!.id, decision: 'certify', note: 'Synthetic' }), 409, 'milestone_not_claimed');
  await ok(req('/v1/works/milestones/claim', await who.vendor(1, code), { contract: c.id, milestone: m1!.id }), 200);
  await refused(req('/v1/works/milestones/certify', await who.engineer(), { contract: c.id, milestone: m1!.id, decision: 'certify', note: 'Synthetic' }), 403, 'permission_denied');
  const returned = await ok(req('/v1/works/milestones/certify', await who.certifier(), { contract: c.id, milestone: m1!.id, decision: 'return', note: 'Synthetic: rework the edge' }), 200);
  assert.equal(returned.contract.milestones[0].status, 'open');
  // Measurement.
  const rec = async (item: string, q: number, extra: Record<string, unknown> = {}) => req('/v1/works/measurements', await who.engineer(), { contract: c.id, requestKey: x.w.next('msr'), itemCode: item, quantity: q, day: day(10), location: 'East wall', ...extra });
  await refused(rec('PLINTH', 0), 400, 'invalid_quantity');
  await refused(rec('NOPE', 1), 400, 'invalid_item');
  await refused(rec('PLINTH', 5, { day: day(11) }), 400, 'invalid_day');
  const first = await rec('PLINTH', 6);
  assert.equal(first.status, 201, first.text);
  const over = await rec('PLINTH', 5);
  assert.equal(over.status, 409, over.text);
  assert.equal(over.json().error, 'exceeds_contract_quantity');
  // The vendor acknowledges first (TW-10), then a different person checks; the engineer cannot check their own entry.
  const id = first.json().measurement.id;
  await refused(req('/v1/works/measurements/check', await who.certifier(), { measurement: id, outcome: 'certified', note: 'Synthetic check' }), 409, 'acknowledgement_required');
  await ok(req('/v1/works/measurements/acknowledge', await who.vendor(1, code), { measurement: id }), 200);
  await refused(req('/v1/works/measurements/check', await who.engineer(), { measurement: id, outcome: 'certified', note: 'Synthetic check' }), 403, 'permission_denied');
  const checked = await ok(req('/v1/works/measurements/check', await who.certifier(), { measurement: id, outcome: 'certified', certifiedQuantity: 5, note: 'Synthetic check: 5 accepted' }), 200);
  assert.equal(checked.measurement.certifiedQuantity, 5);
  // Replay of a recorded measurement does not double it.
  const key = x.w.next('msr');
  const one = await req('/v1/works/measurements', await who.engineer(), { contract: c.id, requestKey: key, itemCode: 'PAINT', quantity: 20, day: day(10), location: 'West wall' });
  const two = await req('/v1/works/measurements', await who.engineer(), { contract: c.id, requestKey: key, itemCode: 'PAINT', quantity: 20, day: day(10), location: 'West wall' });
  assert.equal(one.status, 201); assert.equal(two.status, 200); assert.equal(two.json().replayed, true);
});

test('bills: only certified measurements, retention withheld, independent approval, simulated payout once; rejection frees the measurements', async () => {
  const x = await tendersWorld();
  const { ok, req, who, day } = x;
  const a = await x.active();
  const code = a.tender.code, c = a.contract;
  await x.at(day(10), '11:00');
  await refused(req('/v1/works/bills', await who.accountant(), { contract: c.id, requestKey: x.w.next('bil'), kind: 'running' }), 409, 'nothing_to_bill');
  const certify = async (item: string, q: number) => {
    const m = (await ok(req('/v1/works/measurements', await who.engineer(), { contract: c.id, requestKey: x.w.next('msr'), itemCode: item, quantity: q, day: day(10), location: 'South wall' }))).measurement;
    await ok(req('/v1/works/measurements/acknowledge', await who.vendor(1, code), { measurement: m.id }), 200);
    await ok(req('/v1/works/measurements/check', await who.certifier(), { measurement: m.id, outcome: 'certified', note: 'Synthetic check measurement' }), 200);
    return m.id as string;
  };
  await certify('PLINTH', 4);
  await refused(req('/v1/works/bills', await who.exec(), { contract: c.id, requestKey: x.w.next('bil'), kind: 'running' }), 403, 'permission_denied');
  const bill = (await ok(req('/v1/works/bills', await who.accountant(), { contract: c.id, requestKey: x.w.next('bil'), kind: 'running' }))).bill;
  assert.equal(bill.grossMinor, 4 * 1800 * 100);
  assert.equal(bill.retentionMinor, 36_000);
  await refused(req('/v1/works/bills', await who.accountant(), { contract: c.id, requestKey: x.w.next('bil'), kind: 'running' }), 409, 'nothing_to_bill');
  await refused(req('/v1/works/bills/release', await who.accountant(), { bill: bill.id }), 409, 'bill_not_approved');
  const rejected = await ok(req('/v1/works/bills/decide', await who.finance(), { bill: bill.id, decision: 'reject', reason: 'Synthetic: wrong rate sheet' }), 200);
  assert.equal(rejected.bill.status, 'rejected');
  // The measurements are free again and a new bill can be recorded and approved.
  const again = (await ok(req('/v1/works/bills', await who.accountant(), { contract: c.id, requestKey: x.w.next('bil'), kind: 'running' }))).bill;
  assert.equal(again.grossMinor, bill.grossMinor);
  await ok(req('/v1/works/bills/decide', await who.finance(), { bill: again.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  await refused(req('/v1/works/bills/release', await who.finance(), { bill: again.id }), 403, 'permission_denied');
  const paid = await ok(req('/v1/works/bills/release', await who.accountant(), { bill: again.id }), 200);
  assert.equal(paid.bill.status, 'paid');
  await refused(req('/v1/works/bills/release', await who.accountant(), { bill: again.id }), 409, 'bill_not_approved');
  const view = await x.contractView(c.id, await who.officer());
  assert.equal(view.reconciliation.ok, true, JSON.stringify(view.reconciliation.checks));
  assert.equal(view.reconciliation.paidMinor, again.netMinor);
});

test('completion needs every milestone certified and no measurement waiting; closure waits for the defect liability period and the retention release', async () => {
  const x = await tendersWorld();
  const { ok, req, who, day } = x;
  const a = await x.active();
  const code = a.tender.code, c = a.contract;
  await x.at(day(10), '11:00');
  await refused(req('/v1/works/contracts/complete', await who.certifier(), { contract: c.id, note: 'Synthetic completion' }), 409, 'milestones_not_certified');
  for (const m of c.milestones) {
    await ok(req('/v1/works/milestones/progress', await who.engineer(), { contract: c.id, milestone: m.id, progress: 100, note: 'Synthetic progress' }), 200);
    await ok(req('/v1/works/milestones/claim', await who.vendor(1, code), { contract: c.id, milestone: m.id }), 200);
    await ok(req('/v1/works/milestones/certify', await who.certifier(), { contract: c.id, milestone: m.id, decision: 'certify', note: 'Synthetic certification' }), 200);
  }
  const waiting = (await ok(req('/v1/works/measurements', await who.engineer(), { contract: c.id, requestKey: x.w.next('msr'), itemCode: 'PAINT', quantity: 10, day: day(10), location: 'Gate' }))).measurement;
  await refused(req('/v1/works/contracts/complete', await who.certifier(), { contract: c.id, note: 'Synthetic completion' }), 409, 'measurements_awaiting_check');
  await ok(req('/v1/works/measurements/acknowledge', await who.vendor(1, code), { measurement: waiting.id }), 200);
  await ok(req('/v1/works/measurements/check', await who.certifier(), { measurement: waiting.id, outcome: 'rejected', note: 'Synthetic: not as built' }), 200);
  await refused(req('/v1/works/contracts/complete', await who.officer(), { contract: c.id, note: 'Synthetic completion' }), 403, 'permission_denied');
  const done = await ok(req('/v1/works/contracts/complete', await who.certifier(), { contract: c.id, note: 'Synthetic completion certificate' }), 200);
  assert.equal(done.contract.status, 'completed');
  assert.equal(done.contract.completion.dlpUntil, day(10 + 365));
  await refused(req('/v1/works/measurements', await who.engineer(), { contract: c.id, requestKey: x.w.next('msr'), itemCode: 'PAINT', quantity: 1, day: day(10), location: 'Gate' }), 409, 'contract_not_active');
  await refused(req('/v1/works/contracts/close', await who.certifier(), { contract: c.id, note: 'Synthetic closure' }), 409, 'defect_liability_period_running');
});

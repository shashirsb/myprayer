// Module 16: the tender path from draft to award and the works path from contract to closure, through the real endpoints.
import assert from 'node:assert/strict';
import test from 'node:test';
import { tendersWorld } from './tenders-world.ts';
import type { Contract } from './tenders-world.ts';

test('a tender goes from draft to award and a contract from execution to closure, with evidence at every step', async () => {
  const x = await tendersWorld();
  const { ok, req, who, day } = x;
  const a = await x.active();
  assert.equal(a.tender.status, 'awarded');
  assert.equal(a.contract.status, 'active');
  assert.equal(a.contract.valueMinor, a.tender.report!.recommended!.totalMinor);
  assert.ok(a.contract.valueMinor < a.tender.estimateMinor, 'the lowest bid (0.9 of the estimate) was awarded');
  assert.equal(a.contract.valueMinor, 2_700_000);
  const code = a.tender.code;
  // Works start: progress, claim, certification of the milestones.
  await x.at(day(10), '11:00');
  const [m1, m2] = a.contract.milestones;
  for (const m of [m1!, m2!]) {
    let c = (await x.contractView(a.contract.id, await who.officer())).contract as Contract;
    await ok(req('/v1/works/milestones/progress', await who.engineer(), { contract: c.id, milestone: m.id, progress: 100, note: 'Synthetic site progress' }), 200);
    await ok(req('/v1/works/milestones/claim', await who.vendor(1, code), { contract: c.id, milestone: m.id }), 200);
    await ok(req('/v1/works/milestones/certify', await who.certifier(), { contract: c.id, milestone: m.id, decision: 'certify', note: 'Synthetic certification' }), 200);
    c = (await x.contractView(a.contract.id, await who.officer())).contract as Contract;
    assert.equal(c.milestones.find(y => y.id === m.id)!.status, 'certified');
  }
  // Measurement book: recorded by the engineer, acknowledged by the vendor, checked by the certifier; billed at the contract rates.
  const quantities: Record<string, number> = { PLINTH: 10, PAINT: 100 };
  for (const [item, q] of Object.entries(quantities)) {
    const m = (await ok(req('/v1/works/measurements', await who.engineer(), { contract: a.contract.id, requestKey: x.w.next('msr'), itemCode: item, quantity: q, day: day(10), location: 'North wall' }))).measurement;
    await ok(req('/v1/works/measurements/acknowledge', await who.vendor(1, code), { measurement: m.id }), 200);
    await ok(req('/v1/works/measurements/check', await who.certifier(), { measurement: m.id, outcome: 'certified', note: 'Synthetic check measurement' }), 200);
  }
  const bill = (await ok(req('/v1/works/bills', await who.accountant(), { contract: a.contract.id, requestKey: x.w.next('bil'), kind: 'running' }))).bill;
  assert.equal(bill.grossMinor, 2_700_000);
  assert.equal(bill.retentionMinor, 135_000);
  assert.equal(bill.netMinor, 2_565_000);
  assert.equal((await req('/v1/works/bills/decide', await who.accountant(), { bill: bill.id, decision: 'approve', reason: 'Synthetic approval' })).status, 403, 'the accountant who recorded the bill has no approval power');
  await ok(req('/v1/works/bills/decide', await who.finance(), { bill: bill.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  const paid = (await ok(req('/v1/works/bills/release', await who.accountant(), { bill: bill.id }), 200)).bill;
  assert.equal(paid.status, 'paid');
  assert.match(paid.payout.reference, /./);
  // Completion, defect liability, final (retention) bill and closure.
  await ok(req('/v1/works/contracts/complete', await who.certifier(), { contract: a.contract.id, note: 'Synthetic completion certificate' }), 200);
  const done = (await x.contractView(a.contract.id, await who.officer())).contract as Contract & { completion: { dlpUntil: string } };
  assert.equal(done.status, 'completed');
  assert.equal((await req('/v1/works/contracts/close', await who.certifier(), { contract: a.contract.id, note: 'Synthetic closure' })).status, 409, 'closure waits for the defect liability period');
  await x.at(day(10 + 366 + 1), '11:00');
  const fin = (await ok(req('/v1/works/bills', await who.accountant(), { contract: a.contract.id, requestKey: x.w.next('bil'), kind: 'final' }))).bill;
  assert.equal(fin.grossMinor, 135_000, 'the final bill releases the retention');
  await ok(req('/v1/works/bills/decide', await who.finance(), { bill: fin.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  await ok(req('/v1/works/bills/release', await who.accountant(), { bill: fin.id }), 200);
  await ok(req('/v1/works/contracts/close', await who.certifier(), { contract: a.contract.id, note: 'Synthetic closure' }), 200);
  const view = await x.contractView(a.contract.id, await who.officer());
  assert.equal(view.contract.status, 'closed');
  assert.equal(view.reconciliation.ok, true, JSON.stringify(view.reconciliation.checks));
  assert.equal(view.reconciliation.billedGrossMinor, 2_700_000);
  assert.equal(view.reconciliation.retentionHeldMinor, 135_000);
  assert.equal(view.reconciliation.paidMinor, 2_565_000 + 135_000);
  const events = await x.events();
  for (const action of ['tender.create', 'tender.route', 'tender.sanction.approve', 'tender.publish', 'tender.bid.record', 'tender.open', 'tender.evaluate', 'tender.award.approve', 'works.contract.create', 'works.contract.execute',
    'works.milestone.certify', 'works.measurement.certify', 'works.bill.pay', 'works.contract.complete', 'works.contract.close'])
    assert.ok(events.some(e => e.action === action && e.outcome === 'allowed'), 'evidence for ' + action);
  assert.ok(events.some(e => e.action === 'works.bill.decide' && e.outcome === 'denied' && e.reason === 'permission_denied'), 'the refused approval by the accountant is evidenced');
});

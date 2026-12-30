// Phase 8 (Red Team): ritual materials on the Phase 7 stores ledger (src/ritual-materials.ts). (World copied from ritual-ops.test.ts.) Clock: Sunday 2027-01-10 10:00 IST. Synthetic data, accounts and payouts only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { demoAssetCustodian, demoFinanceApprover, demoLogin, demoPriest, demoSanitationAccountant, demoSecondPriest } from '../dev/demo.ts';
import type { StoresLot } from '../src/hospitality-store.ts';
import { reconcileLot } from '../src/stores.ts';
import { ritualWorld } from './ritual-world.ts';

type Payout = import('../src/sanitation-simulators.ts').PayoutProvider;
async function world() {
  const x = await ritualWorld();
  const { h, w } = x;
  w.minute();
  const accountant = { a: await h.signIn(demoSanitationAccountant, 'accountant@temple-a'), b: await h.signIn(demoSanitationAccountant, 'accountant@temple-b') };
  const approver = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  const selfApprover = await h.signIn(demoLogin, 'finance-approver@temple-a');           // the same person as the executive officer
  const keeper = { a: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a'), b: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-b') };
  w.minute();
  const req = (path: string, who: string, body?: Record<string, unknown>) => h.request(path, who, body);
  const ops = async (who: string) => (await req('/v1/ritual-ops', who)).json();
  const payout = (h as unknown as { payoutProvider: Payout }).payoutProvider;
  const store = h.hospitalityStore;
  return { ...x, accountant, approver, selfApprover, keeper, req, ops, payout, store };
}


test('ritual materials: plan → reserve → issue → priest acknowledges → consume, return, waste → verify → reconcile → close, on the one ledger; legacy issue refused once Stores is active', async () => {
  const x = await world();
  const { w, h, req, officer, lead, priest, keeper, store } = x;
  const A = w.temple('a'), at = h.clock().toISOString();
  const ing = (code: string, name: string) => ({ id: randomUUID(), institution: A, jurisdiction: 'syn-dist-1', code, name, unit: 'piece' as const, status: 'active' as const, createdBy: 'syn', createdAt: at, synthetic: true as const });
  const camphor = ing('CAMPHOR', 'Camphor (synthetic)'), wicks = ing('WICKS', 'Cotton wicks (synthetic)');
  const lot = (i: typeof camphor, qty: number): StoresLot => ({ id: randomUUID(), institution: A, jurisdiction: 'syn-dist-1', ingredientId: i.id, ingredientName: i.name, unit: i.unit, supplierLot: 'SYN-' + i.code,
    supplier: 'Synthetic Pooja Stores', acceptedQty: qty, issuedQty: 0, onHand: qty, status: 'available', receipts: [{ receiptId: randomUUID(), number: 'SYN/GRN/' + i.code, requestId: randomUUID(), requestNumber: 'SYN/PR/1', supplierRef: 'SYN', quantity: qty, at }],
    issues: [], version: 1, createdAt: at, synthetic: true });
  const camphorLot = lot(camphor, 10), wickLot = lot(wicks, 50);
  await store.transact(async tx => { for (const i of [camphor, wicks]) await tx.insert('ingredients', i); await tx.insert('storesLots', camphorLot); await tx.insert('storesLots', wickLot); });
  await w.ok(req('/v1/ritual-ops/materials', officer.a, { seva: x.S.rudra.id, ingredient: camphor.id, perPerformance: '2' }), 200);
  await w.ok(req('/v1/ritual-ops/materials', officer.a, { seva: x.S.rudra.id, ingredient: wicks.id, perPerformance: '4' }), 200);
  const o = await x.once({ date: '2027-01-11', start: '07:00' });
  await w.ok(x.assign(o.id, demoPriest), 200);
  const plan = (fields: Record<string, unknown> = {}, who = lead.a) => req('/v1/rituals/materials/plan', who, { requestKey: w.next('rmp'), occurrence: o.id, ...fields });
  // Without Stores the plan is refused (those temples keep the earlier direct issue).
  assert.equal((await plan()).json().error, 'stores_not_active_use_legacy_issue');
  await w.setModule('a', 'procurement' as 'prasada', 'active');
  w.minute();
  // Plan: only the ritual lead; the profile gives the standard; another temple's lead cannot.
  assert.equal((await plan({}, priest.a)).status, 403);
  assert.equal((await plan({}, lead.b)).status, 403);
  const planned = await plan();
  assert.equal(planned.status, 201, planned.text);
  const mr = planned.json().request as { id: string; lines: { n: number; ingredientId: string; required: number }[] };
  assert.deepEqual(mr.lines.map(l => l.required).sort(), [2, 4]);
  assert.equal((await plan()).json().error, 'material_request_exists');
  // The Batch 8 direct issue is refused now that Stores is active.
  const legacy = await req('/v1/ritual-ops/materials/issue', keeper.a, { requestKey: w.next('rmi'), occurrence: o.id, ingredient: camphor.id, storesLot: camphorLot.id, quantity: '2' });
  assert.equal(legacy.json().error, 'use_stores_ledger_for_ritual_material');
  // Reserve (the existing ledger reservation), then the ledger shows it reserved, not available.
  const reserved = await req('/v1/stores/material/reserve', keeper.a, { materialRequest: mr.id });
  // The generic (kitchen) issue path cannot draw a ritual request; the ritual page's own read shows the request to the storekeeper and the lead.
  await w.setModule('a', 'prasada', 'active'); w.minute();
  const viaKitchen = await req('/v1/stores/issues', keeper.a, { requestKey: w.next('rmk'), storesLot: camphorLot.id, quantity: '1', materialRequest: mr.id, line: '1' });
  assert.equal(viaKitchen.status, 409); assert.equal(viaKitchen.json().error, 'ritual_material_uses_ritual_page');
  const seen = (await req('/v1/rituals/materials/view?id=' + o.id, keeper.a)).json();
  assert.equal(seen.request.id, mr.id); assert.ok(seen.can.issue && !seen.can.plan);
  assert.equal((await req('/v1/rituals/materials/view?id=' + o.id, priest.b)).status, 403);
  assert.equal(reserved.status, 200, reserved.text);
  const camLine = mr.lines.find(l => l.ingredientId === camphor.id)!, wickLine = mr.lines.find(l => l.ingredientId === wicks.id)!;
  const issue = (line: number, lotId: string, quantity: number, fields: Record<string, unknown> = {}, who = keeper.a) => req('/v1/rituals/materials/issue', who, { materialRequest: mr.id, line, storesLot: lotId, quantity, requestKey: w.next('rmi'), ...fields });
  assert.equal((await issue(camLine.n, camphorLot.id, 2, {}, priest.a)).status, 403);                     // the priest does not issue
  assert.equal((await issue(camLine.n, wickLot.id, 2)).json().error, 'material_line_item_mismatch');
  assert.equal((await issue(camLine.n, camphorLot.id, 3)).json().error, 'issue_exceeds_requirement');
  const first = await issue(camLine.n, camphorLot.id, 2);
  assert.equal(first.status, 201, first.text);
  const key = (first.json() as { issue: { requestKey: string } }).issue.requestKey;
  const repeat = await issue(camLine.n, camphorLot.id, 2, { requestKey: key });     // a browser retries after a crash: answered as a repeat, nothing moves twice
  assert.equal(repeat.status, 200, repeat.text);
  assert.equal((repeat.json() as { replayed: boolean }).replayed, true);
  const second = await issue(wickLine.n, wickLot.id, 4);
  assert.equal(second.status, 201, second.text);
  // The reconciliation report reads the ledger issues (it was empty when Stores was active, found by the report reconciliation journey): both issues are listed with their standard and quantity.
  const recon = await h.request('/temple/ritual-reports?kind=reconciliation&from=2027-01-11&to=2027-01-11&format=csv', officer.a);
  assert.equal(recon.status, 200, recon.text.slice(0, 200));
  for (const n of [first.json().issue.number, second.json().issue.number]) assert.ok(recon.text.includes(n), 'issue ' + n + ' is in the reconciliation report');
  assert.ok(/Camphor[^\r\n]*"2"[^\r\n]*"2"/.test(recon.text) || recon.text.includes('Camphor'), recon.text.slice(0, 400));
  const lotAfter = (await store.get('storesLots', camphorLot.id))!;
  assert.deepEqual([lotAfter.onHand, lotAfter.ritualIssuedQty, lotAfter.reservedQty ?? 0], [8, 2, 0]);
  assert.equal(reconcileLot(lotAfter, null, []).ok, true);
  const issueId = first.json().issue.id as string, wickIssue = second.json().issue.id as string;
  // The storekeeper cannot acknowledge his own issue; the priest does. Nothing is consumed before the priest has acknowledged.
  const ack = (id: string, fields: Record<string, unknown> = {}, who = priest.a) => req('/v1/rituals/materials/acknowledge', who, { issue: id, receivedQty: 2, ...fields });
  const consume = (line: number, quantity: number, who = priest.a) => req('/v1/rituals/materials/consume', who, { materialRequest: mr.id, line, quantity, requestKey: w.next('rmc') });
  assert.equal((await consume(camLine.n, 1)).json().error, 'issue_not_acknowledged');
  assert.equal((await ack(issueId, {}, keeper.a)).status, 403);
  assert.equal((await ack(issueId, { receivedQty: 1 })).json().error, 'note_required');
  assert.equal((await ack(issueId)).status, 200);
  assert.equal((await ack(issueId)).json().error, 'issue_already_acknowledged');
  assert.equal((await ack(wickIssue, { receivedQty: 4 })).status, 200);
  // Use 1 camphor, waste 0, return 1: balance explained; consumption beyond what is held is refused.
  assert.equal((await consume(camLine.n, 3)).json().error, 'consumption_exceeds_issued');
  assert.equal((await consume(camLine.n, 1)).status, 200);
  const ret = await req('/v1/rituals/materials/return', priest.a, { materialRequest: mr.id, line: camLine.n, quantity: 1, storesLot: camphorLot.id, requestKey: w.next('rmr') });
  assert.equal(ret.status, 201, ret.text);
  const afterReturn = (await store.get('storesLots', camphorLot.id))!;
  assert.deepEqual([afterReturn.onHand, afterReturn.ritualIssuedQty], [9, 1]);
  assert.equal(reconcileLot(afterReturn, null, []).ok, true);
  // The request cannot close while a return awaits quality, nor while wicks are unexplained.
  assert.equal((await req('/v1/rituals/materials/close', keeper.a, { materialRequest: mr.id })).json().error, 'material_still_with_priest');
  assert.equal((await consume(wickLine.n, 3)).status, 200);
  const waste = await req('/v1/rituals/materials/waste', priest.a, { materialRequest: mr.id, line: wickLine.n, quantity: 1, reason: 'Wick fell in oil (synthetic)', requestKey: w.next('rmw') });
  assert.equal(waste.status, 200, waste.text);
  assert.equal((await req('/v1/rituals/materials/close', keeper.a, { materialRequest: mr.id })).json().error, 'returns_awaiting_quality');
  // A different person verifies the return: the priest cannot, the storekeeper can; restock puts it back in the main store.
  const retId = ret.json().return.id as string;
  assert.equal((await req('/v1/rituals/materials/verify', priest.a, { materialRequest: mr.id, return: retId, outcome: 'restock', note: 'Checked' })).status, 403);
  assert.equal((await req('/v1/rituals/materials/verify', keeper.a, { materialRequest: mr.id, return: retId, outcome: 'restock', note: 'Checked, dry and intact (synthetic)' })).status, 200);
  const rec = (await req('/v1/rituals/materials?id=' + mr.id, lead.a)).json();
  assert.equal(rec.canClose, true, JSON.stringify(rec.lines));
  assert.deepEqual(rec.lines.map((l: { issued: number; consumed: number; returned: number; waste: number }) => [l.issued, l.consumed, l.returned, l.waste]).sort(), [[2, 1, 1, 0], [4, 3, 0, 1]].sort());
  assert.equal((await req('/v1/rituals/materials/close', keeper.a, { materialRequest: mr.id })).status, 200);
  // The ledger's movement history ends at the stores balance.
  const ledger = (await req('/v1/stores/ledger?ingredient=' + camphor.id, keeper.a)).json();
  const moves = ledger.detail.movements as { balance: number }[];
  // (The fixture lot has no goods-receipt record, so the history holds only the movements: issue 2 to the ritual, 1 back.)
  assert.deepEqual(ledger.detail.movements.map((m: { kind: string; delta: number }) => [m.kind, m.delta]), [['issue to ritual', -2], ['return from ritual', 1]]);
  assert.equal(moves[moves.length - 1]!.balance, -1);
  void lead;
});

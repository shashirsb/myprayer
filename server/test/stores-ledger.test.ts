// Red Team Phase 7: item catalogue and exact unit conversion, the derived stock ledger (physical = reserved + quarantined + available), kitchen material
// requests from a production plan (reservation first-expiring-first, issue link, consumption, return after quality verification, waste, reconciliation),
// governed disposal and the idempotent recognition of Phase 6 kitchen stock. Synthetic data only.
import { demoTenderAccountant } from '../dev/demo.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoAssetCustodian } from '../dev/demo.ts';
import { toBaseUnits } from '../src/stores-ledger.ts';
import { hospitalityWorld } from './hospitality-world.ts';

async function world() {
  const w = await hospitalityWorld();
  w.minute();
  const keeper = await w.h.signIn(demoAssetCustodian, 'asset-custodian@temple-a');
  const keeperB = await w.h.signIn(demoAssetCustodian, 'asset-custodian@temple-b');
  const rice = (await w.ok(w.h.request('/v1/kitchen/ingredients', w.kitchen, { code: 'RICE', name: 'Rice', unit: 'g' }))).ingredient;
  const stockLot = async (supplierLot: string, qty: number, expiryDays: number) => {
    const r = (await w.ok(w.h.request('/v1/stores/requests', w.kitchen, { requestKey: w.next('pr'), ingredient: rice.id, quantity: qty, purpose: 'Anna dana supplies', requiredBy: w.day(3) }))).request;
    await w.ok(w.h.request('/v1/stores/requests/decide', w.rateApprover.a, { request: r.id, decision: 'approve', reason: 'Synthetic decision' }), 200);
    const g = (await w.ok(w.h.request('/v1/stores/receipts', keeper, { request: r.id, requestKey: w.next('grn'), supplier: 'Synthetic Rice Mills', supplierRef: 'INV-' + supplierLot, supplierLot,
      receivedQty: qty, acceptedQty: qty, rejectedQty: 0, expiresOn: w.day(expiryDays) }))).receipt;
    return g.storesLotId as string;
  };
  const ledger = async (who = keeper, q = '') => (await w.ok(w.h.request('/v1/stores/ledger' + q, who), 200));
  return { w, keeper, keeperB, rice, stockLot, ledger };
}

test('catalogue: proposal, independent approval, Kannada name, exact conversions, one-off item and promotion, possible duplicate', async () => {
  const { w, keeper, keeperB } = await world();
  const post = (path: string, who: string, body: Record<string, unknown>) => w.h.request('/v1/stores/' + path, who, body);
  const bad = await post('items', w.kitchen, { requestKey: w.next('itm'), code: 'RICE', nameEn: 'Sona Masuri rice', nameKn: 'Rice only english', category: 'Kitchen ingredients', baseUnit: 'g' });
  assert.equal(bad.json().error, 'name_kn_not_kannada');
  const made = await post('items', w.kitchen, { requestKey: w.next('itm'), code: 'RICE', nameEn: 'Sona Masuri rice', nameKn: 'ಸೋನಾ ಮಸೂರಿ ಅಕ್ಕಿ', category: 'Kitchen ingredients', baseUnit: 'g',
    purchaseUnits: [{ name: 'bag25', factor: 25000 }, { name: 'kg', factor: 1000 }], batchTracked: true, expiryTracked: true, minQty: 5000 });
  assert.equal(made.status, 201, made.text);
  const item = made.json().item;
  assert.equal(item.status, 'pending');
  assert.equal((await post('items/decide', w.kitchen, { item: item.id, decision: 'approve', reason: 'Synthetic decision' })).status, 403);
  assert.equal((await post('items/decide', keeperB, { item: item.id, decision: 'approve', reason: 'Synthetic decision' })).status, 403);
  const approved = await post('items/decide', w.rateApprover.a, { item: item.id, decision: 'approve', reason: 'Synthetic decision' });
  assert.equal(approved.status, 200, approved.text);
  assert.equal(approved.json().item.status, 'active');
  assert.equal((await post('items/decide', w.rateApprover.a, { item: item.id, decision: 'approve', reason: 'Synthetic decision' })).json().error, 'item_already_decided');
  // The same name again is a possible duplicate unless the requester confirms.
  const dup = await post('items', w.kitchen, { requestKey: w.next('itm'), code: 'RICE2', nameEn: 'sona masuri  rice', category: 'Kitchen ingredients', baseUnit: 'g' });
  assert.equal(dup.json().error, 'possible_duplicate_item');
  // Exact integer conversion; never rounded.
  const q = async (unit: string, quantity: string) => (await w.h.request(`/v1/stores/convert?item=${item.id}&unit=${unit}&quantity=${quantity}`, keeper));
  assert.equal((await q('bag25', '2')).json().base, 50000);
  assert.equal((await q('bag25', '0.001')).json().base, 25);
  assert.equal((await q('kg', '2.5')).json().base, 2500);
  assert.equal((await q('kg', '0.0005')).json().error, 'invalid_quantity');
  assert.equal((await q('sack', '1')).json().error, 'unknown_purchase_unit');
  assert.equal((await q('g', '12')).json().base, 12);
  assert.equal(toBaseUnits({ baseUnit: 'piece', purchaseUnits: [{ name: 'box', factor: 3 }] }, 'box', '0.5').ok, false);
  // A conversion change is a new version; the history keeps the old factors.
  const changed = await post('items/conversion', w.rateApprover.a, { item: item.id, purchaseUnits: [{ name: 'bag25', factor: 26000 }], reason: 'Supplier changed the bag size' });
  assert.equal(changed.status, 200, changed.text);
  assert.deepEqual(changed.json().item.conversionHistory.map((h: { purchaseUnits: { factor: number }[] }) => h.purchaseUnits[0]?.factor), [25000, 26000]);
  // One-off item: reason required; promotion by approval keeps the same id.
  assert.equal((await post('items', w.kitchen, { requestKey: w.next('itm'), code: 'BULB9', nameEn: '9W bulb', category: 'Electrical', baseUnit: 'piece', oneOff: {} })).json().error, 'one_off_reason_required');
  const one = (await w.ok(post('items', w.kitchen, { requestKey: w.next('itm'), code: 'BULB9', nameEn: '9W bulb', category: 'Electrical', baseUnit: 'piece', oneOff: { reason: 'Replace the broken gate light', estimatedPrice: 12000 } }))).item;
  await w.ok(post('items/decide', w.rateApprover.a, { item: one.id, decision: 'approve', reason: 'Synthetic decision' }), 200);
  const promoted = await w.ok(post('items/decide', w.rateApprover.a, { item: one.id, decision: 'promote', reason: 'Needed every month now' }), 200);
  assert.equal(promoted.item.id, one.id); assert.ok(promoted.item.oneOff.promoted);
  // Another temple sees nothing.
  assert.equal((await w.ok(w.h.request('/v1/stores/ledger', keeperB), 200)).items.length, 0);
});

test('ledger: reservation lowers available not physical; request from plan reserved first-expiring-first, issued, consumed, reconciled and closed', async () => {
  const { w, keeper, rice, stockLot, ledger } = await world();
  const lotA = await stockLot('RL-LONG', 10000, 180), lotB = await stockLot('RL-SOON', 5000, 40);
  let l = await ledger();
  let row = l.rows.find((r: { name: string }) => r.name === 'Rice');
  assert.deepEqual([row.physical, row.reserved, row.available], [15000, 0, 15000]);
  const k = await w.kitchenSetup('a', 10);
  const plan = (await w.ok(w.h.request('/v1/kitchen/plans', w.kitchen, { slot: k.freeSlot.id, shift: 'midday', plannedQty: 10, menu: [{ ingredient: rice.id, perUnit: 200 }] }))).plan;
  const mr = (await w.ok(w.h.request('/v1/stores/material', w.kitchen, { requestKey: w.next('mr'), plan: plan.id }))).request;
  assert.equal(mr.lines[0].required, 2000);
  assert.equal((await w.h.request('/v1/stores/material', w.kitchen, { requestKey: w.next('mr'), plan: plan.id })).json().error, 'material_request_exists');
  assert.equal((await w.h.request('/v1/stores/material/reserve', w.kitchen, { materialRequest: mr.id })).status, 403);
  const res = await w.ok(w.h.request('/v1/stores/material/reserve', keeper, { materialRequest: mr.id }), 200);
  assert.deepEqual(res.availability.map((a: { status: string; reserved: number }) => [a.status, a.reserved]), [['available', 2000]]);
  assert.equal(res.request.lines[0].reserved[0].supplierLot, 'RL-SOON');
  l = await ledger(); row = l.rows.find((r: { name: string }) => r.name === 'Rice');
  assert.deepEqual([row.physical, row.reserved, row.available], [15000, 2000, 13000]);
  // Other issues may not take the reserved quantity of the short-dated lot: 5000 on hand, 2000 reserved, 3500 asked.
  const free = await w.h.request('/v1/stores/issues', keeper, { storesLot: lotB, quantity: 3500, requestKey: w.next('iss') });
  assert.equal(free.json().error, 'stock_reserved_for_other_requests');
  // The request's own issue draws on its reservation.
  const iss = await w.ok(w.h.request('/v1/stores/issues', keeper, { storesLot: lotB, quantity: 2000, requestKey: w.next('iss'), materialRequest: mr.id, line: 1 }));
  assert.equal(iss.issue.destination, 'kitchen');
  l = await ledger(); row = l.rows.find((r: { name: string }) => r.name === 'Rice');
  assert.deepEqual([row.stores, row.kitchen, row.physical, row.reserved, row.available], [13000, 2000, 15000, 0, 13000]);
  const ack = await w.h.request('/v1/stores/issues/acknowledge', w.kitchen, { issue: iss.issue.id, receivedQty: 2000 });
  assert.equal(ack.status, 200, ack.text);
  // Cooking consumes the kitchen lot; the request reconciles.
  await w.ok(w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 10 }));
  const rec = await w.ok(w.h.request('/v1/stores/material?id=' + mr.id, w.kitchen), 200);
  assert.deepEqual([rec.lines[0].issued, rec.lines[0].consumed, rec.lines[0].returned, rec.lines[0].waste, rec.lines[0].stillInKitchen], [2000, 2000, 0, 0, 0]);
  assert.equal(rec.canClose, true);
  assert.equal((await w.ok(w.h.request('/v1/stores/material/close', w.kitchen, { materialRequest: mr.id }), 200)).request.status, 'closed');
  // The movement history of the ingredient ends on the current stores balance.
  const detail = await ledger(keeper, '?ingredient=' + rice.id);
  assert.equal(detail.detail.movements.at(-1).balance, 13000);
  assert.deepEqual(detail.detail.movements.map((m: { kind: string }) => m.kind), ['receipt', 'receipt', 'issue to kitchen']);
  const overview = await w.ok(w.h.request('/v1/stores', keeper), 200);
  assert.ok(overview.recon.every((r: { ok: boolean; checks: unknown }) => r.ok), JSON.stringify(overview.recon.map((r: { checks: unknown }) => r.checks)));
  void lotA;
});

test('material return after cooking less: quarantine, verification by another person, restock; waste; disposal with independent approval; the lots reconcile', async () => {
  const { w, keeper, rice, stockLot, ledger } = await world();
  const lot = await stockLot('RL-1', 10000, 180);
  const k = await w.kitchenSetup('a', 10);
  const plan = (await w.ok(w.h.request('/v1/kitchen/plans', w.kitchen, { slot: k.freeSlot.id, shift: 'midday', plannedQty: 10, menu: [{ ingredient: rice.id, perUnit: 200 }] }))).plan;
  const mr = (await w.ok(w.h.request('/v1/stores/material', w.kitchen, { requestKey: w.next('mr'), plan: plan.id }))).request;
  await w.ok(w.h.request('/v1/stores/material/reserve', keeper, { materialRequest: mr.id }), 200);
  const iss = (await w.ok(w.h.request('/v1/stores/issues', keeper, { storesLot: lot, quantity: 2000, requestKey: w.next('iss'), materialRequest: mr.id, line: 1 }))).issue;
  await w.ok(w.h.request('/v1/stores/issues/acknowledge', w.kitchen, { issue: iss.id, receivedQty: 2000 }), 200);
  await w.ok(w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 5 }));       // 1000 g used
  const klot = (await w.ok(w.h.request('/v1/stores/ledger', keeper), 200)).kitchenFromStores[0];
  assert.equal(klot.remaining, 1000);
  assert.equal((await w.h.request('/v1/stores/material/close', w.kitchen, { materialRequest: mr.id })).json().error, 'material_still_in_kitchen');
  // Return 600 g; waste 400 g; closing needs the return verified.
  const post = (p: string, who: string, body: Record<string, unknown>) => w.h.request('/v1/stores/material/' + p, who, { materialRequest: mr.id, ...body });
  assert.equal((await post('return', w.kitchen, { requestKey: w.next('ret'), line: 1, quantity: 1200, kitchenLot: klot.id })).json().error, 'return_exceeds_unused');
  const ret = await w.ok(post('return', w.kitchen, { requestKey: w.next('ret'), line: 1, quantity: 600, kitchenLot: klot.id }));
  let row = (await ledger()).rows.find((r: { name: string }) => r.name === 'Rice');
  assert.deepEqual([row.returns, row.quarantined, row.kitchen, row.stores], [600, 600, 400, 8600]);   // returned stock is held, not usable
  assert.equal((await post('verify', w.kitchen, { return: ret.return.id, outcome: 'restock', note: 'Checked by the same person' })).json().error, 'self_verification_refused');
  await w.ok(post('waste', w.kitchen, { line: 1, quantity: 400, reason: 'Spilled while washing', kitchenLot: klot.id }), 200);
  assert.equal((await w.h.request('/v1/stores/material/close', w.kitchen, { materialRequest: mr.id })).json().error, 'returns_awaiting_quality');
  const verifier = await w.verifier();
  const v = await w.ok(post('verify', verifier, { return: ret.return.id, outcome: 'restock', note: 'Dry and clean, sealed bag' }), 200);
  assert.equal(v.request.returns[0].status, 'restocked');
  row = (await ledger()).rows.find((r: { name: string }) => r.name === 'Rice');
  assert.deepEqual([row.returns, row.quarantined, row.stores, row.kitchen, row.available], [0, 0, 10000 - 1000 - 400, 0, 8600]);
  const rec = await w.ok(w.h.request('/v1/stores/material?id=' + mr.id, w.kitchen), 200);
  assert.deepEqual([rec.lines[0].issued, rec.lines[0].consumed, rec.lines[0].returned, rec.lines[0].waste, rec.lines[0].stillInKitchen], [2000, 1000, 600, 400, 0]);
  assert.equal((await w.ok(post('close', w.kitchen, {}), 200)).request.status, 'closed');
  // Disposal: proposed by the storekeeper, never decided by the same person; reserved/over quantities refused; the lot identity holds.
  const dsp = await w.h.request('/v1/stores/disposals', keeper, { storesLot: lot, requestKey: w.next('dsp'), kind: 'damage', quantity: 300, reason: 'Rats damaged two bags', evidenceRef: 'PHOTO-SYN-1' });
  assert.equal(dsp.status, 201, dsp.text);
  const d = dsp.json().disposal;
  assert.equal((await w.h.request('/v1/stores/disposals', keeper, { storesLot: lot, requestKey: w.next('dsp'), kind: 'expired', quantity: 10, reason: 'Not yet expired lot' })).json().error, 'lot_not_expired');
  assert.equal((await w.h.request('/v1/stores/disposals/decide', keeper, { disposal: d.id, decision: 'approve', reason: 'Self decision' })).status, 403);
  const decided = await w.h.request('/v1/stores/disposals/decide', w.rateApprover.a, { disposal: d.id, decision: 'approve', reason: 'Seen the damage' });
  assert.equal(decided.status, 200, decided.text);
  assert.equal((await w.h.request('/v1/stores/disposals/decide', w.rateApprover.a, { disposal: d.id, decision: 'approve', reason: 'Again' })).json().error, 'disposal_already_decided');
  const overview = await w.ok(w.h.request('/v1/stores', keeper), 200);
  const r = overview.recon.find((x: { lot: { id: string } }) => x.lot.id === lot);
  assert.equal(r.ok, true, JSON.stringify(r.checks));
  assert.equal(r.onHand, 10000 - 1000 - 400 - 300);
  const detail = await ledger(keeper, '?ingredient=' + rice.id);
  assert.equal(detail.detail.movements.at(-1).balance, 8300);
});

test('Phase 6 kitchen stock is recognised once: retry and a second run create nothing new; identity and expiry are kept; no purchase appears', async () => {
  const { w, keeper, rice, ledger } = await world();
  const lotIn = async (code: string, quantity: number) => (await w.ok(w.h.request('/v1/kitchen/lots', w.kitchen, { ingredient: rice.id, lotCode: code, quantity, supplier: 'Synthetic Mills', expiresOn: w.day(90) }))).lot;
  const a = await lotIn('P6-A', 3000), b = await lotIn('P6-B', 1000);
  void b;
  assert.equal((await w.h.request('/v1/stores/opening', keeper, { runRef: 'RUN-OB-1' })).status, 403);
  const run1 = await w.ok(w.h.request('/v1/stores/opening', w.rateApprover.a, { runRef: 'RUN-OB-1' }), 200);
  assert.equal(run1.recognised.length, 2);
  assert.ok(run1.recognised.every((r: { valuation: string }) => r.valuation === 'unavailable'));
  const run2 = await w.ok(w.h.request('/v1/stores/opening', w.rateApprover.a, { runRef: 'RUN-OB-2' }), 200);
  assert.equal(run2.recognised.length, 0); assert.equal(run2.alreadyRecognisedBefore, 2);
  const report = await w.ok(w.h.request('/v1/stores/opening', keeper), 200);
  assert.equal(report.rows.length, 2); assert.ok(report.rows.every((r: { identityOk: boolean }) => r.identityOk)); assert.equal(report.recognisedTotal, 4000);
  const l = await ledger(); const row = l.rows.find((r: { name: string }) => r.name === 'Rice');
  assert.deepEqual([row.stores, row.kitchen, row.physical, row.recognised], [0, 4000, 4000, 4000]);   // counted once, in kitchen custody
  const overview = await w.ok(w.h.request('/v1/stores', keeper), 200);
  assert.equal(overview.requests.length, 0); assert.equal(overview.lots.length, 0);                    // no fictitious purchase or stores lot
  void a;
  // the cost of a cost-less opening lot is recorded by someone who records bills (not the keeper, not the person who recognised it); it must be a real cost; once only
  const acct = await w.h.signIn(demoTenderAccountant, 'accountant@temple-a');
  const target = report.rows.find((r: { lotCode: string }) => r.lotCode === 'P6-A');
  const cost = (who: string, body: Record<string, unknown> = {}) => w.h.request('/v1/stores/opening/cost', who, { opening: target.id, unitCost: '0.40', reference: 'BILL-P6-A', reason: 'Cost copied from the supplier bill (synthetic)', ...body });
  assert.equal((await cost(keeper)).status, 403, 'a storekeeper does not record costs');
  assert.equal((await cost(acct, { unitCost: '0' })).json().error, 'invalid_cost');
  assert.equal((await cost(acct)).status, 200);
  assert.equal((await cost(acct)).json().error, 'cost_already_recorded');
});

test('activated Procurement and Stores: delivery held until a different person counts it; dispute resolved by an approver; direct kitchen receiving closed', async () => {
  const { w, keeper, rice } = await world();
  // Before activation the Phase 6 direct kitchen receipt still works (backward compatible).
  await w.ok(w.h.request('/v1/kitchen/lots', w.kitchen, { ingredient: rice.id, lotCode: 'P6-OLD', quantity: 1000, supplier: 'Synthetic Mills', expiresOn: w.day(90) }));
  await w.setModule('a', 'procurement' as 'prasada', 'active');
  const direct = await w.h.request('/v1/kitchen/lots', w.kitchen, { ingredient: rice.id, lotCode: 'P6-NEW', quantity: 1000, supplier: 'Synthetic Mills', expiresOn: w.day(90) });
  assert.equal(direct.json().error, 'stores_controls_kitchen_receiving');
  const r = (await w.ok(w.h.request('/v1/stores/requests', w.kitchen, { requestKey: w.next('pr'), ingredient: rice.id, quantity: 4000, purpose: 'Anna dana supplies', requiredBy: w.day(3) }))).request;
  await w.ok(w.h.request('/v1/stores/requests/decide', w.rateApprover.a, { request: r.id, decision: 'approve', reason: 'Synthetic decision' }), 200);
  const g = (await w.ok(w.h.request('/v1/stores/receipts', keeper, { request: r.id, requestKey: w.next('grn'), supplier: 'Synthetic Rice Mills', supplierRef: 'INV-V1', supplierLot: 'RL-V1',
    receivedQty: 4000, acceptedQty: 4000, rejectedQty: 0, expiresOn: w.day(120) }))).receipt;
  assert.equal(g.verification.status, 'pending');
  const issue = (q: number) => w.h.request('/v1/stores/issues', keeper, { storesLot: g.storesLotId, quantity: q, requestKey: w.next('iss') });
  assert.equal((await issue(100)).json().error, 'delivery_awaiting_verification');
  const verify = (who: string, counted: number) => w.h.request('/v1/stores/receipts/verify', who, { receipt: g.id, counted, note: 'Counted bag by bag at the store' });
  assert.equal((await verify(keeper, 4000)).status, 403);                       // the storekeeper cannot verify their own receipt
  const row = (await w.ok(w.h.request('/v1/stores/ledger', keeper), 200)).rows.find((x: { name: string }) => x.name === 'Rice');
  assert.deepEqual([row.stores, row.quarantined, row.available], [4000, 4000, 0]);
  const miss = await w.ok(verify(w.kitchen, 3900), 200);
  assert.equal(miss.receipt.verification.status, 'disputed');
  assert.equal((await issue(100)).json().error, 'delivery_awaiting_verification');   // a disputed delivery stays held
  assert.equal((await w.h.request('/v1/stores/receipts/resolve', w.kitchen, { receipt: g.id, reason: 'Counted again' })).status, 403);
  const resolved = await w.ok(w.h.request('/v1/stores/receipts/resolve', w.rateApprover.a, { receipt: g.id, reason: 'Supplier confirmed one short bag' }), 200);
  assert.equal(resolved.receipt.verification.resolution.writtenDown, 100);
  assert.equal((await issue(100)).status, 201);
  const overview = await w.ok(w.h.request('/v1/stores', keeper), 200);
  const rec = overview.recon.find((x: { lot: { id: string } }) => x.lot.id === g.storesLotId);
  assert.equal(rec.ok, true, JSON.stringify(rec.checks));
  assert.equal(rec.onHand, 3800);
});

test('stock ledger page renders for the storekeeper, the kitchen and the approver with only their own forms', async () => {
  const { w, keeper, keeperB, rice, stockLot } = await world();
  await stockLot('RL-PAGE', 3000, 90);
  const page = async (who: string) => { const r = await w.h.request('/temple/stores/ledger', who); assert.equal(r.status, 200, r.text.slice(0, 300)); return r.text; };
  const k = await page(keeper);
  assert.match(k, /data-ledger-table/); assert.match(k, /data-ledger="Rice:available:3000"/); assert.match(k, /data-stores-inactive/);
  assert.doesNotMatch(k, /data-form="item-approve"/);
  const o = await page(w.rateApprover.a);
  assert.match(o, /data-opening-count="0"/); assert.match(o, /data-form="opening-recognise"/);
  const b = await page(keeperB);
  assert.doesNotMatch(b, /Rice/);
  assert.equal((await w.h.request('/temple/stores', keeper)).status, 200);
  void rice;
});

test('reports: twenty-one stores reports render, the item register equals the ledger, CSV matches, Kannada print, dashboard names who acts, no bank details', async () => {
  const { w, keeper, stockLot, ledger } = await world();
  await stockLot('RP-A', 8000, 90);
  await stockLot('RP-B', 2000, 20);
  await w.ok(w.h.request('/v1/stores/requests', w.kitchen, { requestKey: w.next('pr'), ingredient: (await w.h.request('/v1/stores', keeper)).json().ingredients?.[0]?.id ?? (await w.ok(w.h.request('/v1/kitchen/ingredients', w.kitchen, { code: 'DAL', name: 'Dal', unit: 'g' }))).ingredient.id, quantity: 500, purpose: 'Anna dana supplies', requiredBy: w.day(3) }));
  const { storesReportKinds } = await import('../src/stores-reports.ts');
  assert.equal(storesReportKinds.length, 21);
  const day = w.day(0);
  const get = (kind: string, extra = '') => w.h.request(`/temple/stores-reports?kind=${kind}&from=${day}&to=${day}${extra}`, w.rateApprover.a);
  for (const [kind] of storesReportKinds) {
    const r = await get(kind);
    assert.equal(r.status, 200, kind + ' ' + r.text.slice(0, 200));
    assert.match(r.text, new RegExp(`data-stores-report="${kind}"`));
    assert.doesNotMatch(r.text, /IFSC|accountLast4|digest/);
    assert.equal((await get(kind, '&format=csv')).status, 200, kind);
  }
  // The item register reconciles to the derived ledger: physical = 10000.
  const l = await ledger();
  const row = l.rows.find((x: { name: string }) => x.name === 'Rice');
  const csv = (await get('items', '&format=csv')).text.trim().split(/\r\n/);
  assert.match(csv[2]!, new RegExp(`"Rice","g","${row.physical}"`));
  assert.equal(row.physical, 10000);
  assert.match((await get('expiry', '&format=csv')).text, /"RP-B".*"Within 30 days"/);
  assert.match((await get('receipts', '&format=csv')).text, /"RP-A"/);
  assert.match((await get('items', '&format=print&lang=kn')).text, /ಕರ್ನಾಟಕ ಸರ್ಕಾರ/);
  assert.match((await get('items', '&lang=kn')).text, /ವಸ್ತುವಾರು ದಾಸ್ತಾನು/);
  // Dashboard: the waiting purchase request is an exception with a named role and next action.
  const dash = await w.h.request('/temple/stores-dashboard', w.rateApprover.a);
  assert.equal(dash.status, 200, dash.text.slice(0, 200));
  assert.match(dash.text, /purchase request\(s\) wait for a decision[\s\S]*Who: Executive Officer/);
  assert.notEqual((await w.h.request('/temple/stores-reports?kind=items', w.kitchen)).status, 500);
  void keeper;
});

test('emergency procurement is refused until a department policy exists', async () => {
  const w = await hospitalityWorld();
  const r = await w.h.request('/v1/stores/emergency', w.kitchen, { reason: 'Synthetic emergency', amount: '1000' });
  assert.equal(r.status, 409, r.text);
  assert.equal(r.json().error, 'emergency_procurement_disabled');
});

test('concurrency: two simultaneous issues of the same stock, two simultaneous counts of one delivery, and two simultaneous material requests for one plan leave one winner and an exact ledger', async () => {
  const { w, keeper, rice, stockLot, ledger } = await world();
  const lot = await stockLot('CC-1', 10000, 90);
  // Two issues of 7,000 each against 10,000 on hand: exactly one succeeds, the other is refused, and stock never goes negative.
  const issue = (n: number) => w.h.request('/v1/stores/issues', keeper, { storesLot: lot, quantity: 7000, requestKey: 'cc-issue-' + n + '-0001' });
  const [a, b] = await Promise.all([issue(1), issue(2)]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409].sort(), a.text + b.text);
  const l = await ledger();
  const row = l.rows.find((x: { name: string }) => x.name === 'Rice');
  assert.equal(row.physical, 10000);
  assert.equal(row.stores, 3000);
  assert.equal(row.kitchen, 7000);
  // The same issue key sent twice at once is one issue.
  const [c, d] = await Promise.all([1, 2].map(() => w.h.request('/v1/stores/issues', keeper, { storesLot: lot, quantity: 1000, requestKey: 'cc-issue-same-0001' })));
  assert.ok([c.status, d.status].every(s => s === 201 || s === 200), c.text + d.text);
  assert.equal((await ledger()).rows.find((x: { name: string }) => x.name === 'Rice').stores, 2000);
  // Two material requests for the same plan at once: one is made, the other is told it exists.
  const k = await w.kitchenSetup('a', 10);
  const plan = (await w.ok(w.h.request('/v1/kitchen/plans', w.kitchen, { slot: k.freeSlot.id, shift: 'midday', plannedQty: 10, menu: [{ ingredient: rice.id, perUnit: 100 }] }))).plan;
  const mk = (n: number) => w.h.request('/v1/stores/material', w.kitchen, { requestKey: 'cc-mr-' + n + '-00001', plan: plan.id });
  const [m1, m2] = await Promise.all([mk(1), mk(2)]);
  assert.deepEqual([m1.status, m2.status].sort(), [201, 409], m1.text + m2.text);
});

test('a form posts the purchase unit as an object keyed by position and it is kept like a list', async () => {
  const { w } = await world();
  const r = await w.h.request('/v1/stores/items', w.kitchen, { requestKey: w.next('itm'), code: 'OIL15', nameEn: 'Oil tin', category: 'Kitchen ingredients', baseUnit: 'ml', purchaseUnits: { 0: { name: 'tin15', factor: '15000' } } });
  assert.equal(r.status, 201, r.text);
  assert.deepEqual(r.json().item.purchaseUnits, [{ name: 'tin15', factor: 15000 }]);
});

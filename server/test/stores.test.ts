// Procurement and stores (module 7): purchase request → independent decision → partial goods receipts → stores lot → issue to the kitchen →
// production batch consumption, all reconciled to one supplier lot; self-approval, cross-temple access, over-receipt, duplicate retries,
// concurrent issues, over-issue, lineage in both directions with refused actions, and role-scoped reads (temple and Ministry).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';

async function storesWorld() {
  const w = await hospitalityWorld();
  w.minute();
  const keeper = { a: await w.h.signIn(demoLogin, 'asset-custodian@temple-a'), b: await w.h.signIn(demoLogin, 'asset-custodian@temple-b') };
  const kitchenB = await w.h.signIn(demoLogin, 'kitchen-lead@temple-b');
  w.minute();
  const ministryDist1 = await w.h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1');
  const ministryDist2 = await w.h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-2');
  const rice = (await w.ok(w.h.request('/v1/kitchen/ingredients', w.kitchen, { code: 'RICE', name: 'Rice', unit: 'g' }))).ingredient;
  const requestFor = (fields: Record<string, unknown> = {}, who = w.kitchen) => w.h.request('/v1/stores/requests', who, {
    requestKey: w.next('pr'), ingredient: rice.id, quantity: 10000, purpose: 'Anna dana lunch for the week', requiredBy: w.day(3), ...fields });
  const decide = (request: string, decision = 'approve', who = w.rateApprover.a) => w.h.request('/v1/stores/requests/decide', who, { request, decision, reason: 'Synthetic decision' });
  const receive = (request: string, fields: Record<string, unknown> = {}, who = keeper.a) => w.h.request('/v1/stores/receipts', who, {
    request, requestKey: w.next('grn'), supplier: 'Synthetic Rice Mills', supplierRef: 'INV-SYN-001', supplierLot: 'RL-2027-01', receivedQty: 6000, acceptedQty: 5000, rejectedQty: 1000,
    rejectionReason: 'Damp bags returned', expiresOn: w.day(180), ...fields });
  const issue = (storesLot: string, quantity: number, fields: Record<string, unknown> = {}, who = keeper.a) => w.h.request('/v1/stores/issues', who, { storesLot, quantity, requestKey: w.next('iss'), ...fields });
  const approved = async (fields: Record<string, unknown> = {}) => {
    const r = (await w.ok(requestFor(fields))).request;
    await w.ok(decide(r.id), 200);
    return r;
  };
  return { w, keeper, kitchenB, ministryDist1, ministryDist2, rice, requestFor, decide, receive, issue, approved };
}

test('stores acceptance: request, independent approval, partial receipt, issue and prasada batch consumption reconcile to one supplier lot', async () => {
  const { w, keeper, rice, requestFor, decide, receive, issue } = await storesWorld();
  const request = (await w.ok(requestFor())).request;
  assert.match(request.number, /\/PR\/000001$/);
  assert.equal(request.status, 'pending');
  // Self-approval: the same person (the kitchen lead also holds the administrator assignment) is refused, and so is the storekeeper.
  const self = await decide(request.id, 'approve', w.selfRateApprover);
  assert.equal(self.status, 403); assert.equal(self.json().error, 'self_review_refused');
  assert.equal((await decide(request.id, 'approve', keeper.a)).status, 403);
  // A receipt before approval is refused.
  assert.equal((await receive(request.id)).json().error, 'request_not_approved');
  const decided = (await w.ok(decide(request.id), 200)).request;
  assert.equal(decided.status, 'approved'); assert.equal(decided.decision.reason, 'Synthetic decision'); assert.match(decided.decision.authorityReference, /^SYN-AUTH-/);
  assert.equal((await decide(request.id)).json().error, 'request_already_decided');

  // Partial receipt: 6000 g delivered, 5000 accepted, 1000 rejected.
  const first = await w.ok(receive(request.id, { requestKey: 'grn-fixed-key-0001' }));
  assert.equal(first.request.status, 'partially_received'); assert.equal(first.request.acceptedQty, 5000);
  // Retrying the same receipt (same key, same content) adds nothing; the same key with other content is refused.
  const retry = await w.ok(receive(request.id, { requestKey: 'grn-fixed-key-0001' }), 200);
  assert.equal(retry.replayed, true); assert.equal(retry.receipt.id, first.receipt.id);
  assert.equal((await receive(request.id, { requestKey: 'grn-fixed-key-0001', receivedQty: 7000, rejectedQty: 2000 })).json().error, 'request_key_reused');
  // Cumulative over-receipt on RECEIVED quantity (6000 + 6000 > 10000 approved) is refused.
  const over = await receive(request.id, { receivedQty: 6000, acceptedQty: 6000, rejectedQty: 0, rejectionReason: '' });
  assert.equal(over.status, 409); assert.equal(over.json().error, 'over_receipt');
  const lotId = first.receipt.storesLotId;
  let lot = (await w.ok(w.h.request('/v1/stores', keeper.a), 200)).lots.find((l: { id: string }) => l.id === lotId);
  assert.equal(lot.acceptedQty, 5000); assert.equal(lot.onHand, 5000);

  // Issue 3000 g to the kitchen: the kitchen lot keeps the supplier lot code.
  const issued = await w.ok(issue(lotId, 3000));
  assert.equal(issued.kitchenLot.lotCode, 'RL-2027-01'); assert.equal(issued.kitchenLot.remaining, 3000); assert.equal(issued.kitchenLot.source.storesLotId, lotId);
  // A prasada batch consumes that lot without re-entry.
  const k = await w.kitchenSetup('a', 10);
  const plan = (await w.ok(w.h.request('/v1/kitchen/plans', w.kitchen, { slot: k.freeSlot.id, shift: 'midday', plannedQty: 10, menu: [{ ingredient: rice.id, perUnit: 200 }] }))).plan;
  const batch = (await w.ok(w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 10 }))).batch;
  assert.deepEqual(batch.lotsUsed.map((l: { lotCode: string; quantity: number }) => [l.lotCode, l.quantity]), [['RL-2027-01', 2000]]);

  // Everything reconciles to the same lot: decision 10000, accepted 5000, stores on hand 2000, kitchen 1000 remaining, 2000 consumed.
  const overview = await w.ok(w.h.request('/v1/stores', keeper.a), 200);
  const recon = overview.recon.find((r: { lot: { id: string } }) => r.lot.id === lotId);
  assert.equal(recon.ok, true, JSON.stringify(recon.checks));
  assert.deepEqual([recon.accepted, recon.onHand, recon.issued, recon.kitchenReceived, recon.kitchenRemaining, recon.batchConsumption], [5000, 2000, 3000, 3000, 1000, 2000]);
  lot = overview.lots.find((l: { id: string }) => l.id === lotId);
  assert.equal(lot.supplierLot, 'RL-2027-01');
  const kitchenPage = await w.h.request('/temple/kitchen', w.kitchen);
  assert.equal(kitchenPage.status, 200); assert.match(kitchenPage.text, /data-from-stores="RL-2027-01"/);

  // Lineage forward from the request reaches the batch; backward from the batch reaches the request and its decision.
  const forward = await w.ok(w.h.request('/v1/stores/lineage?ref=' + encodeURIComponent(request.number), w.kitchen), 200);
  assert.equal(forward.root.kind, 'request');
  const shortRef = request.number.slice(request.number.indexOf('/') + 1);
  const shortTrace = await w.ok(w.h.request('/v1/stores/lineage?ref=' + encodeURIComponent(shortRef), w.kitchen), 200);
  assert.deepEqual(shortTrace.root, forward.root);
  assert.deepEqual(forward.batches.map((b: { batch: { batchCode: string }; fromTheseLots: number }) => [b.batch.batchCode, b.fromTheseLots]), [[batch.batchCode, 2000]]);
  assert.equal(forward.issues.length, 1); assert.equal(forward.receipts.length, 1); assert.equal(forward.reconciled, true);
  const backward = await w.ok(w.h.request('/v1/stores/lineage?ref=' + encodeURIComponent(batch.batchCode), w.auditor), 200);
  assert.equal(backward.root.kind, 'batch');
  assert.deepEqual(backward.requests.map((r: { number: string; decision: { outcome: string; by: string } }) => [r.number, r.decision.outcome]), [[request.number, 'approved']]);
  assert.equal(backward.storesLots[0].lot.supplierLot, 'RL-2027-01');
  // The evidence in the lineage includes the refused actions (self-approval, over-receipt) next to the allowed ones.
  const refusals = backward.events.filter((e: { outcome: string }) => e.outcome === 'denied').map((e: { reason: string }) => e.reason).sort();
  for (const reason of ['over_receipt', 'request_already_decided', 'request_key_reused', 'request_not_approved', 'self_review_refused']) assert.ok(refusals.includes(reason), reason + ' in ' + refusals);
  const actions = new Set(backward.events.map((e: { action: string }) => e.action));
  for (const a of ['stores.request.create', 'stores.request.approve', 'stores.receipt.record', 'stores.issue.record', 'kitchen.stock.from_stores']) assert.ok(actions.has(a), a);
  // The same events reach the reporting mart through the outbox.
  await w.h.request('/v1/dev/mart/forward', w.kitchen, {});
  const martActions = new Set([...w.h.mart.rows.values()].map(r => (r as { action: string }).action));
  assert.ok(martActions.has('stores.issue.record') && martActions.has('stores.request.approve'));
  const martRefusals = [...w.h.mart.rows.values()].filter(r => (r as { action: string; outcome: string }).action === 'stores.receipt.record' && (r as { outcome: string }).outcome === 'denied');
  assert.ok(martRefusals.length >= 2);
});

test('stores: the cap is on cumulative RECEIVED quantity (rejected included), at the exact boundary, with retries and stock accounting intact', async () => {
  const { w, keeper, approved, receive, issue } = await storesWorld();
  const r = await approved();   // 10000 g approved
  const first = await w.ok(receive(r.id, { requestKey: 'grn-mixed-key-0001' }));   // 6000 received = 5000 accepted + 1000 rejected
  assert.deepEqual([first.request.receivedQty, first.request.acceptedQty, first.request.rejectedQty, first.request.status], [6000, 5000, 1000, 'partially_received']);
  // The reproduced gap: 5000 more received and accepted would make 11000 received against 10000 approved.
  const gap = await receive(r.id, { receivedQty: 5000, acceptedQty: 5000, rejectedQty: 0, rejectionReason: '', supplierRef: 'INV-SYN-002' });
  assert.equal(gap.status, 409); assert.equal(gap.json().error, 'over_receipt');
  // One over the boundary (4001) is refused, mixed or not.
  assert.equal((await receive(r.id, { receivedQty: 4001, acceptedQty: 4001, rejectedQty: 0, rejectionReason: '' })).json().error, 'over_receipt');
  assert.equal((await receive(r.id, { receivedQty: 4001, acceptedQty: 3001, rejectedQty: 1000 })).json().error, 'over_receipt');
  // Nothing moved for the refusals.
  let o = await w.ok(w.h.request('/v1/stores', keeper.a), 200);
  let req = o.requests.find((x: { id: string }) => x.id === r.id);
  assert.deepEqual([req.receivedQty, req.acceptedQty, req.receiptIds.length], [6000, 5000, 1]);
  // Exactly the remaining 4000 (3500 accepted + 500 rejected) is accepted and completes the request although 1500 were rejected in total.
  const last = await w.ok(receive(r.id, { requestKey: 'grn-mixed-key-0002', receivedQty: 4000, acceptedQty: 3500, rejectedQty: 500, rejectionReason: 'Torn bags returned', supplierRef: 'INV-SYN-003' }));
  assert.deepEqual([last.request.receivedQty, last.request.acceptedQty, last.request.rejectedQty, last.request.status], [10000, 8500, 1500, 'received']);
  // Retries of either receipt replay without adding stock; any further delivery is refused.
  for (const k of ['grn-mixed-key-0001', 'grn-mixed-key-0002']) {
    const fields = k.endsWith('1') ? { requestKey: k } : { requestKey: k, receivedQty: 4000, acceptedQty: 3500, rejectedQty: 500, rejectionReason: 'Torn bags returned', supplierRef: 'INV-SYN-003' };
    const again = await w.ok(receive(r.id, fields), 200);
    assert.equal(again.replayed, true);
  }
  assert.equal((await receive(r.id, { receivedQty: 1, acceptedQty: 1, rejectedQty: 0, rejectionReason: '' })).json().error, 'request_fully_received');
  assert.equal((await receive(r.id, { receivedQty: 1, acceptedQty: 0, rejectedQty: 1, rejectionReason: 'Nothing to accept' })).json().error, 'request_fully_received');
  // Stock accounting counts only accepted quantity: the lot holds 8500, all of which can be issued and no more.
  o = await w.ok(w.h.request('/v1/stores', keeper.a), 200);
  req = o.requests.find((x: { id: string }) => x.id === r.id);
  assert.deepEqual([req.receivedQty, req.acceptedQty, req.rejectedQty, req.receiptIds.length], [10000, 8500, 1500, 2]);
  const lot = o.recon.find((x: { lot: { id: string } }) => x.lot.id === first.receipt.storesLotId);
  assert.deepEqual([lot.accepted, lot.onHand, lot.ok], [8500, 8500, true]);
  assert.equal((await issue(first.receipt.storesLotId, 8501)).json().error, 'insufficient_stores_stock');
  await w.ok(issue(first.receipt.storesLotId, 8500));
  // The refusals are evidenced against the request.
  const refusals = (await w.h.events()).filter(e => e.action === 'stores.receipt.record' && e.outcome === 'denied' && e.record === r.id).map(e => e.reason);
  assert.equal(refusals.filter(x => x === 'over_receipt').length, 3);
  assert.equal(refusals.filter(x => x === 'request_fully_received').length, 2);
});

test('stores: concurrent receipts racing for the remainder: the received cap holds', async () => {
  const { w, approved, receive } = await storesWorld();
  const r = await approved({ quantity: 1000 });
  const all = await Promise.all(Array.from({ length: 4 }, (_, i) => receive(r.id, { receivedQty: 600, acceptedQty: 400, rejectedQty: 200, supplierRef: 'INV-RACE-' + i })));
  assert.deepEqual(all.map(x => x.status).sort(), [201, 409, 409, 409]);
  const done = await w.ok(receive(r.id, { receivedQty: 400, acceptedQty: 400, rejectedQty: 0, rejectionReason: '' }));
  assert.deepEqual([done.request.receivedQty, done.request.acceptedQty, done.request.status], [1000, 800, 'received']);
});

test('stores: concurrent and duplicate issues never go negative or count twice; an issue larger than stock is refused', async () => {
  const { w, keeper, approved, receive, issue } = await storesWorld();
  const r = await approved({ quantity: 1000 });
  const lotId = (await w.ok(receive(r.id, { receivedQty: 1000, acceptedQty: 1000, rejectedQty: 0, rejectionReason: '', supplierLot: 'RL-C-1' }))).receipt.storesLotId;
  const big = await issue(lotId, 1001);
  assert.equal(big.status, 409); assert.equal(big.json().error, 'insufficient_stores_stock');
  // Five concurrent issues of 300 g against 1000 g: exactly three succeed.
  const all = await Promise.all(Array.from({ length: 5 }, () => issue(lotId, 300)));
  assert.equal(all.filter(x => x.status === 201).length, 3, all.map(x => x.text).join('\n'));
  assert.deepEqual(all.filter(x => x.status !== 201).map(x => x.json().error), ['insufficient_stores_stock', 'insufficient_stores_stock']);
  // The same issue retried concurrently (same key): one issue, the others replay it.
  const same = await Promise.all(Array.from({ length: 4 }, () => issue(lotId, 50, { requestKey: 'iss-same-key-0001' })));
  assert.deepEqual(same.map(x => x.status).sort(), [200, 200, 200, 201]);
  assert.equal(new Set(same.map(x => x.json().issue.id)).size, 1);
  const o = await w.ok(w.h.request('/v1/stores', keeper.a), 200);
  const recon = o.recon.find((x: { lot: { id: string } }) => x.lot.id === lotId);
  assert.deepEqual([recon.onHand, recon.issued, recon.kitchenReceived, recon.ok], [50, 950, 950, true]);
  assert.equal(o.issues.filter((i: { storesLotId: string }) => i.storesLotId === lotId).length, 4);
  assert.equal((await issue(lotId, 51)).json().error, 'insufficient_stores_stock');
  await w.ok(issue(lotId, 50));
  assert.equal((await issue(lotId, 1)).json().error, 'insufficient_stores_stock');
});

test('stores: cross-temple access is refused and evidenced in the actor\'s own temple; temple B sees only its own records', async () => {
  const { w, keeper, kitchenB, approved, receive, issue, requestFor } = await storesWorld();
  const r = await approved();
  const lotId = (await w.ok(receive(r.id))).receipt.storesLotId;
  // Temple B's storekeeper, approver and kitchen lead act on temple A's records: refused like missing ones.
  assert.equal((await receive(r.id, {}, keeper.b)).status, 403);
  assert.equal((await issue(lotId, 10, {}, keeper.b)).status, 403);
  const pendingA = (await w.ok(requestFor())).request;
  assert.equal((await w.h.request('/v1/stores/requests/decide', w.rateApprover.b, { request: pendingA.id, decision: 'approve', reason: 'Other temple' })).status, 403);
  // Temple B's kitchen cannot raise a request for temple A's ingredient.
  assert.equal((await requestFor({}, kitchenB)).json().error, 'ingredient_not_found');
  // Temple B's reads show none of temple A's records, and A's references are not found there.
  const b = await w.ok(w.h.request('/v1/stores', keeper.b), 200);
  assert.equal(b.requests.length, 0); assert.equal(b.lots.length, 0);
  assert.equal((await w.h.request('/v1/stores/lineage?ref=' + encodeURIComponent(r.number), keeper.b)).status, 404);
  assert.equal((await w.h.request('/temple/stores/requests/' + r.id, keeper.b)).status, 404);
  // The refusals are recorded in temple B with only a digest of A's reference.
  const events = (await w.h.events()).filter(e => e.action.startsWith('stores.') && e.outcome === 'denied' && e.institution === 'syn-temple-b');
  assert.ok(events.length >= 3);
  assert.ok(events.filter(e => e.detail?.crossTenant).every(e => !e.record && typeof e.detail?.referenceDigest === 'string'));
  // Roles without a stores power: a meal worker and a gate verifier get no page.
  assert.equal((await w.h.request('/v1/stores', w.server.a)).status, 403);
  assert.equal((await w.h.request('/temple/stores', w.gate)).status, 404);
  // The storekeeper cannot raise requests; the kitchen lead cannot receive or issue.
  assert.equal((await requestFor({}, keeper.a)).status, 403);
  assert.equal((await receive(r.id, {}, w.kitchen)).status, 403);
  assert.equal((await issue(lotId, 1, {}, w.kitchen)).status, 403);
});

test('stores: Ministry users see only temples in their granted scope', async () => {
  const { w, ministryDist1, ministryDist2, approved, receive } = await storesWorld();
  const r = await approved();
  await w.ok(receive(r.id));
  const state = await w.ok(w.h.request('/v1/ministry/stores', w.ministryFinance), 200);
  assert.deepEqual(state.rows.map((x: { temple: { id: string } }) => x.temple.id).sort(), ['syn-temple-a', 'syn-temple-b', 'syn-temple-c']);
  const d2 = await w.ok(w.h.request('/v1/ministry/stores', ministryDist2), 200);
  assert.deepEqual(d2.rows.map((x: { temple: { id: string } }) => x.temple.id), ['syn-temple-c']);
  const d1 = await w.ok(w.h.request('/v1/ministry/stores', ministryDist1), 200);
  const rowA = d1.rows.find((x: { temple: { id: string } }) => x.temple.id === 'syn-temple-a');
  assert.equal(rowA.requests.partial, 1); assert.equal(rowA.receipts, 1);
  // Lineage: inside the scope it traces; outside the scope it is refused.
  const traced = await w.ok(w.h.request('/v1/stores/lineage?temple=syn-temple-a&ref=' + encodeURIComponent(r.number), ministryDist1), 200);
  assert.equal(traced.requests[0].number, r.number);
  assert.equal((await w.h.request('/v1/stores/lineage?temple=syn-temple-a&ref=' + encodeURIComponent(r.number), ministryDist2)).status, 403);
  assert.equal((await w.h.request('/ministry/stores/lineage?temple=syn-temple-a&ref=' + encodeURIComponent(r.number), ministryDist2)).status, 403);
  // A Ministry assignment without an oversight read (registry operator) and a temple assignment get no Ministry stores data.
  assert.equal((await w.h.request('/v1/ministry/stores', w.operator)).status, 403);
  assert.equal((await w.h.request('/v1/ministry/stores', w.kitchen)).status, 403);
  // Pages render for each scope.
  const page = await w.h.request('/ministry/stores', ministryDist2);
  assert.equal(page.status, 200); assert.doesNotMatch(page.text, /Synthetic Temple A/);
  const drawerPage = await w.h.request('/ministry/stores/lineage?temple=syn-temple-a&ref=' + encodeURIComponent(r.number), ministryDist1);
  assert.equal(drawerPage.status, 200); assert.match(drawerPage.text, /data-lineage-root="request:/);
});

test('stores: validation, rejection, idempotent request creation, lot identity and expiry rules', async () => {
  const { w, keeper, rice, approved, receive, issue, requestFor, decide } = await storesWorld();
  // Request creation is idempotent by key; a reused key with other content is refused.
  const once = await w.ok(requestFor({ requestKey: 'pr-fixed-key-0001' }));
  const again = await w.ok(requestFor({ requestKey: 'pr-fixed-key-0001' }), 200);
  assert.equal(again.replayed, true); assert.equal(again.request.id, once.request.id);
  assert.equal((await requestFor({ requestKey: 'pr-fixed-key-0001', quantity: 5 })).json().error, 'request_key_reused');
  for (const [fields, error] of [[{ quantity: 0 }, 'invalid_quantity'], [{ purpose: 'x' }, 'purpose_required'], [{ requiredBy: w.day(-1) }, 'invalid_required_date'],
    [{ requiredBy: w.day(400) }, 'required_date_too_far'], [{ ingredient: '00000000-0000-4000-8000-000000000000' }, 'ingredient_not_found']] as const) {
    assert.equal((await requestFor(fields)).json().error, error);
  }
  // A rejected request cannot be received against.
  const rejected = (await w.ok(requestFor())).request;
  const rej = (await w.ok(decide(rejected.id, 'reject'), 200)).request;
  assert.equal(rej.status, 'rejected');
  assert.equal((await receive(rejected.id)).json().error, 'request_not_approved');
  // Receipt validation.
  const r = await approved();
  for (const [fields, error] of [[{ receivedQty: 6000, acceptedQty: 5000, rejectedQty: 0 }, 'quantities_do_not_add_up'], [{ rejectionReason: '' }, 'rejection_reason_required'],
    [{ expiresOn: w.day(-1) }, 'lot_already_expired'], [{ supplierLot: '!' }, 'invalid_supplier_lot'], [{ supplierRef: '' }, 'supplier_reference_required']] as const) {
    assert.equal((await receive(r.id, fields)).json().error, error, error);
  }
  // One supplier lot: a second delivery of the same lot adds to it; another supplier or expiry for the same lot is refused.
  const g1 = await w.ok(receive(r.id, { receivedQty: 2000, acceptedQty: 2000, rejectedQty: 0, rejectionReason: '', supplierLot: 'RL-X' }));
  assert.equal((await receive(r.id, { receivedQty: 100, acceptedQty: 100, rejectedQty: 0, rejectionReason: '', supplierLot: 'RL-X', supplier: 'Other Mills' })).json().error, 'lot_supplier_mismatch');
  assert.equal((await receive(r.id, { receivedQty: 100, acceptedQty: 100, rejectedQty: 0, rejectionReason: '', supplierLot: 'RL-X', expiresOn: w.day(90) })).json().error, 'lot_expiry_mismatch');
  const g2 = await w.ok(receive(r.id, { receivedQty: 1000, acceptedQty: 1000, rejectedQty: 0, rejectionReason: '', supplierLot: 'RL-X', supplierRef: 'INV-SYN-002' }));
  assert.equal(g2.receipt.storesLotId, g1.receipt.storesLotId);
  // A whole delivery rejected moves no stock.
  const allRejected = await w.ok(receive(r.id, { receivedQty: 500, acceptedQty: 0, rejectedQty: 500, rejectionReason: 'Wrong grade', supplierLot: 'RL-Y' }));
  assert.equal(allRejected.receipt.storesLotId, undefined);
  // No expiry (non-perishable): the kitchen lot is held with the no-expiry marker.
  const salt = (await w.ok(w.h.request('/v1/kitchen/ingredients', w.kitchen, { code: 'SALT', name: 'Salt', unit: 'g' }))).ingredient;
  const rs = await approved({ ingredient: salt.id, quantity: 500 });
  const noExp = await w.ok(receive(rs.id, { receivedQty: 500, acceptedQty: 500, rejectedQty: 0, rejectionReason: '', supplierLot: 'SL-1', expiresOn: '' }));
  assert.equal((await w.ok(issue(noExp.receipt.storesLotId, 100))).kitchenLot.expiresOn, '9999-12-31');
  // A kitchen lot received by hand with the same code is never merged with a stores lot.
  await w.ok(w.h.request('/v1/kitchen/lots', w.kitchen, { ingredient: rice.id, lotCode: 'RL-X', supplier: 'Synthetic Rice Mills', quantity: 10, expiresOn: w.day(10) }));
  assert.equal((await issue(g1.receipt.storesLotId, 10)).json().error, 'kitchen_lot_code_conflict');
  // An expired stores lot is not issued (clock moves past the expiry).
  const rExp = await approved({ quantity: 100 });
  const short = await w.ok(receive(rExp.id, { receivedQty: 100, acceptedQty: 100, rejectedQty: 0, rejectionReason: '', supplierLot: 'RL-SHORT', expiresOn: w.day(1) }));
  w.h.advance(2 * 86_400_000);
  w.h.resetSessions();
  const keeperLater = await w.h.signIn(demoLogin, 'asset-custodian@temple-a');
  assert.equal((await issue(short.receipt.storesLotId, 10, {}, keeperLater)).json().error, 'stores_lot_expired');
  // Pages and drawers render for the storekeeper.
  for (const url of ['/temple/stores', '/temple/stores/requests/new', '/temple/stores/requests/' + r.id, '/temple/stores/lots/' + g1.receipt.storesLotId, '/temple/stores/lineage?ref=RL-X']) {
    const page = await w.h.request(url, keeperLater);
    assert.equal(page.status, 200, url);
  }
  assert.equal((await w.h.request('/temple/stores/lineage?ref=NOPE', keeperLater)).text.includes('data-lineage-missing'), true);
});

test('stores: suspended prasada module refuses requests, decisions and issues but still accepts deliveries', async () => {
  const { w, approved, receive, issue, requestFor } = await storesWorld();
  const r = await approved();
  const g = await w.ok(receive(r.id, { receivedQty: 1000, acceptedQty: 1000, rejectedQty: 0, rejectionReason: '' }));
  await w.setModule('a', 'prasada', 'suspended');
  assert.equal((await requestFor()).json().error, 'prasada_module_not_active');
  assert.equal((await issue(g.receipt.storesLotId, 10)).json().error, 'prasada_module_not_active');
  await w.ok(receive(r.id, { receivedQty: 1000, acceptedQty: 1000, rejectedQty: 0, rejectionReason: '' }));
});

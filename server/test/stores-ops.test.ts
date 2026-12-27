// Procurement and stores, M07-02 (pre-GCP batch 2): quality check (hold, pass, fail) by a person who did not receive the lot; returns to the
// supplier as numbered documents; transfers between store locations received by a different storekeeper; stock counts whose differences apply
// only on an independent approval against an unchanged book; the kitchen's acknowledgement of each issue (never the issuer). The lot identities
// hold after every movement; temple isolation; retries; every step evidenced. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoAssetCustodian, demoLogin, demoSecondCustodian, demoTenderAccountant } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';

async function world() {
  const w = await hospitalityWorld();
  w.minute();
  const keeper = await w.h.signIn(demoAssetCustodian, 'asset-custodian@temple-a');      // receives and issues
  const keeper2 = await w.h.signIn(demoSecondCustodian, 'asset-custodian@temple-a');    // a second storekeeper
  const keeperB = await w.h.signIn(demoAssetCustodian, 'asset-custodian@temple-b');
  const selfKeeper = await w.h.signIn(demoLogin, 'asset-custodian@temple-a');           // the same person as the kitchen lead
  const rice = (await w.ok(w.h.request('/v1/kitchen/ingredients', w.kitchen, { code: 'RICE', name: 'Rice', unit: 'g' }))).ingredient;
  const request = (await w.ok(w.h.request('/v1/stores/requests', w.kitchen, { requestKey: w.next('pr'), ingredient: rice.id, quantity: 10000, purpose: 'Anna dana lunch for the week', requiredBy: w.day(3) }))).request;
  await w.ok(w.h.request('/v1/stores/requests/decide', w.rateApprover.a, { request: request.id, decision: 'approve', reason: 'Synthetic decision' }), 200);
  const receipt = (await w.ok(w.h.request('/v1/stores/receipts', keeper, { request: request.id, requestKey: w.next('grn'), supplier: 'Synthetic Rice Mills', supplierRef: 'INV-SYN-001',
    supplierLot: 'RL-2027-01', receivedQty: 8000, acceptedQty: 8000, rejectedQty: 0, expiresOn: w.day(180) }))).receipt;
  const lotId = receipt.storesLotId as string;
  const post = (path: string, who: string, body: Record<string, unknown>) => w.h.request('/v1/stores/' + path, who, { storesLot: lotId, requestKey: w.next(path.replace(/\W/g, '')), ...body });
  const overview = async () => (await w.ok(w.h.request('/v1/stores', keeper), 200));
  const recon = async () => (await overview()).recon.find((r: { lot: { id: string } }) => r.lot.id === lotId);
  return { w, keeper, keeper2, keeperB, selfKeeper, lotId, post, overview, recon };
}

test('M07-02: QC hold and pass, return, transfer, count with approval, issue acknowledgement; the lot reconciles after each step', async () => {
  const { w, keeper, keeper2, keeperB, selfKeeper, lotId, post, overview, recon } = await world();
  // QC: never by the receiver; the storekeeper has no QC power; another temple cannot see the lot.
  assert.equal((await post('qc', keeper, { result: 'held', note: 'Awaiting moisture test' })).status, 403);
  assert.equal((await post('qc', keeperB, { result: 'held', note: 'Awaiting moisture test' })).status, 403);
  const held = await post('qc', w.kitchen, { result: 'held', note: 'Awaiting moisture test' });
  assert.equal(held.status, 201, held.text);
  assert.equal(held.json().lot.qc.status, 'held');
  // A held lot is not issued.
  assert.equal((await post('issues', keeper, { quantity: 100 })).json().error, 'stores_lot_qc_hold');
  assert.equal((await post('qc', w.kitchen, { result: 'passed', note: 'Moisture within limit', certificateRef: 'LAB-SYN-7' })).json().lot.qc.status, 'passed');

  // Return 500 g to the supplier (numbered document).
  const ret = await post('returns', keeper, { quantity: 500, reason: 'Broken grains found on inspection', supplierRef: 'CN-SYN-1' });
  assert.equal(ret.status, 201, ret.text);
  assert.match(ret.json().movement.number, /\/RTS\/000001$/);
  assert.equal((await post('returns', keeper, { quantity: 99999, reason: 'Too much' })).json().error, 'insufficient_stores_stock');

  // Transfer 2000 g main → annex: in transit until another storekeeper receives it.
  const trf = await post('transfers', keeper, { quantity: 2000, from: 'main', to: 'annex' });
  assert.equal(trf.status, 201, trf.text);
  let r = await recon();
  assert.equal(r.ok, true, JSON.stringify(r.checks));
  assert.deepEqual([r.lot.locations.main, r.lot.inTransitQty], [5500, 2000]);
  assert.equal((await w.h.request('/v1/stores/transfers/receive', keeper, { movement: trf.json().movement.id })).json().error, 'self_custody_refused');
  assert.equal((await w.h.request('/v1/stores/transfers/receive', keeperB, { movement: trf.json().movement.id })).status, 403);
  assert.equal((await w.h.request('/v1/stores/transfers/receive', keeper2, { movement: trf.json().movement.id })).status, 200);
  assert.equal((await w.h.request('/v1/stores/transfers/receive', keeper2, { movement: trf.json().movement.id })).json().error, 'transfer_not_in_transit');

  // Issue 1000 g from the annex; the kitchen acknowledges (never the issuer).
  const iss = await post('issues', keeper, { quantity: 1000, location: 'annex' });
  assert.equal(iss.status, 201, iss.text);
  const issueId = iss.json().issue.id;
  assert.equal((await w.h.request('/v1/stores/issues/acknowledge', keeper, { issue: issueId, receivedQty: 1000 })).status, 403);
  assert.equal((await w.h.request('/v1/stores/issues/acknowledge', w.kitchen, { issue: issueId, receivedQty: 900 })).json().error, 'note_required');
  const ack = await w.h.request('/v1/stores/issues/acknowledge', w.kitchen, { issue: issueId, receivedQty: 900, note: 'One bag short on arrival' });
  assert.equal(ack.status, 200, ack.text);
  assert.equal(ack.json().issue.ack.matches, false);
  assert.equal((await w.h.request('/v1/stores/issues/acknowledge', w.kitchen, { issue: issueId, receivedQty: 900, note: 'Again' })).json().error, 'issue_already_acknowledged');

  // Count the annex: book 1000, counted 950: pending until an independent approver approves; the counter cannot approve.
  const cnt = await post('counts', keeper2, { location: 'annex', counted: 950, reason: 'Spillage while shifting' });
  assert.equal(cnt.status, 201, cnt.text);
  assert.deepEqual([cnt.json().movement.status, cnt.json().movement.deltaQty], ['pending_approval', -50]);
  assert.equal((await post('counts', keeper2, { location: 'annex', counted: 940, reason: 'Second count' })).json().error, 'count_pending');
  const decide = (who: string, decision = 'approve') => w.h.request('/v1/stores/counts/decide', who, { movement: cnt.json().movement.id, decision, reason: 'Synthetic count decision' });
  assert.equal((await decide(keeper2)).status, 403);
  const approved = await decide(w.rateApprover.a);
  assert.equal(approved.status, 200, approved.text);
  r = await recon();
  assert.equal(r.ok, true, JSON.stringify(r.checks));
  // accepted 8000 + adjustment (-50) = on hand 6450 + issued 1000 + returned 500.
  assert.deepEqual([r.lot.acceptedQty, r.lot.countAdjustedQty, r.lot.onHand, r.lot.issuedQty, r.lot.returnedQty, r.lot.locations.main, r.lot.locations.annex], [8000, -50, 6450, 1000, 500, 5500, 950]);

  // A count whose book moves before approval is stale and must be counted again.
  const cnt2 = await post('counts', keeper2, { location: 'main', counted: 5400, reason: 'Short on the shelf' });
  const secondIssue = (await post('issues', keeper, { quantity: 100 })).json().issue;
  const stale = await w.h.request('/v1/stores/counts/decide', w.rateApprover.a, { movement: cnt2.json().movement.id, decision: 'approve', reason: 'Synthetic count decision' });
  assert.equal(stale.json().error, 'count_stale');
  assert.equal((await w.h.request('/v1/stores/counts/decide', w.rateApprover.a, { movement: cnt2.json().movement.id, decision: 'reject', reason: 'Book moved, recount ordered' })).status, 200);

  // QC fail stops issues and transfers; only a return is possible.
  assert.equal((await post('qc', w.kitchen, { result: 'failed', note: 'Weevils found in the annex stock' })).json().lot.qc.status, 'failed');
  assert.equal((await post('issues', keeper, { quantity: 10 })).json().error, 'stores_lot_qc_failed');
  assert.equal((await post('transfers', keeper, { quantity: 10, from: 'main', to: 'annex' })).json().error, 'stores_lot_qc_failed');
  assert.equal((await post('returns', keeper, { quantity: 950, location: 'annex', reason: 'Failed quality check' })).status, 201);
  r = await recon();
  assert.equal(r.ok, true, JSON.stringify(r.checks));

  // Retry of a return under the same key replays; the page shows the exceptions; every step is evidenced.
  const key = w.next('rts-fixed');
  const once = await w.h.request('/v1/stores/returns', keeper, { storesLot: lotId, requestKey: key, quantity: 10, reason: 'Retry check return' });
  const twice = await w.h.request('/v1/stores/returns', keeper, { storesLot: lotId, requestKey: key, quantity: 10, reason: 'Retry check return' });
  assert.deepEqual([once.status, twice.status, twice.json().replayed, twice.json().movement.id], [201, 200, true, once.json().movement.id]);
  const v = await overview();
  assert.deepEqual([v.exceptions.short, v.exceptions.unacknowledged, v.exceptions.qcBlocked], [1, 1, 1]);
  const page = await w.h.request('/temple/stores', keeper);
  assert.match(page.text, /data-movements/);
  assert.ok(page.text.includes(secondIssue.number + ':awaiting_kitchen_confirmation'));
  assert.ok(page.text.includes(iss.json().issue.number + ':discrepancy'));
  assert.match(page.text, /Received 900 of 1000 g/);
  assert.doesNotMatch(page.text, /Closed — Successfully/);
  const full = await w.h.request('/v1/stores/issues/acknowledge', w.kitchen, { issue: secondIssue.id, receivedQty: 100 });
  assert.equal(full.status, 200, full.text);
  const updated = await w.h.request('/temple/stores', keeper);
  assert.ok(updated.text.includes(secondIssue.number + ':closed_successfully'));
  assert.match(updated.text, /Closed — Successfully/);
  assert.ok(updated.text.includes('Received 100 of 100 g · ' + full.json().issue.ack.by));
  assert.ok(updated.text.includes(iss.json().issue.number + ':discrepancy'));
  assert.equal((await overview()).exceptions.unacknowledged, 0);
  const history = await w.h.request('/temple/stores/lineage?ref=' + encodeURIComponent(secondIssue.number), keeper);
  assert.ok(history.text.includes(secondIssue.number + ':closed_successfully'));
  assert.match(history.text, /Closed — Successfully/);
  const lotPage = await w.h.request('/temple/stores/lots/' + lotId, keeper);
  assert.match(lotPage.text, /data-lot-qc="failed"/);
  const actions = (await w.h.events()).filter(e => e.action.startsWith('stores.')).map(e => e.action + ':' + e.outcome);
  for (const a of ['qc.record:allowed', 'qc.record:denied', 'return.record:allowed', 'transfer.dispatch:allowed', 'transfer.receive:allowed', 'transfer.receive:denied',
    'count.record:allowed', 'count.decide:allowed', 'count.decide:denied', 'issue.acknowledge:allowed', 'issue.acknowledge:denied']) assert.ok(actions.includes('stores.' + a), a);
  void selfKeeper;
});

test('Phase 7 transfers: a short delivery waits for a different person; refused and cancelled transfers go back; the total never rises; the lot reconciles', async () => {
  const { w, keeper, keeper2, lotId, post, recon } = await world();
  const total = async () => { const r = await recon(); return (Object.values(r.lot.locations ?? { main: r.lot.onHand }) as number[]).reduce((a, b) => a + b, 0) + (r.lot.inTransitQty ?? 0); };
  const before = await total();
  // 1. short delivery: 1,000 sent, 700 counted at the annex; 300 stay in transit as a discrepancy
  const t1 = (await post('transfers', keeper, { quantity: 1000, from: 'main', to: 'annex' })).json().movement;
  const got = await w.h.request('/v1/stores/transfers/receive', keeper2, { movement: t1.id, receivedQty: 700 });
  assert.equal(got.status, 200, got.text); assert.equal(got.json().movement.status, 'discrepancy'); assert.equal(got.json().movement.shortfall, 300);
  let r = await recon(); assert.equal(r.ok, true, JSON.stringify(r.checks)); assert.deepEqual([r.lot.locations.annex, r.lot.inTransitQty], [700, 300]);
  assert.equal((await w.h.request('/v1/stores/transfers/receive', keeper2, { movement: t1.id, receivedQty: 1000 })).json().error, 'transfer_not_in_transit', 'a second acknowledgement is refused');
  assert.equal((await w.h.request('/v1/stores/transfers/resolve', keeper2, { movement: t1.id, outcome: 'return', reason: 'Back to main' })).status, 403, 'the receiver cannot settle their own difference');
  const settled = await w.h.request('/v1/stores/transfers/resolve', w.rateApprover.a, { movement: t1.id, outcome: 'write_off', reason: 'Spilled during carrying, witnessed' });
  assert.equal(settled.status, 200, settled.text);
  r = await recon(); assert.equal(r.ok, true, JSON.stringify(r.checks)); assert.equal(await total(), before - 300, 'only the written-off quantity left the temple');
  assert.equal((await w.h.request('/v1/stores/transfers/resolve', w.rateApprover.a, { movement: t1.id, outcome: 'return', reason: 'Again' })).json().error, 'transfer_not_in_discrepancy');
  // 2. refused at the destination: everything goes back
  const t2 = (await post('transfers', keeper, { quantity: 500, from: 'main', to: 'annex' })).json().movement;
  assert.equal((await w.h.request('/v1/stores/transfers/reject', keeper, { movement: t2.id, reason: 'Not mine to refuse' })).json().error, 'self_custody_refused');
  assert.equal((await w.h.request('/v1/stores/transfers/reject', keeper2, { movement: t2.id, reason: 'Bags are torn' })).status, 200);
  r = await recon(); assert.equal(r.ok, true, JSON.stringify(r.checks)); assert.equal(r.lot.inTransitQty, 0); assert.equal(await total(), before - 300);
  // 3. called back by the sender; only the sender may
  const t3 = (await post('transfers', keeper, { quantity: 400, from: 'main', to: 'annex' })).json().movement;
  assert.equal((await w.h.request('/v1/stores/transfers/cancel', keeper2, { movement: t3.id, reason: 'Not my transfer' })).status, 403);
  assert.equal((await w.h.request('/v1/stores/transfers/cancel', keeper, { movement: t3.id, reason: 'Sent to the wrong store' })).status, 200);
  assert.equal((await w.h.request('/v1/stores/transfers/receive', keeper2, { movement: t3.id })).json().error, 'transfer_not_in_transit');
  r = await recon(); assert.equal(r.ok, true, JSON.stringify(r.checks)); assert.equal(await total(), before - 300);
  // 4. a short delivery returned to the sender keeps the total
  const t4 = (await post('transfers', keeper, { quantity: 200, from: 'main', to: 'annex' })).json().movement;
  await w.h.request('/v1/stores/transfers/receive', keeper2, { movement: t4.id, receivedQty: 150 });
  assert.equal((await w.h.request('/v1/stores/transfers/resolve', w.rateApprover.a, { movement: t4.id, outcome: 'return', reason: 'Counted again at the main store' })).status, 200);
  r = await recon(); assert.equal(r.ok, true, JSON.stringify(r.checks)); assert.equal(await total(), before - 300);
});

test('Phase 7 stocktake session: counts and a recount, movement during the count is kept, independent approval, then the adjustment; a rejected session changes nothing', async () => {
  const { w, keeper, keeper2, lotId, post, recon } = await world();
  const st = (path: string, who: string, body: Record<string, unknown>) => w.h.request('/v1/stores/stocktakes' + path, who, body);
  const opened = await st('', keeper, { requestKey: w.next('stk'), location: 'main' });
  assert.equal(opened.status, 201, opened.text); const s0 = opened.json().stocktake; assert.equal(s0.lines[0].expected, 8000);
  assert.equal((await st('', keeper, { requestKey: w.next('stk'), location: 'main' })).json().error, 'stocktake_already_open');
  assert.equal((await st('/submit', keeper, { stocktake: s0.id })).json().error, 'lines_not_counted');
  // the batch is under count: a movement is refused with the stocktake number
  const blocked = await post('issues', keeper, { quantity: 1000 });
  assert.equal(blocked.status, 409); assert.equal(blocked.json().error, 'lot_under_stocktake');
  assert.equal((await st('/count', keeper2, { stocktake: s0.id, line: 1, counted: 7800 })).status, 200);
  assert.equal((await st('/count', keeper2, { stocktake: s0.id, line: 1, counted: 7900 })).status, 200, 'a recount replaces the earlier count');
  assert.equal((await st('/submit', keeper2, { stocktake: s0.id })).status, 200);
  assert.equal((await st('/count', keeper2, { stocktake: s0.id, line: 1, counted: 1 })).json().error, 'stocktake_not_counting');
  assert.equal((await st('/decide', keeper, { stocktake: s0.id, decision: 'approve', reason: 'I opened it' })).status, 403, 'the person who opened it cannot approve');
  assert.equal((await st('/decide', keeper2, { stocktake: s0.id, decision: 'approve', reason: 'I counted it' })).status, 403, 'the person who counted cannot approve');
  const done = await st('/decide', w.rateApprover.a, { stocktake: s0.id, decision: 'approve', reason: 'Counts agree with the recount' });
  assert.equal(done.status, 200, done.text);
  // expected 8,000 at the reference time, counted 7,900: a shortage of 100 applied to the unchanged book
  const r = await recon(); assert.equal(r.ok, true, JSON.stringify(r.checks)); assert.equal(r.lot.onHand, 7900); assert.equal(r.lot.countAdjustedQty, -100);
  assert.equal((await post('issues', keeper, { quantity: 900 })).status, 201, 'once approved the batch moves again');
  assert.equal((await st('/decide', w.rateApprover.a, { stocktake: s0.id, decision: 'approve', reason: 'Again' })).json().error, 'stocktake_not_submitted');
  // a second session rejected: nothing changes
  const o2 = (await st('', keeper, { requestKey: w.next('stk'), location: 'main' })).json().stocktake; assert.equal(o2.lines[0].expected, 7000);
  await st('/count', keeper2, { stocktake: o2.id, line: 1, counted: 5000 }); await st('/submit', keeper2, { stocktake: o2.id });
  assert.equal((await st('/decide', w.rateApprover.a, { stocktake: o2.id, decision: 'reject', reason: 'Count looks wrong, a pallet was missed' })).status, 200);
  assert.equal((await recon()).lot.onHand, 7000);
  void lotId;
});

test('Phase 7 supplier return: credit note by a different person within the value, once; a replacement delivery names the return it replaces, once', async () => {
  const { w, keeper, lotId, post, recon } = await world();
  const ret = await post('returns', keeper, { quantity: 500, reason: 'Damaged bags, supplier to credit', supplierRef: 'RET-1' });
  assert.equal(ret.status, 201, ret.text); const mv = ret.json().movement;
  const acct = await w.h.signIn(demoTenderAccountant, 'accountant@temple-a');
  const credit = (who: string, body: Record<string, unknown> = {}) => w.h.request('/v1/stores/returns/credit', who, { movement: mv.id, amount: '10.00', reference: 'CN-2027-1', reason: 'Supplier credit note for damaged bags', ...body });
  assert.equal((await credit(keeper)).status, 403, 'a storekeeper cannot record a credit');
  assert.equal((await credit(acct, { amount: '0' })).json().error, 'invalid_amount');
  assert.equal((await credit(acct)).status, 200);
  assert.equal((await credit(acct)).json().error, 'already_credited');
  assert.equal((await recon()).ok, true);
  // a replacement delivery on the request names the return; once only
  const requests = (await w.ok(w.h.request('/v1/stores', keeper), 200)).requests ?? [];
  const requestId = requests[0]?.id as string | undefined; assert.ok(requestId, 'the request is listed');
  const repl = (body: Record<string, unknown>) => w.h.request('/v1/stores/receipts', keeper, { request: requestId, requestKey: w.next('grn'), supplier: 'Synthetic Rice Mills', supplierRef: 'INV-SYN-REPL', supplierLot: 'RL-2027-02', receivedQty: 500, acceptedQty: 500, rejectedQty: 0, expiresOn: w.day(170), ...body });
  assert.equal((await repl({ replacementOf: lotId })).json().error, 'replacement_not_a_return');
  const r1 = await repl({ replacementOf: mv.id }); assert.equal(r1.status, 201, r1.text);
  assert.equal(r1.json().receipt.replacementOf.number, mv.number);
  assert.equal((await repl({ replacementOf: mv.id, supplierRef: 'INV-SYN-REPL2', supplierLot: 'RL-2027-03' })).json().error, 'already_replaced');
});

test('Phase 7 damaged delivery: the rejected part is replaced by a later delivery that names it, even when the request is fully received; once, same item, not above what was rejected', async () => {
  const w = await hospitalityWorld(); w.minute();
  const keeper = await w.h.signIn(demoAssetCustodian, 'asset-custodian@temple-a');
  const rice = (await w.ok(w.h.request('/v1/kitchen/ingredients', w.kitchen, { code: 'RICE', name: 'Rice', unit: 'g' }))).ingredient;
  const request = (await w.ok(w.h.request('/v1/stores/requests', w.kitchen, { requestKey: w.next('pr'), ingredient: rice.id, quantity: 1000, purpose: 'Anna dana lunch for the week', requiredBy: w.day(3) }))).request;
  await w.ok(w.h.request('/v1/stores/requests/decide', w.rateApprover.a, { request: request.id, decision: 'approve', reason: 'Synthetic decision' }), 200);
  const rec = (body: Record<string, unknown>) => w.h.request('/v1/stores/receipts', keeper, { request: request.id, requestKey: w.next('grn'), supplier: 'Synthetic Rice Mills', supplierRef: 'INV-D-1', supplierLot: 'RL-D-1', expiresOn: w.day(100), ...body });
  const first = await rec({ receivedQty: 1000, acceptedQty: 800, rejectedQty: 200, rejectionReason: 'Wet and damaged bags' });
  assert.equal(first.status, 201, first.text); const g = first.json().receipt;
  assert.equal((await rec({ receivedQty: 100, acceptedQty: 100, rejectedQty: 0, supplierRef: 'INV-D-2', supplierLot: 'RL-D-2' })).json().error, 'request_fully_received', 'without naming the rejection the request is full');
  const rep = (body: Record<string, unknown>) => rec({ supplierRef: 'INV-D-R', supplierLot: 'RL-D-R', replacementOf: g.id, ...body });
  assert.equal((await rep({ receivedQty: 300, acceptedQty: 300, rejectedQty: 0 })).json().error, 'replacement_above_source');
  const ok = await rep({ receivedQty: 200, acceptedQty: 200, rejectedQty: 0 }); assert.equal(ok.status, 201, ok.text);
  assert.equal(ok.json().receipt.replacementOf.number, g.number);
  assert.equal((await rep({ receivedQty: 50, acceptedQty: 50, rejectedQty: 0, supplierRef: 'INV-D-R2', supplierLot: 'RL-D-R2' })).json().error, 'already_replaced');
  assert.equal(ok.json().request.receivedQty, 1000, 'the approved quantity is not used up twice');
});

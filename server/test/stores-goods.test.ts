// GK-1 (Shashi 2026-12-18): procurement of any kind of goods. A purchase request names its kind; kitchen ingredients keep the original flow,
// other goods (bulbs, pooja items...) are named in free text with their own unit, approved and received the same way, and handed out to a
// person or place instead of the kitchen. Other goods need the prasada or the procurement module open.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';

async function goodsWorld(activatePrasada = true) {
  const w = await hospitalityWorld(activatePrasada ? {} : { activate: { prasada: [] } });
  w.minute();
  const keeper = await w.h.signIn(demoLogin, 'asset-custodian@temple-a');
  const goods = (fields: Record<string, unknown> = {}, who = w.kitchen) => w.h.request('/v1/stores/requests', who, {
    requestKey: w.next('pr'), kind: 'electrical', item: 'LED bulb 9W', unit: 'piece', quantity: 40, purpose: 'Replace fused bulbs in the main hall', requiredBy: w.day(3), ...fields });
  const decide = (request: string) => w.h.request('/v1/stores/requests/decide', w.rateApprover.a, { request, decision: 'approve', reason: 'Synthetic decision' });
  const receive = (request: string, fields: Record<string, unknown> = {}) => w.h.request('/v1/stores/receipts', keeper, {
    request, requestKey: w.next('grn'), supplier: 'Synthetic Electricals', supplierRef: 'BILL-77/2026', supplierLot: '', receivedQty: 40, acceptedQty: 38, rejectedQty: 2,
    rejectionReason: 'Two bulbs broken in the box', ...fields });
  const handout = (storesLot: string, fields: Record<string, unknown> = {}) => w.h.request('/v1/stores/issues', keeper, { storesLot, quantity: 10, requestKey: w.next('iss'),
    handedTo: 'Electrician Ravi, main hall', ...fields });
  return { w, keeper, goods, decide, receive, handout };
}

test('goods: bulbs are requested, approved, received without a batch number and handed out; nothing reaches the kitchen', async () => {
  const { w, keeper, goods, decide, receive, handout } = await goodsWorld();
  // Validation: kind, item, unit.
  assert.equal((await goods({ kind: 'jewels' })).json().error, 'invalid_kind');
  assert.equal((await goods({ item: '' })).json().error, 'item_required');
  assert.equal((await goods({ unit: 'tonne' })).json().error, 'invalid_unit');
  const created = await w.ok(goods());
  const r = created.request;
  assert.match(r.number, /\/PR\/000001$/);
  assert.deepEqual(r.goods, { kind: 'electrical' }); assert.equal(r.ingredientName, 'LED bulb 9W'); assert.equal(r.unit, 'piece');
  // Same request key and content: replayed.
  assert.equal((await w.ok(goods({ requestKey: r.requestKey }), 200)).replayed, true);
  await w.ok(decide(r.id), 200);
  // No batch number: the bill number stands in.
  const g = await w.ok(receive(r.id));
  assert.equal(g.receipt.supplierLot, 'BILL-77/2026'); assert.deepEqual(g.receipt.goods, { kind: 'electrical' });
  const lotId = g.receipt.storesLotId;
  // A hand-out needs to say to whom; then the stock leaves stores with no kitchen lot.
  assert.equal((await handout(lotId, { handedTo: '' })).json().error, 'handed_to_required');
  const out = await w.ok(handout(lotId));
  assert.equal(out.issue.destination, 'handout'); assert.equal(out.issue.handedTo, 'Electrician Ravi, main hall'); assert.equal(out.kitchenLot, null);
  assert.equal((await handout(lotId, { quantity: 100 })).json().error, 'insufficient_stores_stock');
  // The kitchen cannot "confirm" a hand-out.
  const ack = await w.h.request('/v1/stores/issues/acknowledge', w.kitchen, { issue: out.issue.id, receivedQty: 10 });
  assert.equal(ack.status, 409, ack.text); assert.equal(ack.json().error, 'handout_not_confirmed');
  const v = await w.ok(w.h.request('/v1/stores', keeper), 200);
  const recon = v.recon.find((x: { lot: { id: string } }) => x.lot.id === lotId);
  assert.equal(recon.ok, true, JSON.stringify(recon.checks));
  assert.deepEqual([recon.accepted, recon.onHand, recon.issued, recon.kitchenReceived], [38, 28, 10, 0]);
  assert.equal(v.exceptions.unacknowledged, 0);
  assert.equal((await w.h.request('/v1/kitchen/lots', w.kitchen)).text.includes('BILL-77/2026'), false);
  // Lineage from the hand-out back to the request.
  const trace = await w.ok(w.h.request('/v1/stores/lineage?ref=' + encodeURIComponent(out.issue.number), keeper), 200);
  assert.equal(trace.requests[0].id, r.id); assert.equal(trace.reconciled, true);
  // Screens: the page is Procurement and stores, the lot drawer offers Hand out, the issue shows who got it.
  const page = await w.h.request('/temple/stores', keeper);
  assert.equal(page.status, 200);
  assert.match(page.text, /Procurement and stores/); assert.match(page.text, /data-request-kind="[^"]*:electrical"/);
  assert.match(page.text, /data-handed-to=/);
  const lotPage = await w.h.request('/temple/stores/lots/' + lotId, keeper);
  assert.match(lotPage.text, /data-form="goods-handout"/); assert.doesNotMatch(lotPage.text, /Issue to kitchen/);
  // No kitchen words on the trace or the stock of bulbs (Shashi 2026-12-19: "it is electric LED bulb procurement, how can it say kitchen").
  const tracePage = await w.h.request('/temple/stores/lineage?ref=' + encodeURIComponent(out.issue.number), keeper);
  const visible = (html: string) => html.replace(/<[^>]+>/g, ' ');
  const traceBody = visible(tracePage.text.slice(tracePage.text.indexOf('data-lineage-root')));
  assert.doesNotMatch(traceBody, /[Kk]itchen|[Cc]ooked|Every gram/); assert.match(traceBody, /Handed out/);
  const lotBody = visible(lotPage.text.slice(lotPage.text.indexOf('lot-title')));
  assert.doesNotMatch(lotBody, /[Kk]itchen|Quality check/);
  const reqPage = await w.h.request('/temple/stores/requests/' + r.id, keeper);
  assert.match(reqPage.text, /Hand it out/); assert.doesNotMatch(reqPage.text, /Kitchen confirms/);
});

test('goods: the new request drawer asks the kind first; kitchen ingredients keep the ingredient list', async () => {
  const { w, goods } = await goodsWorld();
  const empty = await w.h.request('/temple/stores/requests/new', w.kitchen);
  assert.equal(empty.status, 200);
  assert.match(empty.text, /What kind of purchase is this\?/); assert.match(empty.text, /data-kind-switch/);
  // No ingredients yet: other goods are the default and the kitchen part only explains (no broken link to a page the viewer may not open).
  assert.match(empty.text, /<option value="electrical" selected/); assert.match(empty.text, /data-no-ingredients/);
  assert.doesNotMatch(empty.text.slice(empty.text.indexOf('data-kind-switch')), /href="\/temple\/prasada\/setup"/);
  await w.ok(w.h.request('/v1/kitchen/ingredients', w.kitchen, { code: 'RICE', name: 'Rice', unit: 'g' }));
  const withRice = await w.h.request('/temple/stores/requests/new', w.kitchen);
  assert.match(withRice.text, /<option value="kitchen" selected/); assert.match(withRice.text, /name="ingredient"/);
  // The kitchen kind still needs a kitchen ingredient (an item name alone is refused).
  assert.equal((await goods({ kind: 'kitchen' })).json().error, 'ingredient_not_found');
});

test('goods: other goods open with the procurement module even when prasada is not open; kitchen ingredients still need prasada', async () => {
  const { w, goods } = await goodsWorld(false);
  assert.equal((await goods()).json().error, 'stores_module_not_active');
  await (w.setModule as (t: 'a', m: string, s: string) => Promise<void>)('a', 'procurement', 'active');
  await w.ok(goods());
  const page = await w.h.request('/temple/stores', w.kitchen);
  assert.match(page.text, /data-goods-open/);
  const kitchen = await w.h.request('/v1/stores/requests', w.kitchen, { requestKey: w.next('pr'), kind: 'kitchen', ingredient: '00000000-0000-4000-8000-000000000000', quantity: 1, purpose: 'Test kitchen', requiredBy: w.day(1) });
  assert.notEqual(kitchen.status, 201);
});

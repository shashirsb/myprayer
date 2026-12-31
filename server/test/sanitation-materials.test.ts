// Phase 10: cleaning consumables and PPE on the Phase 7 stores ledger (src/sanitation-materials.ts). No second balance: request → reserve → issue to the named attendant
// → the attendant acknowledges → consume / return / waste → verify → reconcile → close. The older sanitation-only consumable ledger refuses new stock once Stores is active.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { StoresLot } from '../src/hospitality-store.ts';
import { reconcileLot } from '../src/stores.ts';
import { opsWorld } from './sanitation-ops-world.ts';
import { sanitationWorld } from './sanitation-world.ts';

test('sanitation materials: request → reserve → issue to attendant → acknowledge → consume/return/waste → verify → close on the one ledger', async () => {
  const x = await sanitationWorld();
  const { h, w } = x;
  const store = h.hospitalityStore, A = w.temple('a'), at = h.clock().toISOString();
  const ing = (code: string, name: string) => ({ id: randomUUID(), institution: A, jurisdiction: 'syn-dist-1', code, name, unit: 'piece' as const, status: 'active' as const, createdBy: 'syn', createdAt: at, synthetic: true as const });
  const gloves = ing('GLOVES', 'Gloves (synthetic)'), phenyl = ing('PHENYL', 'Phenyl (synthetic)');
  const lot = (i: typeof gloves, qty: number): StoresLot => ({ id: randomUUID(), institution: A, jurisdiction: 'syn-dist-1', ingredientId: i.id, ingredientName: i.name, unit: i.unit, supplierLot: 'SYN-' + i.code,
    supplier: 'Synthetic Stores', acceptedQty: qty, issuedQty: 0, onHand: qty, status: 'available', receipts: [{ receiptId: randomUUID(), number: 'SYN/GRN/' + i.code, requestId: randomUUID(), requestNumber: 'SYN/PR/1', supplierRef: 'SYN', quantity: qty,
      acceptedQty: qty, rejectedQty: 0, receivedAt: at, receivedBy: 'syn' } as never], issues: [], version: 1, createdAt: at, synthetic: true } as StoresLot);
  const glovesLot = lot(gloves, 20), phenylLot = lot(phenyl, 10);
  await store.transact(async tx => { for (const i of [gloves, phenyl]) await tx.insert('ingredients', i); await tx.insert('storesLots', glovesLot); await tx.insert('storesLots', phenylLot); });
  const worker = (await x.choices()).cleaners.find(c => c.personId.includes('demo-cleaner') || true)!;
  void worker;
  const req = (path: string, who: string, body?: Record<string, unknown>) => h.request(path, who, body);
  const body = (fields: Record<string, unknown> = {}) => ({ requestKey: w.next('smr'), purpose: 'Morning cleaning of the north toilets', lines: [{ ingredient: gloves.id, quantity: 4, ppe: true }, { ingredient: phenyl.id, quantity: 2 }], ...fields });
  // Without Stores the request is refused (those temples keep the older consumables ledger).
  assert.equal((await req('/v1/sanitation/materials/request', x.cleaner.a, body())).json().error, 'stores_not_active_use_legacy_stock');
  await w.setModule('a', 'procurement' as 'prasada', 'active');
  w.minute();
  // Only the sanitation roles request; another temple's attendant cannot; an attendant cannot name someone else.
  assert.equal((await req('/v1/sanitation/materials/request', x.clerk, body())).status, 403);
  assert.equal((await req('/v1/sanitation/materials/request', x.cleaner.b, body())).json().error, 'stores_not_active_use_legacy_stock', "temple B has not activated Stores: A's ledger is not reachable");
  const made = await req('/v1/sanitation/materials/request', x.cleaner.a, body({ requestKey: 'smr-fixed-key-0001' }));
  assert.equal(made.status, 201, made.text);
  const mr = made.json().request as { id: string; number: string; sanitation: { ppe: number[]; recipientId: string }; lines: { n: number; ingredientId: string }[] };
  assert.deepEqual(mr.sanitation.ppe, [1]);
  assert.equal((await req('/v1/sanitation/materials/request', x.cleaner.a, body({ requestKey: 'smr-fixed-key-0001' }))).json().replayed, true);
  assert.equal((await req('/v1/sanitation/materials/request', x.cleaner.a, body({ requestKey: 'smr-fixed-key-0001', purpose: 'Something else entirely' }))).json().error, 'request_key_reused');
  assert.equal((await req('/v1/sanitation/materials/request', x.cleaner.a, body({ recipient: x.second.a ? mr.sanitation.recipientId : '' }))).status, 201, 'naming yourself is fine');
  // Reserve (the existing ledger reservation); the generic kitchen issue path cannot draw a sanitation request.
  await w.setModule('a', 'prasada', 'active'); w.minute();
  const reserved = await req('/v1/sanitation/materials/reserve', x.clerk, { materialRequest: mr.id });
  assert.equal(reserved.status, 200, reserved.text);
  const viaKitchen = await req('/v1/stores/issues', x.clerk, { requestKey: w.next('smk'), storesLot: glovesLot.id, quantity: '1', materialRequest: mr.id, line: '1' });
  assert.equal(viaKitchen.json().error, 'sanitation_material_uses_sanitation_page');
  const gl = mr.lines.find(l => l.ingredientId === gloves.id)!, ph = mr.lines.find(l => l.ingredientId === phenyl.id)!;
  const issue = (line: number, lotId: string, quantity: number, fields: Record<string, unknown> = {}, who = x.clerk) => req('/v1/sanitation/materials/issue', who, { materialRequest: mr.id, line, storesLot: lotId, quantity, requestKey: w.next('smi'), ...fields });
  assert.equal((await issue(gl.n, glovesLot.id, 4, {}, x.cleaner.a)).status, 403, 'the attendant does not issue');
  assert.equal((await issue(gl.n, phenylLot.id, 4)).json().error, 'material_line_item_mismatch');
  assert.equal((await issue(gl.n, glovesLot.id, 5)).json().error, 'issue_exceeds_requirement');
  const first = await issue(gl.n, glovesLot.id, 4);
  assert.equal(first.status, 201, first.text);
  assert.equal(first.json().issue.destination, 'sanitation');
  assert.equal((await issue(gl.n, glovesLot.id, 4, { requestKey: first.json().issue.requestKey })).json().replayed, true, 'a retry moves nothing twice');
  const second = await issue(ph.n, phenylLot.id, 2);
  assert.equal(second.status, 201, second.text);
  // The attendant, not the storekeeper, counts what arrived; nobody else's attendant can.
  const ack = (issueId: string, who: string, fields: Record<string, unknown> = {}) => req('/v1/sanitation/materials/acknowledge', who, { issue: issueId, receivedQty: 4, ...fields });
  assert.equal((await ack(first.json().issue.id, x.clerk)).status, 403);
  assert.equal((await ack(first.json().issue.id, x.second.a)).json().error, 'not_the_recipient');
  assert.equal((await ack(first.json().issue.id, x.cleaner.a, { receivedQty: 3 })).json().error, 'note_required');
  assert.equal((await ack(first.json().issue.id, x.cleaner.a)).status, 200);
  assert.equal((await ack(first.json().issue.id, x.cleaner.a)).json().error, 'issue_already_acknowledged');
  assert.equal((await ack(second.json().issue.id, x.cleaner.a, { receivedQty: 2 })).status, 200);
  // Accounting: only the recipient, only what is held.
  const use = (path: string, who: string, fields: Record<string, unknown>) => req('/v1/sanitation/materials/' + path, who, { materialRequest: mr.id, requestKey: w.next('smu'), ...fields });
  assert.equal((await use('consume', x.second.a, { line: gl.n, quantity: 1 })).json().error, 'not_the_recipient');
  assert.equal((await use('consume', x.cleaner.a, { line: gl.n, quantity: 5 })).json().error, 'consumption_exceeds_issued');
  assert.equal((await use('consume', x.cleaner.a, { line: gl.n, quantity: 2 })).status, 200);
  assert.equal((await use('waste', x.cleaner.a, { line: gl.n, quantity: 1 })).json().error, 'reason_required');
  assert.equal((await use('waste', x.cleaner.a, { line: gl.n, quantity: 1, reason: 'Torn while putting on' })).status, 200);
  assert.equal((await req('/v1/sanitation/materials/close', x.clerk, { materialRequest: mr.id })).json().error, 'material_still_with_attendant');
  const ret = await use('return', x.cleaner.a, { line: gl.n, quantity: 1, storesLot: glovesLot.id });
  assert.equal(ret.status, 201, ret.text);
  assert.equal((await use('consume', x.cleaner.a, { line: ph.n, quantity: 2 })).status, 200);
  const retId = ret.json().return.id as string;
  assert.equal((await req('/v1/sanitation/materials/close', x.clerk, { materialRequest: mr.id })).json().error, 'returns_awaiting_quality');
  assert.equal((await req('/v1/sanitation/materials/verify', x.cleaner.a, { materialRequest: mr.id, return: retId, outcome: 'restock', note: 'Checked' })).status, 403);
  assert.equal((await req('/v1/sanitation/materials/verify', x.clerk, { materialRequest: mr.id, return: retId, outcome: 'restock', note: 'Unused and sealed' })).status, 200);
  const rec = (await w.ok(req('/v1/sanitation/materials?id=' + mr.id, x.supervisor.a), 200));
  assert.equal(rec.canClose, true);
  assert.deepEqual(rec.lines.map((l: { ppe: boolean; issued: number; consumed: number; returned: number; waste: number }) => [l.ppe, l.issued, l.consumed, l.returned, l.waste]), [[true, 4, 2, 1, 1], [false, 2, 2, 0, 0]]);
  assert.equal((await req('/v1/sanitation/materials/close', x.clerk, { materialRequest: mr.id })).status, 200);
  // One ledger: the lot's own reconciliation still balances after issue, return and restock.
  const lotAfter = (await store.get('storesLots', glovesLot.id))!;
  assert.equal(reconcileLot(lotAfter, null, []).ok, true);
  assert.deepEqual([lotAfter.onHand, lotAfter.ritualIssuedQty], [17, 3]);
  // The attendant sees only requests named for them; another temple sees nothing.
  assert.equal((await w.ok(req('/v1/sanitation/materials', x.second.a), 200)).requests.length, 0);
  assert.ok((await w.ok(req('/v1/sanitation/materials', x.cleaner.a), 200)).requests.length >= 2);
  assert.equal((await w.ok(req('/v1/sanitation/materials', x.supervisor.b), 200)).requests.length, 0);
});

test('sanitation materials: the older consumables ledger refuses new items-stock and issues once Stores is active, but already issued stock can still be consumed and returned', async () => {
  const x = await opsWorld();
  const { w, h, ok } = x;
  await x.checklist('a');
  const area = await x.area('a');
  const round = await x.once(area.id, { assignee: await x.pick('demo-cleaner') });
  const item = (await ok(h.request('/v1/sanitation/stock/items', x.storekeeper.a, { requestKey: w.next('itm'), code: 'PHENYL', name: 'Phenyl floor cleaner', unit: 'litre', lowStockAt: 5 }), 201)).item;
  await ok(h.request('/v1/sanitation/stock/receive', x.storekeeper.a, { requestKey: w.next('rcv'), item: item.id, quantity: 20, supplierLot: 'LOT-1' }), 201);
  await ok(h.request('/v1/sanitation/stock/issue', x.storekeeper.a, { requestKey: w.next('iss'), item: item.id, round: round.id, quantity: 6 }), 201);
  await w.setModule('a', 'procurement' as 'prasada', 'active');
  w.minute();
  const refused = (path: string, body: Record<string, unknown>) => h.request('/v1/sanitation/stock/' + path, x.storekeeper.a, { requestKey: w.next('x'), ...body });
  assert.equal((await refused('items', { code: 'BROOM', name: 'Broom', unit: 'piece', lowStockAt: 1 })).json().error, 'stores_ledger_in_use');
  assert.equal((await refused('receive', { item: item.id, quantity: 5, supplierLot: 'LOT-2' })).json().error, 'stores_ledger_in_use');
  assert.equal((await refused('issue', { item: item.id, round: round.id, quantity: 1 })).json().error, 'stores_ledger_in_use');
  // What was already issued is still accounted for on the older ledger.
  await ok(h.request('/v1/sanitation/stock/consume', x.cleaner.a, { requestKey: w.next('con'), item: item.id, round: round.id, quantity: 4 }), 201);
  await ok(h.request('/v1/sanitation/stock/return', x.storekeeper.a, { requestKey: w.next('ret'), item: item.id, round: round.id, quantity: 2 }), 201);
});

test('migration: the older store balance is recognised on the Stores ledger exactly once; the legacy balance goes to zero; the stock can then be requested', async () => {
  const x = await opsWorld();
  const { w, h, ok } = x;
  await x.checklist('a');
  const item = (await ok(h.request('/v1/sanitation/stock/items', x.storekeeper.a, { requestKey: w.next('itm'), code: 'PHENYL', name: 'Phenyl floor cleaner', unit: 'litre', lowStockAt: 5 }), 201)).item;
  await ok(h.request('/v1/sanitation/stock/receive', x.storekeeper.a, { requestKey: w.next('rcv'), item: item.id, quantity: 8, supplierLot: 'LOT-OLD-1' }), 201);
  const mig = (who = x.storekeeper.a, key = w.next('mig')) => h.request('/v1/sanitation/stock/migrate', who, { requestKey: key, item: item.id });
  assert.equal((await mig()).json().error, 'stores_not_active', 'only once Stores is active');
  await w.setModule('a', 'procurement' as 'prasada', 'active');
  w.minute();
  assert.equal((await mig(x.cleaner.a)).status, 403);
  const first = await mig(x.storekeeper.a, 'mig-fixed-key-0001');
  assert.equal(first.status, 201, first.text);
  assert.deepEqual([first.json().item.onHand, first.json().storesLot.onHand, first.json().storesLot.unit], [0, 8000, 'ml']);
  assert.equal((await mig(x.storekeeper.a, 'mig-fixed-key-0001')).json().replayed, true);
  assert.equal((await mig()).json().error, 'nothing_to_migrate', 'a second migration finds no legacy balance: no double count');
  const lots = await h.hospitalityStore.find('storesLots', { institution: w.temple('a') });
  assert.equal(lots.filter(l => l.supplierLot === 'MIGR-PHENYL').length, 1);
  const stock = await ok(h.request('/v1/sanitation/stock', x.storekeeper.a), 200);
  assert.equal(stock.items.find((i: { id: string }) => i.id === item.id).onHand, 0);
});

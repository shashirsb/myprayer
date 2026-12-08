// Module 12 follow-up: cleaning consumables (SN-15): receipt, issue to a round, consumption, return and adjustment, low stock, lineage; retries and
// concurrent issues never duplicate or overdraw stock.
import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileItem } from '../src/sanitation-stock.ts';
import { opsWorld } from './sanitation-ops-world.ts';

test('consumables: receive, issue to a round, consume, return, adjust; counters reconcile and low stock is reported and notified', async () => {
  const x = await opsWorld();
  const { w, h, ok } = x;
  await x.checklist('a');
  const a1 = await x.area('a');
  const r1 = await x.once(a1.id, { assignee: await x.pick('demo-cleaner') });
  const item = (await ok(h.request('/v1/sanitation/stock/items', x.storekeeper.a, { requestKey: w.next('itm'), code: 'PHENYL', name: 'Phenyl floor cleaner', unit: 'litre', lowStockAt: 5 }), 201)).item;
  assert.equal(item.onHand, 0);
  assert.equal((await h.request('/v1/sanitation/stock/items', x.storekeeper.a, { requestKey: w.next('itm'), code: 'PHENYL', name: 'Again', unit: 'litre', lowStockAt: 5 })).json().error, 'item_code_taken');
  assert.equal((await h.request('/v1/sanitation/stock/items', x.cleaner.a, { requestKey: w.next('itm'), code: 'BROOM', name: 'Broom', unit: 'piece', lowStockAt: 2 })).status, 403, 'a cleaner cannot create items');
  // Receipt: needs a supplier lot; a retry replays; the same key with another quantity is refused.
  const rk = 'rcv-fixed-key-0001';
  assert.equal((await h.request('/v1/sanitation/stock/receive', x.storekeeper.a, { requestKey: rk, item: item.id, quantity: 20 })).json().error, 'supplier_lot_required');
  const got = await ok(h.request('/v1/sanitation/stock/receive', x.storekeeper.a, { requestKey: rk, item: item.id, quantity: 20, supplierLot: 'LOT-2027-001' }), 201);
  assert.deepEqual([got.item.onHand, got.move.type, got.move.number.endsWith('/STK/000001')], [20, 'receipt', true]);
  const replay = await ok(h.request('/v1/sanitation/stock/receive', x.storekeeper.a, { requestKey: rk, item: item.id, quantity: 20, supplierLot: 'LOT-2027-001' }), 200);
  assert.deepEqual([replay.replayed, replay.item.onHand], [true, 20]);
  assert.equal((await h.request('/v1/sanitation/stock/receive', x.storekeeper.a, { requestKey: rk, item: item.id, quantity: 25, supplierLot: 'LOT-2027-001' })).json().error, 'request_key_reused');
  // Issue to a round: more than on hand is refused; the issue lowers stock; a finished round takes no issue.
  assert.equal((await h.request('/v1/sanitation/stock/issue', x.storekeeper.a, { requestKey: w.next('iss'), item: item.id, round: r1.id, quantity: 21 })).json().error, 'insufficient_stock');
  assert.equal((await h.request('/v1/sanitation/stock/issue', x.cleaner.a, { requestKey: w.next('iss'), item: item.id, round: r1.id, quantity: 2 })).status, 403, 'a cleaner cannot issue stock to themselves');
  const issued = await ok(h.request('/v1/sanitation/stock/issue', x.storekeeper.a, { requestKey: w.next('iss'), item: item.id, round: r1.id, quantity: 12 }), 201);
  assert.equal(issued.item.onHand, 8);
  // Consumption belongs to the round's cleaner and cannot exceed what is outstanding.
  assert.equal((await h.request('/v1/sanitation/stock/consume', x.storekeeper.a, { requestKey: w.next('con'), item: item.id, round: r1.id, quantity: 1 })).status, 403);
  assert.equal((await h.request('/v1/sanitation/stock/consume', x.second.a, { requestKey: w.next('con'), item: item.id, round: r1.id, quantity: 1 })).json().error, 'not_round_assignee');
  assert.equal((await h.request('/v1/sanitation/stock/consume', x.cleaner.a, { requestKey: w.next('con'), item: item.id, round: r1.id, quantity: 13 })).json().error, 'exceeds_issued_to_round');
  const used = await ok(h.request('/v1/sanitation/stock/consume', x.cleaner.a, { requestKey: w.next('con'), item: item.id, round: r1.id, quantity: 9 }), 201);
  assert.deepEqual([used.item.onHand, used.item.consumedQty], [8, 9]);
  // Return of unused stock: at most what is outstanding (3); the cleaner cannot accept returns.
  assert.equal((await h.request('/v1/sanitation/stock/return', x.storekeeper.a, { requestKey: w.next('ret'), item: item.id, round: r1.id, quantity: 4 })).json().error, 'exceeds_issued_to_round');
  assert.equal((await h.request('/v1/sanitation/stock/return', x.cleaner.a, { requestKey: w.next('ret'), item: item.id, round: r1.id, quantity: 1 })).status, 403);
  const back = await ok(h.request('/v1/sanitation/stock/return', x.storekeeper.a, { requestKey: w.next('ret'), item: item.id, round: r1.id, quantity: 3 }), 201);
  assert.equal(back.item.onHand, 11);
  // Adjustment: reason required and bounded; cannot take stock below zero.
  assert.equal((await h.request('/v1/sanitation/stock/adjust', x.storekeeper.a, { requestKey: w.next('adj'), item: item.id, delta: -2 })).json().error, 'reason_required');
  assert.equal((await h.request('/v1/sanitation/stock/adjust', x.storekeeper.a, { requestKey: w.next('adj'), item: item.id, delta: -101, reason: 'Count correction (synthetic)' })).json().error, 'invalid_adjustment');
  const adj = await ok(h.request('/v1/sanitation/stock/adjust', x.storekeeper.a, { requestKey: w.next('adj'), item: item.id, delta: -7, reason: 'Spillage found at count (synthetic)' }), 201);
  assert.deepEqual([adj.item.onHand, adj.item.low], [4, true]);
  // Low-stock report and notification to the storekeepers (once per crossing).
  const overview = await ok(h.request('/v1/sanitation/stock', x.storekeeper.a), 200);
  assert.deepEqual(overview.low.map((l: { code: string; onHand: number }) => [l.code, l.onHand]), [['PHENYL', 4]]);
  const inbox = await ok(h.request('/v1/sanitation/notifications', x.storekeeper.a), 200);
  assert.equal(inbox.notifications.filter((n: { kind: string }) => n.kind === 'low_stock').length, 1);
  // Lineage: the item's moves, per-round outstanding and the reconciliation; the round shows what it was issued.
  const detail = await ok(h.request('/v1/sanitation/stock/item?id=' + item.id, x.storekeeper.a), 200);
  assert.deepEqual(detail.moves.map((m: { type: string; quantity: number }) => m.type + ':' + m.quantity), ['receipt:20', 'issue:12', 'consume:9', 'return:3', 'adjust:-7']);
  assert.deepEqual([detail.reconcile.ok, detail.reconcile.outstanding, detail.lineage[0].outstanding], [true, 0, 0]);
  const rs = await ok(h.request('/v1/sanitation/stock/round?id=' + r1.id, x.cleaner.a), 200);
  assert.deepEqual(rs.outstanding.map((o: { issued: number; consumed: number; returned: number }) => [o.issued, o.consumed, o.returned]), [[12, 9, 3]]);
  assert.equal((await h.request('/v1/sanitation/stock/round?id=' + r1.id, x.second.a)).status, 403, 'another cleaner cannot see this round\'s consumables');
  assert.ok(detail.events.some((e: { action: string }) => e.action === 'sanitation.stock.issue'));
  // Pure reconciliation catches a counter that no longer matches its moves.
  assert.equal(reconcileItem({ ...detail.item, onHand: 99 }, detail.moves).ok, false);
  // Isolation: temple B's storekeeper cannot see or move A's items; B's list is empty.
  assert.equal((await ok(h.request('/v1/sanitation/stock', x.storekeeper.b), 200)).items.length, 0);
  assert.equal((await h.request('/v1/sanitation/stock/receive', x.storekeeper.b, { requestKey: w.next('rcv'), item: item.id, quantity: 1, supplierLot: 'LOT-X' })).status, 403);
  assert.equal((await h.request('/v1/sanitation/stock/item?id=' + item.id, x.storekeeper.b)).status, 403);
});

test('consumables: concurrent issues serialize (never negative), retries of one request count once, and the return window closes', async () => {
  const x = await opsWorld();
  const { w, h, ok } = x;
  await x.checklist('a');
  const a1 = await x.area('a');
  const r1 = await x.once(a1.id, { assignee: await x.pick('demo-cleaner') });
  const item = (await ok(h.request('/v1/sanitation/stock/items', x.storekeeper.a, { requestKey: w.next('itm'), code: 'BAGS', name: 'Waste bags', unit: 'packet', lowStockAt: 1 }), 201)).item;
  await ok(h.request('/v1/sanitation/stock/receive', x.storekeeper.a, { requestKey: w.next('rcv'), item: item.id, quantity: 12, supplierLot: 'LOT-BAGS-1' }), 201);
  // Eight concurrent issues of 3 against 12 on hand: exactly four succeed, four are refused, and the balance is exactly zero.
  const results = await Promise.all(Array.from({ length: 8 }, () => h.request('/v1/sanitation/stock/issue', x.storekeeper.a, { requestKey: w.next('iss'), item: item.id, round: r1.id, quantity: 3 })));
  const codes = results.map(r => r.status === 201 ? 'ok' : r.json().error).sort();
  assert.deepEqual(codes, ['insufficient_stock', 'insufficient_stock', 'insufficient_stock', 'insufficient_stock', 'ok', 'ok', 'ok', 'ok']);
  let detail = await ok(h.request('/v1/sanitation/stock/item?id=' + item.id, x.storekeeper.a), 200);
  assert.deepEqual([detail.item.onHand, detail.reconcile.ok, detail.reconcile.issued], [0, true, 12]);
  // One request key sent six times at once is one move.
  await ok(h.request('/v1/sanitation/stock/receive', x.storekeeper.a, { requestKey: w.next('rcv'), item: item.id, quantity: 6, supplierLot: 'LOT-BAGS-2' }), 201);
  const same = { requestKey: 'iss-same-key-0001', item: item.id, round: r1.id, quantity: 2 };
  const dup = await Promise.all(Array.from({ length: 6 }, () => h.request('/v1/sanitation/stock/issue', x.storekeeper.a, same)));
  assert.ok(dup.every(r => r.status === 200 || r.status === 201), dup.map(r => r.text).join(' '));
  detail = await ok(h.request('/v1/sanitation/stock/item?id=' + item.id, x.storekeeper.a), 200);
  assert.deepEqual([detail.item.onHand, detail.moves.filter((m: { quantity: number; type: string }) => m.type === 'issue' && m.quantity === 2).length, detail.reconcile.ok], [4, 1, true]);
  // Concurrent consumption cannot take more than was issued: 14 outstanding, ten parallel uses of 2 -> seven succeed.
  const uses = await Promise.all(Array.from({ length: 10 }, () => h.request('/v1/sanitation/stock/consume', x.cleaner.a, { requestKey: w.next('con'), item: item.id, round: r1.id, quantity: 2 })));
  assert.equal(uses.filter(r => r.status === 201).length, 7);
  assert.ok(uses.filter(r => r.status !== 201).every(r => r.json().error === 'exceeds_issued_to_round'));
  detail = await ok(h.request('/v1/sanitation/stock/item?id=' + item.id, x.storekeeper.a), 200);
  assert.deepEqual([detail.item.onHand, detail.reconcile.outstanding, detail.reconcile.ok], [4, 0, true]);
  // Concurrent stock out and in never leave a negative balance or a mismatch.
  const mixed = await Promise.all([...Array.from({ length: 5 }, () => h.request('/v1/sanitation/stock/adjust', x.storekeeper.a, { requestKey: w.next('adj'), item: item.id, delta: -2, reason: 'Count correction (synthetic)' })),
    ...Array.from({ length: 5 }, () => h.request('/v1/sanitation/stock/receive', x.storekeeper.a, { requestKey: w.next('rcv'), item: item.id, quantity: 1, supplierLot: 'LOT-BAGS-3' }))]);
  assert.ok(mixed.every(r => r.status === 201 || r.json().error === 'insufficient_stock'));
  detail = await ok(h.request('/v1/sanitation/stock/item?id=' + item.id, x.storekeeper.a), 200);
  assert.ok(detail.item.onHand >= 0 && detail.reconcile.ok, JSON.stringify(detail.reconcile));
  // Return window: unused stock issued to a new round cannot come back after SN-15's window.
  const a2 = await x.area('a');
  const r2 = await x.once(a2.id, { assignee: await x.pick('demo-cleaner'), times: '11:00' });
  await ok(h.request('/v1/sanitation/stock/receive', x.storekeeper.a, { requestKey: w.next('rcv'), item: item.id, quantity: 10, supplierLot: 'LOT-BAGS-4' }), 201);
  await ok(h.request('/v1/sanitation/stock/issue', x.storekeeper.a, { requestKey: w.next('iss'), item: item.id, round: r2.id, quantity: 2 }), 201);
  x.minutes(60 * 24 * 4 + 5);
  h.resetSessions();
  const keeper = await h.signIn('demo-asset-custodian', 'asset-custodian@temple-a');
  const late = await h.request('/v1/sanitation/stock/return', keeper, { requestKey: w.next('ret'), item: item.id, round: r2.id, quantity: 2 });
  assert.equal(late.json().error, 'return_window_closed');
});

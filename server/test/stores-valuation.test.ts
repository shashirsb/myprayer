import assert from 'node:assert/strict';
import test from 'node:test';
import { valuate } from '../src/stores-valuation.ts';
import type { StoresReportData } from '../src/stores-reports.ts';

const lot = (id: string, receipts: { requestId: string; quantity: number; at: string }[], issues: { quantity: number; at: string }[] = []) =>
  ({ id, ingredientId: 'rice', ingredientName: 'Rice', unit: 'g', receipts: receipts.map(r => ({ receiptId: r.requestId, number: 'x', supplierRef: 's', requestNumber: 'r', ...r })), issues: issues.map(i => ({ issueId: 'i', number: 'n', ...i })) });
const data = (over: Partial<Record<keyof StoresReportData, unknown>>): StoresReportData => ({ requests: [], lots: [], movements: [], disposals: [], openings: [], ...over }) as unknown as StoresReportData;
const req = (id: string, rateMinor?: number) => ({ id, order: rateMinor === undefined ? undefined : { id: 'o', number: 'PO', line: 1, rateMinor } });

test('weighted average: two purchases at different prices, an issue and a write-off come out at the average, in whole paise', () => {
  // 100 kg at 40.00 per kg (4 paise per g) and 50 kg at 46.00 per kg: 150 kg, value 6,300.00, average 42.00 per kg
  const d = data({ requests: [req('r1', 4), req('r2', 4.6 as number)], lots: [] });
  d.requests = [req('r1', 4000), req('r2', 4600)] as never; // paise per kg, to keep the arithmetic exact
  d.lots = [lot('l1', [{ requestId: 'r1', quantity: 100, at: '2026-12-01T00:00:00Z' }], [{ quantity: 30, at: '2026-12-03T00:00:00Z' }]), lot('l2', [{ requestId: 'r2', quantity: 50, at: '2026-12-02T00:00:00Z' }])] as never;
  let v = valuate(d); let r = v.rows[0];
  assert.equal(r.knownQty, 120); assert.equal(r.unknownQty, 0);
  // before the issue: (100*4000 + 50*4600) = 630000 paise, average 4200; the issue of 30 takes out 30*4200 = 126000, leaving 504000 for 120 units
  assert.equal(r.valueMinor, 504000); assert.equal(r.avgCostMinor, 4200); assert.equal(r.incomplete, false);
  d.disposals = [{ storesLotId: 'l2', quantity: 10, status: 'approved', proposedAt: '2026-12-04T00:00:00Z', decision: { at: '2026-12-04T01:00:00Z' } }] as never;
  v = valuate(d); r = v.rows[0];
  assert.equal(r.valueMinor, 504000 - 42000); assert.equal(r.writtenOffMinor, 42000); assert.equal(v.totalValueMinor, r.valueMinor);
});

test('unknown cost is never zero: a delivery with no priced order and an uncosted opening balance make the valuation incomplete', () => {
  const d = data({ requests: [req('r1', 100), req('r2')] });
  d.lots = [lot('l1', [{ requestId: 'r1', quantity: 10, at: '2026-12-01T00:00:00Z' }]), lot('l2', [{ requestId: 'r2', quantity: 5, at: '2026-12-02T00:00:00Z' }])] as never;
  d.openings = [{ ingredientId: 'rice', ingredientName: 'Rice', unit: 'g', recognisedQty: 7 }] as never;
  const v = valuate(d), r = v.rows[0];
  assert.equal(r.knownQty, 10); assert.equal(r.unknownQty, 12); assert.equal(r.onHand, 22); assert.equal(r.valueMinor, 1000); assert.equal(v.incomplete, true); assert.deepEqual(v.unknownItems, ['Rice']);
  d.openings = [{ ingredientId: 'rice', ingredientName: 'Rice', unit: 'g', recognisedQty: 7, unitCostMinor: 100 }] as never;
  const w = valuate(d).rows[0]; assert.equal(w.knownQty, 17); assert.equal(w.valueMinor, 1700); assert.equal(w.unknownQty, 5);
});

test('an approved count shortage takes value out at the average and a count excess comes in at the average', () => {
  const d = data({ requests: [req('r1', 200)] });
  d.lots = [lot('l1', [{ requestId: 'r1', quantity: 10, at: '2026-12-01T00:00:00Z' }])] as never;
  d.movements = [{ type: 'count', status: 'approved', storesLotId: 'l1', deltaQty: -2, at: '2026-12-02T00:00:00Z', decision: { at: '2026-12-02T01:00:00Z' } }] as never;
  assert.equal(valuate(d).rows[0].valueMinor, 1600);
  d.movements = [{ type: 'count', status: 'approved', storesLotId: 'l1', deltaQty: 3, at: '2026-12-02T00:00:00Z', decision: { at: '2026-12-02T01:00:00Z' } }] as never;
  assert.equal(valuate(d).rows[0].valueMinor, 2600);
});

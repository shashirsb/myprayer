// A later adjustment never rewrites an earlier period: money that came back is counted on the day it took effect (Red Team Phase 4).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFundReport } from '../src/fund-reports.ts';
import type { FundReportData } from '../src/fund-reports.ts';
import type { DonationReceipt } from '../src/funds-store.ts';

const receipt = (over: Partial<DonationReceipt>) => ({ id: 'r1', number: 'TR-X-000001/DON-2026/000001', businessDay: '2026-12-01', status: 'issued', amountMinor: 777700, mode: 'bank_transfer', counter: 'c1', fund: { id: 'general', name: 'General fund' }, returnedMinor: 777700, issuedAt: '2026-12-01T05:00:00Z', ...over }) as unknown as DonationReceipt;
const data = (from: string, to: string, donations: DonationReceipt[], r: DonationReceipt): FundReportData => ({ temple: { name: 'T', registryCode: 'TR-X' }, from, to, generatedAt: '', today: to, donations, adj: [{ d: r, amountMinor: 777700, effectiveOn: '2026-12-02' }].filter(a => a.effectiveOn >= from && a.effectiveOn <= to),
  openings: [], boxes: [], remittances: [], valuables: [], alerts: [], names: x => x, counters: x => x });

test('collected on day D, returned on D+1: each period shows its own part and the two periods add to a net of zero', () => {
  const r = receipt({});
  const day1 = buildFundReport('funds', data('2026-12-01', '2026-12-01', [r], r)), day2 = buildFundReport('funds', data('2026-12-02', '2026-12-02', [], r)), both = buildFundReport('funds', data('2026-12-01', '2026-12-02', [r], r));
  assert.deepEqual(day1.total, ['Total', '1', '₹7,777.00', '₹0.00', '₹7,777.00']);
  assert.deepEqual(day2.total, ['Total', '0', '₹0.00', '₹7,777.00', '₹-7,777.00']);
  assert.deepEqual(both.total, ['Total', '1', '₹7,777.00', '₹7,777.00', '₹0.00']);
  const rec = buildFundReport('reconciliation', data('2026-12-02', '2026-12-02', [], r));
  assert.deepEqual(rec.total, ['Total', '0', '₹0.00', '₹0.00', '₹0.00', '₹7,777.00', '₹-7,777.00']);
  const list = buildFundReport('receipts', data('2026-12-02', '2026-12-02', [], r));
  assert.match(list.rows[0].join(' '), /Earlier receipt: Payment reversed/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { eticketOpsPage, type OpsData } from '../src/eticket-ops-page.ts';

const row = (mode: string, counter: string, amountMinor: number, refundMinor = 0, quantity = 1) => ({ mode, counter, amountMinor, refundMinor, netMinor: amountMinor - refundMinor, quantity, status: 'paid' }) as any;
const data = (over: Partial<OpsData> = {}): OpsData => ({ temple: 'Test Temple', from: '2026-12-01', to: '2026-12-07', util: [], scans: [], exceptions: [], reprints: [], rows: [], ...over });

test('both reconciliation splits add up to the register total, refunds included', () => {
  const rows = [row('cash', 'Counter 1', 10000, 0, 2), row('upi', 'Counter 1', 5000), row('cash', 'Counter 2', 2500, 2500), row('card', '', 7000)];
  const { body } = eticketOpsPage(data({ rows }));
  assert.match(body, /data-ops-reconcile="4:22000"/);
  const totals = [...body.matchAll(/<tr class="report-total"><th scope="row">Total<\/th>((?:<td class="num">[^<]*<\/td>){5})/g)].map(m => [...m[1].matchAll(/<td class="num">([^<]*)<\/td>/g)].map(x => x[1]));
  assert.equal(totals.length, 2);
  for (const t of totals) assert.deepEqual(t, ['4', '5', '₹245', '₹25', '₹220']);
  assert.match(body, /Online or assisted/);
});

test('footfall splits admitted, refused, offline and the reasons by day', () => {
  const scans = [
    { day: '2026-12-02', at: '', gate: 'gate-1', mode: 'online', outcome: 'admitted' }, { day: '2026-12-02', at: '', gate: 'gate-2', mode: 'offline', outcome: 'admitted' },
    { day: '2026-12-02', at: '', gate: 'gate-1', mode: 'online', outcome: 'refused', reason: 'already_admitted' }, { day: '2026-12-03', at: '', gate: 'gate-1', mode: 'online', outcome: 'refused', reason: 'superseded' }];
  const { body } = eticketOpsPage(data({ scans }));
  assert.match(body, /data-ops-total="admitted:2"/);
  assert.match(body, /2 let in, 2 refused/);
  assert.match(body, /Already used 1/); assert.match(body, /Replaced by a reprint 1/);
  assert.match(body, /gate-1: 1, gate-2: 1/);
});

test('empty periods say so and never print a blank table', () => {
  const { body } = eticketOpsPage(data());
  for (const id of ['footfall', 'places', 'methods', 'counters', 'exceptions', 'reprints']) assert.match(body, new RegExp(`data-ops-empty="${id}"`));
  assert.doesNotMatch(body, /<table/);
});

test('slots show no-limit days without a percentage and escape names', () => {
  const util = [{ date: '2026-12-02', offering: '<b>Seva</b>', kind: 'seva', capacity: 1_000_000_000_0, booked: 3, held: 1, status: 'open' }, { date: '2026-12-03', offering: 'Darshan', kind: 'darshan', capacity: 20, booked: 15, held: 5, status: 'open' }];
  const { body } = eticketOpsPage(data({ util }));
  assert.doesNotMatch(body, /<b>Seva/); assert.match(body, /&lt;b&gt;Seva/);
  assert.match(body, />100%</);
});

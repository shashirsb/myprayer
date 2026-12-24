// Red Team Phase 4: public receipt verification (reference only, no donor or amount, rate limited) and receipt-number anomaly alerts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeFundAlerts } from '../src/fund-alerts.ts';
import { fundWorld } from './fund-world.ts';

test('a receipt can be verified by its private reference; the page shows no donor, amount or payment detail; guessing and flooding fail', async () => {
  const w = await fundWorld({ activate: ['a', 'b'] });
  const { h } = w;
  const r = (await w.donate('a', { amount: '1234', donor: { name: 'Lakshmi Devi Rao', phone: '9876501234' } })).json().receipt;
  const stored = [...h.fundStore.data.donations.values()].find(x => x.number === r.number)!;
  assert.match(stored.verifyRef!, /^[A-Za-z0-9_-]{24}$/);
  const page = await h.request('/verify/receipt/' + stored.verifyRef);
  assert.equal(page.status, 200, page.text);
  assert.match(page.text, /data-receipt-verified="valid"/);
  assert.ok(page.text.includes(stored.number));
  for (const secret of ['Lakshmi', 'Devi', 'Rao', '9876501234', '1234', '1,234', 'cashier', stored.cashier]) assert.ok(!page.text.includes(secret), 'page must not show ' + secret);
  const json = (await h.request('/v1/public/receipts/verify?ref=' + stored.verifyRef)).json();
  assert.deepEqual(Object.keys(json).sort(), ['district', 'issuedOn', 'number', 'replaces', 'status', 'synthetic', 'temple', 'valid']);
  // The receipt number or the internal id is not a reference.
  assert.equal((await h.request('/verify/receipt/' + encodeURIComponent(stored.number))).status, 404);
  assert.equal((await h.request('/verify/receipt/' + stored.id)).status, 404);
  assert.equal((await h.request('/verify/receipt/' + 'A'.repeat(24))).status, 404);
  // Every receipt has its own reference; the receipts of another temple verify as their own.
  const other = (await w.donate('b', {}, w.counter.b)).json().receipt;
  const otherRef = [...h.fundStore.data.donations.values()].find(x => x.number === other.number)!.verifyRef!;
  assert.notEqual(otherRef, stored.verifyRef);
  assert.match((await h.request('/verify/receipt/' + otherRef)).text, /Temple B|temple/i);
  // Flooding from one caller is stopped.
  let limited = 0;
  for (let i = 0; i < 30; i++) if ((await h.request('/verify/receipt/' + 'B'.repeat(24))).status === 429) limited++;
  assert.ok(limited >= 5, 'rate limit reached: ' + limited);
  // The checks are evidenced without the reference itself.
  const evidence = (await h.events()).filter(e => e.action === 'funds.receipt.verify');
  assert.ok(evidence.some(e => e.outcome === 'allowed') && evidence.some(e => e.outcome === 'denied'));
  assert.ok(!JSON.stringify(evidence).includes(stored.verifyRef!));
});

test('a missing receipt number or a number issued out of order raises an alert that names the series, not a person', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const { h } = w;
  await w.donate('a'); await w.donate('a'); await w.donate('a');
  const alerts = makeFundAlerts(h.fundStore, { activeActor: async () => { throw new Error('unused'); } } as never, { registry: h.registryStore as never });
  assert.deepEqual(await alerts.sweep(), { raised: 0, escalated: 0, resolved: 0 }, 'a clean series raises nothing');
  // Remove the middle receipt as a fault would (receipts are never deleted by the application).
  const middle = [...h.fundStore.data.donations.values()].find(x => x.seq === 2)!;
  h.fundStore.data.donations.delete(middle.id);
  const raised = await alerts.sweep();
  assert.equal(raised.raised, 1);
  const open = [...h.fundStore.data.alerts.values()].filter(a => a.open);
  assert.equal(open[0].source.kind, 'receipt_sequence_gap');
  assert.match(open[0].source.ref, /DON-\d{4} no\. 2/);
  assert.deepEqual(await alerts.sweep(), { raised: 0, escalated: 0, resolved: 0 }, 'the same gap is one alert');
});

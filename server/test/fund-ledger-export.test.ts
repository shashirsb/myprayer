// SH-02 (pre-GCP batch 2): the fund journal goes to the same local accounts sandbox as the other temple journals, in idempotent batches. Only
// finance staff of the temple export; a temporary failure retries under the same key and sends once; a content rejection is recorded as rejected,
// its key is not reused, and the entries go out once under a new key. Pilot codes only (FC-1 / FX-1 pending). Synthetic data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fundWorld } from './fund-world.ts';
import { upiPaid } from './upi-helper.ts';

test('fund ledger export: finance only, idempotent, failure retried, rejection not retried under its key, every entry sent once, temple scoped', async () => {
  const w = await fundWorld();
  const h = w.h;
  const exp = (key: string, who = w.accountant.a) => h.request('/v1/funds/ledger/export', who, { requestKey: key });
  const journal = (t = 'syn-temple-a') => [...h.fundStore.data.journal.values()].filter(e => e.institution === t);
  const sandbox = (h as unknown as { accountsSandbox: { received: Map<string, { batch: { journal?: string; institution: string; entries: { sourceKey: string }[] } }>; reject(n?: number): void; fail(n?: number): void } }).accountsSandbox;
  const fundBatches = () => [...sandbox.received.values()].filter(r => r.batch.journal === 'funds');
  assert.equal((await w.donate('a', { amount: '501' })).status, 201);
  assert.equal((await w.donate('a', { amount: '251', mode: 'upi', reference: await upiPaid(w.h, w.counter.a, '251') })).status, 201);
  assert.equal((await w.donate('b', { amount: '101' })).status, 201);
  // The counter worker and the gate role cannot export; nothing is sent.
  assert.equal((await exp('fle-key-000001', w.counter.a)).status, 403);
  assert.equal((await exp('fle-key-000001', w.gate)).status, 403);
  assert.equal((await exp('bad')).json().error, 'request_key_required');
  // Rejected on content: recorded, key not reused, entries unexported.
  sandbox.reject(1);
  const rejected = await exp('fle-key-000001');
  assert.deepEqual([rejected.status, rejected.json().export.status], [201, 'rejected']);
  assert.ok(journal().every(e => !e.exportId));
  assert.equal((await exp('fle-key-000001')).json().error, 'export_rejected_use_new_key');
  // Temporary failure, then the retry under the same key sends once.
  sandbox.fail(1);
  assert.equal((await exp('fle-key-000002')).json().export.status, 'failed');
  const sent = await exp('fle-key-000002');
  assert.deepEqual([sent.status, sent.json().export.status, sent.json().export.entryIds.length], [201, 'sent', journal().length]);
  assert.equal((await exp('fle-key-000002')).json().replayed, true);
  assert.equal((await exp('fle-key-000003')).json().error, 'nothing_to_export');
  assert.ok(journal().every(e => e.exportId === sent.json().export.id));
  assert.equal(fundBatches().length, 1);
  assert.deepEqual(fundBatches()[0].batch.entries.map(e => e.sourceKey).sort(), journal().map(e => e.sourceKey).sort());
  // Temple B's entries were not in temple A's batch; temple B exports its own.
  assert.ok(fundBatches().every(r => r.batch.institution === 'syn-temple-a'));
  assert.ok(journal('syn-temple-b').every(e => !e.exportId));
  assert.equal((await exp('fle-key-000004', w.accountant.b)).json().export.entryIds.length, journal('syn-temple-b').length);
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'funds.ledger.export' && e.outcome === 'denied' && e.reason === 'export_rejected'));
  assert.ok(events.some(e => e.action === 'funds.ledger.export' && e.outcome === 'allowed' && e.detail?.status === 'sent'));
});

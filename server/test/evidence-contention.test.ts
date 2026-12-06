// Contention policy for the evidence chain head (no database): bounded transactions in flight, FIFO hand-over, a paused
// transaction does not block the others, and retries back off within a time budget (docs/modules/lineage.md, "Burst writes").
import assert from 'node:assert/strict';
import test from 'node:test';
import { contention, retryContended, transactionGate } from '../src/evidence-mongo.ts';

const tick = (ms = 1) => new Promise(r => setTimeout(r, ms));

test('transaction gate: at most the configured number run at once, the rest start in arrival order', async () => {
  let running = 0, peak = 0;
  const order: number[] = [];
  await Promise.all(Array.from({ length: 40 }, (_, i) => transactionGate(async () => { running++; peak = Math.max(peak, running); order.push(i); await tick(2); running--; })));
  assert.equal(peak, contention.transactionsInFlight);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'FIFO');
});

test('transaction gate: a paused transaction does not stop the others (the race tests pause one while another commits)', async () => {
  let release!: () => void;
  const paused = transactionGate(() => new Promise<void>(r => { release = r; }));
  const others = await Promise.all(Array.from({ length: 10 }, (_, i) => transactionGate(async () => i)));
  assert.equal(others.length, 10);
  release(); await paused;
});

test('transaction gate: a failing transaction frees its place', async () => {
  await Promise.all(Array.from({ length: 12 }, () => transactionGate(async () => { throw new Error('x'); }).catch(() => undefined)));
  assert.equal(await Promise.race([transactionGate(async () => 'free'), tick(200).then(() => 'stuck')]), 'free');
});

test('retry: contended steps retry with backoff until they succeed; other errors are not retried; the budget ends retries', async () => {
  let calls = 0;
  assert.equal(await retryContended(async () => { if (++calls < 6) throw new Error('busy'); return 'ok'; }, e => (e as Error).message === 'busy'), 'ok');
  assert.equal(calls, 6);
  calls = 0;
  await assert.rejects(retryContended(async () => { calls++; throw new Error('other'); }, e => (e as Error).message === 'busy'), /other/);
  assert.equal(calls, 1, 'not retried');
  const saved = contention.budgetMs;
  contention.budgetMs = 60;
  try {
    const t0 = Date.now(); calls = 0;
    await assert.rejects(retryContended(async () => { calls++; throw new Error('busy'); }, e => (e as Error).message === 'busy'), /busy/);
    assert.ok(Date.now() - t0 >= 60 && Date.now() - t0 < 1000 && calls > 2, `stopped at the budget after ${calls} tries`);
  } finally { contention.budgetMs = saved; }
});

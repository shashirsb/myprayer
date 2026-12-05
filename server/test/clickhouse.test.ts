import assert from 'node:assert/strict';
import test from 'node:test';
import { clickhouseSink, martDdl, readMart } from '../src/clickhouse.ts';
import { forwardOutbox, toMartRow, buildEvent, genesis } from '../src/evidence.ts';
import type { OutboxItem } from '../src/evidence.ts';

const event = buildEvent({ actor: 'a', action: 'x', outcome: 'allowed', policyVersion: 'p', at: new Date('2026-11-30T12:00:00.123Z') }, 1, genesis);

test('sink sends JSONEachRow with best-effort dates and reports a rejection by status and exception code only', async () => {
  let seen: { url: string; body: string } | undefined;
  const ok = clickhouseSink('https://ch.example:8443', 'u', 'p', (async (url: URL, init: RequestInit) => { seen = { url: String(url), body: String(init.body) }; return new Response('', { status: 200 }); }) as never);
  await ok.write([toMartRow(event)]);
  assert.match(seen!.url, /date_time_input_format=best_effort/); assert.match(seen!.url, /FORMAT\+JSONEachRow|FORMAT%20JSONEachRow/);
  assert.equal(JSON.parse(seen!.body).occurred_at, '2026-11-30T12:00:00.123Z');
  const bad = clickhouseSink('https://ch.example:8443', 'u', 'p', (async () => new Response('Code: 27 secret row data', { status: 400, headers: { 'x-clickhouse-exception-code': '27' } })) as never);
  await assert.rejects(bad.write([toMartRow(event)]), (e: Error) => e.message === 'mart_rejected_400_ch27' && !/secret/.test(e.message));
});

test('a failing mart leaves rows pending; delivery later is idempotent and in order; plain http is refused outside development', async () => {
  const items: OutboxItem[] = [1, 2, 3].map(seq => ({ eventId: 'e' + seq, seq, row: { ...toMartRow(event), event_id: 'e' + seq, seq }, status: 'pending', attempts: 0 }));
  let up = false; const stored = new Map<string, unknown>();
  const sink = { async write(rows: { event_id: string }[]) { if (!up) throw new Error('down'); for (const r of rows) stored.set(r.event_id, r); } };
  await forwardOutbox(items, sink as never).catch(() => undefined); assert.ok(items.every(i => i.status === 'pending'));
  up = true; await forwardOutbox(items, sink as never); await forwardOutbox(items, sink as never);
  assert.equal(stored.size, 3); assert.ok(items.every(i => i.status === 'sent'));
  assert.throws(() => clickhouseSink('http://ch.internal:8123', 'u', 'p'), /HTTPS/);
  assert.doesNotThrow(() => clickhouseSink('http://ch.internal:8123', 'u', 'p', fetch, true));
  assert.match(martDdl, /ReplacingMergeTree/);
  const rows = await readMart('https://ch.example', 'u', 'p', false, (async (url: URL) => {
    const query = url.searchParams.get('query')!;
    assert.match(query, /FINAL/);
    // The auditor's per-temple totals need institution, action and outcome as well as the delivery fields.
    for (const column of ['event_id', 'seq', 'hash', 'institution', 'action', 'outcome']) assert.match(query, new RegExp('\\b' + column + '\\b'));
    return new Response('{"event_id":"e1","seq":1,"hash":"h","institution":"t1","action":"x","outcome":"allowed"}\n');
  }) as never);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].institution, 't1');
});

test('one poison row does not block delivery of the others and is reported without row contents', async () => {
  const items: OutboxItem[] = [1, 2, 3].map(seq => ({ eventId: 'e' + seq, seq, row: { ...toMartRow(event), event_id: 'e' + seq, seq }, status: 'pending', attempts: 0 }));
  const stored: string[] = [];
  const sink = { async write(rows: { event_id: string }[]) { if (rows.some(r => r.event_id === 'e2')) throw new Error('mart_rejected_400_ch27'); stored.push(...rows.map(r => r.event_id)); } };
  const result = await forwardOutbox(items, sink as never);
  assert.deepEqual(stored, ['e1', 'e3']); assert.equal(result.failed, 1); assert.equal((result as { error?: string }).error, 'mart_rejected_400_ch27');
  assert.deepEqual(items.map(i => i.status), ['sent', 'pending', 'sent']); assert.equal(items[1].attempts, 1);
});

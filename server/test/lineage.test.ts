// Audit lineage and reporting-mart delivery: interruption, replay, tampering, reconciliation and temple scope (docs/modules/lineage.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin } from '../dev/demo.ts';
import { forwardOutbox, memoryEvidence, memoryMart, reconcileMart } from '../src/evidence.ts';
import { martTotals, traceReceipt } from '../src/lineage.ts';
import { bookingWorld } from './booking-world.ts';

async function paid() {
  const w = await bookingWorld();
  await w.capture('a', await w.order('a', (await w.hold('a', 2)).id));
  await w.capture('b', await w.order('b', (await w.hold('b', 1)).id));
  return { w, h: w.h, ra: w.receipts('a')[0], rb: w.receipts('b')[0] };
}

test('outbox delivery: an interruption at any batch, then resume and full replay, leaves exactly one mart row per event', async () => {
  for (const failAt of [0, 1, 3]) {
    const evidence = memoryEvidence();
    for (let i = 0; i < 23; i++) await evidence.append({ institution: 'syn-temple-a', actor: 'syn', action: 'synthetic.step', outcome: i % 4 ? 'allowed' : 'denied', record: 'r' + i, policyVersion: 'syn-1', at: new Date(Date.UTC(2026, 11, 4, 9, i)) });
    const mart = memoryMart();
    let batches = 0;
    // From write `failAt`: three failures (the batch and two row retries, so the forwarder stops as if the mart were down), then one
    // write that lands but whose acknowledgement is lost (so those rows are sent twice).
    const flaky = { async write(rows: Parameters<typeof mart.write>[0]) {
      const n = batches++ - failAt;
      if (n >= 0 && n < 3) throw new Error('connection reset');
      await mart.write(rows);
      if (n === 3) throw new Error('response lost');
    } };
    // The forwarder stops on failure, as a crashed process would, and a new run resumes from the outbox.
    for (let run = 0; run < 10 && (await evidence.pending(1000)).length; run++) {
      for (;;) { const r = await forwardOutbox(evidence, flaky, 5); if (!r.sent || r.failed) break; }
    }
    assert.equal((await evidence.pending(1000)).length, 0);
    assert.ok(evidence.outbox.some(i => i.attempts > 1), 'some rows needed more than one attempt');
    assert.ok(mart.arrivals.length > mart.rows.size, 'the lost acknowledgement re-sent rows');
    const events = await evidence.all();
    let check = reconcileMart(events, [...mart.rows.values()]);
    assert.deepEqual([check.missing, check.altered, mart.rows.size], [[], [], 23], 'failAt ' + failAt);
    // Full replay: everything is sent again; the mart (idempotent by event_id, read FINAL) still holds one row per event.
    for (const item of evidence.outbox) item.status = 'pending';
    for (;;) { const r = await forwardOutbox(evidence, mart, 7); if (!r.sent) break; }
    check = reconcileMart(events, [...mart.rows.values()]);
    assert.deepEqual([check.missing.length, check.duplicates, mart.rows.size], [0, 0, 23]);
    assert.ok(mart.arrivals.length >= 46, 'rows really were re-sent');
    assert.equal(reconcileMart(events, mart.arrivals).duplicates, 23, 'raw arrivals show the duplicates the mart must collapse');
    assert.equal(martTotals(events, mart.arrivals, 'syn-temple-a').matches, true, 'totals count each event once despite re-sent rows');
  }
});

test('reconciliation catches a lost, altered or foreign mart row, and a tampered evidence step', async () => {
  const { h, ra } = await paid();
  const mart = memoryMart();
  for (;;) { const r = await forwardOutbox(h.evidence, mart, 50); if (!r.sent) break; }
  const events = await h.evidence.all();
  const rows = [...mart.rows.values()];
  assert.equal(martTotals(events, rows, 'syn-temple-a').matches, true);
  const trace = traceReceipt(events, ra.number, rows)!;
  assert.deepEqual(trace.mart, { missing: 0, altered: 0, consistent: true });
  // Lose the payment row and alter the receipt row in the mart.
  const payment = trace.steps.find(s => s.action === 'payment.callback')!;
  const receipt = trace.steps.find(s => s.action === 'ticketing.receipt.issue')!;
  const idOf = (seq: number) => events.find(e => e.seq === seq)!.id;
  const damaged = rows.filter(r => r.event_id !== idOf(payment.seq)).map(r => r.event_id === idOf(receipt.seq) ? { ...r, hash: 'f'.repeat(64) } : r);
  const broken = traceReceipt(events, ra.number, damaged)!;
  assert.deepEqual([broken.mart!.missing, broken.mart!.altered, broken.mart!.consistent], [1, 1, false]);
  assert.equal(broken.steps.find(s => s.seq === payment.seq)!.inMart, false);
  assert.equal(martTotals(events, damaged, 'syn-temple-a').matches, false, 'a lost row below the high-water mark is a mismatch');
  // Temple B's totals are unaffected by damage to temple A's rows.
  assert.equal(martTotals(events, damaged, 'syn-temple-b').matches, true);
  // Changing an evidence event after the fact breaks its own hash, which the trace reports.
  const tampered = events.map(e => e.seq === payment.seq ? { ...e, outcome: 'denied' as const } : e);
  assert.equal(traceReceipt(tampered, ra.number)!.allIntact, false);
});

test('access: lineage and reporting are temple-scoped to the case-bound auditor; other roles and other temples are refused', async () => {
  const { w, h, ra, rb } = await paid();
  await h.reporting.dev.forward();
  h.advance(61_000);
  const auditorA = await h.signIn(demoLogin, 'auditor@temple-a');
  const auditorB = await h.signIn(demoLogin, 'auditor@temple-b');
  const lineage = (session: string, number: string) => h.request('/v1/audit/lineage?receipt=' + encodeURIComponent(number), session);
  assert.equal((await lineage(auditorA, ra.number)).status, 200);
  assert.equal((await lineage(auditorB, rb.number)).status, 200);
  const crossA = await lineage(auditorA, rb.number), crossB = await lineage(auditorB, ra.number), none = await lineage(auditorA, 'NO-SUCH-RECEIPT');
  assert.deepEqual([crossA.status, crossB.status, crossA.text], [404, 404, none.text], 'another temple\'s receipt looks exactly like a missing one');
  const reportB = (await h.request('/v1/audit/reporting', auditorB)).json();
  assert.equal(reportB.totals.institution, 'syn-temple-b');
  assert.ok(!JSON.stringify(reportB).includes('syn-temple-a'));
  h.advance(61_000);
  for (const session of [w.cashier.a, await h.signIn(demoLogin, 'accountant@temple-a'), await h.signIn(demoLogin, 'gate-verifier@temple-a')]) {
    assert.equal((await lineage(session, ra.number)).status, 403);
    assert.equal((await h.request('/v1/audit/reporting', session)).status, 403);
  }
  const page = await h.request('/audit/lineage?receipt=' + encodeURIComponent(ra.number), auditorA);
  assert.match(page.text, /data-lineage-stage="tariff"/);
  assert.match(page.text, /data-mart="complete"/);
  // Every lineage read is itself on the record.
  assert.ok((await h.events()).filter(e => e.action === 'authorize:audit.read').length >= 4);
});

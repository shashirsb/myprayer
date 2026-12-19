// ESC/POS print agents (docs/modules/printer-agent.md): bytes match the Windows print pilot golden vector; enrollment and bearer tokens;
// lease, DISPATCHING fencing and reports; the printing rules of src/printing.ts kept for agent printers (one click, counter/printer
// binding, originals quota, retry only before paper, reprint invalidates the earlier QR, paid printing while suspended). With
// THERMAL_SIM_DIR set to the MyPrayer thermal printer simulator, the reference agent core prints to it over loopback TCP, including
// offline, paper-out, mid-job disconnect, disconnect after the cut and status timeouts. Synthetic data only; no physical printer.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { demoLogin, demoTicketingSupervisor } from '../dev/demo.ts';
import { align, feedLines, init, lineFeed, partialCut, qr, rasterBand, ticketBytes, wrap } from '../src/escpos.ts';
import { bookingWorld } from './booking-world.ts';
// @ts-expect-error plain ESM module without types (the agent has no build step)
import { printJob, recover } from '../../agent/print-agent-core.mjs';

// Golden vector of the Windows print pilot v0.1.0 (tests/golden/escpos-vectors.json "ticket"; identical in the simulator package).
const pilotTicketHex = '1b401d76300002000200ff000ff01b61011d286b0400314132001d286b03003143061d286b03003145311d286b0700315030544553541d286b03003151300a1b61001d76300001000100aa1b64041d564200';

test('escpos: the command encoder reproduces the pilot golden vector byte for byte; ticket bytes carry one native QR of the exact payload and one partial cut per ticket', () => {
  const mine = Buffer.concat([init(), rasterBand(Buffer.from('ff000ff0', 'hex'), 2, 2), align(true), qr('TEST'), lineFeed(), align(false),
    rasterBand(Buffer.from('aa', 'hex'), 1, 1), feedLines(4), partialCut(0)]);
  assert.equal(mine.toString('hex'), pilotTicketHex);
  const face = { templeName: 'Synthetic Temple A', registryCode: 'TR-SYN-STATE-000001', offeringName: 'Morning Darshan', kind: 'darshan', date: '2026-12-10', start: '06:00', end: '07:00',
    number: 'TR-SYN-STATE-000001/TKT-2026/000001-1', index: 1, of: 2, copy: 1, qr: 'MPT1.payload.sig', amountMinor: 3000, issuedAt: '2026-12-05T00:00:00Z' };
  const bytes = ticketBytes([face, { ...face, index: 2, copy: 2, qr: 'MPT1.second.sig' }]);
  const stores = [...bytes.toString('latin1').matchAll(/\x1d\(k(..)1P0([\x20-\x7e]+?)\x1d\(k/g)].map(m => m[2]);
  assert.deepEqual(stores, ['MPT1.payload.sig', 'MPT1.second.sig']);
  assert.equal(bytes.toString('hex').split('1d564200').length - 1, 2, 'one partial cut per ticket');
  assert.throws(() => qr('x'.repeat(301)), /1-300/);
  assert.throws(() => ticketBytes([face], { dots: 384 }), /512 or 576/);
  assert.deepEqual(wrap('TR-SYN-STATE-000001/TKT-2026/000001-1', 16), ['TR-SYN-STATE-000', '001/TKT-2026/000', '001-1']);
});

async function agentWorld() {
  const w = await bookingWorld({ capacity: 40, agentTimings: { leaseWaitMs: 400, dispatchWaitMs: 400, reportWaitMs: 800, pollMs: 20 } });
  const { h } = w;
  const support = await h.signIn(demoLogin, 'device-support@temple-a');
  const supervisor = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  // An 80 mm ESC/POS printer on counter 01 next to the test printer.
  assert.equal((await h.request('/v1/devices/printers', support, { id: 'syn-thermal-01', name: 'Counter 1 thermal', adapter: 'escpos-agent', dots: '576' })).status, 201);
  assert.equal((await h.request('/v1/devices/printers/assign', supervisor, { printer: 'syn-thermal-01', counter: 'syn-counter-01', reason: 'Thermal printer installed' })).status, 200);
  const code = await h.request('/v1/devices/printers/agent-code', support, { printer: 'syn-thermal-01' });
  assert.equal(code.status, 201, code.text);
  const enrolled = await h.printAgents.enroll({ institution: 'syn-temple-a', code: code.json().code });
  const token = enrolled.token as string;
  // The agent's API as the CLI uses it, against the in-process server.
  const api = async (path: string, body: Record<string, unknown>) => {
    if (path.endsWith('/lease')) return h.printAgents.lease(token);
    if (path.endsWith('/dispatching')) return h.printAgents.dispatching(token, body);
    return h.printAgents.report(token, body);
  };
  let k = 0;
  const paid = async (quantity: number) => {
    const order = await w.order('a', (await w.hold('a', quantity)).id);
    await w.capture('a', order);
    return [...h.bookingStore.receiptsById.values()].find(r => r.orderId === order.id)!;
  };
  const verify = async () => assert.equal((await h.stepUp(w.cashier.a, 'print:syn-counter-01')).status, 200);
  const print = (receipt: string, count: number) => h.request('/v1/ticketing/prints', w.cashier.a, { receipt, count, requestKey: 'agent-' + (++k) + '-print', printer: 'syn-thermal-01' });
  // Runs one lease-and-print cycle of the reference agent core once a job is queued.
  const agentOnce = async (printer: string, journal: string, options: { dispatching?: boolean } = {}) => {
    for (let i = 0; i < 100; i++) {
      const { job } = await h.printAgents.lease(token);
      if (job) return options.dispatching === false ? job : printJob(api, job, { printer, journal, statusTimeoutMs: 300, connectTimeoutMs: 500 });
      await new Promise(r => setTimeout(r, 10));
    }
    throw new Error('no job leased');
  };
  const job = (jobId: string) => [...h.printStore.jobsById.values()].find(j => j.id === jobId)!;
  return { ...w, support, supervisor, token, api, paid, verify, print, agentOnce, job };
}

test('print agent: enrollment by one-time code; bearer token scoped to one printer; a new enrollment replaces the old token; unauthenticated and foreign calls refused; audited', async () => {
  const w = await agentWorld();
  const { h } = w;
  await assert.rejects(h.printAgents.lease('x'.repeat(48)), { status: 401 });
  await assert.rejects(h.printAgents.enroll({ institution: 'syn-temple-a', code: 'NOTACODE00' }), { status: 400 });
  // The local test printer cannot get an agent; the code is refused for other roles.
  assert.equal((await h.request('/v1/devices/printers/agent-code', w.support, { printer: 'syn-printer-01' })).json().error, 'adapter_not_agent');
  assert.equal((await h.request('/v1/devices/printers/agent-code', w.cashier.a, { printer: 'syn-thermal-01' })).status, 403);
  // Re-enrollment: the old token stops working; a code works once.
  const code = (await h.request('/v1/devices/printers/agent-code', w.support, { printer: 'syn-thermal-01' })).json().code;
  const second = await h.printAgents.enroll({ institution: 'syn-temple-a', code });
  await assert.rejects(h.printAgents.enroll({ institution: 'syn-temple-a', code }), { status: 400 });
  await assert.rejects(h.printAgents.lease(w.token), { status: 401 });
  assert.deepEqual(await h.printAgents.lease(second.token), { job: null });
  // The devices page shows the agent.
  assert.match((await h.request('/temple/counters?tab=printers', w.support)).text, /data-agent-status="enrolled"/);
  const events = (await h.events()).filter(e => e.action.startsWith('ticketing.print_agent'));
  assert.ok(events.some(e => e.action === 'ticketing.print_agent.enroll' && e.outcome === 'allowed'));
  assert.ok(events.some(e => e.action === 'ticketing.print_agent.enroll' && e.outcome === 'denied' && e.reason === 'invalid_code'));
});

test('print agent fencing: no agent -> failed before paper (retry allowed); leased but never dispatched -> failed and the late DISPATCHING is refused; dispatched without a report -> unknown, and a late report never changes it', async () => {
  const w = await agentWorld();
  const { h } = w;
  const r1 = await w.paid(1);
  await w.verify();
  const offline = await w.print(r1.id, 1);
  assert.equal(offline.status, 201, offline.text);
  assert.equal(offline.json().job.status, 'failed_no_paper');
  assert.equal(h.printAgentStore.jobs.get(offline.json().job.id + '#1')!.status, 'cancelled');
  // Leased, then the agent stalls before DISPATCHING: the server fences the lease; the agent may not print afterwards.
  const r2 = await w.paid(1);
  const [stalled, leased] = await Promise.all([w.print(r2.id, 1), w.agentOnce('127.0.0.1:1', '/dev/null', { dispatching: false })]);
  assert.equal(stalled.json().job.status, 'failed_no_paper');
  await assert.rejects(h.printAgents.dispatching(w.token, { jobId: leased.jobId, attempt: leased.attempt, leaseToken: leased.leaseToken }), { message: 'lease_not_current' });
  // DISPATCHING accepted, then no report: unknown (never retried); the late report is kept as evidence only.
  const r3 = await w.paid(1);
  const pending = w.print(r3.id, 1);
  let job: { jobId: string; attempt: number; leaseToken: string } | null = null;
  while (!job) { job = (await h.printAgents.lease(w.token)).job; if (!job) await new Promise(r => setTimeout(r, 10)); }
  assert.deepEqual(await h.printAgents.dispatching(w.token, job), { proceed: true });
  const unknown = await pending;
  assert.equal(unknown.json().job.status, 'uncertain');
  const late = await h.printAgents.report(w.token, { ...job, outcome: 'printed', evidence: { bytesWritten: 1 } });
  assert.deepEqual(late, { accepted: false, jobStatus: 'abandoned' });
  assert.equal(h.printAgentStore.jobs.get(job.jobId + '#1')!.lateReport!.outcome, 'printed');
  assert.equal(w.job(unknown.json().job.id).status, 'uncertain', 'the job outcome is unchanged');
  assert.equal((await w.h.request('/v1/ticketing/print-jobs/retry', w.cashier.a, { job: unknown.json().job.id })).json().error, 'print_outcome_unknown_use_reprint');
  // Reports cannot claim a failure before sending once bytes may have been written.
  const r4 = await w.paid(1);
  const p4 = w.print(r4.id, 1);
  let j4: { jobId: string; attempt: number; leaseToken: string } | null = null;
  while (!j4) { j4 = (await h.printAgents.lease(w.token)).job; if (!j4) await new Promise(r => setTimeout(r, 10)); }
  await h.printAgents.dispatching(w.token, j4);
  assert.deepEqual(await h.printAgents.report(w.token, { ...j4, outcome: 'failed_before_send', evidence: { bytesWritten: 512 } }), { accepted: true, jobStatus: 'unknown' });
  assert.equal((await p4).json().job.status, 'uncertain');
});

// THERMAL_SIM_DIR runs this against the external MyPrayer thermal printer simulator; otherwise the in-repo local stand-in (batch 3).
const simDir = process.env.THERMAL_SIM_DIR || join(import.meta.dirname, '..', 'dev', 'thermal-sim');
test('print agent with the thermal printer simulator (loopback TCP): printed with device status; offline and paper-out fail before paper and retry; mid-job and after-cut disconnects are unknown and need an approved reprint, which supersedes the earlier QR; printing works while ticketing is suspended; restart recovery reports unknown', async () => {
  const { createBench } = createRequire(import.meta.url)(join(simDir!, 'simulator.js'));
  const bench = createBench({ dots: 576, printerPort: 0, webPort: 0 });
  const { printerPort, webPort } = await bench.start();
  const printer = '127.0.0.1:' + printerPort, panel = 'http://127.0.0.1:' + webPort;
  const state = async () => (await fetch(panel + '/state')).json();
  const control = async (action: string, value: unknown) => {
    const { token } = await state();
    const r = await fetch(panel + '/control', { method: 'POST', headers: { origin: panel, 'x-control-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ action, value }) });
    assert.equal(r.status, 200, await r.text());
  };
  const journal = join(mkdtempSync(join(tmpdir(), 'agent-')), 'journal.jsonl');
  const w = await agentWorld();
  const { h } = w;
  const run = async (receipt: string, count = 1) => {
    await w.verify();
    const [printed, agent] = await Promise.all([w.print(receipt, count), w.agentOnce(printer, journal)]);
    return { printed, agent };
  };
  try {
    // 1. Normal: printed; the simulator received the ticket with its QR and a partial cut.
    const r1 = await w.paid(2);
    const ok = await run(r1.id, 2);
    assert.equal(ok.printed.json().job.status, 'printed', ok.printed.text);
    const received = (await state()).history.filter((e: { outcome: string }) => e.outcome === 'received');
    assert.equal(received.length, 2);
    assert.ok(received.every((e: { cut: string; qr: unknown[] }) => e.cut === 'partial' && e.qr.length === 1));
    assert.equal((w.h.bookingStore.receiptsById.get(r1.id) as { originalsPrinted?: number }).originalsPrinted, 2);
    // The originals quota still holds: nothing more to print for this receipt.
    await w.verify();
    assert.equal((await w.print(r1.id, 1)).json().error, 'print_cap_reached');

    // 2. Power off: nothing sent -> failed before paper; after power on the same job retries with the same numbers.
    const r2 = await w.paid(1);
    await control('power', false);
    const off = await run(r2.id);
    assert.equal(off.printed.json().job.status, 'failed_no_paper');
    assert.equal(h.printAgentStore.jobs.get(off.printed.json().job.id + '#1')!.report!.error, 'printer_unreachable');
    await control('power', true);
    await w.verify();
    const [retried] = await Promise.all([w.h.request('/v1/ticketing/print-jobs/retry', w.cashier.a, { job: off.printed.json().job.id }), w.agentOnce(printer, journal)]);
    assert.equal(retried.json().job.status, 'printed', retried.text);
    assert.deepEqual(retried.json().job.numbers, off.printed.json().job.numbers);

    // 3. Paper out: the status check before sending refuses; nothing printed.
    const r3 = await w.paid(1);
    await control('paper', false);
    const noPaper = await run(r3.id);
    assert.equal(noPaper.printed.json().job.status, 'failed_no_paper');
    assert.equal(h.printAgentStore.jobs.get(noPaper.printed.json().job.id + '#1')!.report!.error, 'paper_end');
    await control('paper', true);

    // 4. Disconnect mid-job: unknown; no automatic retry; an approved reprint prints copy 2 and the earlier QR is superseded.
    const r4 = await w.paid(1);
    await control('fault', 'drop-mid-job');
    const mid = await run(r4.id);
    await control('fault', 'none');
    assert.equal(mid.printed.json().job.status, 'uncertain');
    assert.equal(h.printAgentStore.jobs.get(mid.printed.json().job.id + '#1')!.status, 'unknown');
    assert.equal((await w.h.request('/v1/ticketing/print-jobs/retry', w.cashier.a, { job: mid.printed.json().job.id })).json().error, 'print_outcome_unknown_use_reprint');
    const ticket = [...h.printStore.ticketsById.values()].find(t => t.receiptId === r4.id)!;
    const oldQr = ticket.qr;
    const requested = await w.h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: ticket.id, reason: 'Printer disconnected mid-ticket' });
    assert.equal(requested.status, 201, requested.text);
    assert.equal((await w.h.request('/v1/ticketing/reprints/decide', w.supervisor, { request: requested.json().request.id, decision: 'approve', note: '' })).status, 200);
    await w.verify();
    const [dup] = await Promise.all([w.h.request('/v1/ticketing/reprints/print', w.cashier.a, { request: requested.json().request.id, printer: 'syn-thermal-01' }), w.agentOnce(printer, journal)]);
    assert.equal(dup.json().job.status, 'printed', dup.text);
    const after = h.printStore.ticketsById.get(ticket.id)!;
    assert.equal(after.copy, 2);
    assert.notEqual(after.qr, oldQr, 'the earlier QR is superseded at once');

    // 5. Disconnect right after the cut: paper exists but the agent cannot confirm it -> unknown (ambiguous outcome).
    const r5 = await w.paid(1);
    await control('fault', 'drop-after-cut');
    const ambiguous = await run(r5.id);
    await control('fault', 'none');
    assert.equal(ambiguous.printed.json().job.status, 'uncertain');
    assert.ok((await state()).history.some((e: { outcome: string }) => e.outcome === 'output-before-disconnect'), 'the simulator shows the ticket was output');

    // 6. Status replies stop: before sending, nothing is printed -> failed before paper.
    const r6 = await w.paid(1);
    await control('fault', 'status-timeout');
    const silent = await run(r6.id);
    await control('fault', 'none');
    assert.equal(silent.printed.json().job.status, 'failed_no_paper');
    assert.equal(h.printAgentStore.jobs.get(silent.printed.json().job.id + '#1')!.report!.error, 'status_timeout');

    // 7. Ticketing suspended: paid tickets still print (existing rule).
    const r7 = await w.paid(1);
    h.registryStore.temples.get('syn-temple-a')!.ticketing.state = 'suspended';
    const suspended = await run(r7.id);
    h.registryStore.temples.get('syn-temple-a')!.ticketing.state = 'active';
    assert.equal(suspended.printed.json().job.status, 'printed', suspended.printed.text);

    // 8. Restart recovery: a journal entry left at DISPATCHING is reported unknown on start.
    const r8 = await w.paid(1);
    const p8 = (await w.verify(), w.print(r8.id, 1));
    let j8: { jobId: string; attempt: number; leaseToken: string } | null = null;
    while (!j8) { j8 = (await h.printAgents.lease(w.token)).job; if (!j8) await new Promise(r => setTimeout(r, 10)); }
    await h.printAgents.dispatching(w.token, j8);
    const crashed = join(mkdtempSync(join(tmpdir(), 'agent-')), 'journal.jsonl');
    const { appendFileSync } = await import('node:fs');
    appendFileSync(crashed, JSON.stringify({ state: 'DISPATCHING', jobId: j8.jobId, attempt: j8.attempt, leaseToken: j8.leaseToken }) + '\n');
    await recover(w.api, crashed);
    assert.equal((await p8).json().job.status, 'uncertain');
    assert.equal(h.printAgentStore.jobs.get(j8.jobId + '#1')!.report!.error, 'agent_restarted_after_dispatching');
  } finally {
    await bench.close();
  }
});

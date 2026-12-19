// Ticket printing: originals capped at the paid quantity across print runs (one number and QR per ticket); printing only on an active
// printer assigned to the cashier's own counter of the same temple, after a fresh face/liveness step-up for that counter; approved reprints
// (reason, different approver, DUPLICATE watermark, earlier QRs void); print jobs with safe recovery when a printer fails before paper;
// printing continues during ticketing suspension while new bookings stay blocked. Two-temple isolation throughout. Synthetic data only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admissionTicketNumber } from '../src/bookings.ts';
import { demoLogin, demoSecondCounter, demoTicketingSupervisor } from '../dev/demo.ts';
import { bookingWorld } from './booking-world.ts';
import type { T } from './booking-world.ts';

const printerOf = { a: 'syn-printer-01', b: 'syn-printer-01' } as const;
async function printWorld() {
  const w = await bookingWorld({ capacity: 40 });
  const { h } = w;
  const supervisor = { a: await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a'), b: await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-b') };
  const selfApprover = await h.signIn(demoLogin, 'ticketing-supervisor@temple-a');   // the same person as the cashier who requests
  const counter2 = await h.signIn(demoSecondCounter, 'cashier@temple-a@counter-02');   // same temple, counter 02 (own printer 02)
  const counter3 = await h.signIn(demoSecondCounter, 'cashier@temple-a@counter-03');   // counter without a printer
  const counter99 = await h.signIn(demoSecondCounter, 'cashier@temple-a@counter-99');  // a station that is not a counter of the temple
  let k = 0;
  const paid = async (t: T, quantity: number) => {
    const hold = await w.hold(t, quantity);
    const order = await w.order(t, hold.id);
    assert.equal((await w.capture(t, order)).json().outcome, 'booked');
    return [...h.bookingStore.receiptsById.values()].find(r => r.orderId === order.id)!;
  };
  // A fresh face/liveness step-up for the cashier's counter, as the drawer does it.
  const verify = async (who = w.cashier.a, counter = 'syn-counter-01') => {
    const done = await h.stepUp(who, 'print:' + counter);
    assert.equal(done.status, 200, done.text);
  };
  const print = (t: T, receipt: string, count: number | string, options: { who?: string; printer?: string; key?: string } = {}) =>
    h.request('/v1/ticketing/prints', options.who ?? w.cashier[t], { receipt, count, requestKey: options.key ?? 'pk-' + (++k) + '-' + t + '-print', printer: options.printer ?? printerOf[t] });
  const reprint = (t: T, ticket: string, reason = 'Ticket torn at the counter') => h.request('/v1/ticketing/reprints', w.cashier[t], { ticket, reason });
  const decide = (who: string, request: string, decision = 'approve', note = '') => h.request('/v1/ticketing/reprints/decide', who, { request, decision, note });
  const printDuplicate = (request: string, options: { who?: string; printer?: string } = {}) =>
    h.request('/v1/ticketing/reprints/print', options.who ?? w.cashier.a, { request, printer: options.printer ?? printerOf.a });
  const retry = (job: string, options: { who?: string; printer?: string } = {}) => h.request('/v1/ticketing/print-jobs/retry', options.who ?? w.cashier.a, { job, ...(options.printer ? { printer: options.printer } : {}) });
  const check = async (qr: string, t: T) => (await h.request(`/v1/public/temples/${w.code(t)}/receipts/verify?qr=${encodeURIComponent(qr)}`)).json();
  const tickets = (receiptId: string) => [...h.printStore.ticketsById.values()].filter(x => x.receiptId === receiptId).sort((a, b) => a.index - b.index);
  const printed = (receiptId: string) => (h.bookingStore.receiptsById.get(receiptId) as { originalsPrinted?: number }).originalsPrinted ?? 0;
  const denials = async (reason: string) => (await h.events()).filter(e => e.action.startsWith('ticketing.ticket') && e.outcome === 'denied' && e.reason === reason);
  return { ...w, supervisor, selfApprover, counter2, counter3, counter99, paid, verify, print, reprint, decide, printDuplicate, retry, check, tickets, printed, denials };
}

test('originals: 5 paid print as 3 then 2 on the counter printer, each with its own number and QR; a sixth is refused and audited', async () => {
  const w = await printWorld();
  const receipt = await w.paid('a', 5);
  await w.verify();
  for (const bad of [0, 6, 'x']) assert.equal((await w.print('a', receipt.id, bad)).status, 400, String(bad));
  const first = await w.print('a', receipt.id, 3);
  assert.equal(first.status, 201, first.text);
  assert.deepEqual([first.json().job.status, first.json().job.printerId, first.json().job.counterId], ['printed', 'syn-printer-01', 'syn-counter-01']);
  assert.deepEqual(first.json().batch.numbers, [1, 2, 3].map(i => `${receipt.registryCode}/${receipt.ticketRange!.code}/${String(i).padStart(11, '0')}`));
  const second = await w.print('a', receipt.id, '2');
  assert.deepEqual(second.json().batch.numbers, [4, 5].map(i => `${receipt.registryCode}/${receipt.ticketRange!.code}/${String(i).padStart(11, '0')}`));
  const issued = w.tickets(receipt.id);
  assert.equal(new Set(issued.map(t => t.qr)).size, 5);
  for (const t of issued) assert.deepEqual([(await w.check(t.qr, 'a')).valid, (await w.check(t.qr, 'a')).ticket.ticket], [true, t.index]);
  // What the test printer received: 3 then 2 tickets, originals without a watermark.
  const out = w.h.testPrinter.latest(first.json().job.id)!;
  assert.equal((out.document.match(/data-print-ticket="/g) ?? []).length, 3);
  assert.doesNotMatch(out.document, /data-watermark/);
  const sixth = await w.print('a', receipt.id, 1);
  assert.deepEqual([sixth.status, sixth.json().error], [409, 'print_cap_reached']);
  assert.equal(w.printed(receipt.id), 5);
  const allowed = (await w.h.events()).filter(e => e.action === 'ticketing.ticket.print' && e.outcome === 'allowed' && e.detail?.jobId);
  assert.ok(allowed.every(e => e.detail?.counter === 'syn-counter-01' && e.detail?.printer === 'syn-printer-01' && e.detail?.stepUpVerifiedAt));
  assert.equal((await w.h.events()).filter(e => e.action === 'ticketing.ticket.print.dispatch' && e.outcome === 'allowed').length, 2);
});

test('counter and printer: wrong temple, a station that is not a counter, a counter without a printer, another counter\'s printer, an unknown or disabled printer are all refused and audited', async () => {
  const w = await printWorld();
  const receipt = await w.paid('a', 3);
  for (const who of [w.cashier.a, w.counter2, w.counter3, w.counter99]) await w.h.stepUp(who, 'print:syn-counter-0' + (who === w.counter2 ? 2 : who === w.counter3 ? 3 : 1));
  const cases: [string, Parameters<typeof w.print>[3], number, string][] = [
    ['another temple\'s cashier', { who: w.cashier.b }, 403, 'permission_denied'],
    ['station that is not a counter of the temple', { who: w.counter99 }, 403, 'counter_not_assigned'],
    ['counter without a printer', { who: w.counter3, printer: 'syn-printer-03' }, 403, 'printer_not_assigned'],
    ['printer of another counter', { who: w.counter2, printer: 'syn-printer-01' }, 403, 'printer_not_assigned'],
    ['unknown printer', { printer: 'syn-printer-77' }, 403, 'printer_not_assigned'],
  ];
  for (const [label, options, status, error] of cases) {
    const r = await w.print('a', receipt.id, 1, options);
    assert.deepEqual([r.status, r.json().error], [status, error], label);
  }
  w.h.devices.printers.find(p => p.institution === 'syn-temple-a' && p.id === 'syn-printer-01')!.status = 'disabled';
  await w.verify();
  assert.equal((await w.print('a', receipt.id, 1)).json().error, 'printer_not_assigned', 'disabled printer');
  w.h.devices.printers.find(p => p.institution === 'syn-temple-a' && p.id === 'syn-printer-01')!.status = 'active';
  assert.equal(w.printed(receipt.id), 0, 'nothing claimed by a refused print');
  assert.equal(w.tickets(receipt.id).length, 0);
  assert.ok((await w.denials('counter_not_assigned')).length >= 1 && (await w.denials('printer_not_assigned')).length >= 4);
  const holdId = w.h.bookingStore.orders.get(receipt.orderId)!.holdId;
  const blocked = await w.h.request('/temple/counter/holds/'+holdId,w.counter99);
  assert.match(blocked.text,/Counter syn-counter-99 is missing/);
  assert.match(blocked.text,/do not charge again/);
  assert.match(blocked.text,/E-ticket administrator.*E-tickets › Counters › Printers tab › Register.*E-ticket administrator.*Assign printer/);
  assert.doesNotMatch(blocked.text,/data-form="ticket-print"/);
  // The cashier of counter 02 prints on counter 02's own printer.
  await w.h.stepUp(w.counter2, 'print:syn-counter-02');
  const ok = await w.print('a', receipt.id, 1, { who: w.counter2, printer: 'syn-printer-02' });
  assert.deepEqual([ok.status, ok.json().job.counterId, ok.json().job.printerId], [201, 'syn-counter-02', 'syn-printer-02']);
});

test('step-up: missing, failed, stale, for another counter or another purpose are refused and audited; a fresh one for this counter allows printing', async () => {
  const w = await printWorld();
  const receipt = await w.paid('a', 2);
  const missing = await w.print('a', receipt.id, 1);
  assert.deepEqual([missing.status, missing.json().error], [403, 'fresh_verification_required']);
  // A failed face check (synthetic non-matching frames) does not count.
  assert.equal((await w.h.stepUp(w.cashier.a, 'print:syn-counter-01', false)).status, 403);
  assert.equal((await w.print('a', receipt.id, 1)).json().error, 'fresh_verification_required');
  // Another purpose, or another counter's purpose, does not count either.
  // (A development session skips step-up for non-print purposes; that records nothing a print could use.)
  assert.equal((await w.h.request('/v1/step-up/start', w.cashier.a, { purpose: 'refund.approve' })).json().satisfied, true);
  assert.equal((await w.print('a', receipt.id, 1)).json().error, 'fresh_verification_required');
  await w.h.stepUp(w.counter2, 'print:syn-counter-01');
  assert.equal((await w.print('a', receipt.id, 1, { who: w.counter2, printer: 'syn-printer-02' })).json().error, 'fresh_verification_required', 'verified for counter 01, printing at 02');
  // Fresh: allowed. Stale after the 2-minute window: refused again.
  await w.verify();
  assert.equal((await w.print('a', receipt.id, 1)).status, 201);
  w.h.advance(121_000);
  const stale = await w.print('a', receipt.id, 1);
  assert.deepEqual([stale.status, stale.json().error], [403, 'stale_verification']);
  assert.equal(w.printed(receipt.id), 1);
  assert.ok((await w.denials('fresh_verification_required')).length >= 4);
  assert.equal((await w.denials('stale_verification')).length, 1);
  const identity = (await w.h.events()).filter(e => e.action === 'step_up');
  assert.ok(identity.some(e => e.outcome === 'denied' && e.reason === 'photo_verification_failed'), 'the failed face check is in the identity audit');
  // The drawer reflects the state: expired verification, so the face check is required again.
  const hold = w.h.bookingStore.orders.get(receipt.orderId)!.holdId;
  const drawer = await w.h.request('/temple?area=ticket&view=hold&hold=' + hold, w.cashier.a);
  assert.match(drawer.text, /data-step-up-state="required"/);
  assert.match(drawer.text, /data-purpose="print:syn-counter-01"/);
});

test('duplicate path: an approved reprint prints once on the counter printer after a fresh step-up, carries the watermark and voids earlier QRs', async () => {
  const w = await printWorld();
  const receipt = await w.paid('a', 2);
  await w.verify();
  await w.print('a', receipt.id, 2);
  const [t1] = w.tickets(receipt.id);
  const request = (await w.reprint('a', t1.id)).json().request;
  assert.equal((await w.printDuplicate(request.id)).json().error, 'reprint_not_approved');
  const ownPage = await w.h.request('/temple/reprints',w.selfApprover);
  assert.ok(ownPage.text.includes('data-own-request') && !ownPage.text.includes('data-form="reprint-approve"'));
  assert.ok((await w.h.request('/temple/reprints',w.supervisor.a)).text.includes('data-form="reprint-approve"'));
  assert.deepEqual([(await w.decide(w.selfApprover, request.id)).json().error], ['self_approval_refused']);
  assert.equal((await w.decide(w.supervisor.a, request.id)).status, 200);
  assert.equal((await w.check(t1.qr, 'a')).reason, 'superseded', 'earlier QR void at approval');
  // Same gate as originals: stale step-up, wrong counter's printer, other temple.
  w.h.advance(121_000);
  assert.equal((await w.printDuplicate(request.id)).json().error, 'stale_verification');
  await w.verify();
  assert.equal((await w.printDuplicate(request.id, { printer: 'syn-printer-02' })).json().error, 'printer_not_assigned');
  assert.equal((await w.printDuplicate(request.id, { who: w.cashier.b, printer: 'syn-printer-01' })).status, 403);
  const done = await w.printDuplicate(request.id);
  assert.equal(done.status, 201, done.text);
  assert.deepEqual([done.json().job.kind, done.json().job.status, done.json().job.copies], ['reprint', 'printed', [2]]);
  const document = w.h.testPrinter.latest(done.json().job.id)!.document;
  assert.match(document, /data-print-copy="2"/);
  assert.match(document, /data-watermark/);
  assert.match(document, /DUPLICATE · copy 2/);
  assert.equal((await w.printDuplicate(request.id)).json().error, 'reprint_already_printed');
  const now = w.h.printStore.ticketsById.get(t1.id)!;
  assert.deepEqual([(await w.check(now.qr, 'a')).valid, (await w.check(now.qr, 'a')).ticket.duplicate], [true, true]);
});

test('recovery: a job that fails before paper is retried with the same numbers and QRs; an unknown outcome is never retried; concurrent retries dispatch once', async () => {
  const w = await printWorld();
  const receipt = await w.paid('a', 5);
  await w.verify();
  w.h.testPrinter.script('syn-printer-01', 'jam_before_paper');
  const failed = await w.print('a', receipt.id, 3);
  assert.equal(failed.status, 201);
  const job = failed.json().job;
  assert.deepEqual([job.status, job.lastError], ['failed_no_paper', 'paper_jam_before_feed']);
  assert.equal(w.printed(receipt.id), 3, 'the originals are issued (no paper yet); the cap counts them once');
  const before = w.tickets(receipt.id).map(t => [t.number, t.qr]);
  assert.equal(w.h.testPrinter.latest(job.id), undefined, 'no output');
  // The drawer offers a retry for this job only.
  const hold = w.h.bookingStore.orders.get(receipt.orderId)!.holdId;
  assert.match((await w.h.request('/temple?area=ticket&view=hold&hold=' + hold, w.cashier.a)).text, /data-print-job-status="failed_no_paper"[\s\S]*data-form="print-retry"/);
  // Retry needs the same gate (stale step-up refused, another counter refused).
  w.h.advance(121_000);
  assert.equal((await w.retry(job.id)).json().error, 'stale_verification');
  await w.h.stepUp(w.counter2, 'print:syn-counter-02');
  assert.equal((await w.retry(job.id, { who: w.counter2, printer: 'syn-printer-02' })).json().error, 'counter_mismatch');
  await w.verify();
  const retried = await w.retry(job.id);
  assert.deepEqual([retried.status, retried.json().job.status, retried.json().job.attempts.filter((a: { phase: string }) => a.phase === 'sent').length], [201, 'printed', 2]);
  assert.deepEqual(w.tickets(receipt.id).map(t => [t.number, t.qr]), before, 'same tickets, numbers and QRs');
  assert.equal(w.printed(receipt.id), 3);
  assert.equal((w.h.testPrinter.latest(job.id)!.document.match(/data-print-ticket="/g) ?? []).length, 3);
  assert.equal((await w.retry(job.id)).json().error, 'print_job_not_retryable', 'a printed job is not printed again');
  // Concurrent retries of a failed job: exactly one dispatch.
  w.h.testPrinter.script('syn-printer-01', 'offline');
  const second = (await w.print('a', receipt.id, 1)).json().job;
  assert.equal(second.status, 'failed_no_paper');
  const burst = await Promise.all(Array.from({ length: 5 }, () => w.retry(second.id)));
  assert.deepEqual(burst.map(r => r.status).sort(), [201, 409, 409, 409, 409]);
  assert.equal(w.h.printStore.jobsById.get(second.id)!.attempts.filter(a => a.phase === 'printed').length, 1);
  // Unknown outcome: paper may exist, so no retry; the ticket is replaced through a reprint.
  w.h.testPrinter.script('syn-printer-01', 'no_response');
  const unknown = (await w.print('a', receipt.id, 1)).json().job;
  assert.equal(unknown.status, 'uncertain');
  assert.equal((await w.retry(unknown.id)).json().error, 'print_outcome_unknown_use_reprint');
  assert.ok((await w.h.events()).some(e => e.action === 'ticketing.ticket.print.dispatch' && e.reason === 'printer_outcome_unknown'));
  assert.ok((await w.h.events()).some(e => e.action === 'ticketing.ticket.print.dispatch' && e.reason === 'printer_failed_before_paper'));
  // A failed job whose ticket was replaced meanwhile is not retried (it would print a void copy).
  w.h.testPrinter.script('syn-printer-01', 'jam_before_paper');
  const other = await w.paid('a', 1);
  const stuck = (await w.print('a', other.id, 1)).json().job;
  const [ticket] = w.tickets(other.id);
  await w.decide(w.supervisor.a, (await w.reprint('a', ticket.id, 'Paper jam, replacing ticket')).json().request.id);
  assert.equal((await w.retry(stuck.id)).json().error, 'ticket_changed');
  // A duplicate that fails before paper is retried as the same copy.
  w.h.testPrinter.script('syn-printer-01', 'jam_before_paper');
  const dup = (await w.printDuplicate(w.h.printStore.reprintsById.size ? [...w.h.printStore.reprintsById.values()].at(-1)!.id : '')).json().job;
  assert.deepEqual([dup.status, dup.copies], ['failed_no_paper', [2]]);
  const dupRetry = await w.retry(dup.id);
  assert.deepEqual([dupRetry.json().job.status, w.h.printStore.ticketsById.get(ticket.id)!.copy], ['printed', 2]);
});

test('ticketing suspension: cashiers still print originals and duplicates of paid tickets with every control; new bookings stay blocked', async () => {
  const w = await printWorld();
  const receipt = await w.paid('a', 3);
  const pendingHold = await w.hold('a', 1);
  const pendingOrder = await w.order('a', pendingHold.id);
  await w.h.enable('syn-temple-a', 'suspended', ['darshan', 'seva']);
  // Bookings are blocked: no new hold, and a payment captured now is recorded as late/unfulfilled without taking places.
  assert.equal((await w.h.request('/v1/ticketing/holds', w.cashier.a, { slot: w.slot.a, quantity: 1, requestKey: 'suspended-hold-01' })).status, 409);
  assert.deepEqual([(await w.capture('a', pendingOrder)).json().outcome, (await w.capture('a', pendingOrder)).json().outcome], ['late_unfulfilled', 'duplicate_capture']);
  // Printing of the paid receipt continues, with the same controls.
  assert.equal((await w.print('a', receipt.id, 2)).json().error, 'fresh_verification_required');
  await w.verify();
  assert.equal((await w.print('a', receipt.id, 2, { who: w.counter2, printer: 'syn-printer-02' })).json().error, 'fresh_verification_required', 'counter 02 has its own step-up');
  assert.equal((await w.print('a', receipt.id, 2, { who: w.counter2, printer: 'syn-printer-01' })).json().error, 'printer_not_assigned');
  const originals = await w.print('a', receipt.id, 2);
  assert.deepEqual([originals.status, originals.json().job.status], [201, 'printed']);
  assert.equal((await w.print('a', receipt.id, 2)).json().error, 'print_cap_reached', 'the paid-quantity cap still applies');
  const [t1] = w.tickets(receipt.id);
  const request = (await w.reprint('a', t1.id, 'Torn during suspension')).json().request;
  assert.equal((await w.decide(w.selfApprover, request.id)).json().error, 'self_approval_refused');
  assert.equal((await w.decide(w.supervisor.a, request.id)).status, 200);
  const dup = await w.printDuplicate(request.id);
  assert.deepEqual([dup.status, dup.json().job.status], [201, 'printed']);
  assert.match(w.h.testPrinter.latest(dup.json().job.id)!.document, /data-watermark/);
  assert.equal(w.h.registryStore.temples.get('syn-temple-a')!.ticketing.state, 'suspended');
});

test('reprints: reason required, one pending request per ticket, two approvals of one request give one copy, rejection keeps the ticket', async () => {
  const w = await printWorld();
  const receipt = await w.paid('a', 2);
  await w.verify();
  await w.print('a', receipt.id, 2);
  const [t1, t2] = w.tickets(receipt.id);
  assert.equal((await w.reprint('a', t1.id, '  ')).status, 400);
  const requests = await Promise.all(Array.from({ length: 4 }, () => w.reprint('a', t1.id)));
  assert.deepEqual(requests.map(r => r.status).sort(), [201, 409, 409, 409]);
  const request = requests.find(r => r.status === 201)!.json().request;
  assert.equal((await w.decide(w.supervisor.b, request.id)).status, 403, 'another temple\'s supervisor');
  const approvals = await Promise.all(Array.from({ length: 3 }, () => w.decide(w.supervisor.a, request.id)));
  assert.deepEqual(approvals.map(r => r.status).sort(), [200, 409, 409]);
  assert.deepEqual([w.h.printStore.ticketsById.get(t1.id)!.copy, w.h.printStore.ticketsById.get(t1.id)!.copies.length], [2, 2]);
  const evidence = (await w.h.events()).filter(e => e.action === 'ticketing.ticket.reprint.approve');
  assert.deepEqual([evidence.length, evidence[0].detail?.invalidatedCopies], [1, ['1']]);
  const rejected = (await w.reprint('a', t2.id, 'Requested by mistake')).json().request;
  assert.equal((await w.decide(w.supervisor.a, rejected.id, 'reject', '')).status, 400);
  assert.equal((await w.decide(w.supervisor.a, rejected.id, 'reject', 'Original is intact')).status, 200);
  assert.equal(w.h.printStore.ticketsById.get(t2.id)!.copy, 1);
});

test('two temples: numbering per temple; no printing, reprint or approval across temples; a ticket QR is invalid at another temple; the queue is per temple', async () => {
  const w = await printWorld();
  const ra = await w.paid('a', 2), rb = await w.paid('b', 2);
  await w.verify(); await w.verify(w.cashier.b);
  assert.equal((await w.print('b', ra.id, 1)).status, 403);
  await w.print('a', ra.id, 2); await w.print('b', rb.id, 2);
  const [ta] = w.tickets(ra.id), [tb] = w.tickets(rb.id);
  assert.ok(ta.number.endsWith('/00000000001') && tb.number.endsWith('/00000000001') && ta.number !== tb.number);
  assert.equal((await w.reprint('b', ta.id)).status, 403);
  const request = (await w.reprint('a', ta.id)).json().request;
  assert.equal((await w.decide(w.supervisor.b, request.id)).status, 403);
  assert.deepEqual(await w.check(ta.qr, 'b'), { valid: false });
  const denials = (await w.h.events()).filter(e => e.institution === 'syn-temple-b' && e.outcome === 'denied' && e.action.startsWith('ticketing.ticket'));
  assert.ok(denials.length >= 3 && denials.every(e => !JSON.stringify(e).includes(ta.number)));
  assert.ok(!(await w.h.request('/temple?area=ticket&view=reprints', w.supervisor.b)).text.includes(ta.number));
  assert.ok((await w.h.request('/temple?area=ticket&view=reprints', w.supervisor.a)).text.includes(ta.number));
});

test('counter sales and payment retries reserve distinct lifetime ranges per offering', async () => {
  const w = await printWorld();
  const secondHold = await w.h.request('/v1/ticketing/holds', w.counter2, { slot: w.slot.a, quantity: 3, requestKey: 'counter-two-ticket-range' });
  assert.equal(secondHold.status, 201, secondHold.text);
  const secondOrder = await w.h.request('/v1/ticketing/orders', w.counter2, { hold: secondHold.json().hold.id });
  assert.equal(secondOrder.status, 201, secondOrder.text);
  const firstOrder = await w.order('a', (await w.hold('a', 2)).id);
  const otherOrder = secondOrder.json().order;
  const captures = await Promise.all([w.capture('a', firstOrder), w.capture('a', otherOrder)]);
  assert.ok(captures.every(response => response.json().outcome === 'booked'));
  await w.capture('a', firstOrder);
  const sales = w.receipts('a');
  assert.equal(sales.length, 2);
  assert.equal(sales[0].ticketRange!.code, sales[1].ticketRange!.code);
  const numbers = sales.flatMap(r => Array.from({length: r.quantity}, (_, i) => admissionTicketNumber(r, i + 1)));
  assert.deepEqual(numbers.map(n => n.split('/').at(-1)).sort(), ['00000000001','00000000002','00000000003','00000000004','00000000005']);
  const otherOffering = await w.h.bookingStore.transact(tx => tx.reserveTickets('syn-temple-a', 'family-darshan', 'FD', 2));
  assert.equal(otherOffering.first, '1');
});

test('serials cross ten billion, expand beyond eleven digits and keep legacy receipts printable', () => {
  const receipt = { registryCode: 'KAR-TM000020', number: 'old-receipt', ticketRange: { code: 'SD', offeringId: 'special', first: '9999999999' } };
  assert.equal(admissionTicketNumber(receipt, 1), 'KAR-TM000020/SD/09999999999');
  assert.equal(admissionTicketNumber(receipt, 2), 'KAR-TM000020/SD/10000000000');
  receipt.ticketRange.first = '99999999999';
  assert.equal(admissionTicketNumber(receipt, 2), 'KAR-TM000020/SD/100000000000');
  assert.equal(admissionTicketNumber({ ...receipt, ticketRange: undefined }, 2), 'old-receipt-2');
});

test('a cashier without an enrollment gets a safe local preview and the enrollment step before camera or print',async()=>{
  const { printingSection }=await import('../src/print-view.ts');
  const w=await printWorld();
  const receipt=await w.paid('a',1);
  const state={
    originalsPrinted:0,tickets:[],batches:[],reprints:[],jobs:[],
    counter:w.h.devices.counters.find(c=>c.id==='syn-counter-01')!,
    printers:w.h.devices.printers.filter(p=>p.counterId==='syn-counter-01' && p.institution===receipt.institution),
    stepUp:{fresh:false,enrollmentRequired:true,localCashier:true},testPrinter:true,can:{print:true,request:true},
  };
  const blocked=printingSection(receipt,state,'example');
  assert.match(blocked,/data-print-blocked="enrollment"/);
  assert.match(blocked,/Staff administrator to add your photo in Users &amp; Roles/);
  assert.match(blocked,/SAMPLE · NOT VALID FOR ENTRY/);
  assert.doesNotMatch(blocked,/data-step-up-start|data-form="ticket-print"|data-qr-content/);
  const real=printingSection(receipt,{...state,testPrinter:false},'example');
  assert.doesNotMatch(real,/data-sample-ticket|enroll-nanjungudu.command|Photo Enrollment Operator/);
  const waiting=printingSection(receipt,{...state,stepUp:{fresh:false}},'example');
  assert.match(waiting,/data-step-up-start/);
  assert.doesNotMatch(waiting,/data-form="ticket-print"/);
  const verified=printingSection(receipt,{...state,stepUp:{fresh:true,verifiedAt:receipt.issuedAt,freshUntil:receipt.issuedAt}},'example');
  assert.match(verified,/data-form="ticket-print"/);
  assert.equal(w.printed(receipt.id),0);
});

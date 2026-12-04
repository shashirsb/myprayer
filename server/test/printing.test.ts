// Ticket printing: originals capped at the paid quantity across batches, one number and QR per ticket, one-time print jobs, and the
// approved reprint workflow (reason, different approver, DUPLICATE watermark, earlier QRs invalidated). Two-temple isolation throughout.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoLogin, demoTicketingSupervisor } from '../dev/demo.ts';
import { bookingWorld } from './booking-world.ts';
import type { T } from './booking-world.ts';

async function printWorld() {
  const w = await bookingWorld({ capacity: 40 });
  const { h } = w;
  const supervisor = { a: await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a'), b: await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-b') };
  const selfApprover = await h.signIn(demoLogin, 'ticketing-supervisor@temple-a');   // the same person as the cashier who requests
  let k = 0;
  const paid = async (t: T, quantity: number) => {
    const hold = await w.hold(t, quantity);
    const order = await w.order(t, hold.id);
    assert.equal((await w.capture(t, order)).json().outcome, 'booked');
    return [...h.bookingStore.receiptsById.values()].find(r => r.orderId === order.id)!;
  };
  const print = (t: T, receipt: string, count: number | string, requestKey = 'pk-' + (++k) + '-' + t + '-print') =>
    h.request('/v1/ticketing/prints', w.cashier[t], { receipt, count, requestKey });
  const reprint = (t: T, ticket: string, reason = 'Ticket torn at the counter') => h.request('/v1/ticketing/reprints', w.cashier[t], { ticket, reason });
  const decide = (who: string, request: string, decision = 'approve', note = '') => h.request('/v1/ticketing/reprints/decide', who, { request, decision, note });
  const verify = async (qr: string, t: T) => (await h.request(`/v1/public/temples/${w.code(t)}/receipts/verify?qr=${encodeURIComponent(qr)}`)).json();
  const tickets = (receiptId: string) => [...h.printStore.ticketsById.values()].filter(x => x.receiptId === receiptId).sort((a, b) => a.index - b.index);
  const job = (t: T, kind: 'batch' | 'reprint', id: string, who = w.cashier[t]) => h.request(`/temple/print?${kind}=${id}`, who);
  return { ...w, supervisor, selfApprover, paid, print, reprint, decide, verify, tickets, job };
}

test('originals: 5 paid can print as 3 now and 2 later; each has its own number and QR; a sixth is refused and audited', async () => {
  const w = await printWorld();
  const receipt = await w.paid('a', 5);
  for (const bad of [0, 6, 'x']) assert.equal((await w.print('a', receipt.id, bad)).status, 400, String(bad));
  const first = await w.print('a', receipt.id, 3);
  assert.equal(first.status, 201, first.text);
  assert.deepEqual(first.json().batch.numbers, [1, 2, 3].map(i => `${receipt.number}-${i}`));
  const second = await w.print('a', receipt.id, '2');
  assert.equal(second.status, 201, second.text);
  assert.deepEqual(second.json().batch.numbers, [4, 5].map(i => `${receipt.number}-${i}`));
  const issued = w.tickets(receipt.id);
  assert.equal(issued.length, 5);
  assert.equal(new Set(issued.map(t => t.number)).size, 5);
  assert.equal(new Set(issued.map(t => t.qr)).size, 5);
  for (const t of issued) {
    const result = await w.verify(t.qr, 'a');
    assert.deepEqual([result.valid, result.ticket.number, result.ticket.ticket, result.ticket.of, result.ticket.duplicate], [true, t.number, t.index, 5, false]);
    assert.ok(!JSON.stringify(result).includes(t.id) && !JSON.stringify(result).includes('syn-temple-a'), 'safe fields only');
  }
  const sixth = await w.print('a', receipt.id, 1);
  assert.deepEqual([sixth.status, sixth.json().error], [409, 'print_cap_reached']);
  const denied = (await w.h.events()).filter(e => e.action === 'ticketing.ticket.print' && e.reason === 'print_cap_reached').at(-1)!;
  assert.deepEqual([denied.detail?.alreadyPrinted, denied.detail?.remaining, denied.institution], [5, 0, 'syn-temple-a']);
  assert.equal((w.h.bookingStore.receiptsById.get(receipt.id) as { originalsPrinted?: number }).originalsPrinted, 5);
  // The drawer reports all originals issued and offers no further original print.
  const hold = w.h.bookingStore.orders.get(receipt.orderId)!.holdId;
  const drawer = await w.h.request('/temple?area=ticket&view=hold&hold=' + hold, w.cashier.a);
  assert.match(drawer.text, /data-originals-printed="5" data-originals-quantity="5"/);
  assert.doesNotMatch(drawer.text, /data-form="ticket-print"/);
  assert.equal((drawer.text.match(/data-ticket="/g) ?? []).length, 5);
});

test('concurrent print requests never exceed the paid quantity; an idempotent retry returns the same batch; a reused key with another count is refused', async () => {
  const w = await printWorld();
  const receipt = await w.paid('a', 5);
  const race = await Promise.all([w.print('a', receipt.id, 3), w.print('a', receipt.id, 3)]);
  assert.deepEqual(race.map(r => r.status).sort(), [201, 409]);
  const singles = await Promise.all(Array.from({ length: 4 }, () => w.print('a', receipt.id, 1)));
  assert.deepEqual(singles.map(r => r.status).sort(), [201, 201, 409, 409]);
  assert.deepEqual(w.tickets(receipt.id).map(t => t.index), [1, 2, 3, 4, 5]);
  assert.equal((w.h.bookingStore.receiptsById.get(receipt.id) as { originalsPrinted?: number }).originalsPrinted, 5);

  const other = await w.paid('a', 4);
  const same = await Promise.all(Array.from({ length: 4 }, () => w.print('a', other.id, 2, 'pk-retry-same-key-1')));
  assert.deepEqual(same.map(r => r.status).sort(), [200, 200, 200, 201]);
  assert.equal(new Set(same.map(r => r.json().batch.id)).size, 1, 'one batch');
  assert.equal(w.tickets(other.id).length, 2);
  const reused = await w.print('a', other.id, 1, 'pk-retry-same-key-1');
  assert.deepEqual([reused.status, reused.json().error], [409, 'request_key_reused']);
});

test('print jobs open once: the original batch prints without a watermark, a second opening is refused, and another temple cannot open it', async () => {
  const w = await printWorld();
  const receipt = await w.paid('a', 2);
  const batch = (await w.print('a', receipt.id, 2)).json().batch;
  assert.equal((await w.job('b', 'batch', batch.id, w.cashier.b)).status, 403, 'other temple');
  const page = await w.job('a', 'batch', batch.id);
  assert.equal(page.status, 200);
  assert.equal((page.text.match(/data-print-ticket="/g) ?? []).length, 2);
  assert.doesNotMatch(page.text, /data-watermark|data-duplicate-label/);
  for (const t of w.tickets(receipt.id)) assert.ok(page.text.includes(t.number));
  const again = await w.job('a', 'batch', batch.id);
  assert.equal(again.status, 409);
  assert.match(again.text, /data-print-refused/);
  assert.doesNotMatch(again.text, /data-print-ticket/);
  assert.ok((await w.h.events()).some(e => e.action === 'ticketing.ticket.print.render' && e.reason === 'print_job_used'));
});

test('reprint needs a reason and a different authorized approver; approval issues a DUPLICATE copy and invalidates every earlier QR at once', async () => {
  const w = await printWorld();
  const receipt = await w.paid('a', 3);
  await w.print('a', receipt.id, 3);
  const [t1, t2] = w.tickets(receipt.id);
  const copy1 = t1.qr;
  assert.equal((await w.reprint('a', t1.id, '  ')).status, 400, 'reason required');
  const requested = await w.reprint('a', t1.id);
  assert.equal(requested.status, 201, requested.text);
  const request = requested.json().request;
  assert.deepEqual([request.status, request.fromCopy], ['pending', 1]);
  assert.deepEqual([(await w.reprint('a', t1.id)).json().error], ['reprint_pending']);
  // Self-approval, another temple's supervisor and a rejection without a reason are refused and audited.
  const self = await w.decide(w.selfApprover, request.id);
  assert.deepEqual([self.status, self.json().error], [403, 'self_approval_refused']);
  assert.equal((await w.decide(w.supervisor.b, request.id)).status, 403);
  assert.equal((await w.decide(w.supervisor.a, request.id, 'reject', '')).status, 400);
  assert.ok((await w.h.events()).some(e => e.action === 'ticketing.ticket.reprint.decide' && e.reason === 'self_approval_refused'));
  assert.equal((await w.verify(copy1, 'a')).valid, true, 'nothing changed yet');
  // Approval: copy 2 is current, copy 1 is void.
  const approved = await w.decide(w.supervisor.a, request.id, 'approve', 'Torn ticket replaced');
  assert.equal(approved.status, 200, approved.text);
  const now = w.h.printStore.ticketsById.get(t1.id)!;
  assert.equal(now.copy, 2);
  assert.deepEqual(await w.verify(copy1, 'a'), { valid: false, reason: 'superseded', number: t1.number, copy: 1 });
  const v2 = await w.verify(now.qr, 'a');
  assert.deepEqual([v2.valid, v2.ticket.copy, v2.ticket.duplicate], [true, 2, true]);
  assert.equal((await w.verify(t2.qr, 'a')).valid, true, 'other tickets unaffected');
  const evidence = (await w.h.events()).filter(e => e.action === 'ticketing.ticket.reprint.approve').at(-1)!;
  assert.deepEqual([evidence.detail?.fromCopy, evidence.detail?.toCopy, evidence.detail?.invalidatedCopies, evidence.detail?.reason], [1, 2, ['1'], 'Ticket torn at the counter']);
  // The approved duplicate prints once, with the watermark and the label; the decided request cannot be decided again.
  const page = await w.job('a', 'reprint', request.id);
  assert.equal(page.status, 200);
  assert.match(page.text, /data-print-copy="2"/);
  assert.match(page.text, /data-watermark/);
  assert.match(page.text, /data-duplicate-label>DUPLICATE · copy 2/);
  assert.ok(page.text.includes(now.qr.slice(0, 40)) === false, 'token text is not printed; only the QR image');
  assert.equal((await w.job('a', 'reprint', request.id)).status, 409);
  assert.equal((await w.decide(w.supervisor.a, request.id)).json().error, 'reprint_not_pending');
  // A second reprint: copy 3; copies 1 and 2 are both void.
  const second = (await w.reprint('a', t1.id, 'Devotee lost the duplicate')).json().request;
  assert.equal(second.fromCopy, 2);
  assert.equal((await w.decide(w.supervisor.a, second.id)).status, 200);
  const latest = w.h.printStore.ticketsById.get(t1.id)!;
  assert.equal(latest.copy, 3);
  assert.equal((await w.verify(now.qr, 'a')).reason, 'superseded');
  assert.equal((await w.verify(copy1, 'a')).reason, 'superseded');
  assert.equal((await w.verify(latest.qr, 'a')).ticket.copy, 3);
  assert.deepEqual((await w.h.events()).filter(e => e.action === 'ticketing.ticket.reprint.approve').at(-1)!.detail?.invalidatedCopies, ['1', '2']);
  // Rejection with a reason leaves the ticket unchanged.
  const third = (await w.reprint('a', t2.id, 'Requested by mistake')).json().request;
  assert.equal((await w.decide(w.supervisor.a, third.id, 'reject', 'Original is intact')).status, 200);
  assert.equal(w.h.printStore.ticketsById.get(t2.id)!.copy, 1);
  assert.equal((await w.verify(t2.qr, 'a')).valid, true);
});

test('concurrent reprint requests and approvals: one pending request per ticket; two approvals of one request produce one new copy', async () => {
  const w = await printWorld();
  const receipt = await w.paid('a', 2);
  await w.print('a', receipt.id, 2);
  const [t1] = w.tickets(receipt.id);
  const requests = await Promise.all(Array.from({ length: 4 }, () => w.reprint('a', t1.id)));
  assert.deepEqual(requests.map(r => r.status).sort(), [201, 409, 409, 409]);
  const request = requests.find(r => r.status === 201)!.json().request;
  const approvals = await Promise.all(Array.from({ length: 3 }, () => w.decide(w.supervisor.a, request.id)));
  assert.deepEqual(approvals.map(r => r.status).sort(), [200, 409, 409]);
  const ticket = w.h.printStore.ticketsById.get(t1.id)!;
  assert.deepEqual([ticket.copy, ticket.copies.length], [2, 2]);
  assert.equal((await w.h.events()).filter(e => e.action === 'ticketing.ticket.reprint.approve' && e.record === request.id).length, 1);
});

test('a batch opened after one of its tickets was reprinted prints only the tickets still on their original copy', async () => {
  const w = await printWorld();
  const receipt = await w.paid('a', 2);
  const batch = (await w.print('a', receipt.id, 2)).json().batch;
  const [t1, t2] = w.tickets(receipt.id);
  const request = (await w.reprint('a', t1.id, 'Printer jammed on the first ticket')).json().request;
  await w.decide(w.supervisor.a, request.id);
  const page = await w.job('a', 'batch', batch.id);
  assert.equal(page.status, 200);
  assert.ok(page.text.includes(`data-print-ticket="${t2.number}"`));
  assert.ok(!page.text.includes(`data-print-ticket="${t1.number}"`));
  assert.match(page.text, /already replaced by a reprint/);
});

test('two temples: numbering is per temple, staff cannot print, reprint or approve across temples, and a ticket QR is invalid at another temple', async () => {
  const w = await printWorld();
  const ra = await w.paid('a', 2), rb = await w.paid('b', 2);
  assert.equal((await w.print('b', ra.id, 1)).status, 403, 'B prints A');
  await w.print('a', ra.id, 2); await w.print('b', rb.id, 2);
  const [ta] = w.tickets(ra.id), [tb] = w.tickets(rb.id);
  assert.ok(ta.number.startsWith(w.code('a')) && tb.number.startsWith(w.code('b')));
  assert.ok(ta.number.endsWith('/000001-1') && tb.number.endsWith('/000001-1'), 'independent numbering');
  assert.equal((await w.reprint('b', ta.id)).status, 403, 'B requests reprint of A ticket');
  const request = (await w.reprint('a', ta.id)).json().request;
  assert.equal((await w.decide(w.supervisor.b, request.id)).status, 403, 'B approves A reprint');
  assert.deepEqual(await w.verify(ta.qr, 'b'), { valid: false }, 'A ticket at temple B');
  assert.equal((await w.verify(ta.qr, 'a')).valid, true);
  // B's denial evidence is filed under B and carries no A ticket number.
  const denials = (await w.h.events()).filter(e => e.institution === 'syn-temple-b' && e.outcome === 'denied' && e.action.startsWith('ticketing.ticket'));
  assert.ok(denials.length >= 3);
  assert.ok(denials.every(e => !JSON.stringify(e).includes(ta.number)));
  // The reprint queue lists only the own temple's requests.
  const queueB = await w.h.request('/temple?area=ticket&view=reprints', w.supervisor.b);
  assert.equal(queueB.status, 200);
  assert.ok(!queueB.text.includes(ta.number));
  const queueA = await w.h.request('/temple?area=ticket&view=reprints', w.supervisor.a);
  assert.ok(queueA.text.includes(ta.number));
});

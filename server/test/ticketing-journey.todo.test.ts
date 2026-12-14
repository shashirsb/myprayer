// Acceptance spec for the first temple ticketing release. Register IDs preserve the control trace for each scenario.
import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createDemo, demoApprover, demoFinanceApprover, demoLogin, demoPerson, demoSecondCounter, demoTicketingSupervisor } from '../dev/demo.ts';
import { forwardOutbox, reconcileMart, verifyChain } from '../src/evidence.ts';
import { signCallback } from '../src/bookings.ts';
import { bookingWorld } from './booking-world.ts';
import { signedReplay } from './signed-replay.ts';
import { checkTicketRefund } from './refund-steps.ts';

const todo = (name: string, trace: string) => test.todo(name + ' [' + trace + ']');

async function journey() {
  const origin = 'http://localhost:8090';
  // Keep the test clock within the fixture assignment's validity and test the exact IST date boundary.
  let now = new Date();
  const effectiveOn = new Date(now.getTime() + 2 * 86400_000).toISOString().slice(0, 10);
  const boundary = Date.parse(effectiveOn + 'T00:00:00+05:30');
  const { server, password, evidence, mart } = await createDemo({
    MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', MYPRAYER_DEMO_ROSTER: 'synthetic',
  }, origin, () => now);

  // Use the real Node HTTP handler without binding a port so this acceptance test also runs in a restricted sandbox.
  const request = async (url: string, cookie = '', body?: object) => {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      url, method: body ? 'POST' : 'GET', headers: { cookie, origin, 'content-type': 'application/json' },
    }) as IncomingMessage;
    return new Promise<{ status: number; cookie: string; html: string }>(resolve => {
      let status = 0, nextCookie = '';
      const res = {
        writeHead(code: number, headers: Record<string, string | string[]>) {
          status = code;
          const cookies = headers['set-cookie'];
          nextCookie = Array.isArray(cookies) ? cookies.find(value => value.startsWith('__Host-myp_session=') && !value.includes('Max-Age=0;'))?.split(';')[0] ?? '' : '';
        },
        end(content: string | Buffer) { resolve({ status, cookie: nextCookie, html: String(content) }); },
      } as unknown as ServerResponse;
      server.emit('request', req, res);
    });
  };
  const signIn = async (login: string, assignment: string) => {
    const auth = await request('/v1/dev/sign-in', '', { login, password });
    assert.equal(auth.status, 200);
    const selected = await request('/v1/assignment', auth.cookie, { assignment });
    assert.equal(selected.status, 200);
    return selected.cookie;
  };
  const add = async (cookie: string, kind: 'darshan' | 'seva') => {
    const result = await request('/v1/ticketing/items', cookie, { name: 'Temple service <sample>', kind });
    assert.equal(result.status, 201);
    return JSON.parse(result.html) as { item: { id: string; kind: string }; drawerUrl: string };
  };
  const propose = async (cookie: string, id: string) => {
    const result = await request('/v1/ticketing/tariffs', cookie, { item: id, amount: '125.50', effectiveOn, reason: 'Fictitious proposal' });
    assert.equal(result.status, 201);
    const body = JSON.parse(result.html) as { tariff: { id: string }; drawerUrl: string };
    // After a proposal the page returns to the item's own stable page.
    assert.equal(body.drawerUrl, '/temple/catalogue/items/' + encodeURIComponent(id));
    return body.tariff.id;
  };
  const approve = (cookie: string, tariff: string) => request('/v1/ticketing/tariffs/approve', cookie, { tariff, reason: 'Fictitious review' });
  return { request, signIn, add, propose, approve, evidence, mart, effectiveOn, setTime: (ms: number) => { now = new Date(boundary + ms); } };
}

test('tariff approval: a tariff change needs an approver other than its proposer and is effective-dated [RN-18.8-numbering; ENG-two-person-sensitive-changes]', async () => {
  const run = await journey();
  const proposer = await run.signIn(demoLogin, 'executive-officer@temple-a');
  const reviewer = await run.signIn(demoApprover, 'appointed-administrator@temple-a');
  const { item, drawerUrl } = await run.add(proposer, 'seva');
  assert.equal(item.kind, 'seva');
  const tariff = await run.propose(proposer, item.id);
  const waiting = (await run.request(drawerUrl,proposer)).html;
  assert.match(waiting,/data-tariff-review[^]*Appointed Administrator/);
  assert.doesNotMatch(waiting,/An authorised person other than the proposer|action="\/v1\/ticketing\/tariffs\/approve"/);
  const duplicate = await run.request('/v1/ticketing/tariffs', proposer, {
    item: item.id, amount: '80', effectiveOn: run.effectiveOn, reason: 'Same effective date',
  });
  assert.equal(duplicate.status, 409);
  const invalid = await run.request('/v1/ticketing/tariffs', proposer, {
    item: item.id, amount: '80.001', effectiveOn: '2099-02-31', reason: 'Invalid calendar date',
  });
  assert.equal(invalid.status, 400);

  const pending = await run.request(drawerUrl, reviewer);
  assert.match(pending.html, /<main id="main".*<h1 id="ticketing-title".*Awaiting approval/s);
  assert.match(pending.html, /Temple service &lt;sample&gt;/);
  const decisions = await Promise.all([run.approve(reviewer, tariff), run.approve(reviewer, tariff)]);
  assert.deepEqual(decisions.map(result => result.status).sort(), [200, 409]);
  const approved = await run.request(drawerUrl, proposer);
  assert.match(approved.html, /125\.50 · Approved/);
  assert.match(approved.html, new RegExp(run.effectiveOn));
  assert.doesNotMatch(approved.html, /125\.50 · Effective/);

  run.setTime(-1);
  assert.doesNotMatch((await run.request(drawerUrl, await run.signIn(demoLogin, 'executive-officer@temple-a'))).html, /125\.50 · Effective/);
  run.setTime(0);
  assert.match((await run.request(drawerUrl, await run.signIn(demoLogin, 'executive-officer@temple-a'))).html, /125\.50 · Effective/);

  const events = await run.evidence.all();
  const proposed = events.find(e => e.action === 'ticketing.tariff.propose' && e.record === tariff);
  assert.equal(proposed?.actor, demoPerson);
  assert.equal(proposed?.detail?.amountMinor, 12550);
  const approvals = events.filter(e => e.action === 'ticketing.tariff.approve' && e.outcome === 'allowed');
  assert.equal(approvals.length, 1);
  assert.equal(approvals[0].actor, demoApprover);
  assert.equal(approvals[0].institution, 'syn-temple-a');
  assert.deepEqual(approvals[0].approvals, [proposed?.id]);
  assert.match(String(approvals[0].detail?.authorityReference), /SYN-AUTH/);
  assert.equal(verifyChain(events).ok, true);
  await forwardOutbox(run.evidence, run.mart, 1000);
  assert.equal(run.mart.rows.get(approvals[0].id)?.outcome, 'allowed');
});

test('tariff approval: self-approval and out-of-scope approvers are rejected and evidenced [ENG-two-person-sensitive-changes]', async () => {
  const run = await journey();
  const proposer = await run.signIn(demoLogin, 'executive-officer@temple-a');
  const { item, drawerUrl } = await run.add(proposer, 'darshan');
  assert.equal(item.kind, 'darshan');
  const tariff = await run.propose(proposer, item.id);

  const samePerson = await run.signIn(demoLogin, 'appointed-administrator@temple-a');
  const wrongTemple = await run.signIn(demoApprover, 'appointed-administrator@temple-b');
  const cashier = await run.signIn(demoLogin, 'cashier@temple-a');
  assert.doesNotMatch((await run.request(drawerUrl,samePerson)).html,/action="\/v1\/ticketing\/tariffs\/approve"/);
  assert.equal((await run.approve(samePerson, tariff)).status, 403);
  const foreign = await run.approve(wrongTemple, tariff);
  assert.equal(foreign.status, 403);
  assert.deepEqual(foreign, await run.approve(wrongTemple, '00000000-0000-0000-0000-000000000000'));
  assert.equal((await run.approve(cashier, tariff)).status, 403);
  assert.equal((await run.request(drawerUrl, wrongTemple)).status, 404);
  assert.equal((await run.request(drawerUrl, cashier)).status, 403);
  assert.match((await run.request(drawerUrl, samePerson)).html, /Awaiting approval/);

  const all = await run.evidence.all();
  const decisions = all.filter(e => e.action === 'ticketing.tariff.approve' && e.record === tariff);
  assert.deepEqual(decisions.map(e => [e.outcome, e.reason, e.actor, e.detail?.assignmentInstitution]), [
    ['denied', 'self_approval', demoPerson, 'syn-temple-a'],
    ['denied', 'permission_denied', demoPerson, 'syn-temple-a'],
  ]);
  assert.ok(decisions.every(e => e.institution === 'syn-temple-a'));
  // Tenant boundary: the other temple's attempt is evidenced under its own temple, with only a digest of the reference it supplied.
  const foreignAttempt = all.filter(e => e.action === 'ticketing.tariff.approve' && e.actor === demoApprover && e.reason === 'temple_scope_mismatch');
  assert.equal(foreignAttempt.length, 1, 'the real tariff; the unknown ID is a plain permission_denied');
  assert.ok(foreignAttempt.every(e => e.institution === 'syn-temple-b' && !e.record && e.detail?.crossTenant === true && typeof e.detail?.referenceDigest === 'string'));
  assert.equal(verifyChain(all).ok, true);
  await forwardOutbox(run.evidence, run.mart, 1000);
  for (const event of [...decisions, ...foreignAttempt]) assert.equal(run.mart.rows.get(event.id)?.outcome, 'denied');
});

test('booking/payment: a duplicate payment callback does not create a second ticket [RN-18.8-numbering; RN-18.16-18-reconciliation]', async () => {
  const w = await bookingWorld();
  const order = await w.order('a', (await w.hold('a', 2)).id);
  const first = await w.capture('a', order);
  assert.equal(first.json().outcome, 'booked');
  // The same event delivered again (provider retry): replayed with its original outcome, nothing applied twice.
  const replay = await w.h.post('/v1/payments/simulator/callback', first.raw, { 'x-myprayer-signature': signCallback(w.h.bookingSecrets.paymentSecret, first.raw) });
  assert.deepEqual([replay.status, replay.json().outcome, replay.json().replayed], [200, 'booked', true]);
  // A second, different capture for the same order, and concurrent duplicates.
  const again = await Promise.all([w.capture('a', order), w.capture('a', order), w.capture('a', order)]);
  assert.ok(again.every(r => r.json().outcome === 'duplicate_capture'));
  assert.equal(w.receipts('a').length, 1, 'exactly one ticket/receipt');
  assert.deepEqual([w.slotOf(w.slot.a).held, w.slotOf(w.slot.a).booked], [0, 2], 'places consumed once');
  const events = await w.h.events();
  assert.equal(events.filter(e => e.action === 'ticketing.receipt.issue').length, 1);
  assert.equal(events.filter(e => e.action === 'payment.callback' && e.detail?.replay === true).length, 1);
  assert.equal(events.filter(e => e.action === 'payment.callback' && e.reason === 'order_already_paid').length, 3);
  // Reusing an event ID with a different body is refused, not replayed.
  const reused = JSON.parse(first.raw);
  const sameIdOtherBody = await w.callback({ ...reused, occurredAt: new Date(0).toISOString() });
  assert.deepEqual([sameIdOtherBody.status, sameIdOtherBody.json().error], [409, 'event_id_reused']);
});

test('booking/payment: a failed or late callback is retained and replayed idempotently [RN-18.10-tamper-evident-log]', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const held = await w.hold('a', 1);
  const order = await w.order('a', held.id);
  const failed = await w.capture('a', order, { status: 'failed' });
  assert.equal(failed.json().outcome, 'failed_recorded');
  assert.equal(h.bookingStore.orders.get(order.id)!.status, 'failed');
  assert.equal(h.slotStore.holdsById.get(held.id)!.status, 'active', 'a failed payment leaves the hold to its own expiry');
  const failedAgain = await h.post('/v1/payments/simulator/callback', failed.raw, { 'x-myprayer-signature': signCallback(h.bookingSecrets.paymentSecret, failed.raw) });
  assert.deepEqual([failedAgain.json().outcome, failedAgain.json().replayed], ['failed_recorded', true]);
  // Late: the hold expires, then the capture arrives. Retained as captured-but-unfulfilled; the places are not brought back.
  h.advance(601_000);
  assert.equal(await h.slots.expireDue(), 1);
  const late = await w.capture('a', order);
  assert.deepEqual([late.json().outcome, late.json().reason], ['late_unfulfilled', 'hold_expired']);
  const lateAgain = await h.post('/v1/payments/simulator/callback', late.raw, { 'x-myprayer-signature': signCallback(h.bookingSecrets.paymentSecret, late.raw) });
  assert.deepEqual([lateAgain.json().outcome, lateAgain.json().replayed], ['late_unfulfilled', true]);
  assert.deepEqual([w.slotOf(w.slot.a).held, w.slotOf(w.slot.a).booked ?? 0], [0, 0]);
  assert.equal(h.bookingStore.orders.get(order.id)!.status, 'captured_unfulfilled');
  assert.equal(w.receipts('a').length, 0);
  const retained = [...h.bookingStore.events.values()].filter(e => e.orderId === order.id);
  assert.deepEqual(retained.map(e => e.outcome), ['failed_recorded', 'late_unfulfilled']);
  const evidence = (await h.events()).filter(e => e.action === 'payment.callback' && e.record === order.id);
  assert.deepEqual(evidence.map(e => [e.outcome, e.reason ?? e.detail?.outcome]), [
    ['allowed', 'payment_failed'], ['allowed', 'failed_recorded'], ['denied', 'hold_expired'], ['allowed', 'late_unfulfilled'],
  ]);
  assert.equal(verifyChain(await h.events()).ok, true);
});

test('ticket/receipt: numbers are unique and sequential per series, and a duplicate number is blocked [RN-18.8-numbering]', async () => {
  const w = await bookingWorld({ capacity: 20 });
  for (let i = 0; i < 4; i++) assert.equal((await w.capture('a', await w.order('a', (await w.hold('a', 1)).id))).json().outcome, 'booked');
  assert.equal((await w.capture('b', await w.order('b', (await w.hold('b', 1)).id))).json().outcome, 'booked');
  const a = w.receipts('a'), b = w.receipts('b');
  assert.deepEqual(a.map(r => r.seq), [1, 2, 3, 4]);
  assert.ok(a.every(r => r.number === `${w.code('a')}/${r.series}/${String(r.seq).padStart(6, '0')}`));
  assert.equal(new Set(a.map(r => r.number)).size, 4);
  assert.deepEqual(b.map(r => r.seq), [1], 'another temple has its own series');
  // A second receipt with an existing number (or series position) is blocked by the store.
  await assert.rejects(w.h.bookingStore.insertReceiptDirect({ ...a[1], id: '44444444-4444-4444-8444-444444444444', bookingId: '55555555-5555-4555-8555-555555555555' }), /duplicate receipt number/);
  await assert.rejects(w.h.bookingStore.insertReceiptDirect({ ...a[1], id: '44444444-4444-4444-8444-444444444445', bookingId: '55555555-5555-4555-8555-555555555556', number: 'X' }), /duplicate receipt number/);
  assert.equal(w.receipts('a').length, 4);
});

test('ticket/receipt: the QR verifies against the server and an altered or foreign QR fails [RN-18.9-qr]', async () => {
  const w = await bookingWorld();
  const { h } = w;
  await w.capture('a', await w.order('a', (await w.hold('a', 2)).id));
  await w.capture('b', await w.order('b', (await w.hold('b', 1)).id));
  const [ra] = w.receipts('a'), [rb] = w.receipts('b');
  const verify = async (qr: string, code?: string) => (await h.request((code ? `/v1/public/temples/${code}` : '/v1/public') + '/receipts/verify?qr=' + encodeURIComponent(qr))).json();
  const valid = await verify(ra.qr, w.code('a'));
  assert.equal(valid.valid, true);
  assert.deepEqual(Object.keys(valid.receipt).sort(), ['date', 'end', 'issuedAt', 'kind', 'number', 'offering', 'quantity', 'start', 'status', 'temple', 'totalMinor']);
  assert.deepEqual([valid.receipt.number, valid.receipt.quantity, valid.receipt.totalMinor, valid.receipt.temple.registryCode], [ra.number, 2, 6000, w.code('a')]);
  const text = JSON.stringify(valid);
  for (const secret of [ra.id, ra.bookingId, ra.orderId, 'syn-temple-a', 'demo-operator']) assert.ok(!text.includes(secret), 'unsafe field ' + secret);
  assert.equal((await verify(ra.qr)).valid, true, 'the general endpoint also verifies');
  // Altered: a changed payload, a changed signature, a truncated token.
  const [prefix, payload, mac] = ra.qr.split('.');
  const altered = JSON.parse(Buffer.from(payload, 'base64url').toString());
  const forgedPayload = [prefix, Buffer.from(JSON.stringify({ ...altered, n: rb.number })).toString('base64url'), mac].join('.');
  const flippedMac = [prefix, payload, (mac[0] === 'A' ? 'B' : 'A') + mac.slice(1)].join('.');
  for (const bad of [forgedPayload, flippedMac, prefix + '.' + payload, 'not-a-qr', '']) assert.equal((await verify(bad, w.code('a'))).valid, false, bad.slice(0, 20));
  // Foreign: another temple's genuine QR at this temple, and a QR signed by a different key (another environment).
  assert.equal((await verify(rb.qr, w.code('a'))).valid, false);
  assert.equal((await verify(rb.qr, w.code('b'))).valid, true);
  const { createHmac } = await import('node:crypto');
  const foreignKey = prefix + '.' + payload + '.' + createHmac('sha256', 'x'.repeat(64)).update(prefix + '.' + payload).digest('base64url');
  assert.equal((await verify(foreignKey, w.code('a'))).valid, false);
});
// Shared: one paid booking of `quantity` at temple A, all originals printed by the temple A cashier.
async function printed(quantity: number, options: { gate?: boolean } = {}) {
  const w = await bookingWorld(options);
  await w.capture('a', await w.order('a', (await w.hold('a', quantity)).id));
  const [receipt] = w.receipts('a');
  assert.equal((await w.h.stepUp(w.cashier.a, 'print:syn-counter-01')).status, 200);
  const r = await w.h.request('/v1/ticketing/prints', w.cashier.a, { receipt: receipt.id, count: quantity, requestKey: 'journey-print-0001', printer: 'syn-printer-01' });
  assert.equal(r.status, 201, r.text);
  const tickets = [...w.h.printStore.ticketsById.values()].sort((x, y) => x.index - y.index);
  return { w, receipt, tickets };
}

test('print: printing happens on a named counter and printer assigned to the cashier, with fresh face/liveness step-up [RN-18.11-identity]', async () => {
  const w = await bookingWorld();
  await w.capture('a', await w.order('a', (await w.hold('a', 2)).id));
  const [receipt] = w.receipts('a');
  const print = (printer: string, key: string) => w.h.request('/v1/ticketing/prints', w.cashier.a, { receipt: receipt.id, count: 1, requestKey: key, printer });
  assert.equal((await print('syn-printer-01', 'journey-named-0001')).json().error, 'fresh_verification_required', 'no face check yet');
  assert.equal((await w.h.stepUp(w.cashier.a, 'print:syn-counter-01')).status, 200);
  assert.equal((await print('syn-printer-02', 'journey-named-0002')).json().error, 'printer_not_assigned', 'printer of another counter');
  const ok = await print('syn-printer-01', 'journey-named-0003');
  assert.deepEqual([ok.status, ok.json().job.counterId, ok.json().job.printerId, ok.json().job.status], [201, 'syn-counter-01', 'syn-printer-01', 'printed']);
  const allowed = (await w.h.events()).find(e => e.action === 'ticketing.ticket.print' && e.outcome === 'allowed')!;
  assert.deepEqual([allowed.detail?.counter, allowed.detail?.printer, typeof allowed.detail?.stepUpVerifiedAt], ['syn-counter-01', 'syn-printer-01', 'string']);
  w.h.advance(121_000);
  assert.equal((await print('syn-printer-01', 'journey-named-0004')).json().error, 'stale_verification');
});

test('print: an out-of-scope counter or unassigned cashier cannot print [RN-18.11-identity]', async () => {
  const w = await bookingWorld();
  await w.capture('a', await w.order('a', (await w.hold('a', 2)).id));
  const [receipt] = w.receipts('a');
  const body = (key: string) => ({ receipt: receipt.id, count: 1, requestKey: key, printer: 'syn-printer-01' });
  // Another temple's cashier, and staff of the same temple whose assignment has no print permission (a gate verifier, a ticketing supervisor).
  const outsiders = [w.cashier.b, await w.h.signIn(demoLogin, 'gate-verifier@temple-a'), await w.h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a')];
  for (const [i, who] of outsiders.entries()) {
    const r = await w.h.request('/v1/ticketing/prints', who, body('journey-outsider-' + i));
    assert.deepEqual([r.status, r.json().error], [403, 'permission_denied'], 'outsider ' + i);
  }
  // Same temple, but out of scope at the counter: a station that is not a counter, or a counter without a printer.
  const noCounter = await w.h.signIn(demoSecondCounter, 'cashier@temple-a@counter-99');
  assert.equal((await w.h.request('/v1/ticketing/prints', noCounter, body('journey-outsider-3'))).json().error, 'counter_not_assigned');
  const noPrinter = await w.h.signIn(demoSecondCounter, 'cashier@temple-a@counter-03');
  assert.equal((await w.h.request('/v1/ticketing/prints', noPrinter, { ...body('journey-outsider-4'), printer: 'syn-printer-03' })).json().error, 'printer_not_assigned');
  assert.equal(w.h.printStore.ticketsById.size, 0);
  const denials = (await w.h.events()).filter(e => e.action === 'ticketing.ticket.print' && e.outcome === 'denied');
  assert.equal(denials.length, 5);
  assert.equal((await w.h.stepUp(w.cashier.a, 'print:syn-counter-01')).status, 200);
  assert.equal((await w.h.request('/v1/ticketing/prints', w.cashier.a, body('journey-insider-0'))).status, 201);
});

test('reprint: needs a recorded reason and independent supervisor approval, and carries a DUPLICATE/REPRINT mark [RN-18.8-numbering]', async () => {
  const { w, tickets: [ticket] } = await printed(2);
  const { h } = w;
  const supervisor = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  assert.equal((await h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: ticket.id })).json().error, 'reason_required');
  const request = (await h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: ticket.id, reason: 'Ticket damaged by rain' })).json().request;
  assert.equal(h.printStore.ticketsById.get(ticket.id)!.copy, 1, 'a request alone changes nothing');
  assert.equal((await h.request('/v1/ticketing/reprints/decide', supervisor, { request: request.id, decision: 'approve' })).status, 200);
  const approval = (await h.events()).filter(e => e.action === 'ticketing.ticket.reprint.approve').at(-1)!;
  assert.deepEqual([approval.detail?.reason, approval.detail?.requestedBy], ['Ticket damaged by rain', request.requestedBy]);
  assert.notEqual(approval.actor, request.requestedBy, 'approved by a different person');
  assert.match(String(approval.detail?.authorityReference), /^SYN-AUTH-ticketing-supervisor-ticket\.reprint\.approve$/);
  const duplicate = await h.request('/v1/ticketing/reprints/print', w.cashier.a, { request: request.id, printer: 'syn-printer-01' });
  assert.equal(duplicate.status, 201, duplicate.text);
  const page = h.testPrinter.latest(duplicate.json().job.id)!.document;
  assert.match(page, /data-watermark/);
  assert.match(page, /DUPLICATE · copy 2/);
  const verify = async (qr: string) => (await h.request(`/v1/public/temples/${w.code('a')}/receipts/verify?qr=${encodeURIComponent(qr)}`)).json();
  assert.equal((await verify(ticket.qr)).reason, 'superseded');
  assert.equal((await verify(h.printStore.ticketsById.get(ticket.id)!.qr)).ticket.duplicate, true);
});

test('reprint: the operator cannot approve their own reprint [RN-18.11-identity; ENG-two-person-sensitive-changes]', async () => {
  const { w, tickets: [ticket] } = await printed(1);
  const { h } = w;
  const request = (await h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: ticket.id, reason: 'Ticket damaged by rain' })).json().request;
  // The same person switches to their own supervisor assignment: refused, audited, nothing changes.
  const self = await h.signIn(demoLogin, 'ticketing-supervisor@temple-a');
  const r = await h.request('/v1/ticketing/reprints/decide', self, { request: request.id, decision: 'approve' });
  assert.deepEqual([r.status, r.json().error], [403, 'self_approval_refused']);
  assert.ok((await h.events()).some(e => e.action === 'ticketing.ticket.reprint.decide' && e.outcome === 'denied' && e.reason === 'self_approval_refused'));
  assert.deepEqual([h.printStore.ticketsById.get(ticket.id)!.copy, h.printStore.reprintsById.get(request.id)!.status], [1, 'pending']);
});
test('gate verification: a valid ticket admits once; a reused, refunded or other-temple ticket is refused [RN-18.9-qr]', async () => {
  const { w, tickets: [t1, t2] } = await printed(2, { gate: true });
  const { h } = w;
  await w.capture('b', await w.order('b', (await w.hold('b', 1)).id));
  const [rb] = w.receipts('b');
  h.advance(61_000);
  assert.equal((await h.stepUp(w.cashier.b, 'print:syn-counter-01')).status, 200);
  await h.request('/v1/ticketing/prints', w.cashier.b, { receipt: rb.id, count: 1, requestKey: 'journey-print-b-01', printer: 'syn-printer-01' });
  const tb = [...h.printStore.ticketsById.values()].find(t => t.receiptId === rb.id)!;
  const gate = await h.signIn(demoLogin, 'gate-verifier@temple-a');
  w.toWindow();   // inside the booked slot (06:00–07:00 IST)
  const scan = async (qr: string) => (await h.request('/v1/admission/scan', gate, { qr, deviceId: 'journey-gate-01' })).json();
  assert.equal((await scan(t1.qr)).outcome, 'admitted');
  assert.equal((await scan(t1.qr)).reason, 'already_admitted');
  (h.printStore.ticketsById.get(t2.id) as { status?: string }).status = 'refunded';   // synthetic state; the refund slice sets it
  assert.equal((await scan(t2.qr)).reason, 'refunded');
  assert.equal((await scan(tb.qr)).reason, 'foreign_temple');
  assert.equal((await scan(w.receipts('a')[0].qr)).reason, 'receipt_not_admission');
  const outcomes = (await h.events()).filter(e => e.action === 'ticketing.admission.redeem').map(e => e.outcome + ':' + (e.reason ?? ''));
  assert.deepEqual(outcomes, ['allowed:', 'denied:already_admitted', 'denied:refunded', 'denied:foreign_temple', 'denied:receipt_not_admission']);
});

test('gate verification: offline gate scans replay in order and are flagged for scrutiny [RN-18.10-tamper-evident-log]', async () => {
  const { w, tickets: [t1, t2] } = await printed(2, { gate: true });
  const { h } = w;
  const gate = await h.signIn(demoLogin, 'gate-verifier@temple-a');
  w.toWindow(40 * 60_000);   // replayed at 06:40 IST; the queued scans below were made from 06:10 inside the window
  const at = (m: number) => new Date(h.clock().getTime() - m * 60_000).toISOString();
  const scans = [{ scanId: 'journey-off-02', seq: 2, qr: t2.qr, scannedAt: at(20) }, { scanId: 'journey-off-01', seq: 1, qr: t1.qr, scannedAt: at(30) },
    { scanId: 'journey-off-03', seq: 3, qr: t1.qr, scannedAt: at(11) }];   // more than 10 minutes before the replay: late
  assert.equal((h.printStore.ticketsById.get(t1.id) as { admittedAt?: string }).admittedAt, undefined, 'nothing admitted while offline');
  const replay = signedReplay(h);   // offline scans are confirmed only through an enrolled gate device's signed batch
  const results = (await replay('a', gate, 'journey-gate-device', scans)).json().results;
  assert.deepEqual(results.map((r: { seq: number; outcome: string }) => r.seq + ':' + r.outcome), ['1:admitted', '2:admitted', '3:refused']);
  assert.ok(results.every((r: { flags: string[] }) => r.flags.includes('offline') && r.flags.includes('late_replay')));
  const again = (await replay('a', gate, 'journey-gate-device', scans)).json().results;
  assert.ok(again.every((r: { replayed: boolean }) => r.replayed), 'idempotent');
  const audited = (await h.events()).filter(e => e.action === 'ticketing.admission.redeem');
  assert.equal(audited.length, 3);
  assert.ok(audited.every(e => e.detail?.mode === 'offline' && (e.detail?.flags as string[]).includes('late_replay')));
  assert.ok((await verifyChain(await h.evidence.all())).ok, 'the evidence chain verifies');
});
test('refund/settlement: a refund is approved independently and reconciles to the counter, shift and day statements [RN-18.16-18-reconciliation]', async () => {
  const { w, receipt, tickets: [t1] } = await printed(2);
  const { h } = w;
  const order = [...h.bookingStore.orders.values()].find(o => o.receiptId === receipt.id)!;
  h.advance(61_000);
  const self = await h.signIn(demoLogin, 'executive-officer@temple-a');   // the same person as the requesting cashier
  const accountant = await h.signIn(demoLogin, 'accountant@temple-a');
  const gate = await h.signIn(demoLogin, 'gate-verifier@temple-a');
  const refund = (await h.request('/v1/refunds/request', w.cashier.a, { order: order.id, reason: 'Devotee cannot attend' })).json().refund;
  const approver = await checkTicketRefund(h, refund.id);   // the finance approver checks; the EO (a different person) decides
  assert.equal((await h.request('/v1/refunds/decide', self, { refund: refund.id, decision: 'approve' })).json().error, 'self_approval_refused');
  assert.equal((await h.request('/v1/refunds/decide', approver, { refund: refund.id, decision: 'approve' })).json().refund.status, 'refunded');
  assert.equal((await h.request('/v1/admission/scan', gate, { qr: t1.qr, deviceId: 'journey-refund-gate' })).json().reason, 'refunded');
  const report = await h.refunds.reconcile(accountant.split('=')[1], {});
  const row = report.byDayCounterShift.find(r => r.key.split('|')[1] === order.counter && r.key.split('|')[2] === order.shift)!;
  assert.deepEqual([row.gross, row.refunds, row.net], [order.amountMinor, order.amountMinor, 0]);
  assert.deepEqual([report.checks.collectionsMatchPayments, report.checks.refundsMatchPayouts], [true, true]);
  assert.deepEqual(report.exceptions.refundsCompleted.map(r => r.id), [refund.id]);
});
test('lineage: every step above is reconstructable by an auditor from the evidence chain and reaches the mart without duplicates [RN-18.23-audit-trail; ENG-outbox-lineage]', async () => {
  const { w, receipt, tickets: [t1, t2] } = await printed(2, { gate: true });
  const { h } = w;
  const supervisor = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  const gate = await h.signIn(demoLogin, 'gate-verifier@temple-a');
  const order = [...h.bookingStore.orders.values()].find(o => o.receiptId === receipt.id)!;
  // A second booking of the same slot, booked and printed before the slot starts; it is admitted later, inside the window.
  await w.capture('a', await w.order('a', (await w.hold('a', 1)).id));
  const admittedReceipt = w.receipts('a').find(x => x.id !== receipt.id)!;
  assert.equal((await h.request('/v1/ticketing/prints', w.cashier.a, { receipt: admittedReceipt.id, count: 1, requestKey: 'journey-lineage-admit', printer: 'syn-printer-01' })).status, 201);
  // A refused print (wrong printer), a reprint with independent approval, gate scans allowed and refused, a refund refused then approved.
  assert.equal((await h.request('/v1/ticketing/prints', w.cashier.a, { receipt: receipt.id, count: 1, requestKey: 'journey-lineage-over', printer: 'syn-printer-01' })).json().error, 'print_cap_reached');
  const reprint = (await h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: t1.id, reason: 'Ticket damaged by rain' })).json().request;
  assert.equal((await h.request('/v1/ticketing/reprints/decide', supervisor, { request: reprint.id, decision: 'approve' })).status, 200);
  assert.equal((await h.request('/v1/ticketing/reprints/print', w.cashier.a, { request: reprint.id, printer: 'syn-printer-01' })).status, 201);
  const scan = async (qr: string) => (await h.request('/v1/admission/scan', gate, { qr, deviceId: 'journey-lineage-gate' })).json();
  assert.equal((await scan(t1.qr)).reason, 'superseded');
  h.advance(61_000);
  const self = await h.signIn(demoLogin, 'executive-officer@temple-a');   // the same person as the requesting cashier
  const refund = (await h.request('/v1/refunds/request', w.cashier.a, { order: order.id, reason: 'Devotee cannot attend' })).json().refund;
  const approver = await checkTicketRefund(h, refund.id);   // the finance approver checks; the EO (a different person) decides
  assert.equal((await h.request('/v1/refunds/decide', self, { refund: refund.id, decision: 'approve' })).json().error, 'self_approval_refused');
  assert.equal((await h.request('/v1/refunds/decide', approver, { refund: refund.id, decision: 'approve' })).json().refund.status, 'refunded');
  assert.equal((await scan(h.printStore.ticketsById.get(t1.id)!.qr)).reason, 'refunded');
  assert.equal((await scan(t2.qr)).reason, 'refunded');
  // The second booking is admitted inside its booked window, then a refund is refused under the default "no refund after admission" policy.
  w.toWindow();
  const admittedTicket = [...h.printStore.ticketsById.values()].find(t => t.receiptId === admittedReceipt.id)!;
  assert.equal((await scan(admittedTicket.qr)).outcome, 'admitted');
  assert.equal((await scan(admittedTicket.qr)).reason, 'already_admitted');
  const admittedOrder = [...h.bookingStore.orders.values()].find(o => o.receiptId === admittedReceipt.id)!;
  assert.equal((await h.request('/v1/refunds/request', w.cashier.a, { order: admittedOrder.id, reason: 'Changed plans' })).json().error, 'ticket_already_admitted');

  // Delivery to the mart is interrupted part way, resumed, then fully replayed: no event is missing or counted twice.
  assert.equal((await h.request('/v1/dev/mart/forward', w.cashier.a, { failNext: 0 })).status, 200);
  const before = h.mart.rows.size;
  await h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: t2.id, reason: 'After refund' });   // one more (refused) event
  assert.ok((await h.request('/v1/dev/mart/forward', w.cashier.a, { failNext: 2 })).json().pending > 0, 'interrupted delivery leaves events pending');
  assert.equal((await h.request('/v1/dev/mart/forward', w.cashier.a, {})).json().pending, 0, 'resumed');
  assert.ok((await h.request('/v1/dev/mart/replay', w.cashier.a, {})).json().replayMarked > before);
  assert.equal((await h.request('/v1/dev/mart/forward', w.cashier.a, {})).json().pending, 0, 'replayed');
  const all = await h.evidence.all();
  const delivered = reconcileMart(all, [...h.mart.rows.values()]);
  assert.deepEqual([delivered.missing.length, delivered.altered.length, h.mart.rows.size], [0, 0, all.length]);
  assert.ok(h.mart.arrivals.length > h.mart.rows.size, 'the replay re-sent rows; the mart kept one per event');

  // The auditor of temple A traces the receipt from catalogue and tariff approval to settlement, refusals included.
  const auditor = await h.signIn(demoLogin, 'auditor@temple-a');
  const r = await h.request('/v1/audit/lineage?receipt=' + encodeURIComponent(receipt.number), auditor);
  assert.equal(r.status, 200, r.text);
  const { trace, chainOk, totals } = r.json();
  assert.equal(chainOk, true);
  const actions = trace.steps.map((s: { action: string; outcome: string }) => s.action + ':' + s.outcome);
  for (const step of ['ticketing.offering.approve:allowed', 'ticketing.tariff.approve:allowed', 'ticketing.slot.create:allowed', 'ticketing.hold.create:allowed',
    'ticketing.order.create:allowed', 'payment.callback:allowed', 'ticketing.receipt.issue:allowed', 'ticketing.ticket.print:allowed', 'ticketing.ticket.print:denied',
    'ticketing.ticket.reprint.approve:allowed', 'ticketing.admission.redeem:denied', 'refund.decide:denied', 'refund.process:allowed'])
    assert.ok(actions.includes(step), step + ' in ' + actions.join(', '));
  assert.deepEqual(['catalogue', 'tariff', 'slot', 'booking', 'payment', 'print', 'reprint', 'gate', 'refund', 'settlement'].filter(s => !trace.stages.includes(s)), []);
  assert.ok(trace.refused >= 5);
  assert.ok(!actions.includes('ticketing.admission.redeem:allowed'), 'the other booking of the same slot is not pulled in');
  assert.ok(trace.allIntact && trace.steps.every((s: { inMart: boolean }) => s.inMart));
  assert.deepEqual(trace.mart, { missing: 0, altered: 0, consistent: true });
  assert.equal(totals.matches, true);
  assert.ok(!JSON.stringify(trace).includes('syn-temple-b'));
  const second = (await h.request('/v1/audit/lineage?receipt=' + encodeURIComponent(admittedReceipt.number), auditor)).json().trace;
  const secondActions = second.steps.map((s: { action: string; outcome: string; reason: string | null }) => s.action + ':' + s.outcome + ':' + (s.reason ?? ''));
  for (const step of ['ticketing.admission.redeem:allowed:', 'ticketing.admission.redeem:denied:already_admitted', 'refund.request:denied:ticket_already_admitted'])
    assert.ok(secondActions.includes(step), step + ' in ' + secondActions.join(', '));
  assert.ok(!second.steps.some((s: { record: string }) => s.record === refund.id), 'the traces of two bookings do not bleed into each other');
  // Settlement: the ledger holds one collection and one payout for this order, equal and opposite.
  const ledger = [...h.bookingStore.ledger.values()].filter(e => e.orderId === order.id);
  assert.deepEqual(ledger.map(e => e.kind).sort(), ['collection', 'refund']);
  // Another temple's auditor cannot trace it; a cashier cannot read lineage at all.
  assert.equal((await h.request('/v1/audit/lineage?receipt=' + encodeURIComponent(receipt.number), await h.signIn(demoLogin, 'auditor@temple-b'))).status, 404);
  assert.equal((await h.request('/v1/audit/lineage?receipt=' + encodeURIComponent(receipt.number), w.cashier.a)).status, 403);
});

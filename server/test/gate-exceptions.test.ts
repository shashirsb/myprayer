// Supervised gate exceptions and quarantined batches (docs/modules/gate-exceptions.md). Only an otherwise valid ticket outside its booked
// window can be excepted; a separate authorized approver of the same temple and gate decides; approval rechecks the ticket and consumes the
// admission atomically. A revoked device's batches are quarantined evidence only; resolving one never admits. Synthetic data only.
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import { demoFinanceApprover, demoLogin, demoSecondCounter, demoTicketingSupervisor } from '../dev/demo.ts';
import { batchMessage } from '../src/gate-devices.ts';
import { makeAdmission } from '../src/admission.ts';
import { assignmentFor } from '../dev/roster.ts';
import { bookingWorld } from './booking-world.ts';
import type { T } from './booking-world.ts';
import { checkTicketRefund, refundEo } from './refund-steps.ts';

async function world() {
  const w = await bookingWorld({ capacity: 60, gate: true });
  const { h } = w;
  h.advance(61_000);
  const gate = { a: await h.signIn(demoLogin, 'gate-verifier@temple-a'), b: await h.signIn(demoLogin, 'gate-verifier@temple-b') };
  const self = await h.signIn(demoLogin, 'ticketing-supervisor@temple-a');   // the same person as the gate requester
  const support = await h.signIn(demoLogin, 'device-support@temple-a');
  h.advance(61_000);
  const approver = { a: await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a'), b: await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-b') };
  const otherGateApprover = await h.signIn(demoSecondCounter, 'ticketing-supervisor@temple-a@gate-02');
  const otherGate = await h.signIn(demoSecondCounter, 'gate-verifier@temple-a@gate-02');   // gate staff of the same temple at another gate
  let k = 0;
  const tickets = async (t: T, quantity = 1) => {
    const order = await w.order(t, (await w.hold(t, quantity)).id);
    await w.capture(t, order);
    const receipt = [...h.bookingStore.receiptsById.values()].find(r => r.orderId === order.id)!;
    assert.equal((await h.stepUp(w.cashier[t], 'print:syn-counter-01')).status, 200);
    assert.equal((await h.request('/v1/ticketing/prints', w.cashier[t], { receipt: receipt.id, count: quantity, requestKey: 'gx-' + (++k) + t + '-print', printer: 'syn-printer-01' })).status, 201);
    return { receipt, order, list: [...h.printStore.ticketsById.values()].filter(x => x.receiptId === receipt.id).sort((a, b) => a.index - b.index) };
  };
  let s = 0;
  const scan = (qr: string, who = gate.a) => h.request('/v1/admission/scan', who, { qr, scanId: 'gx-scan-' + String(++s).padStart(6, '0'), deviceId: 'gx-gate-device' });
  const request = (qr: string, reason: string | undefined = 'Elderly devotee arrived early with family', who = gate.a) => h.request('/v1/admission/exceptions', who, { qr, ...(reason ? { reason } : {}) });
  const decide = (exception: string, who: string, decision: 'approve' | 'reject' = 'approve', note?: string) => h.request('/v1/admission/exceptions/decide', who, { exception, decision, ...(note ? { note } : {}) });
  const ticket = (id: string) => h.printStore.ticketsById.get(id)! as ReturnType<typeof h.printStore.ticketsById.get> & { admittedAt?: string; status?: string };
  const admitted = (id: string) => [...h.admissionStore.scans.values()].filter(x => x.ticketId === id && x.outcome === 'admitted');
  const window = () => { const slot = w.slotOf(w.slot.a); return { opensAt: Date.parse(slot.startsAt), closesAt: Date.parse(`${slot.date}T${slot.end}:00+05:30`) }; };
  const events = async (action: string) => (await h.events()).filter(e => e.action === action);
  return { ...w, gate, self, support, approver, otherGateApprover, otherGate, tickets, scan, request, decide, ticket, admitted, window, events };
}

test('exception: a ticket refused only for its booked slot is requested with a reason, approved by a separate approver, and admitted once; audited', async () => {
  const w = await world();
  const { list: [t1] } = await w.tickets('a', 1);
  assert.equal((await w.scan(t1.qr)).json().reason, 'too_early', '04:02 IST, slot 06:00–07:00');
  assert.equal((await w.request(t1.qr, '')).json().error, 'reason_required');
  const requested = await w.request(t1.qr);
  const queuePage = async (cookie:string) => (await w.h.request('/temple/gate/exceptions',cookie)).text;
  assert.ok((await queuePage(w.approver.a)).includes('data-form="exception-approve"'));
  assert.ok(!(await queuePage(w.otherGateApprover)).includes('data-form="exception-approve"'));
  assert.ok(!(await queuePage(w.self)).includes('data-form="exception-approve"'));
  assert.equal(requested.status, 201, requested.text);
  const e = requested.json().exception;
  assert.deepEqual([e.status, e.windowState, e.gate, e.ticketNumber], ['pending', 'too_early', 'syn-counter-01', t1.number]);
  assert.equal(w.ticket(t1.id).admittedAt, undefined, 'a request admits nobody');
  assert.equal((await w.request(t1.qr)).json().error, 'exception_pending', 'one pending request per ticket');
  const approved = await w.decide(e.id, w.approver.a, 'approve', 'Family with an elderly devotee');
  assert.equal(approved.status, 200, approved.text);
  assert.deepEqual([approved.json().exception.status, approved.json().drawerUrl], ['approved', '/temple/gate/exceptions']);
  assert.ok(w.ticket(t1.id).admittedAt, 'admitted at decision time');
  const [scan] = w.admitted(t1.id);
  assert.deepEqual([scan.mode, scan.gate, scan.flags], ['exception', 'syn-counter-01', ['supervised_exception', 'too_early']]);
  // The ticket is now used: a normal scan inside the window reports it as used.
  w.toWindow();
  assert.equal((await w.scan(t1.qr)).json().reason, 'already_admitted');
  assert.equal(w.admitted(t1.id).length, 1);
  // Evidence: request, decision (with the approver's authority) and the admission itself.
  const req = (await w.events('ticketing.admission.exception.request')).find(x => x.outcome === 'allowed')!;
  const [dec] = await w.events('ticketing.admission.exception.decide');
  assert.deepEqual([req.outcome, req.record, req.detail?.reason], ['allowed', e.id, 'Elderly devotee arrived early with family']);
  assert.deepEqual([dec.outcome, dec.record, dec.detail?.requestedBy, typeof dec.detail?.authorityReference], ['allowed', e.id, req.actor, 'string']);
  assert.notEqual(dec.actor, req.actor);
  const redeem = (await w.events('ticketing.admission.redeem')).find(x => x.detail?.exceptionId === e.id)!;
  assert.deepEqual([redeem.outcome, redeem.detail?.mode], ['allowed', 'exception']);
  // The drawer lists it for approvers and gate staff.
  const page = (await w.h.request('/temple?area=admission&view=exceptions', w.approver.a)).text;
  assert.match(page, new RegExp(`data-exception="${e.id}" data-exception-status="approved"`));
  assert.match((await w.h.request('/temple?area=admission&view=exceptions', w.gate.a)).text, /Gate exceptions/);
});

test('eligibility: refunded, used, superseded, invalid, receipt and other-temple tickets cannot be excepted; inside the window there is nothing to except', async () => {
  const w = await world();
  const { receipt, list: [t1, t2, t3, t4] } = await w.tickets('a', 4);
  const { list: [tb] } = await w.tickets('b', 1);
  (w.h.printStore.ticketsById.get(t1.id) as { status?: string }).status = 'refunded';   // synthetic refunded state
  const req = (await w.h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: t2.id, reason: 'Torn at the gate queue' })).json().request;
  assert.equal((await w.h.request('/v1/ticketing/reprints/decide', w.approver.a, { request: req.id, decision: 'approve' })).status, 200);
  const cases: [string, string][] = [[t1.qr, 'refunded'], [t2.qr, 'superseded'], [receipt.qr, 'receipt_not_admission'], [tb.qr, 'foreign_temple'], ['not-a-ticket', 'invalid_code'],
    [t3.qr.slice(0, -2) + 'AA', 'invalid_code']];
  for (const [qr, reason] of cases) assert.deepEqual([(await w.request(qr)).status, (await w.request(qr)).json().error], [409, reason], reason);
  // Inside the window: scan normally.
  w.toWindow();
  assert.equal((await w.request(t3.qr)).json().error, 'within_window');
  assert.equal((await w.scan(t3.qr)).json().outcome, 'admitted');
  w.h.freeze(w.window().closesAt + 60_000);
  assert.equal((await w.request(t3.qr)).json().error, 'already_admitted', 'used, even though now outside the window');
  assert.equal((await w.request(t4.qr)).status, 201, 'after the slot, a valid unused ticket can be excepted');
  const denied = (await w.events('ticketing.admission.exception.request')).filter(e => e.outcome === 'denied').map(e => e.reason);
  for (const r of ['refunded', 'superseded', 'receipt_not_admission', 'foreign_temple', 'invalid_code', 'within_window', 'already_admitted']) assert.ok(denied.includes(r), r);
  // The foreign refusal names nothing of temple B's ticket.
  assert.ok((await w.events('ticketing.admission.exception.request')).every(e => e.institution === 'syn-temple-a' && !JSON.stringify(e).includes(tb.number)));
});

test('roles and scope: the requester, gate staff, cashiers, another temple and an approver bound to another gate cannot decide; rejection needs a reason; repeat and concurrent approvals decide once; requests expire', async () => {
  const w = await world();
  const { list: [t1, t2, t3] } = await w.tickets('a', 3);
  const e1 = (await w.request(t1.qr)).json().exception;
  const tries: [string, string, number, string][] = [
    ['requester (same person, supervisor role)', w.self, 403, 'self_approval_refused'],
    ['gate staff', w.gate.a, 403, 'permission_denied'],
    ['cashier', w.cashier.a, 403, 'permission_denied'],
    ['another temple\'s supervisor', w.approver.b, 404, 'not_found'],
    ['supervisor bound to another gate', w.otherGateApprover, 403, 'gate_scope_mismatch'],
  ];
  for (const [who, session, status, error] of tries) {
    const r = await w.decide(e1.id, session);
    assert.deepEqual([r.status, r.json().error], [status, error], who);
  }
  assert.equal(w.ticket(t1.id).admittedAt, undefined);
  assert.equal((await w.decide(e1.id, w.approver.a, 'reject')).json().error, 'reason_required');
  const rejected = await w.decide(e1.id, w.approver.a, 'reject', 'Slot is for a different day');
  assert.deepEqual([rejected.status, rejected.json().exception.status], [200, 'rejected']);
  assert.equal((await w.decide(e1.id, w.approver.a)).json().error, 'exception_already_decided', 'repeat');
  assert.equal(w.ticket(t1.id).admittedAt, undefined);
  // Five concurrent approvals of one request: one admission.
  const e2 = (await w.request(t2.qr)).json().exception;
  const burst = await Promise.all(Array.from({ length: 5 }, () => w.decide(e2.id, w.approver.a)));
  assert.deepEqual(burst.map(r => r.status).sort(), [200, 409, 409, 409, 409]);
  assert.ok(burst.filter(r => r.status === 409).every(r => r.json().error === 'exception_already_decided'));
  assert.equal(w.admitted(t2.id).length, 1);
  // Expiry: undecided after 30 minutes, the request expires and a new one can be made.
  const e3 = (await w.request(t3.qr)).json().exception;
  w.h.advance(30 * 60_000 + 1);
  assert.equal((await w.decide(e3.id, w.approver.a)).json().error, 'exception_expired');
  assert.equal(w.ticket(t3.id).admittedAt, undefined);
  assert.equal((await w.request(t3.qr)).status, 201, 'a new request after expiry');
  const denied = (await w.events('ticketing.admission.exception.decide')).filter(e => e.outcome === 'denied').map(e => e.institution + ':' + e.reason);
  for (const r of ['syn-temple-a:self_approval_refused', 'syn-temple-a:permission_denied', 'syn-temple-b:not_found', 'syn-temple-a:gate_scope_mismatch', 'syn-temple-a:reason_required',
    'syn-temple-a:exception_already_decided', 'syn-temple-a:exception_expired']) assert.ok(denied.includes(r), r + ' in ' + denied.join(','));
});

test('races: approval vs a normal scan at the window opening, vs refund approval, vs reprint approval — never two admissions, never admitted and refunded, never a superseded copy admitted', async () => {
  const w = await world();
  const late = (ms: number) => new Promise(r => setTimeout(r, ms));
  // Book and print everything before the slot starts (holds close at the start).
  const book = async (n: number) => { const out = []; for (let i = 0; i < n; i++) out.push(await w.tickets('a', 1)); return out; };   // one face check at a time
  const scanRace = await book(4), refundRace = await book(4), reprintRace = await book(2);
  w.h.freeze(w.window().opensAt - 10 * 60_000);   // requested 10 minutes before the slot opens (requests expire after 30 minutes)
  const exceptionsFor = async (list: typeof scanRace) => Promise.all(list.map(async x => (await w.request(x.list[0].qr)).json().exception.id as string));
  const scanIds = await exceptionsFor(scanRace), refundIds = await exceptionsFor(refundRace), reprintIds = await exceptionsFor(reprintRace);
  const orders = new Set<string>();
  // 1. At the opening instant the gate scans the ticket normally while the approver approves: exactly one admission.
  w.h.freeze(w.window().opensAt);
  for (let i = 0; i < scanRace.length; i++) {
    const t = scanRace[i].list[0];
    const [scanned, approved] = await Promise.all([i % 2 ? late(15).then(() => w.scan(t.qr)) : w.scan(t.qr), i % 2 ? w.decide(scanIds[i], w.approver.a) : late(15).then(() => w.decide(scanIds[i], w.approver.a))]);
    assert.equal(w.admitted(t.id).length, 1, 'one admission');
    if (scanned.json().outcome === 'admitted') { orders.add('scan-first'); assert.deepEqual([approved.status, approved.json().error], [409, 'already_admitted']); assert.equal(w.h.admissionStore.exceptionsById.get(scanIds[i])!.status, 'void'); }
    else { orders.add('approval-first'); assert.deepEqual([scanned.json().reason, approved.json().exception.status], ['already_admitted', 'approved']); }
  }
  assert.deepEqual([...orders].sort(), ['approval-first', 'scan-first']);
  // 2. Refund approval vs exception approval: never both.
  const finance = await refundEo(w.h);   // the EO approves refunds once the finance approver has checked them
  orders.clear();
  for (let i = 0; i < refundRace.length; i++) {
    const { order, list: [t] } = refundRace[i];
    const refund = (await w.h.request('/v1/refunds/request', w.cashier.a, { order: order.id, reason: 'Devotee cannot stay' })).json().refund;
    await checkTicketRefund(w.h, refund.id);
    const [approved, refunded] = await Promise.all([i % 2 ? late(15).then(() => w.decide(refundIds[i], w.approver.a)) : w.decide(refundIds[i], w.approver.a),
      i % 2 ? w.h.request('/v1/refunds/decide', finance, { refund: refund.id, decision: 'approve' }) : late(15).then(() => w.h.request('/v1/refunds/decide', finance, { refund: refund.id, decision: 'approve' }))]);
    const state = w.ticket(t.id);
    assert.ok(!(state.admittedAt && state.status === 'refunded'), 'never both');
    if (approved.status === 200) { orders.add('exception-first'); assert.equal(refunded.json().error, 'ticket_already_admitted'); }
    else { orders.add('refund-first'); assert.equal(approved.json().error, 'refunded'); assert.equal(w.admitted(t.id).length, 0); }
  }
  assert.deepEqual([...orders].sort(), ['exception-first', 'refund-first']);
  // 3. Reprint approval vs exception approval: the exception names copy 1; once copy 2 exists it is void; once admitted, no reprint.
  const [r0, r1] = reprintRace.map(x => x.list[0]);
  const req0 = (await w.h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: r0.id, reason: 'Damaged in the rain' })).json().request;
  assert.equal((await w.h.request('/v1/ticketing/reprints/decide', w.approver.a, { request: req0.id, decision: 'approve' })).status, 200);
  assert.equal((await w.decide(reprintIds[0], w.approver.a)).json().error, 'superseded');
  assert.equal(w.admitted(r0.id).length, 0);
  assert.equal(w.h.admissionStore.exceptionsById.get(reprintIds[0])!.voidReason, 'superseded');
  assert.equal((await w.decide(reprintIds[1], w.approver.a)).status, 200);
  const req1 = await w.h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: r1.id, reason: 'Damaged in the rain' });
  assert.equal(req1.json().error, 'ticket_already_admitted');
  // Every void decision is evidenced with its reason.
  const voided = (await w.events('ticketing.admission.exception.decide')).filter(e => e.outcome === 'denied').map(e => e.reason);
  for (const r of ['already_admitted', 'refunded', 'superseded']) assert.ok(voided.includes(r), r);
});

test('quarantine: a revoked device\'s signed batch is kept as evidence only; staff resolve it with a reason; nothing is admitted until a fresh scan at a trusted gate', async () => {
  const w = await world();
  const { list: [t1, t2] } = await w.tickets('a', 2);
  // Enroll a device, then revoke it.
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const code = (await w.h.request('/v1/gate-devices/codes', w.support, { gate: 'syn-counter-01', name: 'Lost tablet' })).json().code;
  const device = (await w.h.request('/v1/gate-devices/enroll', w.gate.a, { code, publicKey: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y } })).json().device;
  assert.equal((await w.h.request('/v1/gate-devices/revoke', w.approver.a, { device: device.id, reason: 'Tablet lost' })).status, 200);
  w.toWindow();
  const scans = [t1, t2].map((t, i) => ({ scanId: 'gx-off-' + String(i + 1).padStart(6, '0'), seq: i + 1, qr: t.qr, scannedAt: new Date(w.h.clock().getTime() - 60_000).toISOString() }));
  const batch = { institution: 'syn-temple-a', gate: 'syn-counter-01', deviceId: device.id, batchId: 'gx-batch-000001', batchSeq: 1, scans };
  const signature = sign('sha256', Buffer.from(batchMessage(batch)), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  const r = await w.h.request('/v1/admission/batches', w.gate.a, { batch, signature });
  assert.deepEqual([r.status, r.json().error], [403, 'device_revoked']);
  assert.deepEqual([w.admitted(t1.id).length, w.admitted(t2.id).length], [0, 0], 'nothing decided');
  const [q] = [...w.h.gateDeviceStore.quarantines.values()];
  assert.deepEqual([q.status, q.scans.map(s => s.ticketNumber)], ['quarantined', [t1.number, t2.number]]);
  assert.ok(!JSON.stringify(q).includes(t1.qr) && !JSON.stringify(q).includes(t2.qr), 'no raw ticket codes kept');
  // A resend is the same record; a forged batch claiming the revoked device is not evidence.
  await w.h.request('/v1/admission/batches', w.gate.a, { batch, signature });
  assert.equal(w.h.gateDeviceStore.quarantines.size, 1);
  const forged = await w.h.request('/v1/admission/batches', w.gate.a, { batch: { ...batch, batchId: 'gx-batch-000002' }, signature });
  assert.equal(forged.json().error, 'invalid_signature');
  assert.equal(w.h.gateDeviceStore.quarantines.size, 1);
  // Gate staff at the device's gate clear the device's pending scans, with a reason: audited, admits nobody, does not resolve the record.
  const clear = (who: string, body: object) => w.h.request('/v1/gate-devices/quarantine/clear', who, { device: device.id, batch: batch.batchId, ...body });
  assert.equal((await clear(w.gate.a, {})).json().error, 'reason_required');
  assert.equal((await clear(w.otherGate, { reason: 'Not my gate' })).json().error, 'gate_scope_mismatch');
  assert.equal((await clear(w.gate.a, { batch: 'gx-batch-unknown', reason: 'Unknown batch' })).status, 404);
  const cleared = await clear(w.gate.a, { reason: 'Device revoked; visitors sent for a fresh scan' });
  assert.deepEqual([cleared.status, cleared.json().cleared, cleared.json().admission], [200, scans.map(s => s.scanId), 'requires_fresh_scan_at_trusted_gate']);
  assert.equal((await clear(w.gate.a, { reason: 'Clear again' })).json().error, 'already_cleared');
  assert.deepEqual([w.h.gateDeviceStore.quarantines.get(q.id)!.status, w.admitted(t1.id).length], ['quarantined', 0], 'clearing neither resolves nor admits');
  // Resolution: an approver of the temple and gate, with a reason; never admits.
  const resolve = (who: string, reason?: string) => w.h.request('/v1/gate-devices/quarantine/resolve', who, { quarantine: q.id, ...(reason ? { reason } : {}) });
  assert.equal((await resolve(w.approver.a)).json().error, 'reason_required');
  assert.equal((await resolve(w.gate.a, 'Gate staff tries')).status, 403);
  assert.equal((await resolve(w.approver.b, 'Other temple')).status, 404);
  assert.equal((await resolve(w.otherGateApprover, 'Other gate')).json().error, 'gate_scope_mismatch');
  const resolved = await resolve(w.approver.a, 'Visitors redirected to gate 1 for a fresh scan');
  assert.deepEqual([resolved.status, resolved.json().quarantine.status], [200, 'resolved']);
  assert.equal((await resolve(w.approver.a, 'Again')).json().error, 'already_resolved');
  assert.deepEqual([w.admitted(t1.id).length, w.admitted(t2.id).length], [0, 0], 'resolution admits nobody');
  const page = (await w.h.request('/temple?area=admission&view=exceptions', w.approver.a)).text;
  assert.match(page, new RegExp(`data-quarantine-id="${q.id}" data-quarantine-status="resolved"`));
  assert.match(page, /data-local-cleared>Pending scans cleared on the device by [^<]+ · Device revoked; visitors sent for a fresh scan/);
  // A fresh scan of the current ticket at a trusted gate decides normally.
  assert.equal((await w.scan(t1.qr)).json().outcome, 'admitted');
  const audit = (await w.h.events()).filter(e => e.action.startsWith('ticketing.gate_device.')).map(e => e.action.split('.').slice(2).join('.') + ':' + e.outcome + ':' + (e.reason ?? ''));
  for (const x of ['batch:denied:device_revoked', 'batch:denied:invalid_signature', 'quarantine.clear_local:allowed:', 'quarantine.clear_local:denied:reason_required',
    'quarantine.clear_local:denied:gate_scope_mismatch', 'quarantine.clear_local:denied:already_cleared', 'quarantine.resolve:denied:reason_required', 'quarantine.resolve:denied:permission_denied',
    'quarantine.resolve:denied:not_found', 'quarantine.resolve:denied:gate_scope_mismatch', 'quarantine.resolve:allowed:', 'quarantine.resolve:denied:already_resolved'])
    assert.ok(audit.includes(x), x + ' in ' + audit.join(', '));
  const quarantined = (await w.h.events()).find(e => e.reason === 'device_revoked')!;
  assert.equal(quarantined.detail?.quarantineId, q.id);
});

test('scope: an exception carries the temple\'s jurisdiction from the registry, so a supervisor of that temple can approve a request from gate staff whose assignment names none', async () => {
  const w = await world();
  const { list: [t1] } = await w.tickets('a', 1);
  // Gate staff whose assignment carries no jurisdiction (as in the local demo roster), requesting through the same admission service.
  const { jurisdiction: _ignored, ...gateNoJurisdiction } = assignmentFor('gate-verifier', { institution: 'syn-temple-a', jurisdiction: 'syn-dist-1' });
  const actor = { personId: 'syn-gate-without-jurisdiction', assignment: gateNoJurisdiction, synthetic: true };
  const admission = makeAdmission(w.h.admissionStore, w.h.registryStore, { activeActor: async () => actor as never }, { clock: w.h.clock, qrSecret: w.h.bookingSecrets.qrSecret });
  w.h.freeze(w.window().opensAt - 10 * 60_000);
  const e = await admission.requestException('gate-session', { qr: t1.qr, reason: 'Arrived early for a family ritual' });
  assert.equal(e.jurisdiction, w.h.registryStore.temples.get('syn-temple-a')!.jurisdiction, 'the temple\'s jurisdiction, not the requester\'s');
  const approved = await w.decide(e.id, w.approver.a);
  assert.equal(approved.status, 200, approved.text);
  assert.deepEqual([approved.json().exception.status, w.admitted(t1.id).length], ['approved', 1]);
});

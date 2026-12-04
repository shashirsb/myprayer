// Gate redemption: one admission per ticket, atomically; receipt QRs, superseded copies, reused, refunded (synthetic state), foreign and
// invalid codes refused; every outcome audited; concurrent scans and scans racing a reprint approval never admit twice; offline scans are
// pending until the server confirms them on an ordered, idempotent replay with audit flags. Synthetic data only.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { demoLogin, demoTicketingSupervisor } from '../dev/demo.ts';
import { bookingWorld } from './booking-world.ts';
import type { T } from './booking-world.ts';
import { signedReplay } from './signed-replay.ts';

async function gateWorld() {
  const w = await bookingWorld({ capacity: 60, gate: true });
  const { h } = w;
  h.advance(61_000);   // sign-in is throttled to 5 per login per minute; the booking world already used 4
  const gate = { a: await h.signIn(demoLogin, 'gate-verifier@temple-a'), b: await h.signIn(demoLogin, 'gate-verifier@temple-b') };
  const supervisor = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  let k = 0, s = 0;
  // Paid receipt of `quantity`, all originals printed on the counter printer (fresh face check), returned as tickets.
  const tickets = async (t: T, quantity = 1) => {
    const hold = await w.hold(t, quantity);
    const order = await w.order(t, hold.id);
    assert.equal((await w.capture(t, order)).json().outcome, 'booked');
    const receipt = [...h.bookingStore.receiptsById.values()].find(r => r.orderId === order.id)!;
    assert.equal((await h.stepUp(w.cashier[t], 'print:syn-counter-01')).status, 200);
    const printed = await h.request('/v1/ticketing/prints', w.cashier[t], { receipt: receipt.id, count: quantity, requestKey: 'gk-' + (++k) + t + '-print', printer: 'syn-printer-01' });
    assert.equal(printed.status, 201, printed.text);
    return { receipt, list: [...h.printStore.ticketsById.values()].filter(x => x.receiptId === receipt.id).sort((a, b) => a.index - b.index) };
  };
  // Scans in these tests happen inside the booked window: the first one moves the clock there (window tests set the clock themselves).
  const inWindow = () => { if (h.clock().getTime() < Date.parse(w.slotOf(w.slot.a).startsAt)) w.toWindow(); };
  const scan = (t: T, qr: string, scanId = 'scan-online-' + String(++s).padStart(6, '0'), who = gate[t]) =>
    (inWindow(), h.request('/v1/admission/scan', who, { qr, scanId, deviceId: 'gate-device-' + t }));
  // Offline replay goes through an enrolled gate device and a signed batch (one device per label).
  const sendSigned = signedReplay(h);
  const replay = (t: T, scans: object[], deviceId = 'offline-device-' + t) => (inWindow(), sendSigned(t, gate[t], deviceId, scans));
  const reprint = async (ticketId: string, reason = 'Ticket torn at the gate queue') => {
    const request = (await h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: ticketId, reason })).json().request;
    return { request, approve: () => h.request('/v1/ticketing/reprints/decide', supervisor, { request: request.id, decision: 'approve' }) };
  };
  const current = (id: string) => h.printStore.ticketsById.get(id)! as typeof h.printStore.ticketsById extends Map<string, infer V> ? V & { admittedAt?: string; status?: string } : never;
  const admittedScans = (ticketId: string) => [...h.admissionStore.scans.values()].filter(x => x.ticketId === ticketId && x.outcome === 'admitted');
  const events = async () => (await h.events()).filter(e => e.action === 'ticketing.admission.redeem');
  return { ...w, gate, supervisor, tickets, scan, replay, reprint, current, admittedScans, events };
}

test('a ticket admits once: the second scan is refused as already used, an online retry is idempotent, and both outcomes are audited', async () => {
  const w = await gateWorld();
  const { list: [t1, t2] } = await w.tickets('a', 2);
  const first = await w.scan('a', t1.qr, 'scan-first-000001');
  assert.equal(first.status, 200, first.text);
  assert.deepEqual([first.json().outcome, first.json().ticket.number, first.json().ticket.ticket, first.json().ticket.of], ['admitted', t1.number, 1, 2]);
  assert.ok(w.current(t1.id).admittedAt);
  // A network retry of the same scan returns the same decision without a second admission.
  const retry = await w.scan('a', t1.qr, 'scan-first-000001');
  assert.deepEqual([retry.json().outcome, retry.json().replayed], ['admitted', true]);
  assert.deepEqual((await w.scan('a', 'MPT1.garbage.x', 'scan-first-000001')).json().error, 'scan_id_reused');
  const again = await w.scan('a', t1.qr);
  assert.deepEqual([again.json().outcome, again.json().reason], ['refused', 'already_admitted']);
  assert.equal(again.json().firstAdmission.gate, 'syn-counter-01');
  assert.equal(w.admittedScans(t1.id).length, 1);
  assert.equal((await w.scan('a', t2.qr)).json().outcome, 'admitted', 'the other ticket of the receipt admits its own person');
  const audit = await w.events();
  assert.equal(audit.filter(e => e.outcome === 'allowed').length, 2);
  const denied = audit.find(e => e.reason === 'already_admitted')!;
  assert.deepEqual([denied.institution, denied.detail?.ticketNumber, denied.detail?.gate, denied.detail?.mode], ['syn-temple-a', t1.number, 'syn-counter-01', 'online']);
});

test('refusals: a receipt QR, a superseded copy, a refunded ticket (synthetic state), another temple\'s ticket and invalid codes are refused and audited', async () => {
  const w = await gateWorld();
  const { receipt, list: [t1, t2, t3] } = await w.tickets('a', 3);
  const { list: [tb] } = await w.tickets('b', 1);   // booked before the slot starts (holds close at the start)
  const receiptQr = receipt.qr;
  assert.deepEqual([(await w.scan('a', receiptQr)).json().outcome, (await w.scan('a', receiptQr)).json().reason], ['refused', 'receipt_not_admission']);
  // Superseded: the reprint is approved; copy 1 is refused, copy 2 admits.
  const { approve } = await w.reprint(t1.id);
  assert.equal((await approve()).status, 200);
  const old = (await w.scan('a', t1.qr)).json();
  assert.deepEqual([old.reason, old.ticket.copy, old.ticket.duplicate], ['superseded', 1, false], 'reports the scanned copy');
  assert.equal((await w.scan('a', w.current(t1.id).qr)).json().outcome, 'admitted');
  // Refunded (synthetic state, as the refund slice will set it): refused, nothing admitted.
  (w.h.printStore.ticketsById.get(t2.id) as { status?: string }).status = 'refunded';
  assert.equal((await w.scan('a', t2.qr)).json().reason, 'refunded');
  assert.equal(w.current(t2.id).admittedAt, undefined);
  // Another temple's genuine ticket at this gate: refused without looking it up.
  assert.equal((await w.scan('a', tb.qr)).json().reason, 'foreign_temple');
  assert.equal(w.current(tb.id).admittedAt, undefined);
  // Invalid: garbage, a changed signature, a changed payload, a truncated token, another key.
  const [prefix, payload, mac] = t3.qr.split('.');
  const changed = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), c: 2 })).toString('base64url');
  const otherKey = prefix + '.' + payload + '.' + createHmac('sha256', 'x'.repeat(64)).update(prefix + '.' + payload).digest('base64url');
  for (const bad of ['hello', '', [prefix, payload, (mac[0] === 'A' ? 'B' : 'A') + mac.slice(1)].join('.'), [prefix, changed, mac].join('.'), prefix + '.' + payload, otherKey]) {
    assert.equal((await w.scan('a', bad)).json().reason, 'invalid_code', bad.slice(0, 16));
  }
  assert.equal((await w.scan('a', t3.qr)).json().outcome, 'admitted', 'the genuine one still works');
  const reasons = (await w.events()).filter(e => e.outcome === 'denied').map(e => e.reason);
  for (const r of ['receipt_not_admission', 'superseded', 'refunded', 'foreign_temple', 'invalid_code']) assert.ok(reasons.includes(r), r);
  // The foreign refusal is filed under the gate's temple and names nothing of the other temple's ticket.
  const foreign = (await w.events()).find(e => e.reason === 'foreign_temple')!;
  assert.equal(foreign.institution, 'syn-temple-a');
  assert.ok(!JSON.stringify(foreign).includes(tb.number) && !JSON.stringify(foreign).includes(tb.id));
});

test('only gate staff of the temple scan: a cashier or a supervisor cannot redeem, and refusals are audited', async () => {
  const w = await gateWorld();
  const { list: [t1] } = await w.tickets('a', 1);
  for (const who of [w.cashier.a, w.supervisor]) assert.equal((await w.scan('a', t1.qr, undefined, who)).status, 403);
  assert.equal(w.current(t1.id).admittedAt, undefined);
  assert.equal((await w.h.events()).filter(e => e.action === 'ticketing.admission.scan' && e.outcome === 'denied').length, 2);
});

test('concurrent scans of one ticket at two gates admit exactly once', async () => {
  const w = await gateWorld();
  const { list } = await w.tickets('a', 3);
  const second = await w.h.signIn(demoLogin, 'gate-verifier@temple-a');   // same role; a second device id
  w.toWindow();
  for (const t of list) {
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => w.h.request('/v1/admission/scan', i % 2 ? second : w.gate.a,
      { qr: t.qr, scanId: `race-${t.index}-${String(i).padStart(4, '0')}`, deviceId: i % 2 ? 'gate-device-2' : 'gate-device-1' })));
    assert.deepEqual(results.map(r => r.json().outcome).filter(o => o === 'admitted').length, 1, t.number);
    assert.equal(results.filter(r => r.json().reason === 'already_admitted').length, 9);
    assert.equal(w.admittedScans(t.id).length, 1);
  }
});

test('a scan racing a reprint approval never yields two admissions, whichever commits first; an admitted ticket cannot be reprinted', async () => {
  const w = await gateWorld();
  const { list } = await w.tickets('a', 6);
  const orders: string[] = [];
  for (const [i, t] of list.entries()) {
    const { request, approve } = await w.reprint(t.id);
    // Both requests in flight together; alternately the scan gets a short head start, so both commit orders are exercised here
    // (the replica-set check forces each interleaving inside the transactions).
    const late = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    const [scanned, approved] = await Promise.all([i % 2 ? w.scan('a', t.qr) : late(20).then(() => w.scan('a', t.qr)), i % 2 ? late(20).then(approve) : approve()]);
    const now = w.current(t.id);
    if (scanned.json().outcome === 'admitted') {
      // The scan committed first: the approval is refused and copy 1 stays the only copy.
      orders.push('scan-first');
      assert.deepEqual([approved.status, approved.json().error, now.copy], [409, 'ticket_already_admitted', 1]);
      assert.equal(w.h.printStore.reprintsById.get(request.id)!.status, 'pending');
    } else {
      // The approval committed first: copy 1 is superseded; copy 2 admits once.
      orders.push('approval-first');
      assert.deepEqual([scanned.json().reason, approved.status, now.copy], ['superseded', 200, 2]);
      assert.equal((await w.scan('a', now.qr)).json().outcome, 'admitted');
    }
    // Either way: no further admission with any copy, and no new reprint for a used ticket.
    for (const qr of [t.qr, w.current(t.id).qr]) assert.equal((await w.scan('a', qr)).json().outcome, 'refused');
    assert.equal(w.admittedScans(t.id).length, 1);
    assert.equal((await w.h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: t.id, reason: 'Second attempt after use' })).json().error, 'ticket_already_admitted');
  }
  assert.deepEqual([...new Set(orders)].sort(), ['approval-first', 'scan-first'], 'both orders occurred: ' + orders);
});

test('offline: scans are pending until replayed; replay is ordered, idempotent and flagged; revocation in the meantime is honoured', async () => {
  const w = await gateWorld();
  const { list: [t1, t2, t3, t4] } = await w.tickets('a', 4);
  w.toWindow(20 * 60_000);   // 06:20 IST: every queued scan below was made inside the booked window
  const at = (minutesAgo: number) => new Date(w.h.clock().getTime() - minutesAgo * 60_000).toISOString();
  // Scanned while offline (nothing reaches the server, so nobody is admitted yet).
  const queue = [
    { scanId: 'off-a-000003', seq: 3, qr: t1.qr, scannedAt: at(1) },          // same ticket again
    { scanId: 'off-a-000001', seq: 1, qr: t1.qr, scannedAt: at(15) },         // late
    { scanId: 'off-a-000002', seq: 2, qr: t2.qr, scannedAt: at(5) },          // refunded after it was scanned
    { scanId: 'off-a-000006', seq: 6, qr: t3.qr, scannedAt: at(2) },          // after a gap; reprinted after the scan
    { scanId: 'off-a-000007', seq: 7, qr: t4.qr, scannedAt: new Date(w.h.clock().getTime() + 5 * 60_000).toISOString() },   // device clock ahead
  ];
  assert.equal(w.current(t1.id).admittedAt, undefined);
  (w.h.printStore.ticketsById.get(t2.id) as { status?: string }).status = 'refunded';
  w.h.advance(1000);
  assert.equal((await (await w.reprint(t3.id)).approve()).status, 200);
  const replayed = await w.replay('a', queue);
  assert.equal(replayed.status, 200, replayed.text);
  const results = replayed.json().results as { scanId: string; seq: number; outcome: string; reason?: string; flags: string[] }[];
  assert.deepEqual(results.map(r => r.seq), [1, 2, 3, 6, 7], 'processed in device order');
  const bySeq = Object.fromEntries(results.map(r => [r.seq, r]));
  assert.deepEqual([bySeq[1].outcome, bySeq[1].flags], ['admitted', ['offline', 'signed_batch', 'late_replay']]);
  assert.deepEqual([bySeq[2].reason, bySeq[2].flags.includes('refused_after_offline_scan')], ['refunded', true]);
  assert.equal(bySeq[3].reason, 'already_admitted');
  assert.deepEqual([bySeq[6].reason, bySeq[6].flags.includes('sequence_gap'), bySeq[6].flags.includes('revoked_after_scan')], ['superseded', true, true]);
  assert.deepEqual([bySeq[7].outcome, bySeq[7].flags.includes('device_clock_ahead')], ['admitted', true]);
  // Replaying the same batch again changes nothing.
  const before = (await w.events()).length;
  const again = (await w.replay('a', queue)).json().results as { replayed: boolean; outcome: string }[];
  assert.ok(again.every(r => r.replayed));
  assert.deepEqual(again.map(r => r.outcome), results.map(r => r.outcome));
  assert.equal((await w.events()).length, before, 'no new decisions');
  assert.equal(w.admittedScans(t1.id).length, 1);
  // A reused scan ID with other content is rejected; a late, lower sequence number is flagged out of order.
  const late = (await w.replay('a', [{ scanId: 'off-a-000001', seq: 1, qr: t4.qr, scannedAt: at(1) }, { scanId: 'off-a-000004', seq: 4, qr: t4.qr, scannedAt: at(1) }])).json().results;
  assert.deepEqual([late[0].outcome, late[0].reason], ['rejected', 'scan_id_reused']);
  assert.deepEqual([late[1].reason, late[1].flags.includes('out_of_order')], ['already_admitted', true]);
  assert.equal((await w.replay('a', [{ scanId: 'bad', seq: 0, qr: 'x', scannedAt: 'never' }])).status, 400);
  const flagged = (await w.events()).filter(e => (e.detail?.flags as string[] | undefined)?.includes('offline'));
  assert.ok(flagged.length >= 6 && flagged.every(e => e.detail?.mode === 'offline'));
});

test('two temples: a gate admits only its own temple\'s tickets; scan history and evidence are per temple; the gate drawer is for gate staff', async () => {
  const w = await gateWorld();
  const { list: [ta] } = await w.tickets('a', 1);
  const { list: [tb] } = await w.tickets('b', 1);
  assert.equal((await w.scan('b', ta.qr)).json().reason, 'foreign_temple');
  assert.equal((await w.scan('a', tb.qr)).json().reason, 'foreign_temple');
  assert.equal((await w.scan('a', ta.qr)).json().outcome, 'admitted');
  assert.equal((await w.scan('b', tb.qr)).json().outcome, 'admitted');
  const drawerA = await w.h.request('/temple?area=admission', w.gate.a);
  assert.match(drawerA.text, /data-gate data-station="syn-counter-01"/);
  assert.ok(drawerA.text.includes(ta.number) && !drawerA.text.includes(tb.number));
  const drawerB = await w.h.request('/temple?area=admission', w.gate.b);
  assert.ok(drawerB.text.includes(tb.number) && !drawerB.text.includes(ta.number));
  assert.doesNotMatch((await w.h.request('/temple?area=ticket', w.cashier.a)).text, /data-gate /);
  const bEvents = (await w.events()).filter(e => e.institution === 'syn-temple-b');
  assert.ok(bEvents.every(e => !JSON.stringify(e).includes(ta.number)));
});

// ---- Admission window: the booked slot, IST, exact (no grace period in the blueprint), decided on the server clock. ----
test('window boundaries: refused 1 ms before the start, admitted at the start and 1 ms before the end, refused at the end; refusals audited with the window', async () => {
  const w = await gateWorld();
  const { list: [t1, t2, t3] } = await w.tickets('a', 3);
  const slot = w.slotOf(w.slot.a);
  const opensAt = Date.parse(slot.startsAt), closesAt = Date.parse(`${slot.date}T${slot.end}:00+05:30`);
  assert.equal(closesAt - opensAt, 60 * 60_000, '06:00–07:00 IST');
  assert.equal(new Date(opensAt).toISOString(), `${slot.date}T00:30:00.000Z`, 'IST is UTC+05:30');
  const scan = (qr: string, id: string) => w.h.request('/v1/admission/scan', w.gate.a, { qr, scanId: id, deviceId: 'gate-device-window' });
  w.h.freeze(opensAt - 1);
  const early = (await scan(t1.qr, 'window-early-0001')).json();
  assert.deepEqual([early.outcome, early.reason], ['refused', 'too_early']);
  assert.deepEqual(early.window, { opensAt: new Date(opensAt).toISOString(), closesAt: new Date(closesAt).toISOString() });
  assert.equal(w.current(t1.id).admittedAt, undefined, 'an early refusal does not use the ticket');
  w.h.freeze(opensAt);
  assert.equal((await scan(t1.qr, 'window-start-0001')).json().outcome, 'admitted', 'the start minute admits');
  w.h.freeze(closesAt - 1);
  assert.equal((await scan(t2.qr, 'window-end-00001')).json().outcome, 'admitted', 'the last millisecond admits');
  w.h.freeze(closesAt);
  const late = (await scan(t3.qr, 'window-late-0001')).json();
  assert.deepEqual([late.outcome, late.reason], ['refused', 'too_late']);
  // After the window an already admitted ticket is still reported as used (one admission per ticket is the stronger fact).
  assert.equal((await scan(t1.qr, 'window-reuse-001')).json().reason, 'already_admitted');
  assert.equal(w.admittedScans(t1.id).length, 1);
  const refused = (await w.events()).filter(e => e.reason === 'too_early' || e.reason === 'too_late');
  assert.deepEqual(refused.map(e => [e.reason, e.detail?.opensAt, e.detail?.closesAt, e.detail?.decidedAt]), [
    ['too_early', new Date(opensAt).toISOString(), new Date(closesAt).toISOString(), new Date(opensAt - 1).toISOString()],
    ['too_late', new Date(opensAt).toISOString(), new Date(closesAt).toISOString(), new Date(closesAt).toISOString()]]);
  assert.ok(refused.every(e => e.outcome === 'denied' && e.institution === 'syn-temple-a'));
  const drawer = (await w.h.request('/temple?area=admission', w.gate.a)).text;
  assert.match(drawer, /Too early: this ticket admits only during its booked slot\./);
  assert.match(drawer, /Too late: the booked slot for this ticket has ended\./);
});

test('window and offline replay: the server clock decides at replay; scans recorded inside the window but replayed after it are refused and flagged; device times are not trusted', async () => {
  const w = await gateWorld();
  const { list: [t1, t2, t3, t4] } = await w.tickets('a', 4);
  const slot = w.slotOf(w.slot.a);
  const opensAt = Date.parse(slot.startsAt), closesAt = Date.parse(`${slot.date}T${slot.end}:00+05:30`);
  const iso = (ms: number) => new Date(ms).toISOString();
  // A queue recorded offline: t1 and t2 inside the window, t3 with a device clock claiming the window while it was really before it.
  const queue = [
    { scanId: 'offwin-000001', seq: 1, qr: t1.qr, scannedAt: iso(closesAt - 5 * 60_000) },
    { scanId: 'offwin-000002', seq: 2, qr: t2.qr, scannedAt: iso(closesAt - 60_000) },
  ];
  // Replayed 2 minutes after the window closed: refused as too late, flagged for a supervised exception later.
  w.h.freeze(closesAt + 2 * 60_000);
  const after = (await w.replay('a', queue)).json().results as { seq: number; outcome: string; reason: string; flags: string[] }[];
  assert.deepEqual(after.map(r => [r.seq, r.reason, r.flags.includes('device_time_in_window')]), [[1, 'too_late', true], [2, 'too_late', true]]);
  assert.equal(w.current(t1.id).admittedAt, undefined);
  // Replaying again is idempotent: same decisions, no new evidence.
  const before = (await w.events()).length;
  assert.ok(((await w.replay('a', queue)).json().results as { replayed: boolean }[]).every(r => r.replayed));
  assert.equal((await w.events()).length, before);
  // A queue replayed inside the window admits, even if the device recorded it early: nobody entered on a pending scan, and the
  // device clock is not trusted; the scan is flagged.
  w.h.freeze(opensAt + 10 * 60_000);
  const inside = (await w.replay('a', [
    { scanId: 'offwin-000003', seq: 3, qr: t3.qr, scannedAt: iso(opensAt - 5 * 60_000) },
    { scanId: 'offwin-000004', seq: 4, qr: t4.qr, scannedAt: iso(opensAt + 9 * 60_000) },
  ], 'offline-device-a2')).json().results as { seq: number; outcome: string; flags: string[] }[];
  assert.deepEqual(inside.map(r => [r.seq, r.outcome, r.flags.includes('device_time_outside_window')]), [[3, 'admitted', true], [4, 'admitted', false]]);
  // A device clock claiming the window cannot get a late scan in: t1's queued scan is refused once the window has passed, whatever it says.
  w.h.freeze(closesAt + 30 * 60_000);
  const spoofed = (await w.replay('a', [{ scanId: 'offwin-000009', seq: 9, qr: t1.qr, scannedAt: iso(opensAt + 60_000) }], 'offline-device-a3')).json().results;
  assert.equal(spoofed[0].reason, 'too_late');
  const evidence = (await w.events()).filter(e => e.reason === 'too_late');
  assert.ok(evidence.length === 3 && evidence.every(e => e.detail?.mode === 'offline' && (e.detail?.flags as string[]).includes('device_time_in_window')));
  assert.deepEqual([w.admittedScans(t3.id).length, w.admittedScans(t4.id).length, w.admittedScans(t1.id).length], [1, 1, 0]);
});

test('window: concurrent scans at the opening instant admit once; a scan racing the closing instant is either admitted or too late, never both', async () => {
  const w = await gateWorld();
  const { list: [t1, t2] } = await w.tickets('a', 2);
  const slot = w.slotOf(w.slot.a);
  const opensAt = Date.parse(slot.startsAt), closesAt = Date.parse(`${slot.date}T${slot.end}:00+05:30`);
  const second = await w.h.signIn(demoLogin, 'gate-verifier@temple-a');
  w.h.freeze(opensAt);
  const burst = await Promise.all(Array.from({ length: 8 }, (_, i) => w.h.request('/v1/admission/scan', i % 2 ? second : w.gate.a,
    { qr: t1.qr, scanId: 'open-race-' + String(i).padStart(4, '0'), deviceId: 'gate-device-' + (i % 2) })));
  assert.deepEqual(burst.map(r => r.json().outcome).filter(o => o === 'admitted').length, 1);
  assert.equal(burst.filter(r => r.json().reason === 'already_admitted').length, 7);
  // At the closing instant every concurrent scan of a fresh ticket is refused as too late; none admits.
  w.h.freeze(closesAt);
  const closing = await Promise.all(Array.from({ length: 6 }, (_, i) => w.h.request('/v1/admission/scan', w.gate.a,
    { qr: t2.qr, scanId: 'close-race-' + String(i).padStart(4, '0'), deviceId: 'gate-device-c' })));
  assert.ok(closing.every(r => r.json().reason === 'too_late'));
  assert.equal(w.admittedScans(t2.id).length, 0);
  assert.equal(w.admittedScans(t1.id).length, 1);
});

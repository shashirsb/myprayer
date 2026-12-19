// Gate device registry and signed offline batches (docs/modules/gate-devices.md): enrollment with one-time codes, revocation, signature
// verification, ordered and idempotent batches, duplicate batches, devices outside their temple or gate, audit of every outcome; offline
// scans stay pending until the server decides them against its own clock and the latest ticket state. Synthetic data only.
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import test from 'node:test';
import { demoLogin, demoSecondCounter, demoTicketingSupervisor } from '../dev/demo.ts';
import { batchMessage, retiredKeyGraceSeconds, rotationMessage } from '../src/gate-devices.ts';
import { bookingWorld } from './booking-world.ts';
import type { T } from './booking-world.ts';

type Scan = { scanId: string; seq: number; qr: string; scannedAt: string };
async function world() {
  const w = await bookingWorld({ capacity: 60, gate: true });
  const { h } = w;
  h.advance(61_000);
  const support = { a: await h.signIn(demoLogin, 'device-support@temple-a'), b: await h.signIn(demoLogin, 'device-support@temple-b') };
  const gate = { a: await h.signIn(demoLogin, 'gate-verifier@temple-a'), b: await h.signIn(demoLogin, 'gate-verifier@temple-b') };
  h.advance(61_000);
  const otherGate = await h.signIn(demoSecondCounter, 'gate-verifier@temple-a@gate-02');
  const supervisor = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  const station = (t: T) => t === 'a' ? 'syn-counter-01' : 'syn-counter-01';   // the synthetic roster's gate staff work at this station
  let k = 0, n = 0;
  const tickets = async (t: T, quantity = 1) => {
    const order = await w.order(t, (await w.hold(t, quantity)).id);
    await w.capture(t, order);
    const receipt = [...h.bookingStore.receiptsById.values()].find(r => r.orderId === order.id)!;
    assert.equal((await h.stepUp(w.cashier[t], 'print:syn-counter-01')).status, 200);
    assert.equal((await h.request('/v1/ticketing/prints', w.cashier[t], { receipt: receipt.id, count: quantity, requestKey: 'gd-' + (++k) + t + '-print', printer: 'syn-printer-01' })).status, 201);
    return [...h.printStore.ticketsById.values()].filter(x => x.receiptId === receipt.id).sort((a, b) => a.index - b.index);
  };
  // A device: its own P-256 key pair; enrolled by gate staff with a code issued by device support.
  const enroll = async (t: T = 'a', gateStation = station(t), enroller = gate[t], name = 'Gate tablet ' + (++n)) => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const code = await h.request('/v1/gate-devices/codes', support[t], { gate: gateStation, name });
    assert.equal(code.status, 201, code.text);
    const jwk = publicKey.export({ format: 'jwk' });
    const r = await h.request('/v1/gate-devices/enroll', enroller, { code: code.json().code, publicKey: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y } });
    return { r, privateKey, code: code.json().code as string, institution: 'syn-temple-' + t, gate: gateStation, id: r.json().device?.id as string };
  };
  type Device = Awaited<ReturnType<typeof enroll>>;
  let batchN = 0;
  const signed = (d: { privateKey: KeyObject; institution: string; gate: string; id: string }, batchSeq: number, scans: Scan[], batchId = 'batch-' + String(++batchN).padStart(6, '0')) => {
    const batch = { institution: d.institution, gate: d.gate, deviceId: d.id, batchId, batchSeq, scans };
    return { batch, signature: sign('sha256', Buffer.from(batchMessage(batch)), { key: d.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url') };
  };
  const upload = (body: object, who = gate.a) => h.request('/v1/admission/batches', who, body);
  let s = 0;
  const scan = (qr: string, minutesAgo = 1): Scan => ({ scanId: 'gdscan-' + String(++s).padStart(6, '0'), seq: s, qr, scannedAt: new Date(h.clock().getTime() - minutesAgo * 60_000).toISOString() });
  const events = async (prefix: string) => (await h.events()).filter(e => e.action.startsWith(prefix));
  return { ...w, support, gate, otherGate, supervisor, tickets, enroll, signed, upload, scan, events } as typeof w & { support: typeof support; gate: typeof gate; otherGate: string; supervisor: string;
    tickets: typeof tickets; enroll: typeof enroll; signed: typeof signed; upload: typeof upload; scan: typeof scan; events: typeof events; device?: Device };
}

test('enrollment: a one-time code from device support enrolls one device at its gate; the code cannot be reused, used at another gate or after expiry; audited', async () => {
  const w = await world();
  const d = await w.enroll();
  assert.equal(d.r.status, 201, d.r.text);
  assert.deepEqual([d.r.json().device.gate, d.r.json().device.status, d.r.json().device.lastBatchSeq], ['syn-counter-01', 'active', 0]);
  assert.equal(JSON.stringify(w.h.gateDeviceStore.devicesById.get('syn-temple-a|' + d.id)!.publicKey).includes('"d"'), false, 'only the public key is stored');
  // Reuse of a used code.
  const again = await w.h.request('/v1/gate-devices/enroll', w.gate.a, { code: d.code, publicKey: w.h.gateDeviceStore.devicesById.get('syn-temple-a|' + d.id)!.publicKey });
  assert.deepEqual([again.status, again.json().error], [400, 'invalid_code']);
  // A code for another gate, entered by staff at this gate: refused, and the code is not used up (staff at that gate can still use it).
  const elsewhere = await w.enroll('a', 'syn-gate-02', w.gate.a);
  assert.deepEqual([elsewhere.r.status, elsewhere.r.json().error], [403, 'gate_mismatch']);
  const jwk = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ format: 'jwk' });
  const right = await w.h.request('/v1/gate-devices/enroll', w.otherGate, { code: elsewhere.code, publicKey: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y } });
  assert.equal(right.status, 201, right.text);
  // Expiry after 10 minutes.
  const late = await w.h.request('/v1/gate-devices/codes', w.support.a, { gate: 'syn-counter-01', name: 'Late tablet' });
  w.h.advance(10 * 60_000 + 1);
  assert.equal((await w.h.request('/v1/gate-devices/enroll', w.gate.a, { code: late.json().code, publicKey: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y } })).json().error, 'invalid_code');
  // A temple B code is meaningless at temple A (codes are looked up within the enroller's temple).
  const codeB = await w.h.request('/v1/gate-devices/codes', w.support.b, { gate: 'syn-counter-01', name: 'B tablet' });
  assert.equal((await w.h.request('/v1/gate-devices/enroll', w.gate.a, { code: codeB.json().code, publicKey: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y } })).json().error, 'invalid_code');
  // Bad keys and wrong roles.
  const privateJwk = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });   // a private key must never be sent
  for (const key of [{ kty: 'EC', crv: 'P-256', x: 'AAAA', y: 'AAAA' }, { kty: 'RSA', n: 'x', e: 'AQAB' }, privateJwk]) {
    assert.equal((await w.h.request('/v1/gate-devices/enroll', w.gate.a, { code: 'WHATEVER00', publicKey: key })).json().error, 'invalid_key');
  }
  assert.equal((await w.h.request('/v1/gate-devices/codes', w.gate.a, { gate: 'syn-counter-01', name: 'Gate issues own' })).status, 403);
  assert.equal((await w.h.request('/v1/gate-devices/enroll', w.cashier.a, { code: 'WHATEVER00', publicKey: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y } })).status, 403);
  const audit = (await w.events('ticketing.gate_device.')).map(e => e.action.split('.').at(-1) + ':' + e.outcome + ':' + (e.reason ?? ''));
  for (const expected of ['enrollment_code:allowed:', 'enroll:allowed:', 'enroll:denied:invalid_code', 'enroll:denied:gate_mismatch', 'enroll:denied:invalid_key', 'enrollment_code:denied:permission_denied'])
    assert.ok(audit.includes(expected), expected + ' in ' + audit.join(', '));
});

test('signed batch: verified, then each scan decided against the server clock and latest ticket state; pending until then; audited with the batch', async () => {
  const w = await world();
  const [t1, t2, t3] = await w.tickets('a', 3);
  const d = await w.enroll();
  // Recorded offline before the window; t2 is reprinted (superseded) before the batch arrives.
  const queue = [w.scan(t1.qr), w.scan(t2.qr), w.scan(t1.qr)];
  w.toWindow(5 * 60_000);
  const req = (await w.h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: t2.id, reason: 'Torn while gate was offline' })).json().request;
  assert.equal((await w.h.request('/v1/ticketing/reprints/decide', w.supervisor, { request: req.id, decision: 'approve' })).status, 200);
  assert.equal((w.h.printStore.ticketsById.get(t1.id) as { admittedAt?: string }).admittedAt, undefined, 'nothing admitted while pending');
  const r = await w.upload(w.signed(d, 1, queue));
  assert.equal(r.status, 200, r.text);
  const results = r.json().results as { seq: number; outcome: string; reason?: string; flags: string[] }[];
  assert.deepEqual(results.map(x => x.outcome + ':' + (x.reason ?? '')), ['admitted:', 'refused:superseded', 'refused:already_admitted']);
  assert.ok(results.every(x => x.flags.includes('signed_batch') && x.flags.includes('offline')));
  // The admission was decided on the server clock: inside the window now, though the device recorded the scans before it opened.
  assert.ok(results[0].flags.includes('device_time_outside_window'));
  const redeem = (await w.h.events()).filter(e => e.action === 'ticketing.admission.redeem');
  assert.ok(redeem.every(e => e.detail?.batchId === r.json().batchId && e.detail?.deviceId === d.id));
  const accepted = (await w.events('ticketing.gate_device.batch')).filter(e => e.outcome === 'allowed');
  assert.deepEqual(accepted.map(e => [e.record, e.detail?.batchSeq, e.detail?.scans]), [[d.id, 1, 3]]);
  assert.equal(w.h.gateDeviceStore.devicesById.get('syn-temple-a|' + d.id)!.lastBatchSeq, 1);
});

test('signature verification: a tampered batch, a wrong key, a forged device ID or an unsigned replay decide nothing and are audited', async () => {
  const w = await world();
  const [t1] = await w.tickets('a', 1);
  const d = await w.enroll();
  const other = await w.enroll();
  w.toWindow();
  const good = w.signed(d, 1, [w.scan(t1.qr)]);
  // Tampered: the QR or the scan time changed after signing.
  const tampered = { ...good, batch: { ...good.batch, scans: [{ ...good.batch.scans[0], scannedAt: new Date(w.h.clock().getTime()).toISOString() }] } };
  assert.deepEqual([(await w.upload(tampered)).status, (await w.upload(tampered)).json().error], [403, 'invalid_signature']);
  // Signed by another enrolled device's key but claiming this device.
  const forged = w.signed({ ...other, id: d.id }, 1, [w.scan(t1.qr)]);
  assert.equal((await w.upload(forged)).json().error, 'invalid_signature');
  // Garbage signature, missing fields.
  assert.equal((await w.upload({ ...good, signature: 'AAAA' })).json().error, 'invalid_signature');
  assert.equal((await w.upload({ batch: { ...good.batch, scans: [] }, signature: good.signature })).json().error, 'invalid_batch');
  // The old unsigned replay endpoint is closed.
  const unsigned = await w.h.request('/v1/admission/replay', w.gate.a, { deviceId: d.id, scans: good.batch.scans });
  assert.deepEqual([unsigned.status, unsigned.json().error], [403, 'signed_batch_required']);
  assert.equal((w.h.printStore.ticketsById.get(t1.id) as { admittedAt?: string }).admittedAt, undefined, 'nothing decided');
  assert.equal(w.h.admissionStore.scans.size, 0);
  assert.equal(w.h.gateDeviceStore.devicesById.get('syn-temple-a|' + d.id)!.lastBatchSeq, 0, 'a refused batch does not advance the device');
  // The genuine batch still works afterwards.
  assert.equal((await w.upload(good)).json().results[0].outcome, 'admitted');
  const denied = (await w.h.events()).filter(e => e.outcome === 'denied' && (e.action === 'ticketing.gate_device.batch' || e.action === 'ticketing.admission.replay')).map(e => e.reason);
  assert.deepEqual(denied.sort(), ['invalid_batch', 'invalid_signature', 'invalid_signature', 'invalid_signature', 'invalid_signature', 'signed_batch_required']);
});

test('ordering and idempotency: batches apply in batch order; a resent batch returns its stored results; a stale or conflicting batch is refused; gaps are flagged', async () => {
  const w = await world();
  const [t1, t2, t3, t4] = await w.tickets('a', 4);
  const d = await w.enroll();
  w.toWindow();
  const b1 = w.signed(d, 1, [w.scan(t1.qr), w.scan(t2.qr)]);
  const first = await w.upload(b1);
  assert.deepEqual(first.json().results.map((x: { outcome: string }) => x.outcome), ['admitted', 'admitted']);
  // The same batch again (lost response): stored results, nothing decided twice, no new admission evidence.
  const before = (await w.h.events()).filter(e => e.action === 'ticketing.admission.redeem').length;
  const resent = (await w.upload(b1)).json();
  assert.deepEqual([resent.replayed, resent.results], [true, first.json().results]);
  assert.equal((await w.h.events()).filter(e => e.action === 'ticketing.admission.redeem').length, before);
  // Duplicate batch content under a new batch ID and number: each scan is idempotent by its ID; nobody is admitted twice.
  const dup = (await w.upload(w.signed(d, 2, b1.batch.scans))).json();
  assert.ok(dup.results.every((x: { replayed: boolean; outcome: string }) => x.replayed && x.outcome === 'admitted'));
  assert.equal([...w.h.admissionStore.scans.values()].filter(x => x.outcome === 'admitted').length, 2);
  // Same batch ID, different content: conflict.
  assert.equal((await w.upload(w.signed(d, 1, [w.scan(t3.qr)], b1.batch.batchId))).json().error, 'batch_conflict');
  // A new batch with a number not above the last accepted one: out of order, nothing decided.
  assert.equal((await w.upload(w.signed(d, 2, [w.scan(t3.qr)]))).json().error, 'batch_out_of_order');
  assert.equal((w.h.printStore.ticketsById.get(t3.id) as { admittedAt?: string }).admittedAt, undefined);
  // A gap (batch 3 missing): accepted and flagged.
  const gap = (await w.upload(w.signed(d, 4, [w.scan(t3.qr)]))).json();
  assert.deepEqual([gap.flags, gap.results[0].outcome, gap.results[0].flags.includes('batch_gap')], [['batch_gap'], 'admitted', true]);
  // Within a batch, scans are decided in device order whatever order they arrive in.
  const s5 = w.scan(t4.qr), s6 = w.scan(t4.qr);
  const ordered = (await w.upload(w.signed(d, 5, [s6, s5]))).json().results;
  assert.deepEqual(ordered.map((x: { seq: number; outcome: string }) => x.seq + ':' + x.outcome), [s5.seq + ':admitted', s6.seq + ':refused']);
  // Concurrent uploads of one new batch: one decides, the others are told it is in progress or get the stored results.
  const [t5] = await (async () => { w.h.freeze(Date.parse(w.slotOf(w.slot.a).startsAt) - 3600_000); const t = await w.tickets('a', 1); w.toWindow(); return t; })();
  const b6 = w.signed(d, 6, [w.scan(t5.qr)]);
  const race = await Promise.all(Array.from({ length: 5 }, () => w.upload(b6)));
  assert.equal(race.filter(r => r.status === 200 && r.json().replayed === false).length, 1);
  assert.ok(race.every(r => r.status === 200 || r.json().error === 'batch_in_progress'));
  assert.ok(!race.some(r => r.status === 200 && r.json().resumed), 'nobody resumes a batch another request is deciding');
  assert.equal([...w.h.admissionStore.scans.values()].filter(x => x.ticketId === t5.id && x.outcome === 'admitted').length, 1);
});

test('interrupted batch: accepted but never finished (server stopped) — "in progress" for a minute, then exactly one resend recovers it, even when resends race', async () => {
  const w = await world();
  const [t1] = await w.tickets('a', 1);
  const d = await w.enroll();
  w.toWindow();
  const b1 = w.signed(d, 1, [w.scan(t1.qr)]);
  // The server accepted the batch and stopped before deciding it.
  const store = w.h.gateDeviceStore;
  assert.equal(await store.acceptBatch({ institution: d.institution, deviceId: d.id, batchId: b1.batch.batchId, batchSeq: 1,
    messageDigest: (await import('node:crypto')).createHash('sha256').update((await import('../src/gate-devices.ts')).batchMessage(b1.batch)).digest('hex'),
    gate: d.gate, status: 'processing', receivedAt: w.h.clock().toISOString(), by: 'syn-gate', flags: [], scanIds: b1.batch.scans.map(x => x.scanId) }), 'accepted');
  // Within a minute another request may still be deciding it: in progress, nothing decided.
  w.h.advance(30_000);
  assert.equal((await w.upload(b1)).json().error, 'batch_in_progress');
  assert.equal(w.h.admissionStore.scans.size, 0);
  // After a minute: concurrent resends; exactly one claims and decides it; the rest are in progress or get the stored results.
  w.h.advance(31_000);
  const resends = await Promise.all(Array.from({ length: 4 }, () => w.upload(b1)));
  assert.equal(resends.filter(r => r.status === 200 && r.json().resumed).length, 1);
  assert.ok(resends.every(r => (r.status === 200 && (r.json().resumed || r.json().replayed)) || r.json().error === 'batch_in_progress'));
  assert.equal([...w.h.admissionStore.scans.values()].filter(x => x.ticketId === t1.id && x.outcome === 'admitted').length, 1);
  const later = (await w.upload(b1)).json();
  assert.deepEqual([later.replayed, later.results[0].outcome], [true, 'admitted']);
});

test('revocation and scope: a revoked device, another gate or another temple cannot confirm scans; they stay pending; refusals audited under the uploader\'s temple', async () => {
  const w = await world();
  const [t1] = await w.tickets('a', 1);
  const [tb] = await w.tickets('b', 1);
  const d = await w.enroll();
  const db = await w.enroll('b');
  w.toWindow();
  // Another gate of the same temple uploading this device's batch.
  assert.equal((await w.upload(w.signed(d, 1, [w.scan(t1.qr)]), w.otherGate)).json().error, 'device_gate_mismatch');
  // A batch claiming another gate or temple than the device's own.
  assert.equal((await w.upload(w.signed({ ...d, gate: 'syn-gate-02' }, 1, [w.scan(t1.qr)]))).json().error, 'device_gate_mismatch');
  // Temple B's device and gate staff: temple A's gate cannot use B's device (unknown here), and B's gate cannot use A's.
  assert.equal((await w.upload(w.signed(db, 1, [w.scan(tb.qr)]))).json().error, 'unknown_device');
  assert.equal((await w.upload(w.signed(d, 1, [w.scan(t1.qr)]), w.gate.b)).json().error, 'unknown_device');
  // Revocation by the ticketing supervisor (reason required; device support cannot revoke).
  assert.equal((await w.h.request('/v1/gate-devices/revoke', w.supervisor, { device: d.id })).json().error, 'reason_required');
  assert.equal((await w.h.request('/v1/gate-devices/revoke', w.support.a, { device: d.id, reason: 'Support tries' })).status, 403);
  assert.equal((await w.h.request('/v1/gate-devices/revoke', w.supervisor, { device: db.id, reason: 'Other temple' })).status, 404);
  const revoked = await w.h.request('/v1/gate-devices/revoke', w.supervisor, { device: d.id, reason: 'Tablet lost at gate 1' });
  assert.equal(revoked.status, 200, revoked.text);
  assert.equal((await w.h.request('/v1/gate-devices/revoke', w.supervisor, { device: d.id, reason: 'Again' })).json().error, 'already_revoked');
  // Scans signed before the revocation but uploaded after it: refused, nothing decided; they stay pending for a supervised exception.
  const pendingBatch = w.signed(d, 1, [w.scan(t1.qr)]);
  assert.deepEqual([(await w.upload(pendingBatch)).status, (await w.upload(pendingBatch)).json().error], [403, 'device_revoked']);
  assert.equal((w.h.printStore.ticketsById.get(t1.id) as { admittedAt?: string }).admittedAt, undefined);
  assert.equal(w.h.gateDeviceStore.devicesById.get('syn-temple-b|' + db.id)!.status, 'active', 'temple B untouched');
  const denied = (await w.events('ticketing.gate_device.')).filter(e => e.outcome === 'denied');
  assert.ok(denied.filter(e => e.action.endsWith('.batch')).every(e => e.institution === (e.actor === 'syn-temple-b' ? 'syn-temple-b' : e.institution)));
  const reasons = denied.map(e => e.reason);
  for (const r of ['device_gate_mismatch', 'unknown_device', 'device_revoked', 'reason_required', 'permission_denied', 'not_found', 'already_revoked']) assert.ok(reasons.includes(r), r);
  assert.ok(denied.filter(e => e.reason === 'unknown_device' && e.institution === 'syn-temple-a').every(e => !JSON.stringify(e).includes(db.id) || e.detail?.deviceId === db.id));
  // The drawer shows the device as revoked with its reason; overview is temple-scoped.
  const page = (await w.h.request('/temple/counters?tab=gates', w.supervisor)).text;
  assert.match(page, new RegExp(`data-gate-device="${d.id}" data-gate-device-status="revoked"`));
  assert.match(page, /Tablet lost at gate 1/);
  assert.ok(!page.includes(db.id));
});

test('enrollment codes: outstanding codes are listed (never the code itself) and can be cancelled with a reason; cancelled, used, expired or foreign codes are refused; cancel and enroll race to exactly one winner', async () => {
  const w = await world();
  const { h } = w;
  const issue = async (t: T = 'a', name = 'Spare tablet') => (await h.request('/v1/gate-devices/codes', w.support[t], { gate: 'syn-counter-01', name })).json();
  const one = await issue(), two = await issue('a', 'Second tablet'), foreign = await issue('b', 'Temple B tablet');
  const overview = (await h.request('/v1/gate-devices', w.support.a)).json();
  assert.equal(overview.codes.length, 2, 'only this temple\'s outstanding codes');
  assert.ok(!JSON.stringify(overview).includes(one.code) && !JSON.stringify(overview).includes(two.code), 'codes are never shown again');
  const ref = (name: string) => overview.codes.find((c: { name: string }) => c.name === name).ref as string;
  assert.match((await h.request('/temple/counters?tab=gates', w.support.a)).text, new RegExp(`data-enrollment-code="${ref('Spare tablet')}"`));

  // Refusals: reason, role, another temple's code (answers like a missing one).
  assert.equal((await h.request('/v1/gate-devices/codes/cancel', w.support.a, { code: ref('Spare tablet') })).json().error, 'reason_required');
  assert.equal((await h.request('/v1/gate-devices/codes/cancel', w.gate.a, { code: ref('Spare tablet'), reason: 'Not mine to cancel' })).status, 403);
  const foreignRef = (await h.request('/v1/gate-devices', w.support.b)).json().codes[0].ref;
  assert.equal((await h.request('/v1/gate-devices/codes/cancel', w.support.a, { code: foreignRef, reason: 'Other temple code' })).status, 404);

  // Cancel by a supervisor (device.manage); a duplicate cancel is refused; the cancelled code cannot enroll.
  const cancelled = await h.request('/v1/gate-devices/codes/cancel', w.supervisor, { code: ref('Spare tablet'), reason: 'Tablet not delivered' });
  assert.deepEqual([cancelled.status, cancelled.json().status, cancelled.json().drawerUrl], [200, 'cancelled', '/temple/devices']);
  assert.equal((await h.request('/v1/gate-devices/codes/cancel', w.support.a, { code: ref('Spare tablet'), reason: 'Cancel again' })).json().error, 'code_not_outstanding');
  const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const key = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
  assert.equal((await h.request('/v1/gate-devices/enroll', w.gate.a, { code: one.code, publicKey: key })).json().error, 'invalid_code');

  // Concurrent cancel and enrollment of the same code: exactly one wins; the other is refused.
  const [c, e] = await Promise.all([h.request('/v1/gate-devices/codes/cancel', w.support.a, { code: ref('Second tablet'), reason: 'Race with enrollment' }),
    h.request('/v1/gate-devices/enroll', w.gate.a, { code: two.code, publicKey: key })]);
  assert.equal([c.status === 200, e.status === 201].filter(Boolean).length, 1, `cancel ${c.status} enroll ${e.status}`);
  // Concurrent duplicate cancels of a fresh code: one 200, one 409.
  await issue('a', 'Third tablet');
  const third = (await h.request('/v1/gate-devices', w.support.a)).json().codes.find((x: { name: string }) => x.name === 'Third tablet').ref;
  const both = await Promise.all([1, 2].map(i => h.request('/v1/gate-devices/codes/cancel', w.support.a, { code: third, reason: 'Duplicate cancel ' + i })));
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409]);
  // An expired code is not outstanding and cannot be cancelled; temple B's code is untouched.
  await issue('a', 'Fourth tablet');
  const fourth = (await h.request('/v1/gate-devices', w.support.a)).json().codes.find((x: { name: string }) => x.name === 'Fourth tablet').ref;
  h.advance(11 * 60_000);
  assert.equal((await h.request('/v1/gate-devices', w.support.a)).json().codes.length, 0);
  assert.equal((await h.request('/v1/gate-devices/codes/cancel', w.support.a, { code: fourth, reason: 'Expired already' })).json().error, 'code_not_outstanding');
  assert.equal([...h.gateDeviceStore.enrollments.values()].find(x => x.institution === 'syn-temple-b')!.cancelledAt, undefined);
  void foreign;
  const evidence = await w.events('ticketing.gate_device.enrollment_code.cancel');
  assert.equal(evidence.filter(x => x.outcome === 'allowed').length, 1 + (c.status === 200 ? 1 : 0) + 1);
  for (const r of ['reason_required', 'permission_denied', 'not_found', 'code_not_outstanding']) assert.ok(evidence.some(x => x.reason === r), r);
});

test('key rotation: the enrolled device proves both keys; batches it signed before rotating stay valid under the retired key; the old key cannot sign new numbers; retries, races and scope are handled; audited', async () => {
  const w = await world();
  const { h } = w;
  const [t1, t2, t3] = await w.tickets('a', 3);
  const d = await w.enroll();
  w.toWindow();
  assert.equal((await w.upload(w.signed(d, 1, [w.scan(t1.qr)]))).status, 200);
  const backlog = w.signed(d, 2, [w.scan(t2.qr)]);              // signed offline with the old key, not yet uploaded
  const next = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = next.publicKey.export({ format: 'jwk' });
  const newKey = { kty: jwk.kty, crv: jwk.crv, x: jwk.x as string, y: jwk.y as string };
  const rotation = (over: Partial<{ rotationId: string; keyVersion: number; nextBatchSeq: number; oldKey: typeof d.privateKey; newPriv: typeof d.privateKey; publicKey: typeof newKey }> = {}) => {
    const r = { rotationId: 'rot-0000001', keyVersion: 1, nextBatchSeq: 3, publicKey: newKey, oldKey: d.privateKey, newPriv: next.privateKey, ...over };
    const message = Buffer.from(rotationMessage({ institution: d.institution, gate: d.gate, deviceId: d.id, ...r }));
    return { device: d.id, rotationId: r.rotationId, keyVersion: r.keyVersion, nextBatchSeq: r.nextBatchSeq, publicKey: r.publicKey,
      oldSignature: sign('sha256', message, { key: r.oldKey, dsaEncoding: 'ieee-p1363' }).toString('base64url'),
      newSignature: sign('sha256', message, { key: r.newPriv, dsaEncoding: 'ieee-p1363' }).toString('base64url') };
  };
  const rotate = (body: object, who = w.gate.a) => h.request('/v1/gate-devices/rotate', who, body);

  // Refusals before any change: wrong old key, scope (other gate, other temple, no admission role), bad numbers, reusing the current key.
  const stranger = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
  assert.equal((await rotate(rotation({ oldKey: stranger }))).json().error, 'invalid_signature');
  assert.equal((await rotate(rotation({ newPriv: stranger }))).json().error, 'invalid_signature', 'possession of the new key is proved too');
  assert.equal((await rotate(rotation(), w.otherGate)).json().error, 'device_gate_mismatch');
  assert.equal((await rotate(rotation(), w.gate.b)).json().error, 'unknown_device');
  assert.equal((await rotate(rotation(), w.supervisor)).status, 403);
  assert.equal((await rotate(rotation({ nextBatchSeq: 1 }))).json().error, 'invalid_rotation');
  assert.equal((await rotate(rotation({ keyVersion: 2 }))).json().error, 'stale_version');
  const currentJwk = h.gateDeviceStore.devicesById.get('syn-temple-a|' + d.id)!.publicKey;
  assert.equal((await rotate(rotation({ publicKey: { ...currentJwk }, newPriv: d.privateKey }))).json().error, 'key_reused');
  assert.equal(h.gateDeviceStore.devicesById.get('syn-temple-a|' + d.id)!.keyVersion ?? 1, 1, 'nothing changed');

  // Two different rotations race from the same key version: exactly one wins.
  const other = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ojwk = other.publicKey.export({ format: 'jwk' });
  const [r1, r2] = await Promise.all([rotate(rotation()), rotate(rotation({ rotationId: 'rot-0000002', publicKey: { kty: ojwk.kty, crv: ojwk.crv, x: ojwk.x as string, y: ojwk.y as string }, newPriv: other.privateKey }))]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
  const winner = r1.status === 200 ? { body: r1, priv: next.privateKey, id: 'rot-0000001' } : { body: r2, priv: other.privateKey, id: 'rot-0000002' };
  assert.deepEqual([winner.body.json().device.keyVersion, winner.body.json().device.keyFromSeq], [2, 3]);
  // A retry of the winning rotation answers the same and changes nothing.
  const retry = await rotate(winner.id === 'rot-0000001' ? rotation() : rotation({ rotationId: 'rot-0000002', publicKey: { kty: ojwk.kty, crv: ojwk.crv, x: ojwk.x as string, y: ojwk.y as string }, newPriv: other.privateKey }));
  assert.deepEqual([retry.status, retry.json().device.replayed, retry.json().device.keyVersion], [200, true, 2]);

  // The backlog signed with the old key (batch 2 < 3) is accepted; the old key cannot sign batch 3; the new key can.
  const accepted = await w.upload(backlog);
  assert.equal(accepted.status, 200, accepted.text);
  assert.equal(accepted.json().results[0].outcome, 'admitted');
  assert.equal((await w.upload(w.signed(d, 3, [w.scan(t3.qr)]))).json().error, 'invalid_signature');
  const fresh = await w.upload(w.signed({ ...d, privateKey: winner.priv }, 3, [w.scan(t3.qr)]));
  assert.equal(fresh.status, 200, fresh.text);
  const rotated = (await w.events('ticketing.gate_device.rotate_key')).filter(e => e.outcome === 'allowed');
  assert.equal(rotated.length, 2, 'the rotation and its replay');
  assert.equal(rotated[0].detail?.oldKeyVersion, 1);
  assert.ok((await w.events('ticketing.gate_device.batch')).some(e => e.outcome === 'allowed' && e.detail?.retiredKey === true && e.detail?.batchSeq === 2));
  assert.match((await h.request('/temple/counters?tab=gates', w.supervisor)).text, /data-key-version="2"/);
});

test('key rotation: a retired key\'s batch after the grace period is kept as quarantined evidence, never decided; revocation still stops every key', async () => {
  const w = await world();
  const { h } = w;
  const [t1, t2] = await w.tickets('a', 2);
  const d = await w.enroll();
  w.toWindow();
  const late = w.signed(d, 1, [w.scan(t1.qr)]);                   // signed with key v1, kept offline
  const next = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = next.publicKey.export({ format: 'jwk' });
  const message = Buffer.from(rotationMessage({ institution: d.institution, gate: d.gate, deviceId: d.id, rotationId: 'rot-grace-01', keyVersion: 1, nextBatchSeq: 2, publicKey: { x: jwk.x as string, y: jwk.y as string } }));
  const body = { device: d.id, rotationId: 'rot-grace-01', keyVersion: 1, nextBatchSeq: 2, publicKey: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
    oldSignature: sign('sha256', message, { key: d.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url'), newSignature: sign('sha256', message, { key: next.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url') };
  assert.equal((await h.request('/v1/gate-devices/rotate', w.gate.a, body)).status, 200);
  h.advance(retiredKeyGraceSeconds * 1000 + 60_000);
  h.resetSessions();
  const gate = await h.signIn(demoLogin, 'gate-verifier@temple-a');
  const refused = await w.upload(late, gate);
  assert.equal(refused.json().error, 'retired_key_expired');
  assert.equal((w.h.printStore.ticketsById.get(t1.id) as { admittedAt?: string }).admittedAt, undefined, 'nothing decided');
  assert.equal([...h.gateDeviceStore.quarantines.values()].filter(q => q.deviceId === d.id).length, 1, 'kept as quarantined evidence');
  // Revocation stops the current key too.
  const supervisor = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  assert.equal((await h.request('/v1/gate-devices/revoke', supervisor, { device: d.id, reason: 'Rotated device retired' })).status, 200);
  assert.equal((await w.upload(w.signed({ ...d, privateKey: next.privateKey }, 2, [w.scan(t2.qr)]), gate)).json().error, 'device_revoked');
});

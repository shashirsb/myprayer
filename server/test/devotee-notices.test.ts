// SH-03 (pre-GCP batch 2): devotee service SMS through the shared notification store with consent and unsubscribe. A number is taken only with
// the devotee's explicit yes; notices are queued once per change and delivered through the shared adapter (retry, dedupe); the unsubscribe link
// (keyed MAC, no number in it) withdraws consent, erases the number, cancels pending notices and is idempotent; delivery re-checks consent
// before sending. First user: the pilgrim amenity vehicle-service cancellation and refund (M14-02). Synthetic numbers and provider only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin } from '../dev/demo.ts';
import { verifyChain } from '../src/evidence.ts';
import { amenitiesWorld } from './amenities-world.ts';
import { payApproved } from './refund-steps.ts';

type Sms = { messages: Map<string, { recipient: string; body: string; institution: string }>; calls: number; script: (...s: string[]) => void };

async function world() {
  const x = await amenitiesWorld();
  const { p, ok, req, h } = x;
  const desk = await x.point({ kind: 'vehicle', station: 'syn-parking-01', capacity: undefined });
  const sv = (await ok(req('/v1/amenities/services', p.officer.a, { point: desk.id, requestKey: x.w.next('avc'), code: 'VP1', name: 'Vahana pooja', description: 'Blessing of a new vehicle',
    vehicleClasses: 'car', durationMinutes: 20, dailyCapacity: 10, amount: '101', reason: 'Requested by devotees' }))).service;
  await ok(req('/v1/amenities/services/decide', p.approver.a, { service: sv.id, decision: 'approve', note: 'Synthetic approval' }), 200);
  let n = 0;
  const bookRaw = (extra: Record<string, unknown>) => req('/v1/amenities/services/bookings', p.parking.a, { service: sv.id, requestKey: x.w.next('avb'), day: x.w.today, vehicleClass: 'car',
    plate: 'KA0' + (++n) + 'AB12' + (10 + n), devoteeName: 'Synthetic Devotee', payment: { mode: 'cash' }, ...extra });
  const book = async (extra: Record<string, unknown> = {}) => (await ok(bookRaw(extra))).booking;
  const cancel = (id: string) => ok(req('/v1/amenities/services/bookings/cancel', p.parking.a, { booking: id, reason: 'Devotee could not come' }), 200);
  const accountant = await h.signIn(demoLogin, 'accountant@temple-a');
  // Every refund ends with the EO: the finance approver checks and the EO approves before the cash is paid.
  const pay = async (booking: string) => { const r = await payApproved(h, () => req('/v1/amenities/services/bookings/refund', accountant, { booking, via: 'cash' })); assert.equal(r.status, 200, r.text); return r.json(); };
  const sms = (h as unknown as { ritualDelivery: Sms }).ritualDelivery;
  const deliver = () => (h as unknown as { hospitality: { rituals: { deliver: () => Promise<{ sent: number; failed: number; retried: number }> } } }).hospitality.rituals.deliver();
  const notices = () => h.hospitalityStore.find('ritualNotifications', { module: 'amenities' }, 1000);
  const unsubscribe = (token: unknown) => h.request('/v1/public/notices/unsubscribe', '', { token });
  const tokenOf = (body: string) => decodeURIComponent(body.split('/unsubscribe#')[1]);
  return { ...x, book, bookRaw, cancel, pay, sms, deliver, notices, unsubscribe, tokenOf };
}

test('devotee SMS needs explicit consent; one notice per change, delivered once; the number lives only in the consent record', async () => {
  const x = await world();
  const { h } = x;
  // A number without a yes, and a malformed number, are refused; no booking, no consent.
  assert.equal((await x.bookRaw({ phone: '9876543210' })).json().error, 'notice_consent_required');
  assert.equal((await x.bookRaw({ phone: '12345', noticeConsent: true })).json().error, 'invalid_phone');
  assert.equal((await h.hospitalityStore.find('noticeConsents', {}, 10)).length, 0);
  // Without a number nothing is ever queued.
  const silent = await x.book();
  await x.cancel(silent.id);
  assert.equal((await x.notices()).length, 0);
  // With consent: the booking keeps only the masked number and the consent key.
  const b = await x.book({ phone: '9876543210', noticeConsent: true });
  assert.deepEqual(b.notice.phoneMasked, '98••••••10');
  assert.equal(JSON.stringify(b).includes('9876543210'), false);
  const [consent] = await h.hospitalityStore.find('noticeConsents', {}, 10);
  assert.deepEqual([consent.status, consent.phone, consent.purposes, consent.institution], ['granted', '9876543210', ['service-updates'], 'syn-temple-a']);
  assert.equal(consent.key.includes('9876543210'), false, 'the key is a keyed hash, not the number');
  // Cancellation queues one SMS (refund due); delivery sends it once even when the provider loses the answer.
  await x.cancel(b.id);
  let ns = await x.notices();
  assert.deepEqual(ns.map(n => [n.kind, n.status, n.recipient, n.consentKey]), [['cancelled', 'pending', '9876543210', consent.key]]);
  assert.match(ns[0].body, /refund of Rs 101\.00 is due/);
  assert.match(ns[0].body, /\/unsubscribe#[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{22}$/);
  x.sms.script('lose_response');
  assert.deepEqual(await x.deliver(), { sent: 0, failed: 0, retried: 1 });
  h.advance(61_000);
  assert.deepEqual(await x.deliver(), { sent: 1, failed: 0, retried: 0 });
  assert.equal([...x.sms.messages.values()].filter(m => m.recipient === '9876543210').length, 1, 'the provider holds one message for this notice');
  // Refund paid: a second notice for that change; paying again is refused and notifies nothing.
  await x.pay(b.id);
  ns = await x.notices();
  assert.deepEqual(ns.map(n => n.kind).sort(), ['cancelled', 'refund_paid']);
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'devotee.notice.consent'));
  assert.equal(JSON.stringify(events).includes('9876543210'), false, 'evidence never holds the number');
  assert.equal(verifyChain(events).ok, true);
});

test('unsubscribe link: withdraws consent, erases the number, cancels pending notices, is idempotent and cannot be forged; delivery re-checks consent', async () => {
  const x = await world();
  const { h } = x;
  const b = await x.book({ phone: '9123456780', noticeConsent: true });
  await x.cancel(b.id);
  assert.deepEqual(await x.deliver(), { sent: 1, failed: 0, retried: 0 });
  await x.pay(b.id);
  const [paidNotice] = (await x.notices()).filter(n => n.kind === 'refund_paid');
  assert.equal(paidNotice.status, 'pending');
  const token = x.tokenOf(paidNotice.body);
  // Forged and altered links are refused and change nothing.
  const [enc, sig] = token.split('.');
  const otherTemple = Buffer.from(Buffer.from(enc, 'base64url').toString().replace('syn-temple-a', 'syn-temple-b')).toString('base64url');
  for (const bad of [enc + '.' + 'A'.repeat(22), otherTemple + '.' + sig, 'nonsense', '', 42]) assert.equal((await x.unsubscribe(bad)).status, 404, String(bad));
  assert.equal((await h.hospitalityStore.find('noticeConsents', {}, 10))[0].status, 'granted');
  // The public page carries no token and a strict policy; the token stays in the fragment.
  const page = await h.request('/unsubscribe', '');
  assert.equal(page.status, 200);
  assert.match(page.text, /data-unsubscribe/);
  // The real link: withdrawn, the pending notice cancelled, the number erased everywhere.
  const r = await x.unsubscribe(token);
  assert.deepEqual([r.status, r.json()], [200, { withdrawn: true, replayed: false, cancelled: 1 }]);
  const [consent] = await h.hospitalityStore.find('noticeConsents', {}, 10);
  assert.deepEqual([consent.status, consent.phone, consent.purposes, consent.withdrawnVia], ['withdrawn', undefined, [], 'unsubscribe_link']);
  const ns = await x.notices();
  assert.deepEqual(ns.map(n => [n.kind, n.status, n.recipient]).sort(), [['cancelled', 'sent', '91••••••80'], ['refund_paid', 'failed', '91••••••80']]);
  assert.equal(ns.find(n => n.kind === 'refund_paid')!.lastError, 'unsubscribed');
  const calls = x.sms.calls;
  assert.deepEqual(await x.deliver(), { sent: 0, failed: 0, retried: 0 });
  assert.equal(x.sms.calls, calls, 'nothing is sent after the withdrawal');
  // Using the link again only confirms it.
  assert.deepEqual((await x.unsubscribe(token)).json(), { withdrawn: true, replayed: true, cancelled: 0 });
  // A later booking without a fresh yes cannot text this devotee; with a fresh yes at the counter, consent is granted again (history kept).
  const again = await x.book({ phone: '9123456780', noticeConsent: true });
  const renewed = (await h.hospitalityStore.find('noticeConsents', {}, 10))[0];
  assert.deepEqual([renewed.status, renewed.phone, renewed.history.map(e => e.action)], ['granted', '9123456780', ['consent granted', 'consent withdrawn (unsubscribe link)', 'consent granted again']]);
  // Delivery-time check: a consent withdrawn after a notice was queued (simulated directly in the store) stops the send.
  await x.cancel(again.id);
  const queued = (await x.notices()).find(n => n.subjectId === again.id)!;
  await h.hospitalityStore.transact(tx => tx.update('noticeConsents', renewed.key, { version: renewed.version }, { status: 'withdrawn', version: renewed.version + 1 }, ['phone']));
  const before = x.sms.calls;
  assert.deepEqual(await x.deliver(), { sent: 0, failed: 1, retried: 0 });
  assert.equal(x.sms.calls, before);
  const stopped = (await h.hospitalityStore.get('ritualNotifications', queued.id))!;
  assert.deepEqual([stopped.status, stopped.lastError, stopped.recipient], ['failed', 'unsubscribed', '91••••••80']);
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'devotee.notice.unsubscribe' && e.detail?.cancelled === 1));
  assert.ok(events.some(e => e.action === 'amenities.notification.deliver' && e.outcome === 'denied' && e.detail?.reason === 'consent_withdrawn'));
  assert.equal(JSON.stringify(events).includes('9123456780'), false);
  assert.equal(verifyChain(events).ok, true);
});

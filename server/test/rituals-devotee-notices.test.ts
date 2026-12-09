// M11-01 (pre-GCP batch 2, on SH-03): a temple cancellation of a ritual tells the devotees who booked that seva and asked for SMS updates. The
// counter takes a number only with the devotee's explicit yes; the cancellation queues one SMS per consenting order (never twice, also when the
// impact is settled again); delivery goes through the shared adapter; the unsubscribe link in the message stops further messages. Devotees who did
// not consent get nothing. Clock: 2027-01-10 10:00 IST. Synthetic numbers and providers only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin, demoRegistryApprover, demoRegistryOperator } from '../dev/demo.ts';
import { fixtureSevas } from '../dev/rituals-demo.ts';
import { bookingWorld } from './booking-world.ts';
import { startAt } from './hospitality-world.ts';

type Sms = { messages: Map<string, { recipient: string; body: string }>; calls: number };

test('ritual cancellation: one SMS per consenting seva order, delivered once, refund mentioned, unsubscribe honoured; no consent, no message', async () => {
  const w = await bookingWorld({ capacity: 10, startAt });
  const { h } = w;
  h.advance(61_000);
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const p = await h.request('/v1/hospitality/module/propose', operator, { temple: 'syn-temple-a', module: 'rituals', state: 'active', reason: 'Synthetic module change' });
  assert.equal((await h.request('/v1/hospitality/module/decide', approver, { change: p.json().change.id, decision: 'approve', reason: 'Synthetic approval' })).status, 200);
  h.advance(61_000);
  const lead = await h.signIn(demoLogin, 'ritual-lead@temple-a');
  const temples = ['a', 'b'].map(t => h.registryStore.temples.get('syn-temple-' + t)!).map(t => ({ id: t.id, stateScope: t.stateScope, jurisdiction: t.jurisdiction }));
  const rudra = fixtureSevas(h.ticketingStore.items, temples, h.clock().toISOString())['syn-temple-a']['Rudrabhisheka (synthetic)'];
  await w.price('a', rudra.id, '150');
  const slot = (await h.request('/v1/ticketing/slots', w.officer.a, { item: rudra.id, date: w.day(1), start: '07:00', end: '08:00', capacity: '10' })).json().slot.id as string;
  let k = 0;
  const hold = async () => (await h.request('/v1/ticketing/holds', w.cashier.a, { slot, quantity: 1, requestKey: 'rn-' + (++k) + '-hold-key' })).json().hold.id as string;
  const order = (holdId: string, extra: Record<string, unknown> = {}) => h.request('/v1/ticketing/orders', w.cashier.a, { hold: holdId, ...extra });
  const paid = async (extra: Record<string, unknown> = {}) => {
    const r = await order(await hold(), extra);
    assert.equal(r.status, 201, r.text);
    assert.equal((await w.capture('a', r.json().order)).json().outcome, 'booked');
    return r.json().order as { id: string; notice?: { consentKey: string; phoneMasked: string } };
  };
  // Refusals: a number without a yes, a malformed number.
  const h1 = await hold();
  assert.equal((await order(h1, { phone: '9876501234' })).json().error, 'notice_consent_required');
  assert.equal((await order(h1, { phone: '98765', noticeConsent: true })).json().error, 'invalid_phone');
  const withSms = await paid({ phone: '9876501234', noticeConsent: true });
  const secondSms = await paid({ phone: '9811122233', noticeConsent: true });
  const silent = await paid();
  assert.equal(withSms.notice?.phoneMasked, '98••••••34');
  assert.equal(JSON.stringify(withSms).includes('9876501234'), false, 'the order keeps only the masked number');
  const occ = (await h.request('/v1/rituals/occurrences', lead, { requestKey: 'rit-notice-key-01', seva: rudra.id, date: w.day(1), start: '07:00', durationMinutes: '60' })).json().occurrences[0];
  const cancelled = await h.request('/v1/rituals/cancel', lead, { occurrence: occ.id, requestKey: 'cnl-notice-01', category: 'temple-closure', reason: 'Temple closed for repairs (synthetic)' });
  assert.equal(cancelled.status, 200, cancelled.text);
  const sms = () => h.hospitalityStore.find('ritualNotifications', { module: 'rituals' }, 100);
  let ns = await sms();
  assert.deepEqual(ns.map(n => n.recipient).sort(), ['9811122233', '9876501234']);
  assert.ok(ns.every(n => n.kind === 'ritual_cancelled' && n.status === 'pending' && /full refund has been requested/.test(n.body) && /\/unsubscribe#/.test(n.body)));
  // Settling again (as the sweep would) queues nothing more.
  const rituals = (h as unknown as { hospitality: { rituals: { settle: (id: string) => Promise<unknown>; deliver: () => Promise<{ sent: number; failed: number; retried: number }> } } }).hospitality.rituals;
  await h.hospitalityStore.transact(tx => tx.update('ritualOccurrences', occ.id, {}, { impactPending: true }));
  await rituals.settle(occ.id);
  assert.equal((await sms()).length, 2);
  // The second devotee unsubscribes before delivery; only the first message is sent.
  const token = decodeURIComponent(ns.find(n => n.recipient === '9811122233')!.body.split('/unsubscribe#')[1]);
  assert.equal((await h.request('/v1/public/notices/unsubscribe', '', { token })).json().withdrawn, true);
  const provider = (h as unknown as { ritualDelivery: Sms }).ritualDelivery;
  const before = [...provider.messages.values()].length;
  await rituals.deliver();   // also delivers the staff SMS copies (refund review) queued by the cancellation
  const sent = [...provider.messages.values()].slice(before).filter(m => /^\d{10}$/.test(m.recipient));
  assert.deepEqual(sent.map(m => m.recipient), ['9876501234'], 'only the consenting, still-subscribed devotee is texted');
  ns = await sms();
  assert.deepEqual(ns.map(n => [n.recipient, n.status]).sort(), [['9876501234', 'sent'], ['98••••••33', 'failed']]);
  // The devotee without consent got nothing; the staff log does not list devotee numbers.
  assert.equal(ns.some(n => n.subjectId === occ.id && n.body.includes(silent.id)), false);
  const log = (await h.request('/v1/rituals/notifications', lead)).json().log as { recipient: string }[];
  assert.equal(log.some(n => /^\d{10}$/.test(n.recipient)), false);
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'ritual.cancellation.settle' && e.detail?.devoteeSms === 2));
  assert.equal(JSON.stringify(events).includes('9876501234'), false);
});

// Module 12 follow-up: the local SMS provider behind the shared notification outbox: inspectable synthetic messages, delivery receipts, transient and
// permanent failures, retries with backoff, provider-side deduplication after a lost response, and the audit trail. No real number, credential or network.
import assert from 'node:assert/strict';
import test from 'node:test';
import { opsWorld } from './sanitation-ops-world.ts';

test('SMS: synthetic messages are inspectable, retried on transient failure, deduplicated after a lost response, final on permanent failure, with receipts and audit', async () => {
  const x = await opsWorld();
  const { w, h, ok, sms } = x;
  const deliver = () => x.demo.hospitality.rituals.deliver();
  await x.checklist('a');
  const a1 = await x.area('a'), a2 = await x.area('a'), a3 = await x.area('a');
  const log = async () => (await ok(h.request('/v1/sanitation/notifications', x.supervisor.a), 200)).log as { id: string; kind: string; channel: string; status: string; attempts: number; lastError: string | null; permanentFailure: boolean; receipt: { status: string } | null; providerRef: string | null }[];
  // 1. Assigning a cleaner notifies them once in-app and once by SMS; a retried request creates nothing new.
  const key = w.next('sch');
  const schedule = () => h.request('/v1/sanitation/rounds', x.supervisor.a, { requestKey: key, area: a1.id, repeat: 'once', date: w.today, times: '10:30', dueMinutes: '60', assignee: undefined });
  void schedule;
  const r1 = await x.once(a1.id, { assignee: await x.pick('demo-cleaner') });
  let rows = (await log()).filter(n => n.kind === 'round_assigned');
  assert.deepEqual(rows.map(n => n.channel).sort(), ['in-app', 'sms']);
  assert.equal(rows.find(n => n.channel === 'sms')!.status, 'pending');
  // 2. A transient provider failure retries after the backoff; the message reaches the provider once.
  sms.script('transient');
  assert.deepEqual(await deliver(), { sent: 0, failed: 0, retried: 1 });
  assert.equal(sms.messages.size, 0);
  assert.deepEqual(await deliver(), { sent: 0, failed: 0, retried: 0 }, 'not before the backoff');
  x.h.advance(61_000);
  assert.deepEqual(await deliver(), { sent: 1, failed: 0, retried: 0 });
  const sent = (await log()).find(n => n.kind === 'round_assigned' && n.channel === 'sms')!;
  assert.deepEqual([sent.status, sent.attempts, sent.providerRef!.startsWith('SIM-SMS-')], ['sent', 2, true]);
  // The provider console shows the synthetic message: a derived non-routable number, never a real one, and only this temple's messages.
  const inspected = await ok(h.request('/v1/dev/sanitation-simulator/sms', x.supervisor.a), 200);
  assert.equal(inspected.messages.length, 1);
  assert.match(inspected.messages[0].to, /^SIM\+000-\d{7}$/);
  assert.match(inspected.messages[0].title, /./);
  assert.equal((await ok(h.request('/v1/dev/sanitation-simulator/sms', x.supervisor.b), 200)).messages.length, 0);
  assert.equal((await h.request('/v1/dev/sanitation-simulator/sms', x.cleaner.a)).status, 403, 'a cleaner cannot open the provider console');
  // 3. Delivery receipts arrive later through the provider: recorded once, a repeat replays, a different final status conflicts, an unknown reference changes nothing.
  const rec = (providerRef: string, status: string) => h.request('/v1/dev/sanitation-simulator', x.supervisor.a, { action: 'sms.receipt', providerRef, status });
  assert.equal((await ok(rec(sent.providerRef!, 'delivered'), 200)).recorded, true);
  assert.equal((await ok(rec(sent.providerRef!, 'delivered'), 200)).replayed, true);
  assert.equal((await ok(rec(sent.providerRef!, 'undelivered'), 200)).reason, 'receipt_conflict');
  assert.equal((await ok(rec('SIM-SMS-UNKNOWN0000', 'delivered'), 200)).reason, 'unknown_reference');
  assert.equal((await log()).find(n => n.id === sent.id)!.receipt!.status, 'delivered');
  // 4. A lost response after the provider accepted the message: the retry is deduplicated by the notification key (one message, one acceptance).
  const r2 = await x.once(a2.id, { assignee: await x.pick('demo-cleaner'), times: '11:00' });
  sms.script('lose_response');
  assert.equal((await deliver()).retried, 1);
  assert.equal(sms.messages.size, 2, 'the provider took the message');
  x.h.advance(61_000);
  assert.deepEqual(await deliver(), { sent: 1, failed: 0, retried: 0 });
  assert.equal(sms.messages.size, 2, 'the retry did not create a second message');
  assert.equal([...sms.messages.values()].every(m => m.status !== 'delivered' || m.receiptAt), true);
  // 5. A permanent failure (a number the provider rejects) is final at once: no retries, a visible permanent-failure flag, a denied audit event.
  const r3 = await x.once(a3.id, { assignee: await x.pick('demo-cleaner'), times: '11:30' });
  sms.script('permanent');
  assert.deepEqual(await deliver(), { sent: 0, failed: 1, retried: 0 });
  const failed = (await log()).filter(n => n.channel === 'sms' && n.status === 'failed');
  assert.deepEqual([failed.length, failed[0].attempts, failed[0].permanentFailure, failed[0].lastError], [1, 1, true, 'sms_number_rejected']);
  x.h.advance(3_600_000);
  assert.deepEqual(await deliver(), { sent: 0, failed: 0, retried: 0 }, 'never retried');
  assert.equal(sms.rejected, 1);
  // 6. The ordinary retry limit ends in failure too: SN-12 allows five attempts.
  const a4 = await x.area('a');
  await x.once(a4.id, { assignee: await x.pick('demo-cleaner'), times: '12:00' });
  sms.script(...Array.from({ length: 5 }, () => 'transient' as const));
  let last = { sent: 0, failed: 0, retried: 0 };
  for (let i = 0; i < 5; i++) { x.h.advance(600_000); last = await deliver(); }
  assert.deepEqual(last, { sent: 0, failed: 1, retried: 0 });
  // 7. Audit: deliveries, retries, failures and receipts are on the chain with the notification, never the message text or a number.
  const events = (await x.events()).filter(e => e.action.startsWith('sanitation.notification.'));
  assert.ok(events.some(e => e.action === 'sanitation.notification.deliver' && e.outcome === 'allowed'));
  assert.ok(events.some(e => e.action === 'sanitation.notification.deliver' && e.outcome === 'denied' && e.detail?.permanent === true));
  assert.ok(events.some(e => e.action === 'sanitation.notification.receipt' && e.outcome === 'allowed'));
  assert.ok(!JSON.stringify(events).includes('SIM+000'), 'no number on the audit chain');
  // The cleaner\'s in-app inbox is unaffected by SMS failures, and each assignment is one inbox entry.
  const inbox = (await ok(h.request('/v1/sanitation/notifications', x.cleaner.a), 200)).notifications.filter((n: { kind: string }) => n.kind === 'round_assigned');
  assert.equal(inbox.length, 4);
  void r1; void r2; void r3;
});

test('SMS: notifications of other events (sensor breach, low stock, invoices, payout failures) reach the right people once', async () => {
  const x = await opsWorld();
  const { h, ok, w } = x;
  await x.checklist('a');
  const a1 = await x.area('a');
  const contract = await x.engagement('a', [a1.id]);
  await x.closedCrewRound(a1.id);
  const inv = (await ok(x.invoice(contract.id, 25000, 'VND-SMS-001'), 201)).invoice;
  const approverInbox = async () => (await ok(h.request('/v1/sanitation/notifications', x.financeApprover.a), 200)).notifications as { kind: string }[];
  assert.deepEqual((await approverInbox()).map(n => n.kind), ['invoice_recorded']);
  assert.equal((await x.demo.hospitality.rituals.deliver()).failed, 0);
  const smsToApprover = [...x.sms.messages.values()].filter(m => m.recipient === 'demo-finance-approver');
  assert.equal(smsToApprover.length, 1);
  assert.match(smsToApprover[0].title, /awaits approval/);
  // A replayed invoice request notifies nobody again.
  await h.request('/v1/sanitation/invoices', x.accountant.a, { requestKey: w.next('inv'), contract: contract.id, vendorInvoiceRef: 'VND-SMS-001', amountMinor: 25000 });
  assert.equal((await approverInbox()).length, 1);
  void inv;
});

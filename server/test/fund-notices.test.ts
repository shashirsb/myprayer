// M05-02 (pre-GCP batch 10): fund variance notices through the shared notification outbox (FX-2). Synthetic data, local SMS simulator only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFinanceApprover, demoLogin, demoPerson } from '../dev/demo.ts';
import { fundWorld } from './fund-world.ts';

const fundNotices = (w: Awaited<ReturnType<typeof fundWorld>>) => [...w.h.hospitalityStore.data.ritualNotifications.values()].filter(n => n.module === 'funds');

test('fund variance notices: raised, escalated and resolved alerts reach temple finance (in-app and simulated SMS) and Ministry finance oversight in scope, once each, without donor details', async () => {
  const w = await fundWorld();
  const small = (await w.donate('a', { amount: '300' })).json().receipt;
  await w.remit('a', [small.id], '299', { reference: 'DEP-NOTICE-1' });
  const alert = [...w.h.fundStore.data.alerts.values()].find(a => a.source.ref === 'DEP-NOTICE-1')!;
  assert.equal(alert.level, 'temple');
  const first = await w.h.hospitality.fundNotices!.sweep();
  assert.ok(first.queued > 0, JSON.stringify(first));
  // Idempotent and concurrent-safe.
  assert.equal((await w.h.hospitality.fundNotices!.sweep()).queued, 0);
  await Promise.all([w.h.hospitality.fundNotices!.sweep(), w.h.hospitality.fundNotices!.sweep()]);
  let ns = fundNotices(w);
  const raise = ns.filter(n => n.kind === 'alert_raise' && n.subjectId === alert.id);
  // Temple adjustment approvers and accountants of temple A only, each on both channels.
  const people = [...new Set(raise.map(n => n.recipient))].sort();
  assert.ok(people.includes(demoFinanceApprover) && people.includes(demoPerson), people.join(','));
  assert.deepEqual([...new Set(raise.map(n => n.channel))].sort(), ['in-app', 'sms']);
  assert.equal(new Set(raise.map(n => n.dedupeKey)).size, raise.length);
  assert.ok(ns.every(n => n.institution === 'syn-temple-a'));
  assert.equal(JSON.stringify(ns).includes('Lakshmi'), false, 'no donor details');
  assert.equal(JSON.stringify(ns).includes('9876501234'), false, 'no donor phone');
  // The sweep delivers SMS through the local simulator (synthetic, unroutable numbers) with evidence.
  await w.h.hospitality.sweep();
  const sms = fundNotices(w).filter(n => n.channel === 'sms');
  assert.ok(sms.length && sms.every(n => n.status === 'sent' && n.providerRef?.startsWith('SIM-SMS-')), JSON.stringify(sms.map(n => [n.status, n.lastError])));
  assert.ok(w.h.smsProvider.inspect('syn-temple-a').filter(m => m.title.includes('DEP-NOTICE-1')).every(m => m.to.startsWith('SIM+000-')));
  const ev = await w.h.events();
  assert.ok(ev.some(e => e.action === 'funds.notice.queue' && e.record === alert.id && e.detail?.change === 'raise'));
  assert.ok(ev.some(e => e.action === 'funds.notification.deliver' && e.outcome === 'allowed'));
  // Delivery receipt from the simulated provider is recorded once.
  const ref = sms[0].providerRef!;
  w.h.smsProvider.receipt(ref, 'delivered');
  assert.equal((await w.h.hospitality.rituals.receipt(ref, 'delivered')).recorded, true);
  assert.equal((await w.h.hospitality.rituals.receipt(ref, 'delivered')).recorded, false);

  // Large variance: Ministry at once, so the escalation notice reaches Ministry finance oversight too.
  const big = (await w.donate('a', { amount: '20000', mode: 'cheque', reference: 'CHQ-NOTICE-1' })).json().receipt;
  assert.equal((await w.remit('a', [big.id], '9000', { reference: 'DEP-NOTICE-BIG' })).status, 201);
  const bigAlert = [...w.h.fundStore.data.alerts.values()].find(a => a.source.ref === 'DEP-NOTICE-BIG')!;
  assert.equal(bigAlert.level, 'ministry');
  await w.h.hospitality.fundNotices!.sweep();
  ns = fundNotices(w);
  const esc = ns.filter(n => n.kind === 'alert_escalate' && n.subjectId === bigAlert.id);
  assert.ok(esc.length > 0);
  assert.match(esc[0].body, /11,000\.00/);
  // Ministry inbox: only escalations, read-only by recipient.
  const ministryInbox = await w.h.request('/v1/notices/funds', w.ministryFinance);
  assert.equal(ministryInbox.status, 200, ministryInbox.text);
  const mi = ministryInbox.json() as { workspace: string; notifications: { kind: string; subjectNumber: string; id: string }[]; log: unknown };
  assert.equal(mi.workspace, 'ministry');
  assert.ok(mi.notifications.length > 0 && mi.notifications.every(n => n.kind === 'alert_escalate'));
  assert.ok(mi.notifications.some(n => n.subjectNumber === 'DEP-NOTICE-BIG'));
  assert.equal(mi.log, null);
  const ministryPage = await w.h.request('/ministry/notices/funds', w.ministryFinance);
  assert.equal(ministryPage.status, 200, ministryPage.text);
  assert.match(ministryPage.text, /data-fund-notices/);

  // Temple inbox, delivery log for finance, mark read; another temple's reviewer sees nothing and cannot mark it.
  const inbox = await w.h.request('/v1/notices/funds', w.reviewer.a);
  assert.equal(inbox.status, 200, inbox.text);
  const tv = inbox.json() as { notifications: { id: string; readAt?: string }[]; log: { channel: string }[] | null };
  assert.ok(tv.notifications.length >= 2 && tv.log && tv.log.some(l => l.channel === 'sms'));
  const page = await w.h.request('/temple/notices/funds', w.reviewer.a);
  assert.equal(page.status, 200, page.text);
  assert.match(page.text, /data-fund-notice-log/);
  assert.match(page.text, /DEP-NOTICE-1/);
  const other = await w.h.request('/v1/notices/funds/read', w.reviewer.b, { notification: tv.notifications[0].id });
  assert.equal(other.status, 404);
  assert.equal((await w.h.request('/v1/notices/funds', w.reviewer.b)).json().notifications.length, 0);
  const read = await w.h.request('/v1/notices/funds/read', w.reviewer.a, { notification: tv.notifications[0].id });
  assert.equal(read.status, 200, read.text);
  assert.ok(read.json().notification.readAt);
  // A counter worker (no finance power) is refused the inbox.
  assert.equal((await w.h.request('/v1/notices/funds', w.counter.a)).status, 403);
  // Link from the reconciliation alerts section.
  assert.match((await w.h.request('/temple/donations/reconcile', w.reviewer.a)).text, /data-fund-notices-link/);

  // Resolution notifies the temple once.
  const remId = [...w.h.fundStore.data.remittances.values()].find(r => r.reference === 'DEP-NOTICE-1')!.id;
  w.h.resetSessions();
  const reviewer = await w.h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  assert.equal((await w.h.request('/v1/funds/remittances/review', reviewer, { remittance: remId, decision: 'accept', reason: 'One rupee short at the bank' })).status, 200);
  await w.h.hospitality.fundNotices!.sweep();
  const resolved = fundNotices(w).filter(n => n.kind === 'alert_resolve' && n.subjectId === alert.id);
  assert.ok(resolved.length > 0);
  assert.equal((await w.h.hospitality.fundNotices!.sweep()).queued, 0);
  void demoLogin;
});

test('fund variance notices: changes older than the look-back are not notified; a transient SMS failure retries with backoff, a permanent one stops', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const d = (await w.donate('a', { amount: '400' })).json().receipt;
  await w.remit('a', [d.id], '390', { reference: 'DEP-OLD-1' });
  const alert = [...w.h.fundStore.data.alerts.values()].find(a => a.source.ref === 'DEP-OLD-1')!;
  // 80 hours pass with no notice sweep: the raise is older than 72 hours; the fund sweep then escalates it (a fresh change, notified).
  w.h.advance(80 * 3_600_000);
  await w.h.funds.alerts.sweep();
  w.h.smsProvider.script('transient', 'permanent');
  await w.h.hospitality.fundNotices!.sweep();
  const ns = fundNotices(w).filter(n => n.subjectId === alert.id);
  assert.equal(ns.filter(n => n.kind === 'alert_raise').length, 0, 'raise is older than the look-back');
  assert.ok(ns.some(n => n.kind === 'alert_escalate'));
  await w.h.hospitality.rituals.sweep();
  const sms = () => fundNotices(w).filter(n => n.subjectId === alert.id && n.channel === 'sms');
  assert.ok(sms().some(n => n.status === 'pending' && n.lastError === 'sms_provider_unavailable' && n.attempts === 1), JSON.stringify(sms().map(n => [n.status, n.lastError, n.attempts])));
  assert.ok(sms().some(n => n.status === 'failed' && n.permanentFailure), 'a permanent rejection is final');
  w.h.advance(10 * 60_000);
  await w.h.hospitality.rituals.sweep();
  assert.ok(sms().filter(n => !n.permanentFailure).every(n => n.status === 'sent'));
});

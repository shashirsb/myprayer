// Red Team Phase 4 round 2: hundi opening schedule and the configurable banking deadline. Default none; the administrator proposes with a reason, the EO approves; a pending
// proposal changes nothing; due, overdue and in-progress are worked out in Indian Standard Time; an overdue box raises one alert that clears when it is opened; a change approved
// while a box is overdue keeps the old due date; an early opening needs a reason; the banking deadline is configurable (same day) instead of fixed at 72 hours.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoGrantApprover, demoLogin, demoModuleAdmin } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { makeFundAlerts } from '../src/fund-alerts.ts';
import { bankingOverdue, istDate, scheduleStatus } from '../src/hundi-schedule.ts';
import type { FundSetting } from '../src/funds-store.ts';
import { fundWorld } from './fund-world.ts';

const setting = (value: FundSetting['current'], since = '2026-01-01T00:00:00Z', extra: Partial<FundSetting> = {}): FundSetting => ({ id: 'box:x', institution: 't', scope: 'hundi_schedule', boxId: 'x', current: value, since, version: 1, history: [], ...extra });

test('schedule status is exact in Indian Standard Time, and a banking deadline of the same day is judged on the IST day', () => {
  const s = setting({ enabled: true, intervalDays: 7, firstDue: '2026-03-10', custodianRole: 'hundi-counter' });
  const at = (iso: string) => new Date(iso);
  assert.equal(scheduleStatus(null, {}, [], at('2026-03-09T00:00:00Z')).state, 'not_scheduled');
  assert.equal(scheduleStatus(s, {}, [], at('2026-03-08T18:29:00Z')).state, 'on_schedule', '23:59 IST on 8 March is the day before');
  assert.equal(scheduleStatus(s, {}, [], at('2026-03-09T18:30:00Z')).state, 'due', 'midnight IST starts the due day');
  assert.equal(scheduleStatus(s, {}, [], at('2026-03-10T18:30:00Z')).state, 'overdue');
  assert.equal(scheduleStatus(s, { openOpeningId: 'o1' }, [], at('2026-03-20T00:00:00Z')).state, 'in_progress');
  const opened = scheduleStatus(s, {}, [{ openedAt: '2026-03-12T05:00:00Z' }], at('2026-03-13T00:00:00Z'));
  assert.deepEqual([opened.state, opened.nextDue], ['on_schedule', '2026-03-19'], 'the next opening is the interval after the last opening');
  assert.equal(scheduleStatus(setting(s.current, s.since, { carryDue: '2026-03-10' }), {}, [], at('2026-03-15T00:00:00Z')).nextDue, '2026-03-10', 'an overdue date is carried until the box is opened');
  assert.equal(istDate(at('2026-03-10T18:31:00Z')), '2026-03-11');
  const sameDay = { id: 'bank:t', institution: 't', scope: 'banking' as const, current: { sameDay: true, hours: 24 }, version: 1, history: [] };
  assert.equal(bankingOverdue(sameDay, '2026-03-10T06:00:00Z', at('2026-03-10T17:00:00Z')), false, 'still the same IST day');
  assert.equal(bankingOverdue(sameDay, '2026-03-10T06:00:00Z', at('2026-03-10T18:31:00Z')), true, 'the IST day is over');
  assert.equal(bankingOverdue(null, '2026-03-10T06:00:00Z', at('2026-03-13T05:00:00Z')), false, 'default 72 hours: not yet');
  assert.equal(bankingOverdue(null, '2026-03-10T06:00:00Z', at('2026-03-13T07:00:00Z')), true);
});

test('the administrator proposes, the EO approves; overdue boxes raise one alert; an early opening needs a reason; the banking deadline can be the same day', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const { h } = w;
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  const seat = (login: string, role: string) => { const a = { ...assignmentFor(role, place, h.clock().getTime(), true), id: role + '@final' }; h.accounts.get(login)!.assignments.push(a); return a.id; };
  w.minute();
  const admin = await h.signIn(demoModuleAdmin, seat(demoModuleAdmin, 'hundi-administrator'));
  const eo = await h.signIn(demoGrantApprover, seat(demoGrantApprover, 'executive-officer'));
  const day = (n: number) => new Date(h.clock().getTime() + 5.5 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
  const box = async (code: string, seal: string) => (await h.request('/v1/hundi/boxes', w.hundi.a, { code, location: 'Synthetic corridor', fund: 'general', seal })).json().box.id as string;
  const b1 = await box('SCH-01', 'SL-300001'), b2 = await box('SCH-02', 'SL-300002');
  const propose = (who: string, body: Record<string, unknown>) => h.request('/v1/hundi/schedule', who, { scope: 'hundi_schedule', ...body });
  const ok = { enabled: 'yes', intervalDays: 7, firstDue: day(3), custodianRole: 'hundi-counter', reason: 'Open every week' };
  assert.equal((await propose(w.counter.a, { box: b1, ...ok })).status, 403, 'a cashier cannot propose');
  assert.equal((await propose(admin, { box: b1, ...ok, reason: '' })).status, 400);
  assert.equal((await propose(admin, { box: b1, ...ok, intervalDays: 0 })).json().error, 'invalid_interval');
  assert.equal((await propose(admin, { box: b1, ...ok, firstDue: day(-2) })).json().error, 'first_date_in_past');
  assert.equal((await propose(admin, { box: b1, ...ok, custodianRole: 'cashier' })).json().error, 'invalid_custodian_role');
  const asked = await propose(admin, { box: b1, ...ok });
  assert.equal(asked.status, 200, asked.text); assert.equal(asked.json().schedule.status, 'waiting_for_executive_officer');
  assert.equal((await propose(admin, { box: b1, ...ok })).status, 409, 'one proposal at a time');
  let v = (await import('../src/hundi-schedule.ts')).scheduleStatus;
  const settingOf = (id: string) => h.fundStore.data.fundSettings.get('box:' + id)!;
  assert.equal(settingOf(b1).current, undefined, 'a pending proposal changes nothing');
  assert.equal((await h.request('/v1/hundi/schedule/decide', admin, { id: 'box:' + b1, decision: 'approve', reason: 'self approve' })).status, 403, 'the proposer cannot approve');
  assert.equal((await h.request('/v1/hundi/schedule/decide', eo, { id: 'box:' + b1, decision: 'approve', reason: 'Looks fine to me' })).status, 200);
  assert.equal(settingOf(b1).current?.intervalDays, 7); assert.equal(settingOf(b1).history.length, 2);
  // An EO's own proposal is approved at once. Box 2 is due today.
  assert.equal((await propose(eo, { box: b2, ...ok, firstDue: day(0), reason: 'EO forgot to confirm' })).json().error, 'eo_confirmation_required');
  assert.equal((await propose(eo, { confirmOwn: 'yes', box: b2, ...ok, firstDue: day(0), reason: 'EO sets it' })).json().schedule.status, 'approved');
  // Early opening of box 1 (due in 3 days): a reason is required and recorded.
  const openBody = (box: string, key: string, extra: Record<string, unknown> = {}) => ({ box, requestKey: key, sealFound: box === b1 ? 'SL-300001' : 'SL-300002', sealIntact: 'yes', ...extra });
  const noReason = await h.request('/v1/hundi/openings', w.hundi.a, openBody(b1, 'hun-early-1'));
  assert.equal(noReason.status, 400); assert.equal(noReason.json().error, 'early_opening_reason_required');
  const early = await h.request('/v1/hundi/openings', w.hundi.a, openBody(b1, 'hun-early-2', { earlyReason: 'Festival crowd, the box is full' }));
  assert.equal(early.status, 201, early.text); assert.equal(early.json().opening.early.reason, 'Festival crowd, the box is full');
  // Box 2 is due today: opening it needs no reason. Leave it unopened: next day it is overdue and one alert is raised for the EO and DC to see.
  const alerts = makeFundAlerts(h.fundStore, { activeActor: async () => { throw new Error('unused'); } } as never, { registry: h.registryStore as never, clock: h.clock });
  assert.equal((await alerts.sweep()).raised, 0, 'due today is not overdue');
  h.advance(86_400_000 * 1.2);
  assert.equal((await alerts.sweep()).raised, 1, 'overdue the next day');
  assert.equal((await alerts.sweep()).raised, 0, 'one alert for one overdue event');
  const open = [...h.fundStore.data.alerts.values()].filter(a => a.open);
  assert.equal(open[0].source.kind, 'hundi_opening_overdue'); assert.match(open[0].source.ref, /Box SCH-02/);
  // A change approved while overdue keeps the old due date until the box is opened (the overdue record is not lost).
  w.minute(); h.resetSessions();
  const hundi2 = await h.signIn(demoLogin, 'hundi-counter@temple-a'), counter2 = await h.signIn(demoLogin, 'donation-counter-worker@temple-a'); const admin2 = await h.signIn(demoModuleAdmin, 'hundi-administrator@final'); const eo2 = await h.signIn(demoGrantApprover, 'executive-officer@final');
  assert.equal((await propose(admin2, { box: b2, ...ok, intervalDays: 30, firstDue: day(10), reason: 'Move it to monthly' })).status, 200);
  assert.equal((await h.request('/v1/hundi/schedule/decide', eo2, { id: 'box:' + b2, decision: 'approve', reason: 'Looks fine to me' })).status, 200);
  assert.equal(settingOf(b2).current?.intervalDays, 30); assert.ok(settingOf(b2).carryDue, 'the old due date is carried');
  assert.equal((await alerts.sweep()).raised, 0, 'still the same overdue event');
  assert.equal([...h.fundStore.data.alerts.values()].filter(a => a.open).length, 1);
  // Opening the box ends the overdue event: the alert resolves and stays on record.
  assert.equal((await h.request('/v1/hundi/openings', hundi2, openBody(b2, 'hun-late-1'))).status, 201);
  await alerts.sweep();
  assert.equal([...h.fundStore.data.alerts.values()].filter(a => a.status === 'resolved').length, 1, 'the history is kept');
  // Banking deadline: default 72 hours; the administrator proposes the same day; the EO approves; a day-old receipt is then overdue although 72 hours have not passed.
  await w.donate('a', {}, counter2);
  const bank = (who: string, body: Record<string, unknown>) => h.request('/v1/hundi/schedule', who, { scope: 'banking', ...body });
  assert.equal((await bank(admin2, { sameDay: 'no', hours: 5, reason: 'too short' })).json().error, 'invalid_banking_hours');
  assert.equal((await bank(admin2, { sameDay: 'yes', reason: 'The temple banks every evening' })).status, 200);
  assert.equal((await h.request('/v1/hundi/schedule/decide', eo2, { id: 'bank:' + w.temple('a'), decision: 'approve', reason: 'Agreed with banking' })).status, 200);
  h.advance(86_400_000 * 1.2);
  const sweep = await alerts.sweep();
  assert.ok(sweep.raised >= 1);
  assert.ok([...h.fundStore.data.alerts.values()].some(a => a.open && a.source.kind === 'deposit_overdue'), 'overdue by the same-day rule');
  void v;
});

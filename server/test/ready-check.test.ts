// "Ready to …?" cards: plain checklist, who fixes each item, the person's work phone, and the ready state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readyCheck, askFrom, phoneText } from '../src/ready-check.ts';
import { cashierReady } from '../src/counter-view.ts';
import { workPhoneOf } from '../src/access.ts';

const board = (over: Record<string, unknown> = {}) => ({ station: 'Counter 1', today: '2026-12-14', slots: [], holds: [], holdSeconds: 600, printer: true,
  reason: 'No slots are open for today. Ask the Executive Officer to check today’s schedule in E-ticketing.', ...over });
const slot = { slot: 's1', name: 'Archana', kind: 'seva', date: '2026-12-14', start: '09:00', end: '10:00', capacity: 50, remaining: 10, unitAmountMinor: 50000 };

test('askFrom turns a refusal into who fixes it and a polite request', () => {
  assert.deepEqual(askFrom('No slots are open for today. Ask the Executive Officer to check today’s schedule in E-ticketing.'),
    { who: 'Executive Officer', said: 'No slots are open for today.', ask: 'Please check today’s schedule in E-ticketing.' });
  assert.equal(askFrom('Sales have ended for today. Ask the Executive Officer if another slot is needed today.').ask, 'Please check if another slot is needed today.');
  assert.equal(askFrom('Something else.').who, undefined);
});

test('cashier card lists blockers with the named person, a tap-to-call number and a message to copy', () => {
  const html = cashierReady('Lotus', board({ printer: false }), { required: true, till: null, blocker: { status: 'missing', counter: 'Counter 1' } }, undefined,
    { 'Executive Officer': { name: 'Lakshmi Rao', phone: '+919845012345', caller: 'Lakshmi Rao' }, 'Ticketing Supervisor': { name: 'Ravi Kumar' } });
  assert.match(html, /Not ready yet · 2 of 3 to fix/);
  assert.match(html, /Who fixes this: <strong>Lakshmi Rao \(Executive Officer\)<\/strong>/);
  assert.match(html, /href="tel:\+919845012345"[^>]*>Call Lakshmi · \+91 98450 12345</);
  assert.match(html, /Hello Lakshmi\. Counter 1 at Lotus has no tickets to sell today\. Please check today’s schedule/);
  assert.match(html, /Who fixes this: <strong>Ravi Kumar \(Ticketing Supervisor\)<\/strong>/);
  // Cash is shown but does not block: UPI and card still work.
  assert.match(html, /class="soft"[^]*No opening cash yet[^]*UPI and card work now/);
});

test('cashier card collapses to "your work today" once everything is ready', () => {
  const html = cashierReady('Lotus', board({ slots: [slot], reason: undefined, paid: [{ id: 'p', service: 'Archana', amount: 500, at: '2026-12-14T04:00:00Z' }] }),
    { required: true, till: 't1' });
  assert.match(html, /class="ready-check ready"/);
  assert.match(html, /You are ready to sell[^]*Your work today: sell tickets\. 1 ticket on sale · 1 sold by you so far/);
  assert.doesNotMatch(html, /Copy message/);
});

test('ready check escapes text and renders nothing without rows', () => {
  assert.equal(readyCheck({ id: 'x', title: 'T', readyText: 'R', rows: [] }), '');
  assert.match(readyCheck({ id: 'x', title: 'T', readyText: 'R', rows: [{ ok: false, title: '<b>' }] }), /&lt;b&gt;/);
});

test('work phone accepts common Indian formats and refuses junk', () => {
  assert.equal(workPhoneOf('98450 12345'), '+919845012345');
  assert.equal(workPhoneOf('+91 98450-12345'), '+919845012345');
  assert.equal(workPhoneOf('080 2222 3333'), '08022223333');
  assert.equal(workPhoneOf('call me'), null);
  assert.equal(workPhoneOf('123'), null);
  assert.equal(phoneText('+919845012345'), '+91 98450 12345');
});

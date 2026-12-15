import { test } from 'node:test';
import assert from 'node:assert/strict';
import { casePathCard, caseStops, currentCaseStop, dueWords, workCard, workGroups } from '../src/grievance-path.ts';

const people = {
  'helpdesk-operator': [{ name: 'Arun Poojary', phone: '9000020004', login: 'syn-arun-poojary' }],
  'grievance-officer': [{ name: 'Naveen Kamath', phone: '9000020009', login: 'syn-naveen-kamath' }],
  'executive-officer': [{ name: 'Rajesh Hebbar', phone: '9000020001', login: 'syn-rajesh-hebbar' }],
};
const base = { number: 'TR-X/GRV/000001', receivedAt: '2026-12-14T18:00:00Z', receivedBy: 'syn-arun-poojary', receivedRole: 'helpdesk-operator', responseDueAt: '2026-12-17T18:00:00Z',
  overdue: false, escalated: false, hoursOverdue: 0, hoursLeft: 72, missedDeadline: false };
const assignee = { personId: 'syn-naveen-kamath', role: 'grievance-officer', assignedBy: 'syn-arun-poojary', assignedByRole: 'helpdesk-operator', at: '2026-12-14T18:05:00Z' };
const none = { assign: false, respond: false, resolve: false };

test('the complaint path follows the case status and who may act', () => {
  const fresh = caseStops({ ...base, status: 'new', assignee: null }, { ...none, assign: true }, 'syn-arun-poojary', people);
  assert.deepEqual(fresh.map(s => s.state), ['done', 'now', 'later', 'later']);
  assert.equal(currentCaseStop(fresh).id, 'assign');
  const officerView = caseStops({ ...base, status: 'assigned', assignee }, { ...none, respond: true }, 'syn-naveen-kamath', people);
  assert.equal(currentCaseStop(officerView).id, 'answer');
  assert.equal(currentCaseStop(officerView).state, 'now');
  const deskView = caseStops({ ...base, status: 'assigned', assignee }, { ...none, assign: true }, 'syn-arun-poojary', people);
  assert.equal(currentCaseStop(deskView).state, 'waiting');
  assert.equal(currentCaseStop(deskView).who[0]?.person?.name, 'Naveen Kamath');
  const closed = caseStops({ ...base, status: 'resolved', assignee, response: { at: base.receivedAt }, resolution: { at: base.receivedAt } }, none, 'x', people);
  assert.ok(closed.every(s => s.state === 'done'));
});

test('the card names the person who has the complaint, with a phone, and never a login when a name is known', () => {
  const c = { ...base, status: 'assigned', assignee };
  const html = casePathCard(c, caseStops(c, { ...none, assign: true }, 'syn-arun-poojary', people), people, { forms: {}, viewerIsDesk: true });
  assert.match(html, /Waiting on Naveen Kamath/);
  assert.match(html, /tel:\+919000020009/);
  assert.doesNotMatch(html, /syn-naveen-kamath/);
  const late = { ...c, overdue: true, escalated: true, hoursOverdue: 50, hoursLeft: null };
  const lateHtml = casePathCard(late, caseStops(late, none, 'syn-rajesh-hebbar', people), people, { forms: {}, viewerIsDesk: false });
  assert.match(lateHtml, /Rajesh Hebbar/, 'a late complaint names the EO to call');
});

test('deadlines are said in days and dates, not hours alone', () => {
  assert.match(dueWords({ ...base, status: 'assigned' }), /^Answer by .+ \(3 days left\)$/);
  assert.match(dueWords({ ...base, status: 'assigned', overdue: true, escalated: true, hoursOverdue: 5, hoursLeft: null }), /^Late by 5 hours: .+ the EO is told$/);
  assert.equal(dueWords({ ...base, status: 'responded', missedDeadline: false }), 'Answered in time');
});

test('the worklist puts each role’s own work first and the late ones before the rest', () => {
  const row = (id: string, status: string, extra = {}) => ({ ...base, id, number: 'TR-X/GRV/' + id, category: 'prasada', status, channel: 'help-desk', mine: false, assignee: status === 'new' ? null : 'syn-naveen-kamath', ...extra });
  const rows = [row('1', 'new'), row('2', 'assigned', { mine: true }), row('3', 'assigned', { overdue: true }), row('4', 'responded', { mine: true }), row('5', 'resolved')];
  assert.deepEqual(workGroups(rows, { desk: true, officer: false }).map(g => g.id + ':' + g.rows.length), ['needs-officer:1', 'late:1', 'with-officer:2']);
  assert.deepEqual(workGroups(rows, { desk: false, officer: true }).map(g => g.id + ':' + g.rows.length), ['to-answer:1', 'to-close:1', 'late:1', 'needs-officer:1']);
  assert.match(workCard(rows[1]!, '/x', x => x, people), /With you/);
  assert.match(workCard(rows[2]!, '/x', x => x, people), /With Naveen Kamath/);
});

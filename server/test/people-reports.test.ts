// Red Team Phase 2 (IA-G9): the nine people reports read the right people, hide other temples, and export as CSV.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReport, reportCsv, reportKinds } from '../src/people-reports.ts';
import type { PeopleData } from '../src/people-reports.ts';
import type { Account, Assignment } from '../src/access.ts';

const now = new Date('2026-12-21T10:00:00Z'), day = 86400000;
const asg = (id: string, role: string, institution: string, extra: Partial<Assignment> = {}): Assignment => ({ id, role, institution, permissions: ['ticket.lookup'], validFrom: new Date(now.getTime() - day), ...extra });
const person = (id: string, name: string, ...assignments: Assignment[]): Account => ({ id, personId: id, displayName: name, staffLogin: id, enabled: true, enrollment: null, assignments, homeInstitution: assignments[0]?.institution, addedBy: 'eo', addedAt: new Date(now.getTime() - 3 * day) });
const data = (): PeopleData => ({ institution: 'temple-a', templeName: 'Sri Vishnu Saraswathy Temple', now, requests: [{ subjectAccountId: 'arjun', subjectPersonId: 'arjun', role: 'ticketing-administrator', state: 'proposed', proposedBy: 'eo', createdAt: now, validUntil: new Date(now.getTime() + 300 * day) }],
  accounts: [
    person('eo', 'Meera Rao', asg('eo@a', 'executive-officer', 'temple-a')),
    person('arjun', 'Arjun Hegde', asg('adm@a', 'ticketing-administrator', 'temple-a', { authority: [{ reference: 'ORDER-9', permission: 'refund.approve', validFrom: new Date(now.getTime() - day), validUntil: new Date(now.getTime() + 20 * day), delegable: false } as never] })),
    person('lakshmi', 'Lakshmi Gowda', asg('c@a', 'cashier', 'temple-a'), asg('old@a', 'cashier', 'temple-a', { revoked: true })),
    { ...person('ravi', 'Ravi Kumar', asg('g@a', 'gate-verifier', 'temple-a')), suspended: { at: now, by: 'eo', reason: 'Cash difference under review', removalRequested: true } },
    person('cover', 'Cover Person', asg('d@a', 'cashier', 'temple-a', { delegation: { fromPersonId: 'eo', fromAssignmentId: 'eo@a', instrument: 'Order 5/2026', reason: 'EO on leave' } })),
    person('stranger', 'Other Temple Person', asg('x@b', 'cashier', 'temple-b')),
  ],
  events: [
    { id: '1', seq: 1, prevHash: '', hash: '', actor: 'ravi', actorType: 'person', action: 'first_factor', outcome: 'denied', reason: 'retry_later', policyVersion: 'p', at: now.toISOString(), detail: {} },
    { id: '2', seq: 2, prevHash: '', hash: '', actor: 'eo', actorType: 'person', action: 'account_suspended', outcome: 'allowed', reason: 'Cash difference under review', policyVersion: 'p', at: now.toISOString(), detail: { subject: 'ravi' } },
    { id: '3', seq: 3, prevHash: '', hash: '', actor: 'stranger', actorType: 'person', action: 'first_factor', outcome: 'denied', policyVersion: 'p', at: now.toISOString(), detail: {} },
  ] });

test('every report builds, stays inside the temple and exports as CSV', () => {
  for (const [kind] of reportKinds) {
    const r = buildReport(kind, data());
    assert.equal(r.columns.length > 2, true, kind);
    assert.ok(r.rows.every(row => row.length === r.columns.length), kind + ' rows match columns');
    assert.ok(!JSON.stringify(r.rows).includes('Other Temple Person'), kind + ' leaks another temple');
    assert.match(reportCsv(r), /^\uFEFF/);
  }
});

test('the register, assignments, delegations, expiry, unassigned and security reports say the right things', () => {
  const d = data();
  const reg = buildReport('staff-register', d).rows;
  assert.deepEqual(reg.map(r => [r[0], r[2]]), [['Arjun Hegde', 'Active'], ['Cover Person', 'Active'], ['Lakshmi Gowda', 'Active'], ['Meera Rao', 'Active'], ['Ravi Kumar', 'Suspended']]);
  const roles = buildReport('role-assignments', d).rows;
  assert.ok(roles.some(r => r[0] === 'Lakshmi Gowda' && r[5] === 'Ended'), 'ended roles stay visible');
  assert.ok(roles.some(r => r[0] === 'Ravi Kumar' && r[5] === 'Suspended'));
  assert.deepEqual(buildReport('delegations', d).rows.map(r => [r[0], r[1], r[5]]), [['Cover Person', 'Meera Rao', 'EO on leave']]);
  assert.deepEqual(buildReport('authority-expiry', d).rows.map(r => [r[0], r[2], r[5]]), [['Arjun Hegde', 'refund.approve', 'Ends soon']]);
  assert.ok(buildReport('unassigned', d).rows.some(r => r[1] === 'Hundi administrator' && r[3] === 'Nobody yet'));
  assert.ok(!buildReport('unassigned', d).rows.some(r => r[1] === 'E-ticket administrator'));
  assert.deepEqual(buildReport('approvals', d).rows.map(r => [r[0], r[4]]), [['Arjun Hegde', 'Waiting']]);
  const sec = buildReport('security-activity', d).rows;
  assert.equal(sec.length, 2); assert.ok(sec.some(r => r[1] === 'first factor' && r[3] === 'denied') && sec.some(r => r[1] === 'account suspended'));
  assert.ok(buildReport('lifecycle-history', d).rows.some(r => r[1] === 'account suspended' && r[2] === 'Ravi Kumar'));
});

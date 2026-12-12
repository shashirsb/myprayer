import assert from 'node:assert/strict';
import test from 'node:test';
import { demoPersonas, demoApprover, demoTicketingSupervisor, demoFinanceApprover } from '../dev/demo.ts';

test('demo approval assignments retain the role and scope instead of the temple record id', () => {
  const { accounts } = demoPersonas({});
  for (const [login, role] of [[demoApprover, 'appointed-administrator'], [demoTicketingSupervisor, 'ticketing-supervisor'], [demoFinanceApprover, 'finance-approver']] as const) {
    const assignments = accounts.get(login)!.assignments;
    assert.deepEqual(assignments.map(a => a.id), [role + '@kabbalamma-demo', role + '@sample-b-demo']);
    assert.ok(assignments.every(a => a.role === role && a.jurisdiction === 'ka-dist-demo'));
  }
});

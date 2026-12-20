// PB-1 (Shashi 2026-12-20, "should budget and payroll be approved by the EO, like assets? Yes, everything"): at an EO-final temple the
// Executive Officer approves the annual budget, the contract-labour budget and payroll; the administrator and accountant only prepare them.
// The preparer never approves their own proposal, and the administrator no longer holds the approval (src/roles.ts templeDecisions).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoCleaner, demoGrantApprover, demoSanitationAccountant, demoSanitationSupervisor } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { hospitalityWorld } from './hospitality-world.ts';

test('PB-1: at an EO-final temple the EO approves budgets, labour budgets and payroll', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], governance: ['a'] } });
  const { h } = w;
  w.minute();
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  const seat = (login: string, role: string) => { const a = { ...assignmentFor(role, place, h.clock().getTime(), true, true), id: role + '@final' }; h.accounts.get(login)!.assignments.push(a); return a.id; };
  const roles = [[demoGrantApprover, 'executive-officer'], [demoApprover, 'appointed-administrator'], [demoSanitationAccountant, 'accountant'], [demoSanitationSupervisor, 'module-supervisor']] as const;
  const ids = roles.map(([login, role]) => seat(login, role));
  const sign = async () => {
    const s: string[] = [];
    for (const [i, [login]] of roles.entries()) { s.push(await h.signIn(login, ids[i])); if (i === 1) w.minute(); }
    return { eo: s[0], admin: s[1], accountant: s[2], supervisor: s[3] };
  };
  let s = await sign();
  const post = (path: string, who: string, body: Record<string, unknown> = {}) => h.request(path.startsWith('/') ? path : '/v1/staffing/' + path, who, { requestKey: w.next('k'), ...body });
  // Annual budget: the administrator prepares it, the EO approves it, the administrator cannot.
  const b = (await w.ok(post('budgets', s.admin, { period: 'FY2026-27', from: '2027-04-01', to: '2028-03-31', reason: 'Annual budget', lines: 'MNT|Maintenance|80000' }))).budget;
  assert.equal((await post('budgets/decide', s.admin, { budget: b.id, decision: 'approve', note: 'Self approval' })).status, 403);
  assert.match((await h.request('/temple/staffing', s.eo)).text, /Check the lines and decide/, 'the EO has a card to decide');
  assert.match((await h.request('/temple/staffing/budgets/' + b.id, s.eo)).text, /\/v1\/staffing\/budgets\/decide/, 'the EO sees the approve form');
  assert.doesNotMatch((await h.request('/temple/staffing/budgets/' + b.id, s.admin)).text, /\/v1\/staffing\/budgets\/decide/, 'the administrator does not');
  assert.equal((await w.ok(post('budgets/decide', s.eo, { budget: b.id, decision: 'approve', note: 'Checked against the plan' }), 200)).budget.status, 'approved');
  // Contract-labour budget.
  const l = (await w.ok(post('/v1/contract-labour/budgets', s.admin, { period: 'FY2026-27', from: '2027-01-01', to: '2027-03-31', amount: '10000', rate: { label: ['Cleaner'], daily: ['750'] }, reason: 'Contract labour' }))).budget;
  assert.equal((await post('/v1/contract-labour/budgets/decide', s.admin, { budget: l.id, decision: 'approve', note: 'Self approval' })).status, 403);
  assert.equal((await w.ok(post('/v1/contract-labour/budgets/decide', s.eo, { budget: l.id, decision: 'approve', note: 'Within the plan' }), 200)).budget.status, 'approved');
  // Payroll: a worker's attendance, then the accountant proposes and the EO approves.
  const worker = (await w.ok(post('workers', w.officer.a, { code: 'STF1', name: 'Synthetic STF1', category: 'staff', person: demoCleaner }))).worker;
  const sh = (await w.ok(post('shifts', s.supervisor, { date: w.today, start: '06:00', end: '10:00', post: 'Gate queue', capacity: 1 }))).shift;
  await w.ok(post('shifts/assign', s.supervisor, { shift: sh.id, worker: worker.id }), 200);
  await w.ok(post('shifts/publish', s.supervisor, { shift: sh.id }), 200);
  await w.ok(post('attendance', s.supervisor, { shift: sh.id, worker: worker.id, status: 'present' }));
  h.advance(86_400_000 + 60_000);
  h.resetSessions();
  w.minute();
  s = await sign();
  const p = (await w.ok(post('payroll', s.accountant, { from: w.today, to: w.today }))).payroll;
  assert.equal((await post('payroll/decide', s.admin, { payroll: p.id, decision: 'approve', note: 'Not mine to approve' })).status, 403);
  assert.equal((await post('payroll/decide', s.accountant, { payroll: p.id, decision: 'approve', note: 'Self approval' })).status, 403);
  assert.equal((await w.ok(post('payroll/decide', s.eo, { payroll: p.id, decision: 'approve', note: 'Totals checked against the roster' }), 200)).payroll.status, 'issued');
});

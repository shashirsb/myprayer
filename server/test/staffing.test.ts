// Module 17 (Staff & Governance), workforce side: units and positions, delegations, workers and volunteer induction, shifts, attendance and
// corrections, payroll export, budgets. Clock: 2027-01-10 10:00 IST. Synthetic data; independent personas for every approval.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoCleaner, demoCrewOne, demoGovSecretariat, demoGrantApprover, demoSanitationAccountant, demoSanitationSupervisor, demoSecondCleaner } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';

async function world() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], governance: ['a', 'b'] } });
  const h = w.h;
  w.minute();
  const grant = { a: await h.signIn(demoGrantApprover, 'grant-approver@temple-a'), b: await h.signIn(demoGrantApprover, 'grant-approver@temple-b') };
  const supervisor = { a: await h.signIn(demoSanitationSupervisor, 'module-supervisor@temple-a'), b: await h.signIn(demoSanitationSupervisor, 'module-supervisor@temple-b') };
  w.minute();
  const accountant = { a: await h.signIn(demoSanitationAccountant, 'accountant@temple-a'), b: await h.signIn(demoSanitationAccountant, 'accountant@temple-b') };
  const admin = { a: await h.signIn(demoApprover, 'appointed-administrator@temple-a'), b: await h.signIn(demoApprover, 'appointed-administrator@temple-b') };
  const officer = w.officer;
  const post = (path: string, who: string, body: Record<string, unknown> = {}) => h.request('/v1/staffing/' + path, who, { requestKey: w.next('k'), ...body });
  const worker = async (code: string, category: string, fields: Record<string, unknown> = {}, x: 'a' | 'b' = 'a') =>
    (await w.ok(post('workers', officer[x], { code, name: 'Synthetic ' + code, category, ...fields }))).worker;
  const shift = async (fields: Record<string, unknown> = {}, x: 'a' | 'b' = 'a') =>
    (await w.ok(post('shifts', supervisor[x], { date: w.today, start: '06:00', end: '10:00', post: 'Gate queue', capacity: 3, ...fields }))).shift;
  return { w, h, grant, supervisor, accountant, admin, officer, post, worker, shift };
}

test('organization: units, positions, reporting lines without loops, a holder from the workforce', async () => {
  const g = await world(), { w } = g;
  const unit = (await w.ok(g.post('org/units', g.officer.a, { code: 'ADM', name: 'Administration' }))).org;
  const boss = (await w.ok(g.post('org/positions', g.officer.a, { code: 'SUP', name: 'Superintendent', parent: unit.id }))).org;
  const clerk = (await w.ok(g.post('org/positions', g.officer.a, { code: 'CLK', name: 'Clerk', parent: unit.id, reportsTo: boss.id }))).org;
  assert.equal(clerk.reportsTo, boss.id);
  assert.equal((await g.post('org/units', g.officer.a, { code: 'ADM', name: 'Again' })).status, 409, 'codes are unique');
  assert.equal((await g.post('org/reports-to', g.officer.a, { position: boss.id, reportsTo: clerk.id })).status, 400, 'no reporting loop');
  const held = await w.ok(g.post('org/hold', g.officer.a, { position: clerk.id, person: demoCleaner }), 200);
  assert.equal(held.org.holder.personId, demoCleaner);
  const next = await w.ok(g.post('org/hold', g.officer.a, { position: clerk.id, person: demoSecondCleaner }), 200);
  assert.equal(next.org.heldBefore.length, 1, 'the previous holder is kept');
  assert.equal((await g.post('org/hold', g.officer.a, { position: clerk.id, person: 'someone-not-here' })).status, 409);
  assert.equal((await g.post('org/units', g.officer.b, { code: 'ADM', name: 'Temple B administration' })).status, 201, 'another temple has its own codes');
  assert.equal((await g.post('org/units', g.supervisor.a, { code: 'X1', name: 'Not allowed' })).status, 403);
});

test('delegation: bounded subset of the delegator\'s powers, independent approval, revocation, ending with a vacated court order', async () => {
  const g = await world(), { w, h } = g;
  const propose = (fields: Record<string, unknown> = {}, who = g.officer.a) => g.post('delegations', who, { delegate: demoCleaner, actions: 'slot.configure', from: w.today, to: w.day(30),
    instrumentKind: 'order', instrumentReference: 'SYN-ORD-1', instrumentDate: w.today, reason: 'Synthetic acting arrangement during leave', ...fields });
  assert.equal((await propose({ delegate: 'demo-nobody' })).status, 409);
  assert.equal((await propose({ actions: 'tariff.approve' })).status, 403, 'an action the delegator does not hold');
  assert.equal((await propose({ actions: 'staff.assignment.propose' })).status, 403, 'staff administration is not delegable');
  assert.equal((await propose({ to: w.day(200) })).status, 400, 'longer than the rule allows');
  assert.equal((await propose({ from: w.day(-2) })).status, 400, 'cannot start in the past');
  const d = (await w.ok(propose())).delegation;
  assert.equal(d.status, 'proposed');
  assert.equal((await propose({ requestKey: w.next('o'), actions: 'slot.configure' })).status, 409, 'overlapping delegation');
  assert.equal((await g.post('delegations/decide', g.officer.a, { delegation: d.id, decision: 'approve', note: 'Self approval attempt' })).status, 403, 'the delegator cannot approve');
  assert.equal((await g.post('delegations/decide', g.grant.b, { delegation: d.id, decision: 'approve', note: 'Another temple' })).status, 404, 'another temple cannot decide');
  const approved = await w.ok(g.post('delegations/decide', g.grant.a, { delegation: d.id, decision: 'approve', note: 'Instrument checked' }), 200);
  assert.equal(approved.delegation.status, 'active');
  assert.match(approved.delegation.decision.authorityReference, /^SYN-AUTH-/);
  const overview = await w.ok(h.request('/v1/staffing', g.officer.a), 200);
  assert.equal(overview.delegations[0].inForce, true);
  // The delegator turns the approved delegation into a real acting assignment in Identity & Access; revoking the record withdraws it.
  assert.equal((await g.post('delegations/activate', g.grant.a, { delegation: d.id })).status, 403, 'only the delegator activates');
  const act = await w.ok(g.post('delegations/activate', g.officer.a, { delegation: d.id }), 200);
  assert.ok(act.delegation.granted.assignmentId);
  const delegateSession = await h.signIn(demoCleaner, act.delegation.granted.assignmentId);
  assert.notEqual((await h.request('/v1/staffing', delegateSession)).status, 401, 'the delegate has a live session under the delegated assignment');
  assert.equal((await g.post('delegations/activate', g.officer.a, { delegation: d.id })).status, 200, 'a repeat is a replay');
  const revoked = await w.ok(g.post('delegations/revoke', g.officer.a, { delegation: d.id, reason: 'Officer returned early' }), 200);
  assert.equal(revoked.delegation.status, 'revoked');
  assert.equal((await h.request('/v1/staffing', delegateSession)).status, 401, 'the acting assignment and its sessions are withdrawn with the record');
  assert.equal((await g.post('delegations/revoke', g.officer.a, { delegation: d.id, reason: 'Again' })).status, 200, 'a repeat is a replay');
  // A court-appointed arrangement rests on a recorded court order and ends when that order is vacated.
  w.minute();
  const secretariat = await h.signIn(demoGovSecretariat, 'department-secretariat@syn-state');
  const order = (await w.ok(h.request('/v1/governance/court-orders', secretariat, { requestKey: w.next('co'), temple: w.temple('a'), court: 'Synthetic High Court', courtCaseNumber: 'WP 77/2026', kind: 'interim',
    orderDate: w.today, parties: 'Synthetic petitioner v. State', summary: 'Synthetic order appointing an acting officer for the temple.' }))).order;
  const court = (await w.ok(propose({ delegate: demoSecondCleaner, instrumentKind: 'court-order', instrumentReference: 'WP 77/2026', courtOrder: order.id, actions: 'slot.configure', requestKey: w.next('d') }))).delegation;
  assert.equal(court.courtAppointed, true);
  await w.ok(g.post('delegations/decide', g.grant.a, { delegation: court.id, decision: 'approve', note: 'Court order checked' }), 200);
  await w.ok(h.request('/v1/governance/court-orders/change', secretariat, { requestKey: w.next('st'), order: order.id, to: 'vacated', laterOrderRef: 'IA 90/2026', laterOrderDate: w.today, note: 'Synthetic vacation of the order' }), 200);
  const swept = await h.hospitality.staffing.sweep();
  assert.equal(swept.ended, 1);
  assert.equal(await h.hospitality.staffing.delegationAllows(w.temple('a'), demoSecondCleaner, 'slot.configure', new Date(h.clock())), false);
});

test('workforce and shifts: volunteer induction gates rostering; rest, hours and capacity are enforced', async () => {
  const g = await world(), { w } = g;
  const staff = await g.worker('STF1', 'staff', { person: demoCleaner });
  assert.equal(staff.basis.kind, 'assignment');
  const crew = await g.worker('CRW1', 'contractor', { person: demoCrewOne });
  assert.equal(crew.basis.kind, 'contract');
  const vol = await g.worker('VOL1', 'volunteer');
  assert.equal((await g.post('workers', g.officer.a, { code: 'PRI1', name: 'Synthetic priest', category: 'priest', person: demoSecondCleaner })).status, 409, 'a priest needs a verified qualification');
  assert.equal((await g.post('workers', g.officer.a, { code: 'STF1', name: 'Dup', category: 'staff', person: demoSecondCleaner })).status, 409);
  assert.equal((await g.post('workers', g.officer.a, { code: 'VOL2', name: 'Needs person', category: 'staff' })).status, 400);
  const s1 = await g.shift({ needsInduction: 'true' });
  assert.equal((await g.post('shifts/assign', g.supervisor.a, { shift: s1.id, worker: vol.id })).status, 409, 'no induction yet');
  assert.equal((await g.post('workers/induct', g.officer.a, { worker: vol.id, topics: 'Crowd safety and conduct' })).status, 403, 'only the roster office records an induction');
  await w.ok(g.post('workers/induct', g.supervisor.a, { worker: vol.id, topics: 'Crowd safety and conduct' }), 200);
  await w.ok(g.post('shifts/assign', g.supervisor.a, { shift: s1.id, worker: vol.id }), 200);
  await w.ok(g.post('shifts/assign', g.supervisor.a, { shift: s1.id, worker: staff.id }), 200);
  assert.equal((await g.post('shifts/assign', g.supervisor.b, { shift: s1.id, worker: crew.id })).status, 404, 'another temple cannot touch the shift');
  assert.equal((await g.post('shifts', g.supervisor.a, { date: w.today, start: '06:00', end: '22:00', post: 'Too long', capacity: 1 })).status, 400, 'over the shift length limit');
  const clash = await g.shift({ start: '12:00', end: '16:00', post: 'Prasada hall' });
  assert.equal((await g.post('shifts/assign', g.supervisor.a, { shift: clash.id, worker: staff.id })).status, 409, 'less than the minimum rest after the first shift');
  const later = await g.shift({ start: '18:30', end: '21:00', post: 'Evening aarti' });
  await w.ok(g.post('shifts/assign', g.supervisor.a, { shift: later.id, worker: staff.id }), 200);
  const small = await g.shift({ date: w.day(1), capacity: 1 });
  await w.ok(g.post('shifts/assign', g.supervisor.a, { shift: small.id, worker: crew.id }), 200);
  assert.equal((await g.post('shifts/assign', g.supervisor.a, { shift: small.id, worker: staff.id })).status, 409, 'shift is full');
  assert.equal((await g.post('shifts/publish', g.supervisor.a, { shift: (await g.shift({ date: w.day(2) })).id })).status, 409, 'nothing to publish without workers');
  const pub = await w.ok(g.post('shifts/publish', g.supervisor.a, { shift: s1.id }), 200);
  assert.equal(pub.shift.status, 'published');
  const cleaner = await g.h.signIn(demoCleaner, 'housekeeper@temple-a');
  const inbox = await g.h.request('/v1/governance/notifications', cleaner);
  assert.match(JSON.stringify(inbox.json()), /Shift .* on /, 'the assigned worker is told when the shift is published');
  await w.ok(g.post('workers/status', g.officer.a, { worker: crew.id, status: 'inactive' }), 200);
  const small2 = await w.ok(g.post('shifts/assign', g.supervisor.a, { shift: small.id, worker: staff.id }), 200);
  assert.equal(small2.shift.assigned.length, 1, 'leaving the roster freed the place');
});

test('attendance, audited corrections and a role-restricted payroll export with source traceability', async () => {
  const g = await world(), { w, h } = g;
  const a1 = await g.worker('STF1', 'staff', { person: demoCleaner }), a2 = await g.worker('CRW1', 'contractor', { person: demoCrewOne }), a3 = await g.worker('VOL1', 'volunteer');
  await w.ok(g.post('workers/induct', g.supervisor.a, { worker: a3.id, topics: 'Orientation' }), 200);
  const sh = await g.shift({ needsInduction: 'true' });
  for (const x of [a1, a2, a3]) await w.ok(g.post('shifts/assign', g.supervisor.a, { shift: sh.id, worker: x.id }), 200);
  assert.equal((await g.post('attendance', g.supervisor.a, { shift: sh.id, worker: a1.id, status: 'present' })).status, 409, 'not before the shift is published');
  await w.ok(g.post('shifts/publish', g.supervisor.a, { shift: sh.id }), 200);
  const rec1 = (await w.ok(g.post('attendance', g.supervisor.a, { shift: sh.id, worker: a1.id, status: 'present' }))).attendance;
  assert.equal(rec1.minutes, 240);
  const dup = await h.request('/v1/staffing/attendance', g.supervisor.a, { requestKey: w.next('k'), shift: sh.id, worker: a1.id, status: 'absent' });
  assert.equal(dup.status, 409, 'one record per worker and shift');
  await w.ok(g.post('attendance', g.supervisor.a, { shift: sh.id, worker: a2.id, status: 'late', minutes: 180 }));
  await w.ok(g.post('attendance', g.supervisor.a, { shift: sh.id, worker: a3.id, status: 'absent' }));
  assert.equal((await g.post('attendance/correct', g.supervisor.a, { attendance: rec1.id, status: 'late', minutes: 200 })).status, 400, 'a correction states its reason');
  const fixed = await w.ok(g.post('attendance/correct', g.supervisor.a, { attendance: rec1.id, status: 'late', minutes: 200, reason: 'Gate log shows arrival at 06:40' }), 200);
  assert.equal(fixed.attendance.corrections.length, 1);
  assert.deepEqual(fixed.attendance.corrections[0].from, { status: 'present', minutes: 240 }, 'the original is kept');
  // Payroll: proposed for a past period only, approved by another officer, restricted to finance roles.
  assert.equal((await g.post('payroll', g.accountant.a, { from: w.today, to: w.today })).status, 400, 'a period that has not ended');
  h.advance(86_400_000 + 60_000);
  h.resetSessions();
  const accountant = await h.signIn(demoSanitationAccountant, 'accountant@temple-a'), admin = await h.signIn(demoApprover, 'appointed-administrator@temple-a');
  w.minute();
  const supervisor = await h.signIn(demoSanitationSupervisor, 'module-supervisor@temple-a'), officerNow = await h.signIn('demo', 'executive-officer@temple-a');
  assert.equal((await g.post('payroll', supervisor, { from: w.today, to: w.today })).status, 403, 'the roster office cannot propose payroll');
  const proposed = (await w.ok(g.post('payroll', accountant, { from: w.today, to: w.today }))).payroll;
  assert.deepEqual([proposed.totals.workers, proposed.totals.shifts, proposed.totals.minutes], [3, 3, 380]);
  assert.equal(proposed.rows.every((r: { sources: string[] }) => r.sources.length === 1), true, 'each row names its source attendance records');
  assert.equal((await g.post('payroll', accountant, { from: w.today, to: w.today })).status, 409, 'the same period is not proposed twice');
  assert.equal((await g.post('payroll/decide', accountant, { payroll: proposed.id, decision: 'approve', note: 'Self approval' })).status, 403);
  assert.equal((await h.request('/v1/staffing/payroll/file?id=' + proposed.id, accountant)).status, 409, 'nothing to download before approval');
  assert.match(JSON.stringify((await h.request('/v1/governance/notifications', admin)).json()), /awaits approval/, 'the approving office is told');
  const issued = (await w.ok(g.post('payroll/decide', admin, { payroll: proposed.id, decision: 'approve', note: 'Totals checked against the roster' }), 200)).payroll;
  assert.equal(issued.status, 'issued');
  const file = await h.request('/v1/staffing/payroll/file?id=' + proposed.id, accountant);
  assert.equal(file.status, 200);
  assert.match(file.text, /SYNTHETIC DEMO FORMAT/);
  assert.match(file.text, /TOTAL,,,3,0,2,1,0,380,workers=3/);
  assert.equal((await h.request('/v1/staffing/payroll/file?id=' + proposed.id, supervisor)).status, 403, 'not for the roster office');
  assert.equal((await g.post('attendance/correct', supervisor, { attendance: rec1.id, status: 'present', minutes: 240, reason: 'Late correction after export' })).status, 409, 'locked after export');
  const view = await w.ok(h.request('/v1/staffing', supervisor), 200);
  assert.deepEqual(view.payroll, [], 'payroll is hidden from the roster office');
  void officerNow;
});

test('budget: proposal, independent approval, revisions needing a committee resolution above the threshold, actuals from existing records', async () => {
  const g = await world(), { w, h } = g;
  const propose = (fields: Record<string, unknown> = {}, who = g.officer.a) => g.post('budgets', who, { period: 'FY2026-27', from: '2027-04-01', to: '2028-03-31', reason: 'Synthetic annual budget',
    lines: 'SAL|Salaries and wages|120000\nMNT|Maintenance|80000\nPRS|Prasada ingredients|60000', ...fields });
  assert.equal((await propose({}, g.accountant.a)).status, 403, 'only the executive officer proposes');
  assert.equal((await propose({ lines: 'SAL|Salaries|-5' })).status, 400);
  const b = (await w.ok(propose())).budget;
  assert.equal((await h.request('/v1/staffing/budget?id=' + b.id, g.admin.a)).status, 200, 'independent reviewer can inspect the proposal');
  assert.equal(b.totalMinor, 26_000_000);
  assert.equal(b.needsCommittee, false);
  assert.equal((await propose({ requestKey: w.next('k') })).status, 409, 'one open proposal per period');
  assert.equal((await g.post('budgets/decide', g.officer.a, { budget: b.id, decision: 'approve', note: 'Self approval' })).status, 403);
  assert.equal((await g.post('budgets/decide', g.admin.b, { budget: b.id, decision: 'approve', note: 'Another temple' })).status, 404);
  const approved = (await w.ok(g.post('budgets/decide', g.admin.a, { budget: b.id, decision: 'approve', note: 'Within the temple\'s own limit' }), 200)).budget;
  assert.equal(approved.status, 'approved');
  assert.match(approved.decision.authorityReference, /^SYN-AUTH-/);
  // A revision of more than the stated share needs a passed and signed committee resolution; none exists, so it cannot be approved.
  const rev = (await w.ok(propose({ requestKey: w.next('k'), lines: 'SAL|Salaries and wages|200000\nMNT|Maintenance|80000\nPRS|Prasada ingredients|60000', reason: 'Synthetic mid-year revision' }))).budget;
  assert.equal(rev.revision, 2);
  assert.equal(rev.needsCommittee, true);
  const refused = await g.post('budgets/decide', g.admin.a, { budget: rev.id, decision: 'approve', note: 'Trying without a resolution' });
  assert.equal(refused.status, 409);
  assert.equal(refused.json().error, 'committee_resolution_required');
  await w.ok(g.post('budgets/decide', g.admin.a, { budget: rev.id, decision: 'reject', note: 'Returned for committee approval' }), 200);
  // A small revision is approved by the same independent route and supersedes the earlier version.
  const small = (await w.ok(propose({ requestKey: w.next('k'), lines: 'SAL|Salaries and wages|125000\nMNT|Maintenance|80000\nPRS|Prasada ingredients|60000', reason: 'Synthetic small revision' }))).budget;
  assert.equal(small.needsCommittee, false);
  await w.ok(g.post('budgets/decide', g.admin.a, { budget: small.id, decision: 'approve', note: 'Minor revision' }), 200);
  const view = await w.ok(h.request('/v1/staffing/budget?id=' + b.id, g.officer.a), 200);
  assert.equal(view.budget.status, 'superseded');
  // Actuals must cite a record that exists at this temple.
  assert.equal((await g.post('budgets/actuals', g.accountant.a, { budget: small.id, line: 'MNT', source: 'procurement', reference: 'NOPE/1', amount: '1200' })).status, 404);
  assert.equal((await g.post('budgets/actuals', g.accountant.a, { budget: b.id, line: 'MNT', source: 'procurement', reference: 'NOPE/1', amount: '1200' })).status, 409, 'only an approved budget takes actuals');
  assert.equal((await h.request('/v1/staffing/budget?id=' + small.id, g.supervisor.a)).status, 403, 'not for the roster office');
});

test('positive paths: a priest with a verified qualification joins the workforce; an actual cites an existing procurement record and is not counted twice', async () => {
  const g = await world(), { w, h } = g;
  const store = h.hospitalityStore;
  const bad = await g.post('workers', g.officer.a, { code: 'PRI9', name: 'Synthetic priest', category: 'priest', person: demoSecondCleaner });
  assert.equal(bad.status, 409);
  await store.transact(async tx => { await tx.insert('ritualQualifications', { id: 'q-syn-1', institution: w.temple('a'), personId: demoSecondCleaner, code: 'ARCHAKA', evidence: 'SYN-CERT-1', status: 'verified', open: true, requestKey: 'qk1',
    recordedBy: 'x', recordedAt: new Date().toISOString(), verifiedBy: 'y', verifiedAt: new Date().toISOString(), synthetic: true } as never); });
  const priest = (await w.ok(g.post('workers', g.officer.a, { code: 'PRI9', name: 'Synthetic priest', category: 'priest', person: demoSecondCleaner }))).worker;
  assert.equal(priest.basis.kind, 'qualification');
  assert.equal(priest.basis.verified, true);
  const b = (await w.ok(g.post('budgets', g.officer.a, { period: 'FY2026-27', from: '2027-04-01', to: '2028-03-31', reason: 'Synthetic annual budget', lines: 'MNT|Maintenance|80000' }))).budget;
  await w.ok(g.post('budgets/decide', g.admin.a, { budget: b.id, decision: 'approve', note: 'Within the temple limit' }), 200);
  await store.transact(async tx => { await tx.insert('purchaseRequests', { id: 'pr-syn-1', institution: w.temple('a'), number: 'SYN/PR/000001', seq: 1, requestKey: 'pk1', fingerprint: 'f', ingredientId: 'i1', ingredientName: 'Ghee', unit: 'kg',
    quantity: 10, purpose: 'Synthetic', requiredBy: w.today, status: 'approved', requestedBy: 'x', requestedAt: new Date().toISOString(), receivedQty: 0, acceptedQty: 0, rejectedQty: 0, receiptIds: [], version: 1, history: [] } as never); });
  const actual = await w.ok(g.post('budgets/actuals', g.accountant.a, { budget: b.id, line: 'MNT', source: 'procurement', reference: 'SYN/PR/000001', amount: '1200' }), 200);
  assert.equal(actual.budget.actuals.length, 1);
  assert.equal(actual.budget.actuals[0].amountMinor, 120_000);
  const again = await w.ok(g.post('budgets/actuals', g.accountant.a, { budget: b.id, line: 'MNT', source: 'procurement', reference: 'SYN/PR/000001', amount: '1200' }), 200);
  assert.equal(again.budget.actuals.length, 1, 'the same record is not counted twice');
  const view = await w.ok(h.request('/v1/staffing/budget?id=' + b.id, g.officer.a), 200);
  assert.equal(view.budget.actuals.length, 1);
});

test('a blocked housekeeper sees the reporting contact only for the selected temple and current holder', async () => {
  const g = await world(), { w, h } = g;
  const unit = (await w.ok(g.post('org/units', g.officer.a, { code: 'ROOM', name: 'Rooms' }))).org;
  const boss = (await w.ok(g.post('org/positions', g.officer.a, { parent: unit.id, code: 'LEAD', name: 'Housekeeping lead' }))).org;
  const desk = (await w.ok(g.post('org/positions', g.officer.a, { parent: unit.id, code: 'ROOMS', name: 'Attendant', reportsTo: boss.id }))).org;
  await w.ok(g.post('org/hold', g.officer.a, { position: boss.id, person: demoSanitationSupervisor }), 200);
  await w.ok(g.post('org/hold', g.officer.a, { position: desk.id, person: demoCleaner }), 200);
  await g.worker('LEAD01', 'staff', { person: demoSanitationSupervisor, position: boss.id });
  const url = '/temple/accommodation/housekeeping';
  const session = await h.signIn(demoCleaner, 'housekeeper@temple-a');
  const page = await h.request(url, session);
  assert.equal(page.status, 200);
  assert.match(page.text, /Contact Synthetic LEAD01 \(Housekeeping lead\) first[^]*Executive Officer/);
  assert.doesNotMatch((await h.request(url, await h.signIn(demoCleaner, 'housekeeper@temple-b'))).text, /Synthetic LEAD01/);
  await w.ok(g.post('org/hold', g.officer.a, { position: boss.id, person: '' }), 200);
  assert.doesNotMatch((await h.request(url, session)).text, /Synthetic LEAD01/);
});

test('contract labour: budget with daily rates, independent approval, engagements by the day that can never pass the budget', async () => {
  const g = await world(), { w, h } = g;
  const post = (path: string, who: string, body: Record<string, unknown> = {}) => h.request('/v1/contract-labour/' + path, who, { requestKey: w.next('cl'), ...body });
  const propose = (fields: Record<string, unknown> = {}) => post('budgets', g.officer.a, { period: 'FY2026-27', from: '2027-01-01', to: '2027-03-31', amount: '10000',
    rates: 'CLEAN | Cleaner | 750\nMASON | Mason | 1100', reason: 'Synthetic contract labour budget', ...fields });
  assert.equal((await propose({ rates: 'CLEAN | Cleaner | 0' })).status, 400, 'a daily rate is needed for each trade');
  const b = (await w.ok(propose())).budget;
  assert.equal(b.status, 'proposed');
  assert.deepEqual(b.rates.map((r: { trade: string; dailyMinor: number }) => [r.trade, r.dailyMinor]), [['CLEAN', 75000], ['MASON', 110000]]);
  const engage = (fields: Record<string, unknown> = {}) => post('engage', g.officer.a, { firm: 'Synthetic Facility Services', worker: 'Synthetic cleaner', trade: 'CLEAN', from: '2027-01-11', to: '2027-01-14', ...fields });
  assert.equal((await engage()).status, 409, 'nothing can be engaged before the budget is approved');
  assert.equal((await post('budgets/decide', g.officer.a, { budget: b.id, decision: 'approve', note: 'Self approval' })).status, 403, 'the proposer never approves');
  assert.equal((await post('budgets/decide', g.admin.b, { budget: b.id, decision: 'approve', note: 'Another temple' })).status, 404);
  await w.ok(post('budgets/decide', g.admin.a, { budget: b.id, decision: 'approve', note: 'Within the temple limit' }), 200);
  const four = (await w.ok(engage())).engagement;
  assert.equal(four.days, 4);
  assert.equal(four.totalMinor, 4 * 75000, 'days times the approved daily rate');
  assert.equal((await engage({ trade: 'PAINT' })).status, 409, 'a trade without an approved rate');
  assert.equal((await engage({ from: '2027-04-01', to: '2027-04-02' })).status, 409, 'outside the budget period');
  // ₹10,000 budget: ₹3,000 committed; a mason for 7 days (₹7,700) would pass it.
  const over = await engage({ trade: 'MASON', worker: 'Synthetic mason', from: '2027-01-11', to: '2027-01-17' });
  assert.equal(over.status, 409);
  assert.match(over.text, /contract_labour_budget_exceeded/);
  const six = (await w.ok(engage({ trade: 'MASON', worker: 'Synthetic mason', from: '2027-01-11', to: '2027-01-16' }))).engagement;
  assert.equal(six.totalMinor, 660000);
  assert.equal((await engage({ worker: 'One more cleaner', from: '2027-01-20', to: '2027-01-20' })).status, 409, '₹400 left is less than one cleaner day');
  // Closing at fewer days than engaged returns the unused amount to the budget.
  const closed = (await w.ok(post('close', g.officer.a, { engagement: four.id, actualDays: '2', outcome: 'complete' }), 200)).engagement;
  assert.equal(closed.totalMinor, 150000);
  assert.equal((await post('close', g.officer.a, { engagement: six.id, actualDays: '9', outcome: 'complete' })).status, 400, 'never more days than engaged');
  assert.equal((await w.ok(engage({ worker: 'One more cleaner', from: '2027-01-20', to: '2027-01-20' }))).engagement.totalMinor, 75000);
  assert.equal((await post('engage', g.supervisor.a, { firm: 'X Firm', worker: 'Someone', trade: 'CLEAN', from: '2027-01-20' })).status, 403, 'the roster office engages, not the shift supervisor');
});

test('staff and budgets: daily rates entered as rows, budget card and tabs on the page', async () => {
  const g = await world(), { w, h } = g;
  const res = await w.ok(h.request('/v1/contract-labour/budgets', g.officer.a, { requestKey: w.next('cl'), period: 'FY2026-27', from: '2027-01-01', to: '2027-03-31', amount: '200000',
    rate: { label: ['Cleaner', 'Mason', ''], daily: ['750', '1100', ''] }, reason: 'Synthetic rows budget' }));
  assert.deepEqual(res.budget.rates.map((r: { trade: string; dailyMinor: number }) => [r.trade, r.dailyMinor]), [['CLEANER', 75000], ['MASON', 110000]]);
  const page = (await h.request('/temple/staffing', g.officer.a)).text;
  assert.match(page, /Staff and budgets/);
  assert.match(page, /sb-budget/);
  for (const [path, title] of [['contract', 'Contract workers'], ['team', 'Temple staff'], ['pay', 'Pay and attendance'], ['history', 'History']]) {
    assert.match(page, new RegExp('data-sb-page="' + path + '"'), 'the home links to ' + title);
    const sub = await h.request('/temple/staffing/' + path, g.officer.a);
    assert.equal(sub.status, 200, path);
    assert.match(sub.text, new RegExp('<h1[^>]*>' + title));
  }
});

test('Users & Roles: a person who holds many roles can be saved with all of them ticked (laptop: 14 held + 15 module administrators)', async () => {
  const g = await world(), { w, h } = g;
  const many = Array.from({ length: 30 }, (_, i) => 'role-' + i);
  const ok = await h.request('/v1/users/roles', g.officer.a, { account: 'nobody', key: w.next('ur'), roles: many });
  assert.doesNotMatch(ok.text, /invalid_request|too_many_roles/, '30 ticked roles are read, not refused as a whole');
  const tooMany = await h.request('/v1/users/roles', g.officer.a, { account: 'nobody', key: w.next('ur'), roles: Array.from({ length: 101 }, (_, i) => 'role-' + i) });
  assert.equal(tooMany.status, 400);
  assert.match(tooMany.text, /too_many_roles/);
});

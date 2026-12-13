// M01-01, M01-02, M17-02 (pre-GCP batch 7): officer replacement with pending work moved, committee succession, privileged access reviews with
// conflicts, and offboarding with configurable approvals. Clock 2027-01-10 10:00 IST; synthetic personas only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { demoAccessAdmin, demoCleaner, demoContractor, demoGrantApprover, demoLogin, demoMaintenanceSupervisor, demoSanitationAccountant } from '../dev/demo.ts';
import { identityLifecycleRules } from '../src/identity-lifecycle-policy.ts';
import { hospitalityWorld } from './hospitality-world.ts';

async function world() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [] } });
  const h = w.h;
  w.minute();
  const admin = { a: await h.signIn(demoAccessAdmin, 'access-administrator@temple-a'), b: await h.signIn(demoAccessAdmin, 'access-administrator@temple-b') };
  const grant = { a: await h.signIn(demoGrantApprover, 'grant-approver@temple-a'), b: await h.signIn(demoGrantApprover, 'grant-approver@temple-b') };
  w.minute();
  const supervisor = await h.signIn(demoMaintenanceSupervisor, 'maintenance-supervisor@temple-a');
  const kitchen = w.kitchen;
  w.minute();
  const id = (path: string, who: string, body: Record<string, unknown> = {}) => h.request('/v1/identity/' + path, who, body);
  return { w, h, admin, grant, supervisor, kitchen, id };
}

test('M01-01: officer replacement is approved by someone else, moves the office\'s pending work to the successor', async () => {
  const g = await world(), { w, h } = g;
  // A work order assigned to demo-operator as maintenance worker, and a housekeeping task routed to the same person (who holds other roles here).
  const asset = (await w.ok(h.request('/v1/assets/register', await h.signIn('demo-asset-custodian', 'asset-custodian@temple-a'), { requestKey: w.next('ast'), name: 'Synthetic water pump', category: 'electrical', location: 'Pump house', condition: 'good' }))).asset;
  const order = (await w.ok(h.request('/v1/assets/faults', g.kitchen, { asset: asset.id, requestKey: w.next('wo'), description: 'Pump trips on start', severity: 'high' }))).workOrder;
  await w.ok(h.request('/v1/assets/work-orders/assign', g.supervisor, { workOrder: order.id, assignee: demoContractor + '|works-contractor@temple-a' }), 200);
  await h.hospitalityStore.transact(async tx => { await tx.insert('tasks', { id: randomUUID(), institution: 'syn-temple-a', jurisdiction: 'syn-dist-1', roomId: 'r1', roomLabel: 'Synthetic room 101', kind: 'turnover', sourceKey: 'synthetic:' + randomUUID(),
    status: 'assigned', assignedTo: demoContractor, version: 1, createdBy: 'system:test', createdAt: '2027-01-10T04:00:00.000Z', updatedAt: '2027-01-10T04:00:00.000Z', history: [] } as never); });
  const picker = await h.request('/temple/identity-lifecycle', g.admin.a);
  assert.equal(picker.status, 200);
  assert.ok(picker.text.includes('select name="assignment"'));
  assert.ok(picker.text.includes('data-person="' + demoContractor + '"'));
  assert.ok(picker.text.includes('value="' + demoCleaner + '" data-held='));
  assert.ok(!picker.text.includes('data-person="' + demoAccessAdmin + '"'));
  assert.ok(!picker.text.includes('works-contractor@temple-b'));
  const propose = (fields: Record<string, unknown> = {}, who = g.admin.a) => g.id('successions', who, { requestKey: w.next('suc'), outgoing: demoContractor, assignment: 'works-contractor@temple-a', incoming: demoCleaner, kind: 'staff_transfer',
    effectiveOn: w.today, orderReference: 'SYN-GO-TRF-001', reason: 'Synthetic transfer of the maintenance worker to another temple', ...fields });
  assert.equal((await propose({}, g.supervisor)).status, 403, 'the supervisor does not administer access');
  assert.equal((await propose({ assignment: 'nope@temple-a' })).status, 404);
  assert.equal((await propose({ incoming: 'demo-nobody-here' })).status, 409, 'the successor must already be enrolled');
  assert.equal((await propose({ effectiveOn: w.day(-1) })).status, 400);
  const s = (await w.ok(propose(), 201)).succession;
  assert.equal(s.pendingAtProposal, 2);
  assert.equal((await propose()).status, 409, 'one pending replacement per assignment');
  // Approval: not the proposer, not another temple; then a grant approver.
  assert.equal((await g.id('successions/apply', g.admin.a, { succession: s.id })).status, 409, 'not before approval');
  assert.equal((await g.id('successions/decide', g.admin.a, { succession: s.id, decision: 'approve', note: 'Self' })).status, 403);
  assert.equal((await g.id('successions/decide', g.grant.b, { succession: s.id, decision: 'approve', note: 'Other temple' })).status, 403);
  const approved = (await w.ok(g.id('successions/decide', g.grant.a, { succession: s.id, decision: 'approve', note: 'Order checked' }), 200)).succession;
  assert.match(approved.decision.authorityReference, /^SYN-AUTH-grant-approver/);
  const applied = (await w.ok(g.id('successions/apply', g.admin.a, { succession: s.id }), 200)).succession;
  assert.deepEqual(applied.applied.moved, { workOrders: 1, tasks: 1 }, 'the person held nothing else here: person-routed work moves too');
  assert.deepEqual(applied.manual, []);
  assert.equal((await w.ok(g.id('successions/apply', g.admin.a, { succession: s.id }), 200)).replayed, true);
  // The successor now holds the office and its work order; the outgoing assignment is ended (that person's sessions too).
  const wo = (await h.hospitalityStore.get('workOrders', order.id))!;
  assert.equal(wo.assignee!.personId, demoCleaner);
  assert.equal(wo.assignee!.assignmentId, applied.applied.successorAssignmentId);
  assert.equal(wo.previousAssignees.at(-1)!.personId, demoContractor);
  h.resetSessions(); w.minute();
  const successor = await h.signIn(demoCleaner, applied.applied.successorAssignmentId);
  const repaired = await h.request('/v1/assets/work-orders/repair', successor, { workOrder: order.id, summary: 'Replaced the starter capacitor', conditionAfter: 'good' });
  assert.notEqual(repaired.status, 403, repaired.text);
  await assert.rejects(h.signIn(demoContractor, 'works-contractor@temple-a'), 'the outgoing assignment is ended');
  const page = await h.request('/temple/identity-lifecycle', await h.signIn(demoAccessAdmin, 'access-administrator@temple-a'));
  assert.match(page.text, /data-succession-moved="[^"]+:2:0"/);
});

test('M01-02: privileged access review flags conflicts; ending an assignment needs a second approver and ends the sessions', async () => {
  const g = await world(), { w, h } = g;
  assert.equal((await g.id('reviews', g.supervisor, { requestKey: w.next('rev') })).status, 403);
  const review = (await w.ok(g.id('reviews', g.grant.a, { requestKey: w.next('rev') }), 201)).review;
  const operator = review.items.filter((i: { personId: string }) => i.personId === 'demo-operator');
  assert.ok(operator.length > 3, 'the development super user holds many privileged assignments');
  assert.ok(operator.some((i: { conflicts: string[] }) => i.conflicts.some(c => c.startsWith('custody-and-valuation'))), JSON.stringify(operator.map((i: { conflicts: string[] }) => i.conflicts)));
  const mine = review.items.find((i: { personId: string }) => i.personId === demoGrantApprover);
  assert.equal((await g.id('reviews/decide', g.grant.a, { review: review.id, item: mine.ref, outcome: 'keep', reason: 'Reviewing my own access' })).status, 403);
  const custodian2 = review.items.find((i: { personId: string; role: string }) => i.personId === demoSanitationAccountant && i.role === 'accountant');
  const ended = await w.ok(g.id('reviews/decide', g.grant.a, { review: review.id, item: custodian2.ref, outcome: 'end', reason: 'Moved to the district office last month' }), 200);
  assert.ok(ended.offboardingId);
  // Offboarding from the review needs approvals (IA-4 proposed: two, the request counting as one): not the requester, not the subject.
  assert.equal((await g.id('offboardings/approve', g.grant.a, { offboarding: ended.offboardingId, note: 'Self approval' })).status, 403);
  const applied = (await w.ok(g.id('offboardings/approve', g.admin.a, { offboarding: ended.offboardingId, note: 'Confirmed with the executive officer' }), 200)).offboarding;
  assert.equal(applied.status, 'applied');
  await assert.rejects(h.signIn(demoSanitationAccountant, 'accountant@temple-a'), 'the assignment is ended');
  // A direct request by the access administrator waits for an approval by someone else.
  const req = (await w.ok(g.id('offboardings', g.admin.a, { requestKey: w.next('ofb'), person: demoCleaner, assignment: 'housekeeper@temple-a', reason: 'suspension', note: 'Synthetic suspension pending inquiry' }), 201)).offboarding;
  assert.equal(req.status, 'pending');
  assert.equal((await g.id('offboardings', g.admin.a, { requestKey: w.next('ofb'), person: demoCleaner, assignment: 'housekeeper@temple-a', reason: 'suspension', note: 'Synthetic duplicate request' })).status, 409);
  const rejected = (await w.ok(g.id('offboardings/approve', g.grant.a, { offboarding: req.id, decision: 'reject', note: 'Inquiry not yet opened' }), 200)).offboarding;
  assert.equal(rejected.status, 'rejected');
  assert.equal((await g.id('offboardings', g.admin.b, { requestKey: w.next('ofb'), person: demoCleaner, assignment: 'housekeeper@temple-a', reason: 'suspension', note: 'Another temple tries' })).status, 404);
});

test('M17-02: committee succession lapses unfinished votes and cancels scheduled meetings of the superseded committee', async () => {
  const g = await world(), { h } = g;
  const base = { institution: 'syn-temple-a', jurisdiction: 'syn-dist-1', stateScope: 'syn-state', version: 1, history: [] };
  const oldC = randomUUID(), newC = randomUUID(), r1 = randomUUID(), r2 = randomUUID(), m1 = randomUUID();
  await h.hospitalityStore.transact(async tx => {
    await tx.insert('govCommittees', { ...base, id: oldC, number: 'SYN/CMT/1', status: 'superseded', members: [] } as never);
    await tx.insert('govCommittees', { ...base, id: newC, number: 'SYN/CMT/2', status: 'active', live: true, members: [] } as never);
    await tx.insert('govResolutions', { ...base, id: r1, number: 'SYN/RES/1', requestKey: 'k1-synthetic', body: { kind: 'committee', committeeId: oldC, committeeNumber: 'SYN/CMT/1', docket: 'd', members: 3 }, status: 'voting', votes: [] } as never);
    await tx.insert('govResolutions', { ...base, id: r2, number: 'SYN/RES/2', requestKey: 'k2-synthetic', body: { kind: 'committee', committeeId: oldC, committeeNumber: 'SYN/CMT/1', docket: 'd', members: 3 }, status: 'effective', votes: [] } as never);
    await tx.insert('govMeetings', { ...base, id: m1, number: 'SYN/MTG/1', requestKey: 'k3-synthetic', committeeId: oldC, committeeNumber: 'SYN/CMT/1', status: 'scheduled', followUps: [] } as never);
  });
  assert.deepEqual(await h.hospitality.identity.settleCommittees('syn-temple-a'), { lapsed: 1, cancelled: 1 });
  assert.deepEqual(await h.hospitality.identity.settleCommittees('syn-temple-a'), { lapsed: 0, cancelled: 0 }, 'idempotent');
  assert.equal((await h.hospitalityStore.get('govResolutions', r1))!.status, 'lapsed');
  assert.equal((await h.hospitalityStore.get('govResolutions', r2))!.status, 'effective', 'a finished resolution stands');
  assert.equal((await h.hospitalityStore.get('govMeetings', m1))!.status, 'cancelled');
  assert.ok((await h.events()).some(e => e.action === 'governance.resolution.lapse' && e.record === r1));
});

test('IA rules are proposed values with an approver', () => {
  assert.deepEqual(identityLifecycleRules.map(r => r.id), ['IA-1', 'IA-2', 'IA-3', 'IA-4']);
  for (const r of identityLifecycleRules) assert.ok(r.approver && r.rationale && Object.keys(r.parameters).length, r.id);
});

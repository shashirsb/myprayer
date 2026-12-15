import test from 'node:test';
import assert from 'node:assert/strict';
import {assignmentFor} from '../dev/roster.ts';
import {counterReview,type Stamp} from '../src/workflow-verification.ts';
import {roleTemplate} from '../src/roles.ts';

// Shashi, 2026-12-14: every refund needs two approvals, the final one by the Executive Officer.
const place={institution:'temple-a',jurisdiction:'district-a'},now=new Date('2026-12-14T06:00:00Z');
const seat=(role:string,eoFinal=true)=>assignmentFor(role,place,now.getTime(),eoFinal);
type R={id:string;institution:string;jurisdiction?:string;status:string;requestedBy:string;workflowCheck?:Stamp};
function world(people:{personId:string;enabled:boolean;assignments:ReturnType<typeof seat>[]}[]) {
  const rows:R[]=[];
  const store={pendingChecks:async()=>rows,markChecked:async(r:{id:string},check:Stamp)=>{const x=rows.find(y=>y.id===r.id)!;if(x.workflowCheck?.state!=='waiting')return false;x.workflowCheck=check;return true;}};
  const access={verificationStaff:async()=>people,activeActor:async(id:string)=>({personId:id,synthetic:true,assignment:people.find(p=>p.personId===id)?.assignments[0]})};
  const review=counterReview('refunds',store,access as never,()=>now,{mandatory:true});
  const refund=():R=>{const r={...place,id:'r'+rows.length,status:'pending',requestedBy:'cashier'};rows.push(r);return r;};
  return {review,refund,rows};
}

test('finance approvers check refunds; only the Executive Officer can approve them at an EO-final temple', () => {
  assert.ok(roleTemplate('finance-approver',true).includes('verify.refunds'));
  assert.ok(!roleTemplate('finance-approver',true).includes('refund.approve'));
  assert.ok(roleTemplate('executive-officer',true).includes('refund.approve'));
});

// Same-person rule (Shashi, 2026-12-14): with nobody but the requester or the EO able to check (a small temple, or the EO also holds the
// appointed-administrator role), the first level passes straight to the EO, recorded as such; the requester still never decides.
test('at an EO-final temple with no independent checker a refund passes straight to the EO, recorded as such', async () => {
  for (const people of [
    [{personId:'eo',enabled:true,assignments:[seat('executive-officer')]}],
    [{personId:'eo',enabled:true,assignments:[seat('executive-officer'),seat('appointed-administrator')]}],
    [{personId:'eo',enabled:true,assignments:[seat('executive-officer')]},{personId:'cashier',enabled:true,assignments:[seat('finance-approver')]}],
  ]) {
    const {review,refund}=world(people);
    const r=refund();
    await review.prepare(r);
    assert.equal(r.workflowCheck?.state,'combined');
    assert.equal(r.workflowCheck?.reason,'no_independent_checker');
    review.guard(r,'eo');
    assert.throws(()=>review.guard(r,'cashier'),/independent_approver_required/);
  }
});

test('an appointed administrator under the EO-final template gives the first-level check, then the EO decides', async () => {
  assert.ok(roleTemplate('appointed-administrator',true).includes('verify.refunds'));
  assert.ok(!roleTemplate('appointed-administrator',true).includes('refund.approve'));
  const eo={personId:'eo',enabled:true,assignments:[seat('executive-officer')]};
  const admin={personId:'sunil',enabled:true,assignments:[seat('appointed-administrator')]};
  const {review,refund}=world([eo,admin]);
  const r=refund();
  await review.prepare(r);
  assert.equal(r.workflowCheck?.state,'waiting');
  assert.throws(()=>review.guard(r,'eo'),/workflow_verification_required/);
  assert.deepEqual(await review.verify('sunil',{id:r.id,check:r.workflowCheck!.id}),{verified:true});
  review.guard(r,'eo');
});

test('the requester cannot be the checker; a different finance approver checks, then the EO decides', async () => {
  const eo={personId:'eo',enabled:true,assignments:[seat('executive-officer')]};
  const fin={personId:'fin',enabled:true,assignments:[seat('finance-approver')]};
  const cashierFin={personId:'cashier',enabled:true,assignments:[seat('finance-approver')]};
  const {review,refund}=world([eo,fin,cashierFin]);
  const r=refund();
  await review.prepare(r);
  assert.equal(r.workflowCheck?.state,'waiting'); // never 'combined', although the requester also holds the checker role
  await assert.rejects(review.verify('cashier',{id:r.id,check:r.workflowCheck!.id}),/permission_denied/);
  assert.deepEqual(await review.verify('fin',{id:r.id,check:r.workflowCheck!.id}),{verified:true});
  assert.throws(()=>review.guard(r,'fin'),/independent_approver_required/);
  review.guard(r,'eo');
});

// Every refund ends with the EO at every temple (Shashi, 2026-12-14): an older-style temple (an appointed administrator who decides,
// no EO-final grants) also checks first and leaves the approval to the EO.
test('a temple without EO-final grants: the finance approver checks, only the EO approves', async () => {
  assert.ok(roleTemplate('finance-approver').includes('verify.refunds') && !roleTemplate('finance-approver').includes('refund.approve'));
  assert.ok(roleTemplate('executive-officer').includes('refund.approve'));
  assert.ok(roleTemplate('appointed-administrator').includes('verify.refunds') && !roleTemplate('appointed-administrator').includes('refund.approve'));
  const people=[{personId:'eo',enabled:true,assignments:[seat('executive-officer',false)]},{personId:'fin',enabled:true,assignments:[seat('finance-approver',false)]},
    {personId:'admin',enabled:true,assignments:[seat('appointed-administrator',false)]}];
  const {review,refund}=world(people);
  const r=refund();
  await review.prepare(r);
  assert.equal(r.workflowCheck?.state,'waiting');
  assert.throws(()=>review.guard(r,'eo'),/workflow_verification_required/);
  assert.deepEqual(await review.verify('fin',{id:r.id,check:r.workflowCheck!.id}),{verified:true});
  assert.doesNotThrow(()=>review.guard(r,'eo'));
  // With only the EO there, the refund passes straight to the EO, recorded as such.
  const alone=world([people[0]]), r2=alone.refund();
  await alone.review.prepare(r2);
  assert.deepEqual([r2.workflowCheck?.state,r2.workflowCheck?.reason],['combined','no_independent_checker']);
});

test('online room and meal refunds at an EO-final temple are held until a finance check and the EO approve; nothing is sent before', async () => {
  const { hospitalityWorld } = await import('./hospitality-world.ts');
  const { makeHospitalityServices } = await import('../src/hospitality-services.ts');
  const w = await hospitalityWorld();
  const t = w.h.registryStore.temples.get(w.temple('a'))!;
  const at = w.h.clock();
  const where = { institution: t.id, jurisdiction: t.jurisdiction };
  const people: Record<string, ReturnType<typeof assignmentFor>> = {
    eo: assignmentFor('executive-officer', where, at.getTime(), true), fin: assignmentFor('finance-approver', where, at.getTime(), true),
    desk: assignmentFor('accommodation-worker', where, at.getTime(), true) };
  const access = { activeActor: async (id: string) => ({ personId: id, synthetic: true, assignment: people[id] }) };
  const workforce = async () => Object.entries(people).map(([personId, a]) => ({ personId, enabled: true, assignments: [a] }));
  let sent = 0;
  const refunds = { async refund() { sent++; return { status: 'refunded' as const, providerRef: 'synref_' + sent }; } };
  const h = makeHospitalityServices(w.h.hospitalityStore, access as never, { clock: w.h.clock, registry: w.h.registryStore, onlinePayments: true,
    paymentSecret: 'x'.repeat(64), refunds, workforce });
  const id = '11111111-2222-4333-8444-555555555555';
  const iso = at.toISOString();
  await w.h.hospitalityStore.transact(async tx => tx.insert('payments', { id, ...where, target: 'booking', targetId: 'b-1', number: 'ACM-T-1', module: 'accommodation',
    amountMinor: 50000, currency: 'INR', status: 'captured', createdBy: 'desk', createdAt: iso, expiresAt: iso, updatedAt: iso, capturedAt: iso, version: 1, history: [], synthetic: true }));
  const held = await h.payments!.refundCancelled({ payment: { mode: 'online', orderId: id }, cancelled: { refundDueMinor: 50000, by: 'desk' } } as never);
  assert.equal(held?.status, 'refund_pending');
  assert.equal(sent, 0);
  await assert.rejects(h.payments!.decideRefund('eo', { order: id, decision: 'approve' }), /workflow_verification_required/);
  await assert.rejects(h.payments!.checkRefund('desk', { order: id }), /permission_denied/);
  await h.payments!.checkRefund('fin', { order: id });
  await assert.rejects(h.payments!.decideRefund('fin', { order: id, decision: 'approve' }), /permission_denied/);
  const done = await h.payments!.decideRefund('eo', { order: id, decision: 'approve' });
  assert.deepEqual([done.status, sent], ['refunded', 1]);
});

test('counter, amenity, deposit and hall refunds: pay is held until a finance check and the EO approve, then paid once', async () => {
  const { hospitalityWorld } = await import('./hospitality-world.ts');
  const { makeRefundApprovals } = await import('../src/refund-approvals.ts');
  const w = await hospitalityWorld();
  const t = w.h.registryStore.temples.get(w.temple('a'))!;
  const at = w.h.clock();
  const where = { institution: t.id, jurisdiction: t.jurisdiction };
  const people: Record<string, ReturnType<typeof assignmentFor>> = {
    eo: assignmentFor('executive-officer', where, at.getTime(), true), fin: assignmentFor('finance-approver', where, at.getTime(), true),
    acc: assignmentFor('accountant', where, at.getTime(), true) };
  const access = { activeActor: async (id: string) => ({ personId: id, synthetic: true, assignment: people[id] }) };
  const workforce = async () => Object.entries(people).map(([personId, a]) => ({ personId, enabled: true, assignments: [a] }));
  const gate = makeRefundApprovals(w.h.hospitalityStore, access as never, { clock: w.h.clock, registry: w.h.registryStore, workforce });
  const src = { module: 'estate' as const, targetId: 'dep-1', number: 'DEP-1', ...where, amountMinor: 20000 };
  const two = await gate.required(t.id);
  assert.equal(two, true);
  const pay = () => w.h.hospitalityStore.transact(tx => gate.take(tx, 'acc', src, two));
  const first = await pay();
  assert.equal(first.proceed, false);
  await assert.rejects(pay(), /refund_awaiting_approval/);
  const id = first.approval!.id;
  await assert.rejects(gate.decide('eo', { approval: id, decision: 'approve' }), /workflow_verification_required/);
  await assert.rejects(gate.check('acc', { approval: id }), /permission_denied|independent_checker_required/);
  await gate.check('fin', { approval: id });
  await assert.rejects(gate.decide('fin', { approval: id, decision: 'approve' }), /permission_denied/);
  await gate.decide('eo', { approval: id, decision: 'approve' });
  assert.equal((await pay()).proceed, true);
  const again = await pay();
  assert.equal(again.proceed, false, 'an approval pays once; a second payment needs a new request');
  assert.equal((await gate.required('no-such-temple')), false);
});

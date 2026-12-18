import assert from 'node:assert/strict';
import test from 'node:test';
import { guideActions, relatedActions } from '../src/guide-actions.ts';
import { describeRoles } from '../src/guide-roles.ts';
import { allRoles, isMinistryRole, roleTemplate } from '../src/roles.ts';

const load = (file: string) => import(new URL('../assets/staff/'+file+'.js',import.meta.url).href);
const { workflowIndex } = await load('journeys');
const { choices } = await load('how');
const { topics } = await load('guides');

test('every guide choice and every named stage has a role mapping backed by the catalogue', () => {
  const permissions = new Set(allRoles().flatMap(role=>[...roleTemplate(role),...roleTemplate(role,true)]));
  for (const group of Object.keys(topics)) for (const ministry of [false,true]) {
    for (const name of choices(group,ministry,[])) assert.ok(guideActions[name]?.length,name);
  }
  for (const [name,workflow] of workflowIndex) {
    assert.deepEqual(guideActions[name]?.map(s=>s.label),workflow.stages,name);
  }
  for (const [name,steps] of [...Object.entries(guideActions),...Object.entries(relatedActions)]) for (const step of steps) {
    assert.ok(step.anyOf.length,name);
    for (const p of step.anyOf) assert.ok(p==='*' || permissions.has(p),name+' '+p);
  }
});

const guide = (name:string,role:string,permissions=[...roleTemplate(role)]) =>
  describeRoles('group', name,new Map([['group',[role]]]),{role,permissions})!;
test('an EO can open governance without being the court order recorder',()=>{
  const result=guide('Court order','executive-officer');
  assert.deepEqual(result.moduleRoles,['executive-officer']);
  assert.deepEqual(result.steps.map(s=>s.kind),['Create','Modify','Modify']);
  for(const s of result.steps) {
    assert.equal(s.current,false);
    assert.deepEqual(s.roles,['department-secretariat']);
    assert.ok(s.conditions.includes('Only for your assigned case'));
  }
  assert.equal(guide('Court order','department-secretariat').steps[0].current,true);
  assert.equal(guide('Court order','department-secretariat',[]).steps[0].current,false);
  assert.equal(guide('__proto__','cashier'),null);
});
test('cash handover separates float, cashier count and variance approval',()=>{
  const {steps}=guide('Cash handover','cashier');
  assert.deepEqual(steps.map(s=>s.current),[true,false,true,true,false,false,false]);
  assert.equal(steps[0].label,'Request opening cash');
  assert.deepEqual(steps[1].roles,['access-administrator','ticketing-supervisor','ticketing-administrator','staff-administrator']);
  assert.deepEqual(steps[5].roles,['finance-approver','hundi-administrator']);
});
test('removing plan items differs from cancelling a booking',()=>{
  assert.equal(guide('Booking cancellation','accommodation-worker').steps.some(s=>s.kind==='Delete'),false);
  assert.equal(guide('Festival changes','module-supervisor').steps.find(s=>s.kind==='Delete')?.label,'Remove a plan item');
});

test('a pending request points to the right review and keeps ambiguous choices available',async()=>{
  const {reviewOptions}=await load('journeys');
  const stages=['Purchase','Supplies','Invoice','Stock count'].map(workflow=>({workflow}));
  assert.deepEqual(reviewOptions(stages,'Purchase requests',[]),[stages[1]]);
  assert.deepEqual(reviewOptions(stages,'Purchase orders',[]),[stages[0]]);
  assert.deepEqual(reviewOptions(stages,'Invoices',[]),[stages[2]]);
  assert.deepEqual(reviewOptions(stages,'Pending',[]),stages);
});

test('meal and accommodation slip reprints have different approval roles',()=>{
  for (const [group,expected] of [['prasada','ticketing-supervisor'],['accommodation','accommodation-supervisor']]) {
    const data=describeRoles(group,'Printed slip',new Map([[group,[expected]]]),{role:expected,permissions:[...roleTemplate(expected)]});
    assert.deepEqual(data?.steps.find(s=>s.kind==='Review')?.roles?.filter(r=>!r.endsWith('-administrator')),[expected]);
  }
});

test('approval shortcuts ignore policy explanations, empty queues and pending payments',async()=>{
  const {waitingForReview}=await load('journeys');
  for (const text of ['No pending approvals','0 awaiting approval','Payment pending','Demo defaults awaiting departmental confirmation','Approved']) assert.equal(waitingForReview(text),false,text);
  for (const text of ['Awaiting a decision','Pending','Awaiting Ministry approval','Submitted for review']) assert.equal(waitingForReview(text),true,text);
});

test('EO-final guides resolve every workflow, separate the five duties and preserve Ministry decisions',()=>{
  const menus=new Map([['group',allRoles()]]);
  const active={eoFinal:true,role:'executive-officer',permissions:[...roleTemplate('executive-officer',true)]};
  const duties=new Set<string>();
  for (const name of Object.keys(guideActions)) {
    const guide=describeRoles('group',name,menus,active)!;
    for (const step of guide.steps) {
      duties.add(step.responsibility);
      assert.ok(step.roles.length || step.allRoles,name+' '+step.label);
    }
  }
  assert.deepEqual([...duties].sort(),['Approver','Executor','Maker','Reconciler','Verifier']);
  const offering=describeRoles('group','Offering',menus,active)!;
  assert.deepEqual(offering.steps.map(s=>s.roles), [
    ['ticketing-supervisor','ticketing-administrator'],['ticketing-supervisor','ticketing-administrator'],['executive-officer'],
    ['executive-officer','ticketing-administrator'],['catalogue-reviewer'],['ticketing-supervisor','ticketing-administrator'],
  ]);
  assert.deepEqual(describeRoles('group','Rate',menus,active)!.steps.map(s=>s.roles),[['module-supervisor','accommodation-administrator','prasada-administrator',
    'sanitation-administrator','festival-administrator','amenities-administrator','institutions-administrator'],['executive-officer']]);
  for (const permission of ['tariff.approve','policy.approve','purchase.request.approve','estate.lease.approve',
    'refund.approve','adjustment.approve','contract.payment.approve','staff.assignment.approve']) {
    // Temple side: only the Executive Officer. Ministry side: the district Deputy Commissioner approves first hires (rule SA-1) only.
    assert.deepEqual(allRoles().filter(role=>!isMinistryRole(role)&&roleTemplate(role,true).includes(permission)),['executive-officer'],permission);
    assert.deepEqual(allRoles().filter(role=>isMinistryRole(role)&&roleTemplate(role,true).includes(permission)),permission==='staff.assignment.approve'?['deputy-commissioner']:[],permission);
  }
  // Day-to-day decisions stay with the supervisor on the spot; the EO holds them only for requests escalated by the same-person rule
  // (src/escalation.ts checks the record). The procurement sanctioner signs tender awards, so the EO who sanctions the estimate is never
  // also the award signer (roles-simplify RS-7..RS-9).
  for (const [permission, holders] of Object.entries({'room.block.approve':['executive-officer','accommodation-supervisor','accommodation-administrator'],'ticket.reprint.approve':['executive-officer','ticketing-supervisor','ticketing-administrator'],
    'admission.exception.approve':['executive-officer','ticketing-supervisor','ticketing-administrator'],'tender.award':['procurement-sanctioner']}))
    assert.deepEqual(allRoles().filter(role=>!isMinistryRole(role)&&roleTemplate(role,true).includes(permission)),holders,permission);
});

test('staff guide assigns each approval only to the responsible role',()=>{
  const steps=guide('Staff access','deputy-commissioner').steps;
  assert.deepEqual(steps[3].roles,['executive-officer']);
  assert.deepEqual(steps[4].roles,['deputy-commissioner']);
  assert.equal(steps[3].current,false);
  assert.equal(steps[4].current,true);
});

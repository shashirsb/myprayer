import test from 'node:test';
import assert from 'node:assert/strict';
import {memoryEvidence} from '../src/evidence.ts';
import {memoryHospitality} from '../dev/hospitality.ts';
import {memoryFunds} from '../dev/funds.ts';
import {memoryTicketing} from '../dev/ticketing.ts';
import {makeTicketing} from '../src/ticketing.ts';
import {assignmentFor} from '../dev/roster.ts';
import {routedStore,routedFunds,verificationDesk,routeCheck} from '../src/workflow-verification.ts';
import {memoryPolicies} from '../dev/policies.ts';
import {pilotDefaults,type PolicyVersion} from '../src/policy.ts';
import {counterReview} from '../src/workflow-verification.ts';
import {checks,counterChecks,tariffCheck} from '../src/verification-rules.ts';
import type {Assignment} from '../src/roles.ts';
import type {RateRevision} from '../src/hospitality-store.ts';

const place={institution:'temple-a',jurisdiction:'district-a'},now=new Date('2026-12-13T06:00:00Z');
const seat=(role:string)=>assignmentFor(role,place,now.getTime(),true);
const verifier=(personId:string,extra:Partial<Assignment>={})=>({personId,enabled:true,assignments:[{...seat('workflow-verifier'),...extra}]});
function setup() {
  const people=[verifier('one'),verifier('two'),verifier('away',{institution:'temple-b'}),verifier('old',{validUntil:now})];
  const staff=async()=>people;
  const access={verificationStaff:staff,activeActor:async(id:string)=>({personId:id,synthetic:true,assignment:
    people.find(p=>p.personId===id)?.assignments[0] ?? seat(id==='maker'?'ticketing-supervisor':'executive-officer')})};
  const log=memoryEvidence();
  let last=Promise.resolve();
  const serial=<T>(run:()=>Promise<T>)=>{const next=last.then(run);last=next.then(()=>{},()=>{});return next};
  const raw=memoryHospitality(log,serial,()=>now);
  const funds=routedFunds(memoryFunds(log,serial,()=>now),staff);
  const store=routedStore(raw,staff);
  const desk=verificationDesk(raw,access,()=>now,funds);
  const rate:RateRevision={...place,id:'rate-1',module:'accommodation',target:'room',targetName:'Room',amountMinor:200,
    effectiveFrom:'2026-12-14',proposedAt:now.toISOString(),reason:'Daily rate',status:'pending',proposedBy:'maker'};
  const approve=(actor:string)=>store.transact(async tx=>{
    await tx.update('rates',rate.id,{status:'pending'},{status:'approved'});
    await tx.append({actor,at:now,policyVersion:'test',action:'rate.approve',outcome:'allowed',record:rate.id});
  });
  return {people,staff,access,log,store,desk,rate,approve,funds};
}

test('each configured workflow routes by person, permission and temple without a staffing threshold',async()=>{
  for(const rule of [...checks,...counterChecks,tariffCheck]) {
    const r={...place,id:'id',status:rule.status,[rule.maker]:'maker'};
    const people=[verifier('maker',{institution:'elsewhere'}),verifier('maker',{revoked:true}),verifier('maker',{validUntil:now}),verifier('maker',{permissions:[]})];
    const route=()=>routeCheck(rule,r,async()=>people,now);
    assert.equal(await route(),undefined);
    people.push(verifier('peer'));
    assert.equal((await route())?.state,'waiting',rule.kind);
    people.push(verifier('maker'));
    assert.equal((await route())?.state,'combined',rule.kind);
  }
});

test('approval waits for verification, stale checks fail, only one verifier wins and cannot approve',async()=>{
  const {store,rate,desk,approve,log}=setup();
  await store.transact(tx=>tx.insert('rates',rate));
  const [first]=await desk.list('one');
  assert.equal((await desk.list('away')).length,0);
  assert.equal((await desk.list('old')).length,0);
  await assert.rejects(approve('head'),/workflow_verification_required/);
  await store.transact(tx=>tx.update('rates',rate.id,{status:'pending'},{amountMinor:300}));
  await assert.rejects(desk.verify('one',first),/workflow_review_changed/);
  const [task]=await desk.list('two');
  const result=await Promise.allSettled(['one','two'].map(p=>desk.verify(p,task)));
  assert.equal(result.filter(x=>x.status==='fulfilled').length,1);
  assert.equal((await desk.list('two')).length,0);
  assert.equal(log.events.filter(e=>e.action==='workflow.verification.verified').length,1);
  await assert.rejects(approve('one'),/independent_approver_required/);
  await approve('head');
  assert.equal((await store.get('rates',rate.id))?.status,'approved');
});

test('funds and heritage use the same scoped verification queue',async()=>{
  const {funds,desk}=setup();
  await funds.transact(tx=>tx.insert('heritageIssues',{...place,id:'request',status:'requested',requestedBy:'maker'} as import('../src/funds-store.ts').HeritageIssue));
  const [task]=await desk.list('one');
  assert.equal(task.kind,'heritageIssues');
  await desk.verify('two',task);
  assert.equal((await desk.list('one')).length,0);
});

test('a seva price is verified once and then requires independent EO approval',async()=>{
  const {access,log,people}=setup();
  const tickets=makeTicketing(memoryTicketing(log),access,{settings:async()=>({ticketing:{state:'active',kinds:['seva']}})},()=>now);
  const item=await tickets.create('maker',{name:'Daily seva',kind:'seva'});
  const price=await tickets.propose('maker',{item:item.id,amount:'20',effectiveOn:'2026-12-14',reason:'Annual change'});
  const decide=(person:string)=>tickets.approve(person,{tariff:price.id,reason:'Reviewed rate'});
  await assert.rejects(decide('head'),/workflow_verification_required/);
  const [task]=await tickets.verificationQueue('one');
  await tickets.verifyTariff('one',task);
  await assert.rejects(tickets.verifyTariff('two',task),/workflow_review_changed/);
  people.shift();
  await assert.rejects(decide('one'),{status:403}); assert.equal(log.events.at(-1)?.reason,'independent_approver_required');
  await decide('head');
  assert.equal((await tickets.verificationQueue('two')).length,0);
});

test('a combined maker bypasses only verification and cannot decide their own request',async()=>{
  const {store,rate,desk,approve,people,log}=setup();
  people.push(verifier('maker'));
  await store.transact(tx=>tx.insert('rates',rate));
  assert.equal((await desk.list('one')).length,0);
  assert.equal(log.events.filter(e=>e.action==='workflow.verification.combined').length,1);
  await assert.rejects(approve('maker'),/independent_approver_required/);
  await approve('head');
});

test('policy review is shared and only an independent officer can decide afterwards',async()=>{
  const {access,log}=setup();
  const store=memoryPolicies(log);
  const review=counterReview('policies',store,access,()=>now);
  const proposal:PolicyVersion={...place,id:'p',key:'key',kind:'refund',version:1,parameters:pilotDefaults.refund.parameters,
    requestedEffectiveFrom:'2026-12-14',reason:'change',status:'proposed',proposedBy:'maker',proposedAt:now.toISOString()};
  await review.prepare(proposal);
  await store.insert(proposal);
  assert.throws(()=>review.guard(proposal,'head'),/workflow_verification_required/);
  const [task]=await review.list('one');
  assert.equal((await review.list('away')).length,0);
  const results=await Promise.allSettled(['one','two'].map(p=>review.verify(p,task)));
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  const saved=store.byId.get('p')!;
  assert.throws(()=>review.guard(saved,saved.workflowCheck!.by!),/independent_approver_required/);
  review.guard(saved,'head');
});

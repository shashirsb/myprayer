import test from 'node:test';
import assert from 'node:assert/strict';
import { counterOpening, dayChecks } from '../src/day-plan.ts';

test('cash handoff follows policy, counter and next actor', () => {
  const counter = 'syn-counter-01';
  const missing = counterOpening({ required:true, till:null, blocker:{status:'missing',counter} },false,counter);
  assert.match(missing.detail,/Counter 1.*UPI/);
  assert.equal(missing.role,'ticketing-supervisor');
  for (const status of ['issued','float_disputed','occupied','other_counter','closing'] as const) {
    const next = counterOpening({required:true,till:null,blocker:{status,counter}},false,counter);
    assert.equal(next.role,status === 'issued' ? 'cashier' : 'ticketing-supervisor');
    assert.notEqual(next.title,missing.title);
  }
  assert.match(counterOpening({required:true,till:'a'},true,counter).title,/earlier/);
  assert.match(counterOpening({required:true,till:'a'},false,counter).title,/is open/);
  assert.equal(counterOpening({required:false,till:null},false,counter).href,'/temple/counter');
});

test('daily checks respect blocked services and route a supervisor to tills', () => {
  const nav = [{id:'counter',label:'Counter',icon:'counter',links:[{href:'/temple/reprints',label:'Requests'},{href:'/temple/counter/tills',label:'Tills'}]}];
  assert.deepEqual(dayChecks(nav,new Set(['Counter']),'cashier'),[]);
  assert.equal(dayChecks(nav,new Set(),'ticketing-supervisor')[0].href,'/temple/counter/tills');
});

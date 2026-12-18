import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { bookingWorld } from './booking-world.ts';

const { routeFor, outcome, recovery, journeyMemory } = await import(new URL('../assets/staff/journeys.js', import.meta.url).href);

test('stages follow the action offered, including conditional and independent decisions', () => {
  for (const [action, expected] of [
    ['request-create', 'Supplies'], ['booking-checkout', 'Stay'], ['donation-issue', 'Donation'],
    ['till-accept', 'Cash handover'], ['heritage-intake', 'Heritage register'], ['tender-create', 'Tender'],
    ['oversight-close', 'Oversight'], ['staffing-payroll-new', 'Payroll'], ['course-open', 'Course'],
    ['festival-submit', 'Festival'], ['ritual-schedule', 'Ritual'], ['grievance-record', 'Complaint'],
    ['sanitation-submit', 'Cleaning round'], ['governance-vote', 'Decision'], ['property-register', 'Property'],
    ['fault-report', 'Repair'], ['amenity-park', 'Parking'], ['plan-create', 'Kitchen'],
  ]) {
    const route = routeFor(action);
    assert.equal(route.name, expected);
    assert.equal(route.stages[route.index], route.label);
  }
  assert.equal(routeFor('funds-module-approve').index, 1);
  assert.equal(routeFor('', '/v1/ticketing/tariffs').label, 'Price');
  assert.equal(routeFor('unknown'), undefined);
});

test('confirmations distinguish handoff, replay and uncertain outcomes', () => {
  assert.match(outcome('request-create', '', {}), /different approver/);
  assert.match(outcome('request-create', '', { replayed: true }), /already recorded/);
  assert.match(outcome('request-create', '', { ok: false }), /before trying again/);
  assert.match(outcome('issue-acknowledge', '', { issue: { quantity: 10, ack: { matches: true, receivedQty: 10 } } }), /Closed — Successfully/);
  assert.match(outcome('issue-acknowledge', '', { issue: { quantity: 10, ack: { matches: false, receivedQty: 8 } } }), /Review required/);
  assert.doesNotMatch(outcome('issue-acknowledge', '', {}), /Closed/);
  assert.match(outcome('unknown', '', {}), /updated record/);
  assert.match(recovery(403, 'self_approval'), /different authorised person/);
  assert.match(recovery(403), /assignment/);
  assert.match(recovery(409), /latest record/);
  assert.match(recovery(503), /uncertain/);
});

test('return links only match visible records for this assignment, with no record data in storage', async () => {
  const entries = new Map<string, string>();
  const store = { setItem: entries.set.bind(entries), getItem: entries.get.bind(entries), removeItem: entries.delete.bind(entries) };
  const digest = async (text: string) => createHash('sha256').update(text).digest('hex');
  const memory = journeyMemory('a', store, digest);
  const url = '/temple/stores/requests/private-id';
  await memory.remember(url);
  assert.doesNotMatch(JSON.stringify([...entries]), /private-id/);
  assert.equal(await memory.match(['/temple/stores']), undefined);
  assert.equal(await journeyMemory('b', store, digest).match([url]), undefined);
  assert.equal(await memory.match([...Array.from({ length: 66 }, (_, i) => String(i)), url]), url);
  memory.clear();
  assert.equal(await memory.match([url]), undefined);
  let unblock!: () => void;
  const waiting = new Promise<void>(resolve => { unblock = resolve; });
  const delayed = journeyMemory('a', store, async (s: string) => {
    if (s === url) await waiting;
    return digest(s);
  });
  const pending = delayed.remember(url);
  await delayed.remember('newer');
  unblock();
  await pending;
  assert.equal(await delayed.match([url, 'newer']), 'newer');
});

test('the signed-in workspace serves the guide and separates temple assignments', async () => {
  const { h, cashier } = await bookingWorld();
  const scope = async (id: typeof cashier.a, page: string) =>
    (await h.request(page, id)).text.match(/name="work-scope" content="([a-f0-9]{64})"/)?.[1];
  const a = await scope(cashier.a, '/temple');
  assert.ok(a);
  assert.equal(await scope(cashier.a, '/temple/counter'), a);
  const b = await scope(cashier.b, '/temple');
  assert.ok(b);
  assert.notEqual(a, b);
  assert.match((await h.request('/staff/journeys.js', cashier.a)).text, /export function guideWork/);
  assert.match((await h.request('/staff/workflows.js', cashier.a)).text, /export function registerWorkflows/);
});

test('recovery prioritises safe next steps over a generic retry', async () => {
  const { resolutionSteps } = await import(new URL('../assets/staff/journeys.js', import.meta.url).href);
  const plan = (status: number, code: string) => resolutionSteps(routeFor('booking-checkout'), status, code).join(' ');
  assert.match(plan(409, 'rooms_not_ready'), /Housekeeping.*inspector.*Ready/);
  assert.match(plan(409, 'stores_lot_qc_hold'), /storekeeper.*released stock/);
  assert.match(plan(403, 'self_approval'), /another authorised reviewer/);
  assert.match(plan(401, 'session_expired'), /Sign in again/);
  assert.match(plan(409, 'hold_expired'), /payment status/);
  assert.match(plan(503, 'unavailable'), /Do not submit again/);
});

test('cash guidance blocks only cash and preserves an in-flight submission', async () => {
  const { syncCash } = await import(new URL('../assets/staff/journeys.js', import.meta.url).href);
  let busy = false;
  const submit = { disabled: false, hasAttribute: () => busy };
  const panel = { hidden: true };
  const tender = { value: '' };
  const form = { elements: { namedItem: () => tender }, querySelector: (key: string) => key === '[data-cash-block]' ? panel : submit };
  for (const value of ['cash', 'upi', 'cash', 'card']) {
    tender.value = value;
    assert.equal(syncCash(form), value === 'cash');
    assert.equal(panel.hidden, value !== 'cash');
    assert.equal(submit.disabled, value === 'cash');
  }
  busy = submit.disabled = true;
  syncCash(form);
  assert.equal(submit.disabled, true);
});

test('all workflows expose available steps without assuming the earlier steps happened',async()=>{
  const {workflowIndex,liveStages}=await import(new URL('../assets/staff/journeys.js',import.meta.url).href);
  for(const [name,workflow] of workflowIndex){
    for(const [i,label] of workflow.stages.entries()){
      const plan=liveStages(name,'',[i]);
      assert.deepEqual(plan.filter((s:{available:boolean})=>s.available).map((s:{label:string})=>s.label),[label],name);
      assert.ok(plan.every((s:{done:boolean;next:boolean})=>!s.done && !s.next),name);
    }
  }
  for(const [name,state,count,next] of [
    ['Counter setup','registered',1,'Register printer'],['Counter setup','unassigned',2,'Assign printer'],
    ['Ticket sale','paid',2,'Print paid tickets'],['Ticket sale','check_jobs',2,undefined],
    ['Cash handover','closed',5,undefined],['Stay','checked_in',2,'Check out'],
    ['Hundi','awaiting_witness',2,'Witness'],['Repair','repaired',3,'Sign off'],
    ['Tender','awarded',6,undefined],['Supplies','approved',2,'Delivery'],
    ['Supplies','received',3,'Send or hand out'],['Supplies','awaiting_kitchen_confirmation',4,'Confirm'],
    ['Supplies','closed_successfully',5,undefined],['Supplies','discrepancy',4,undefined],
    ['Heritage custody','issued',4,'Return'],['Refund','rejected',3,undefined],
  ]) {
    const plan=liveStages(name,state);
    assert.equal(plan.filter((s:{done:boolean})=>s.done).length,count,String(name));
    assert.equal(plan.find((s:{next:boolean})=>s.next)?.label,next,String(name));
  }
});

test('price confirmation follows the nested tariff response and any verification step', () => {
  const saved = (tariff: object) => outcome('tariffs','/v1/ticketing/tariffs',{tariff});
  assert.match(saved({id:'test'}),/Appointed Administrator/);
  assert.match(saved({approverRole:'executive-officer'}),/Executive Officer/);
  assert.match(saved({approverRole:'executive-officer',awaitingVerification:true}),/Workflow Verifier.*Executive Officer/);
});

process.env.MYPRAYER_COUNTER_TILLS = 'required';   // these tests exercise the till flow (MA-1 turned it off by default)
import test from 'node:test';
import assert from 'node:assert/strict';
import { bookingWorld } from './booking-world.ts';
import { harness } from './demo-harness.ts';
import { demoRegistryOperator } from '../dev/demo.ts';

test('Today separates opening cash from noncash and keeps the shift guide and assigned services accessible', async () => {
  const w = await bookingWorld({ capacity: 2, gate: true });
  const get = async (path:string) => (await w.h.request('/temple'+path,w.cashier.a)).text;
  const today = await get('');
  assert.match(today,/desk-nav[^]*Today[^]*My tasks[^]*Services[^]*How it works/);
  assert.match(today,/Opening cash needed[^]*Check my till[^]*Sell tickets by UPI or card/);
  assert.match(today,/Your shift[^]*Close your counter/);
  assert.match(await get('/counter/tills'),/Copy request/);
  const services = (await get('?desk=services&q=how+do+i+open+my+cash+till')).split('<main')[1].split('</main>')[0];
  assert.match(services,/Cash handover/);
  assert.doesNotMatch(services,/Refunds|Staff and roster|Add item/);
  assert.match(await get('?desk=guides'),/data-open-guide="counter"/);
  assert.match(await get('?desk=tasks'),/data-role-home/);
  assert.equal((await w.h.request('/temple/catalogue/new', w.cashier.a)).status !== 200,true);
});

test('Ministry service directory preserves the selected temple and never offers direct rule access without a district',async()=>{
  const h = await harness();
  const seat = await h.signIn(demoRegistryOperator,'registry-operator@syn-state');
  const rules = await h.request('/ministry/hospitality/rules',seat);
  assert.equal(rules.status,200);
  assert.match(rules.text,/Choose a district/);
  const list = await h.request('/ministry?manage=syn-temple-a&desk=services',seat);
  assert.equal(list.status,200);
  assert.match(list.text,/name="manage" value="syn-temple-a"/);
  assert.match(list.text,/manage=syn-temple-a&amp;task=registry/);
  assert.doesNotMatch(list.text,/manage=syn-temple-b&amp;task=|data-open-guide="governance"/);
  assert.equal((await h.request('/ministry?manage=missing&desk=guides',seat)).status,404);
});

test('task switch rechecks the source session, same temple and exact destination, then rotates the session', async () => {
  const { demoLogin } = await import('../dev/demo.ts');
  const h = await harness();
  // From the gate seat: the cashier seat records donations itself now (roles-simplify RS-3), so it would need no switch.
  const cookie = await h.signIn(demoLogin, 'gate-verifier@temple-a');
  const home = await h.request('/temple', cookie);
  const scope = home.text.match(/name="work-scope" content="([^"]+)"/)?.[1];
  assert.ok(scope);
  const headers = { 'x-work-scope': scope };
  const choices = await h.once('/v1/assignment-tasks?q=record+donation', cookie, undefined, headers);
  assert.equal(choices.status, 200);
  assert.doesNotMatch(choices.text, /permissions|@temple-b|@syn-state/);
  const { tasks } = choices.json();
  // The counter clerk (cashier) records donations; the demo still holds a grant of the retired donation counter role.
  assert.deepEqual(tasks.map((t:{assignment:string}) => t.assignment).sort(), ['cashier@temple-a', 'donation-counter-worker@temple-a']);
  const task = tasks.find((t:{assignment:string}) => t.assignment === 'cashier@temple-a');
  assert.equal(task.href, '/temple/donations');
  const path = '/v1/assignment-task';
  assert.equal((await h.once(path,cookie,task,{'x-work-scope':'old'})).status,409);
  for (const change of [{href:'https://example.invalid'}, {href:'/temple/users'}, {task:'Sell tickets'}, {assignment:'donation-counter-worker@temple-b'}]) {
    assert.equal((await h.once(path,cookie,{...task,...change},headers)).status,403);
  }
  const switched = await h.once(path,cookie,task,headers);
  assert.equal(switched.status,200);
  assert.notEqual(switched.cookie,cookie);
  assert.equal(switched.json().destination,task.href);
  assert.equal((await h.request(task.href,switched.cookie)).status,200);
  assert.equal((await h.once(path,cookie,task,headers)).status,401);
  assert.equal((await h.once('/v1/assignment-tasks',switched.cookie,undefined,headers)).status,409);
});

test('header assignment picker lists all active seats, rejects stale pages and rotates the session',async()=>{
  const {demoLogin}=await import('../dev/demo.ts');
  const h=await harness();
  const cookie=await h.signIn(demoLogin,'cashier@temple-a');
  const page=await h.request('/temple',cookie);
  const scope=page.text.match(/name="work-scope" content="([^"]+)"/)?.[1];
  assert.ok(scope);
  const headers={'x-work-scope':scope};
  const response=await h.once('/v1/session',cookie,undefined,headers);
  const seats=response.json().assignments;
  assert.ok(seats.some((a:{id:string})=>a.id==='trustee@temple-a'));
  assert.ok(seats.some((a:{workspace:string})=>a.workspace==='ministry'));
  const selection={assignment:'trustee@temple-a'};
  assert.equal((await h.once('/v1/assignment',cookie,selection,{'x-work-scope':'stale'})).status,409);
  const next=await h.once('/v1/assignment',cookie,selection,headers);
  assert.equal(next.status,200);
  assert.equal(next.json().active.id,selection.assignment);
  assert.notEqual(next.cookie,cookie);
  assert.equal((await h.once('/v1/session',next.cookie,undefined,headers)).status,409);
  assert.equal((await h.request('/temple',next.cookie)).status,200);
});

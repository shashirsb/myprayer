import test from 'node:test';
import assert from 'node:assert/strict';
import { bookingWorld } from './booking-world.ts';
import { harness } from './demo-harness.ts';
import { demoRegistryOperator } from '../dev/demo.ts';

test('Today separates opening cash from noncash and keeps the shift guide and assigned services accessible', async () => {
  const w = await bookingWorld({ capacity: 2 });
  const get = async (path:string) => (await w.h.request('/temple'+path,w.cashier.a)).text;
  const today = await get('');
  assert.match(today,/desk-nav[^]*Today[^]*My tasks[^]*Services[^]*How it works/);
  assert.match(today,/Opening cash needed[^]*Check my till[^]*Sell tickets by UPI or card/);
  assert.match(today,/Your shift[^]*Finish your shift/);
  assert.match(await get('/counter/tills'),/Copy request/);
  const services = (await get('?desk=services&q=how+do+i+open+my+cash+till')).split('<main')[1].split('</main>')[0];
  assert.match(services,/Cash tills/);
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

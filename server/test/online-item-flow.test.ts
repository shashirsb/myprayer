// Online booking, one offering at a time: the administrator proposes, the EO approves, the DC approves; the EO may pause at once, and resuming needs the DC.
// Runs with the test harness's "every item is online" shortcut turned off, so the real rules decide.
import assert from 'node:assert/strict';
import test from 'node:test';

import { armTestSwitches } from '../src/test-switches.ts';
const { eticketWorld } = await import('./eticket-world.ts');
armTestSwitches({});   // the world's harness armed the shortcuts; this test needs the real rules
const { onlineBookable, onlineStatus } = await import('../src/ticketing.ts');

test('an offering is counter-only until the administrator proposes, the EO approves and the DC approves; then it can be paused and resumed', async () => {
  const e = await eticketWorld(); const { h } = e; const item = [...e.names].find(([, n]) => n === '{item approved}')![0];
  const call = (who: any, path: string, body: object) => h.request('/v1/ticketing/items/online' + path, who, body);
  const state = async () => (await (h as any).ticketingStore?.item?.(item)) ?? [...(h as any).catalogueStore?.items?.values?.() ?? []].find((i: any) => i.id === item);
  const read = async () => { const r = await h.request('/temple/catalogue/items/' + item, e.sessions.officer); return r.text; };
  assert.equal(onlineBookable({}), false, 'default is counter only');
  assert.equal(onlineStatus({}), 'counter_only');
  // The cashier and the gate cannot ask.
  for (const who of [e.sessions.cashier, e.sessions.gate]) assert.equal((await call(who, '', { item, enable: 'yes', reason: 'Please open this online' })).status, 403);
  // Administrator proposes; asking twice is refused; no reason is refused.
  assert.equal((await call(e.sessions.admin, '', { item, enable: 'yes', reason: '' })).status, 400);
  assert.equal((await call(e.sessions.admin, '', { item, enable: 'yes', reason: 'Devotees ask for online booking' })).status, 200);
  assert.equal((await call(e.sessions.admin, '', { item, enable: 'yes', reason: 'Again' })).status, 409);
  // Not bookable while pending; the DC cannot skip the EO; the administrator cannot approve their own proposal.
  assert.match(await read(), /pending|waiting|approval/i);
  assert.ok([403, 409].includes((await call(e.sessions.reviewer, '/decide', { item, decision: 'approve', reason: 'Skipping the EO' })).status));
  assert.equal((await call(e.sessions.admin, '/decide', { item, decision: 'approve', reason: 'Own request' })).status, 403);
  const eo = await call(e.sessions.appointed, '/decide', { item, decision: 'approve', reason: 'Checked with the temple' }); assert.equal(eo.status, 200, eo.text); assert.equal(eo.json().online.next, 'district-commissioner');
  const stored = async () => (await h.ticketingStore.item(item))!;
  // The first approval alone is not enough.
  assert.equal(onlineBookable(await stored()), false); assert.equal(onlineStatus(await stored()), 'approval_pending');
  const dc = await call(e.sessions.reviewer, '/decide', { item, decision: 'approve', reason: 'Approved for the district' }); assert.equal(dc.status, 200, dc.text);
  assert.equal(dc.json().online.status, 'enabled');
  assert.equal(onlineBookable(await stored()), true); assert.equal(onlineStatus(await stored()), 'enabled');
  // The EO pauses at once; the item is no longer bookable online; resuming goes to the DC again.
  assert.equal((await call(e.sessions.cashier, '/suspend', { item, reason: 'Not my job' })).status, 403);
  assert.equal((await call(e.sessions.appointed, '/suspend', { item, reason: 'Stop online sales today' })).status, 200);
  assert.equal(onlineBookable(await stored()), false); assert.equal(onlineStatus(await stored()), 'suspended');
  assert.equal((await call(e.sessions.appointed, '/suspend', { item, resume: true, reason: 'Ready to start again' })).status, 200);
  assert.equal(onlineBookable(await stored()), false, 'still paused until the DC approves');
  assert.equal((await call(e.sessions.reviewer, '/decide', { item, decision: 'approve', reason: 'Resume approved' })).status, 200);
  assert.equal(onlineBookable(await stored()), true);
  // Turning it off again needs the same chain; a rejection changes nothing.
  assert.equal((await call(e.sessions.admin, '', { item, enable: 'no', reason: 'Counter only again' })).status, 200);
  assert.equal((await call(e.sessions.appointed, '/decide', { item, decision: 'reject', reason: 'Keep it online' })).status, 200);
  assert.equal(onlineBookable(await stored()), true, 'a rejected request leaves the approved state alone');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { bookingWorld } from './booking-world.ts';
import { homeAction, recommend } from '../src/home-action.ts';
import { ticketingReadiness } from '../src/module-milestones.ts';
import type { Step } from '../src/role-view.ts';

const primary = (html: string) => html.match(/data-home-action>([^]*?)<\/div>/)?.[1] ?? '';

test('both home views follow the live cashier hold, respect temple scope and drop expired work', async () => {
  const w = await bookingWorld({ capacity: 1, gate: true });
  const page = async (session: string) => primary((await w.h.request('/temple', session)).text);
  assert.match(await page(w.cashier.a), /Sell tickets/);
  const held = await w.hold('a', 1);
  for (const session of [w.cashier.a, w.cashier.a + '; __Host-myp_view=cashier']) {
    const block = await page(session);
    assert.ok(block.includes('/temple/counter/holds/' + held.id));
    assert.match(block, /Resume sale/);
    assert.equal(block.match(/<a /g)?.length, 1);
  }
  assert.doesNotMatch(await page(w.cashier.b), /Resume sale/);
  assert.equal(primary((await w.h.request('/temple?q=print', w.cashier.a)).text), '');
  w.h.freeze(Date.parse(held.expiresAt));
  assert.doesNotMatch(await page(w.cashier.a), /Resume sale/);
});

test('issued cash, unavailable modules and independent decisions get different actions', () => {
  const nav = [{ id: 'counter', icon: 'counter', label: 'Counter', links: [
    { href: '/temple/counter', label: 'Counter' }, { href: '/temple/counter/tills', label: 'Tills' }] }];
  const q = new Map<string, Step[]>([['counter', [
    { state: 'waiting', title: 'Count cash', href: '/temple/counter/tills' },
    { state: 'next', title: 'Sell', href: '/temple/counter' },
  ]]]);
  const r = { ...ticketingReadiness('configuring', null), contact: 'Supervisor <A>' };
  const action = () => recommend(nav, q, new Map([['ticketing', r]]), 'cashier', ['ticket.issue'], { counter: ['ticketing'] });
  assert.match(homeAction(action()), /Supervisor &lt;A&gt;/);
  assert.doesNotMatch(homeAction(action()), /Sell tickets|Count cash/);
  r.open = true;
  assert.equal(action()?.action, 'Check my till');
  const reviews = new Map<string, Step[]>([['refunds', [{ state: 'next', title: 'Your request', href: '/temple/refunds' }]]]);
  const reviewer = [{ id: 'refunds', icon: 'finance', label: 'Refunds', href: '/temple/refunds' }];
  const evaluate = () => recommend(reviewer, reviews, new Map(), 'finance-approver', [], {});
  assert.equal(evaluate(), undefined);
  reviews.get('refunds')!.push({ state: 'waiting', title: 'Decide refund', href: '/temple/refunds' });
  assert.equal(evaluate()?.detail, 'Decide refund');
  assert.equal(recommend([], reviews, new Map(), 'cashier', [], {}), undefined);
});

test('setup passes from the officer to the Ministry and district reviews stay in the supplied navigation', () => {
  const nav = [{ id: 'eticketing', icon: 'ticketing', label: 'Catalogue', href: '/temple/catalogue' }];
  const setup = (state: string, request: Parameters<typeof ticketingReadiness>[4] = null) => recommend(nav, new Map(), new Map([['ticketing', ticketingReadiness(state, null, false, null, request)]]),
    'executive-officer', ['registry.module.request'], { eticketing: ['ticketing'] });
  assert.equal(setup('not_requested')?.action, 'Continue setup');
  assert.equal(setup('not_requested')?.detail, 'Ask to open it');
  // MA-1: once the EO approved, the District Commissioner has it.
  assert.match(setup('not_requested', { status: 'requested', to: 'active', requestedAt: '2026-12-18T05:00:00Z' })!.detail, /District Commissioner/);
  const district = [{ id: 'districts', icon: 'districts', label: 'Districts', href: '/ministry/districts' }];
  const queue = new Map<string, Step[]>([['districts', [{ state: 'waiting', title: 'Temple A', href: '/ministry/districts/a' }]]]);
  assert.equal(recommend(district, queue, new Map(), 'deputy-commissioner', [], {})?.action, 'Review temple');
  assert.equal(recommend([], queue, new Map(), 'deputy-commissioner', [], {}), undefined);
});

test('counter shows only today in IST while the officer can schedule future dates', async () => {
  const w = await bookingWorld({ gate: true });
  const { request, workCount } = w.h;
  const home = async () => primary((await request('/temple', w.cashier.a)).text);
  const catalogue = async () => (await request('/temple/catalogue/items/' + w.item.a + '/slots', w.officer.a)).text;
  assert.equal(await workCount(w.cashier.a, 'Slots with places today', '/temple'), 1);
  w.toWindow(0);
  assert.match(await catalogue(), /Counter open until 07:00 IST/);
  assert.match(await home(), /Sell tickets/);
  const counter = (await request('/temple/counter', w.cashier.a)).text;
  assert.match(counter, /In progress/);
  assert.match(counter, /data-form="hold-create"/);
  w.toWindow(20 * 60_000);
  const order = await w.order('a', (await w.hold('a')).id);
  assert.equal((await w.capture('a', order)).json().outcome, 'booked');
  w.toWindow(3600_000);
  assert.match(await catalogue(), /Closed · ended at 07:00 IST/);
  assert.doesNotMatch(await home(), /Sell tickets/);
  assert.doesNotMatch((await request('/temple/counter', w.cashier.a)).text, /data-form="hold-create"/);
  const reopen = await request('/v1/ticketing/slots/update', w.officer.a, { slot: w.slot.a, status: 'open', reason: 'Attempt reopen after expiry' });
  assert.equal(reopen.json().error, 'slot_ended');
  const closed = await Promise.all([w.h.slots.closeEnded(), w.h.slots.closeEnded()]);
  assert.equal(closed[0] + closed[1], 2, 'one slot in each temple closed exactly once');
  assert.equal(w.slotOf(w.slot.a).status, 'closed');
  assert.equal(w.slotOf(w.slot.a).booked, 1);
  assert.equal(await w.h.slots.closeEnded(), 0);
  for (const days of [1, 7, 8]) {
    const created = await request('/v1/ticketing/slots', w.officer.a, {
      item: w.item.a, date: w.day(days), start: '09:00', end: '10:00', capacity: '6',
    });
    assert.equal(created.status, 201, created.text);
  }
  assert.match(await catalogue(), /Visible at the counter on the slot date/);
  assert.equal(await workCount(w.cashier.a, 'Slots with places today', '/temple'), 0);
  const empty = (await request('/temple/counter',w.cashier.a)).text;
  assert.match(empty,/No more slots available today/);
  assert.doesNotMatch(empty,/data-form="hold-create"/);
  for (const cookie of [w.cashier.a, w.cashier.a + '; __Host-myp_view=cashier']) {
    const action = primary((await request('/temple', cookie)).text);
    assert.doesNotMatch(action, /Sell tickets/);
    for (const days of [1,7,8]) assert.ok(!(empty+action).includes(w.day(days)));
  }
  const later = await request('/v1/ticketing/slots', w.officer.a, {
    item: w.item.a, date: w.day(0), start: '09:00', end: '10:00', capacity: '6',
  });
  assert.equal(later.status,201,later.text);
  const mixed = (await request('/temple/counter',w.cashier.a)).text;
  assert.equal(mixed.match(/data-form="hold-create"/g)?.length,1);
  assert.ok(mixed.includes(w.day(0)) && !mixed.includes(w.day(1)));
  assert.equal(await workCount(w.cashier.a,'Slots with places today','/temple'),1);
});

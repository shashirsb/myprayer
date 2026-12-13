import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workload } from '../src/workload.ts';
import { hospitalityWorld } from './hospitality-world.ts';

test('failed reads discard partial results, inaccessible links never run and urgent work comes first', async () => {
  const board = workload(['assets','stores','estate'].map(id => ({ id, icon: 'box', label: id, href: '/temple/' + id })), new Map());
  board.read('/temple/estate', async add => { add(8, 'hidden'); throw new Error('private'); });
  board.read('/temple/stores', async add => { add(2, 'Open'); add(0, 'Empty'); });
  board.read('/temple/assets', async add => add(3, 'Late', 'urgent'));
  let ran = false;
  board.read('/temple/other', async () => { ran = true; });
  const v = await board.collect();
  assert.deepEqual(v.rows.map(r => r.label), ['Late','Open']);
  assert.deepEqual(v.unavailable, ['estate']);
  assert.equal(ran, false);
});

test('workload follows the active desk, booking and check-in without exposing guest details', async () => {
  const w = await hospitalityWorld();
  const { paid } = await w.rooms('a');
  const { request, once } = w.h;
  async function load(cookie: string, path = '/temple') {
    const page = await request(path, cookie);
    const scope = page.text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    const res = await once(path + '/workload', cookie, undefined, { 'x-work-scope': scope });
    assert.equal(res.status, 200, res.text.slice(0, 100));
    assert.doesNotMatch(res.text, /Pilgrim Rao|9000012345/);
    assert.deepEqual(res.json().unavailable, []);
    return res.json();
  }
  assert.equal((await request('/temple/workload', w.desk.a)).status, 409);
  const officer = await load(w.officer.a);
  assert.ok(officer.checked.includes('Accommodation'));
  assert.ok(officer.setup.some((m: {href: string}) => m.href === '/temple/rituals'));
  await load(w.operator, '/ministry');
  const cashier = await load(w.cashier);
  assert.ok(cashier.setup.some((m: {label: string}) => m.label === 'Counter'));
  assert.ok(!cashier.checked.includes('Accommodation'));
  const count = async (cookie: string, label: string) => (await load(cookie)).rows.find((r: { label: string }) => r.label === label)?.count ?? 0;
  assert.equal(await count(w.desk.a, 'Rooms available tonight'), 3);
  const booking = (await w.book('a', paid.id)).json().booking.id;
  assert.equal(await count(w.desk.a, 'Rooms available tonight'), 2);
  assert.equal(await count(w.desk.a, 'Arrivals awaiting check-in'), 1);
  assert.equal(await count(w.desk.b, 'Arrivals awaiting check-in'), 0);
  assert.equal((await request('/v1/accommodation/bookings/check-in', w.desk.a, { booking })).status, 200);
  assert.equal(await count(w.desk.a, 'Arrivals awaiting check-in'), 0);
  assert.equal(await count(w.desk.a, 'Stays in house'), 1);
  assert.equal((await request('/v1/accommodation/bookings/check-out', w.desk.a, { booking })).status, 200);
  assert.equal(await count(w.desk.a, 'Stays in house'), 0);
});

test('every role has scoped coverage, including active temple services and Ministry reference pages', async () => {
  const { buildRoster } = await import('../dev/roster.ts');
  const { assignmentWorkspace, allRoles } = await import('../src/roles.ts');
  const { demoLogin } = await import('../dev/demo.ts');
  const { h } = await hospitalityWorld({ activate: { rituals: ['a'], sanitation: ['a'], governance: ['a'], festivals: ['a'], amenities: ['a'], heritage: ['a'], estate: ['a'], oversight: ['a'], tenders: ['a'], mantapa: ['a'], publications: ['a'], education: ['a'], goshala: ['a'], scholarships: ['a'], affiliates: ['a'] } });
  const seen = new Set<string>();
  const placeholders = new Set<string>();
  let previous = '';
  h.advance(61000);
  for (const a of buildRoster().superUser.assignments) {
    if (seen.has(a.role)) continue;
    seen.add(a.role);
    if (seen.size % 4 === 0) h.advance(61000);
    const cookie = await h.signIn(demoLogin, a.id);
    const path = '/' + assignmentWorkspace(a.role);
    const page = await h.request(path, cookie);
    assert.match(page.text, /src="\/staff\/workload.js"/);
    const scope = page.text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    if (previous) assert.equal((await h.once(path + '/workload', cookie, undefined, { 'x-work-scope': previous })).status, 409);
    previous = scope;
    const reply = await h.once(path + '/workload', cookie, undefined, { 'x-work-scope': scope });
    assert.equal(reply.status, 200, a.role);
    const data = reply.json();
    // The synthetic roster has no staff lifecycle store.
    assert.deepEqual(data.unavailable.filter((m: string) => m !== 'Staff access'), [], a.role);
    for (const link of data.disconnected) placeholders.add(link.href);
    for (const r of data.rows) {
      assert.ok(data.checked.includes(r.module));
      assert.ok(r.href.startsWith(path + '/') || r.href === '/audit');
      assert.equal((await h.request(r.href.split('#')[0], cookie)).status, 200, a.role + ' ' + r.href);
    }
  }
  assert.equal(seen.size, allRoles().length);
  assert.deepEqual([...placeholders].sort(), ['finance','governance','inspections','performance'].map(k => '/ministry/modules/' + k));
});

test('cashier sees unexpired holds at their own counter and gets the same queue in both views', async () => {
  const { bookingWorld } = await import('./booking-world.ts');
  const w = await bookingWorld({ gate: true });
  const hold = await w.hold('a');
  const read = async (cookie: string) => {
    const home = await w.h.request('/temple', cookie);
    const scope = home.text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    const reply = await w.h.once('/temple/workload', cookie, undefined, { 'x-work-scope': scope });
    assert.equal(reply.status, 200);
    assert.ok(!reply.text.includes(hold.id));
    return reply.json().rows.filter((r: { label: string }) => r.label === 'Your holds awaiting payment');
  };
  const rows = await read(w.cashier.a);
  assert.equal(rows[0]?.count, 1);
  assert.equal(rows[0].priority, 'urgent');
  assert.deepEqual(await read(w.cashier.b), []);
  const { viewCookieHeader } = await import('../src/role-view.ts');
  const role = w.cashier.a + '; ' + viewCookieHeader(new Set(['cashier'])).split(';')[0];
  assert.match((await w.h.request('/temple', role)).text, /data-role-home/);
  assert.deepEqual(await read(role), rows);
  w.h.advance(Date.parse(hold.expiresAt) - w.h.clock().getTime() + 1);
  assert.deepEqual(await read(w.cashier.a), []);
});

test('pending tariff counts distinguish the proposer from an independent reviewer', async () => {
  const { bookingWorld } = await import('./booking-world.ts');
  const w = await bookingWorld();
  const proposal = await w.h.request('/v1/ticketing/tariffs', w.officer.a, {
    item: w.item.a, amount: '40', effectiveOn: w.day(1), reason: 'Synthetic upcoming rate'
  });
  assert.equal(proposal.status, 201);
  const rows = async (cookie: string) => {
    const page = await w.h.request('/temple', cookie);
    const scope = page.text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    const res = await w.h.once('/temple/workload', cookie, undefined, { 'x-work-scope': scope });
    return res.json().rows.filter((r: {label: string}) => r.label.startsWith('Tariffs')).map((r: {priority: string}) => r.priority);
  };
  assert.deepEqual(await rows(w.officer.a), ['info']);
  assert.deepEqual(await rows(w.admin.a), ['due']);
  assert.deepEqual(await rows(w.admin.b), []);
  assert.equal((await w.h.request('/v1/ticketing/tariffs/approve', w.admin.a, { tariff: proposal.json().tariff.id, reason: 'Synthetic approval' })).status, 200);
  assert.deepEqual(await rows(w.admin.a), []);
});

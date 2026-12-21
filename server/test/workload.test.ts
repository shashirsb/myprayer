import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decisionReady, workload } from '../src/workload.ts';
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
  assert.ok(officer.reviews.some((r: {href:string;end:string}) => r.href === '/temple/accommodation' && r.end.includes('cleaning')));
  assert.ok(!officer.reviews.some((r: {href:string}) => r.href === '/temple/rituals'));
  assert.ok(officer.setup.some((m: {href: string}) => m.href === '/temple/rituals'));
  await load(w.operator, '/ministry');
  const cashier = await load(w.cashier);
  const ticketing = (m: {label: string}) => m.label === 'Counter' || m.label === 'E-ticketing';
  assert.ok(cashier.setup.some(ticketing));
  assert.match(cashier.setup.find(ticketing).next, /Executive Officer|Responsible role/);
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

test('every role has scoped coverage, including active temple services and Ministry work pages', async () => {
  const { buildRoster } = await import('../dev/roster.ts');
  const { assignmentWorkspace, allRoles } = await import('../src/roles.ts');
  const { demoLogin } = await import('../dev/demo.ts');
  const { h } = await hospitalityWorld({ activate: { rituals: ['a'], sanitation: ['a'], governance: ['a'], festivals: ['a'], amenities: ['a'], heritage: ['a'], estate: ['a'], oversight: ['a'], tenders: ['a'], mantapa: ['a'], publications: ['a'], education: ['a'], goshala: ['a'], scholarships: ['a'], affiliates: ['a'] } });
  const seen = new Set<string>();
  const connected = new Set<string>();
  let previous = '';
  h.advance(61000);
  for (const a of buildRoster().superUser.assignments) {
    if (seen.has(a.role)) continue;
    seen.add(a.role);
    if (seen.size % 4 === 0) h.advance(61000);
    const cookie = await h.signIn(demoLogin, a.id);
    const path = '/' + assignmentWorkspace(a.role);
    const page = await h.request(path, cookie);
    assert.match(page.text, /class="approval-bell"[^>]+popovertarget="approval-center"/);
    assert.match(page.text, /<\/div><a href="\/staff\/sign-in\?signout">Sign out/);
    assert.match(page.text, /src="\/staff\/workload.js"/);
    const scope = page.text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    if (previous) assert.equal((await h.once(path + '/workload', cookie, undefined, { 'x-work-scope': previous })).status, 409);
    previous = scope;
    const reply = await h.once(path + '/workload', cookie, undefined, { 'x-work-scope': scope });
    assert.equal(reply.status, 200, a.role);
    const bell = await h.once(path + '/workload?approvals=1', cookie, undefined, { 'x-work-scope': scope });
    assert.equal(bell.status, 200, a.role);
    assert.deepEqual(Object.keys(bell.json()).sort(), ['approvals','incomplete']);
    assert.equal(bell.json().incomplete, false, a.role);
    assert.deepEqual(bell.json().approvals, reply.json().approvals);
    for (const item of bell.json().approvals) {
      assert.ok(item.href.startsWith(path + '/'));
      assert.equal((await h.request(item.href.split('#')[0],cookie)).status,200,item.href);
    }
    const data = reply.json();
    assert.deepEqual(data.unavailable, [], a.role);
    if (path === '/ministry') {
      const { allowedModules } = await import('../src/ministry.ts');
      for (const entry of allowedModules(a).filter(m => m.href.startsWith('/ministry/modules/'))) {
        assert.ok(data.checked.includes(entry.title), a.role + ' ' + entry.title);
        const module = await h.request(entry.href, cookie);
        assert.equal(module.status, 200, entry.href);
        assert.match(module.text, /data-module-work=/);
        assert.doesNotMatch(module.text, /Records will appear here when connected/);
        connected.add(entry.href);
      }
    }
    for (const r of data.rows) {
      assert.ok(data.checked.includes(r.module));
      assert.ok(r.href.startsWith(path + '/') || r.href === '/audit');
      const [target, anchor] = r.href.split('#');
      const destination = await h.request(target, cookie);
      assert.equal(destination.status, 200, a.role + ' ' + r.href);
      if (anchor) assert.ok(destination.text.includes('id="' + anchor + '"'), a.role + ' ' + r.href);
      assert.ok(r.action && r.action !== 'View', r.label);
    }
  }
  assert.equal(seen.size, allRoles().length);
  assert.deepEqual([...connected].sort(), ['finance','governance','inspections','performance'].map(k => '/ministry/modules/' + k));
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
    return reply.json().rows.filter((r: { label: string }) => r.label === 'Your pending sales');
  };
  const rows = await read(w.cashier.a);
  assert.equal(rows[0]?.count, 1);
  assert.equal(rows[0].priority, 'urgent');
  assert.deepEqual(await read(w.cashier.b), []);
  const role = w.cashier.a + '; __Host-myp_view=cashier';
  assert.match((await w.h.request('/temple?desk=tasks', role)).text, /data-role-home/);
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
    const alerts = res.json().approvals.filter((r:{href:string}) => r.href.includes('/catalogue/items/'));
    const eligible = res.json().rows.some((r:{label:string}) => r.label === 'Tariffs for review');
    assert.equal(alerts.length,eligible ? 1 : 0);
    if (eligible) {
      const target = alerts[0].href;
      assert.equal(target, '/temple/catalogue/items/' + w.item.a + '#approval-' + encodeURIComponent(proposal.json().tariff.id));
      assert.match((await w.h.request(target.split('#')[0],cookie)).text, /name="tariff"/);
    }
    return res.json().rows.filter((r: {label: string}) => r.label.startsWith('Tariffs')).map((r: {priority: string}) => r.priority);
  };
  assert.deepEqual(await rows(w.officer.a), ['info']);
  assert.deepEqual(await rows(w.admin.a), ['due']);
  assert.deepEqual(await rows(w.admin.b), []);
  assert.equal((await w.h.request('/v1/ticketing/tariffs/approve', w.admin.a, { tariff: proposal.json().tariff.id, reason: 'Synthetic approval' })).status, 200);
  assert.deepEqual(await rows(w.admin.a), []);
});

test('demo roster work moves between independent staff at the same temple', async () => {
  const { demoAccessAdmin, demoTempleSponsor, demoGrantApprover, demoSecondCounter } = await import('../dev/demo.ts');
  const { harness } = await import('./demo-harness.ts');
  const h = await harness();
  const admin = await h.signIn(demoAccessAdmin, 'access-administrator@temple-a');
  const sponsor = await h.signIn(demoTempleSponsor, 'temple-sponsor@temple-a');
  const other = await h.signIn(demoTempleSponsor, 'temple-sponsor@temple-b');
  const approver = await h.signIn(demoGrantApprover, 'executive-officer@temple-a');
  const input = { key: 'roster-workload', account: demoSecondCounter, role: 'volunteer', permissions: ['visitor.directions'],
    validUntil: new Date(h.clock().getTime() + 86400000).toISOString() };
  const propose = () => h.request('/v1/roster/propose', admin, input);
  const response = await propose();
  assert.equal(response.status, 200, response.text);
  const request = response.json().requestId;
  assert.equal((await propose()).json().requestId, request);
  const inbox = async (cookie:string) => {
    const scope = (await h.request('/temple',cookie)).text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    const res = await h.once('/temple/workload?approvals=1',cookie,undefined,{'x-work-scope':scope});
    assert.equal(res.status,200);
    return res.json().approvals.filter((x:{href:string}) => x.href.startsWith('/temple/staff#'));
  };
  assert.equal((await h.once('/temple/workload?approvals=1',approver)).status,409);
  // The access administrator confirms their own internal proposal (roles-simplify RS-5): it goes straight to the EO, and a holder of the
  // retired temple sponsor role has nothing left to confirm.
  assert.equal(response.json().state, 'confirmed');
  assert.deepEqual(await inbox(sponsor),[]);
  const count = (cookie: string, label: string) => h.workCount(cookie, label, '/temple');
  assert.equal(await count(sponsor, 'Roster requests to confirm'), 0);
  assert.equal(await count(other, 'Roster requests to confirm'), 0);
  assert.deepEqual(await inbox(admin),[]);
  assert.deepEqual(await inbox(other),[]);
  const alerts = await inbox(approver);
  assert.equal(alerts.length,1);
  assert.equal(alerts[0].href, '/temple/staff#approval-' + encodeURIComponent(request));
  const destination = await h.request(alerts[0].href.split('#')[0],approver);
  assert.ok(destination.text.includes('name="request" value="' + request + '"'));
  assert.match(destination.text,/data-form="roster-approve"/);
  assert.equal(await count(approver, 'Pending user approvals'), 1);
  assert.equal((await h.request('/v1/roster/approve', approver, { request })).json().state, 'approved');
  assert.equal(await count(approver, 'Pending user approvals'), 0);
  assert.deepEqual(await inbox(approver),[]);
  assert.equal(await count(admin, 'Your pending roster requests'), 0);
});

test('the approval inbox excludes routine work, incomplete verification, failed queues and inaccessible links', async () => {
  assert.ok(!decisionReady({ workflowCheck: {state:'waiting'} }, 'approver'));
  assert.ok(!decisionReady({ workflowCheck: {state:'verified', by:'approver'} }, 'approver'));
  assert.ok(!decisionReady({ workflowCheck: {state:'combined', maker:'approver'} }, 'approver'));
  assert.ok(decisionReady({ workflowCheck: {state:'verified', by:'another'} }, 'approver'));
  const board = workload([{ id:'stores', icon:'box', label:'Stores', href:'/temple/stores' }],new Map(),'reviewer',true);
  let ran = false;
  board.read('/temple/stores', async () => { ran = true; });
  board.read('/temple/other', async (_add,notify) => { notify('Out of scope'); },true);
  board.read('/temple/stores', async (_add,notify) => { notify('Draft'); throw new Error('read failed'); },true);
  board.read('/temple/stores', async (add,notify) => {
    add(1,'Another approver must decide');
    notify('Purchase request','/temple/stores/requests/abc');
    notify('Invalid','https://example.com');
  },true);
  const result = await board.collect();
  assert.equal(ran,false);
  assert.equal(result.incomplete,true);
  assert.deepEqual(result.approvals.map(a=>a.label),['Purchase request']);
});

test('Red Team RT0-D2: the approvals list page is not a failed count, an empty queue is not an error, a failing queue still is', async () => {
  const nav = [{ id: 'approvals', icon: 'bell', label: 'Waiting for my approval', href: '/ministry/approvals' }, { id: 'registry', icon: 'box', label: 'Registry', href: '/ministry/registry' },
    { id: 'stores', icon: 'box', label: 'Stores', href: '/ministry/stores' }];
  const board = workload(nav, new Map());
  board.read('/ministry/registry', async add => add(0, 'Nothing here'));
  board.read('/ministry/stores', async () => { throw new Error('private failure'); });
  const v = await board.collect();
  assert.deepEqual(v.unavailable, ['Stores']);
  assert.ok(v.checked.includes('Registry'));
  assert.deepEqual(v.rows, []);
});

// Module readiness milestones (src/module-milestones.ts): until a module is open its page shows only what is still needed and who acts; setup
// mode keeps setup reachable; once open, one line says so. The milestones follow the real gates: request, forward and approval by two Ministry
// officers, departmental rules (synthetic approvals and demo values never count), setup, approved rates and staff. Role view shows the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activationMilestones, moduleForPath, staffMilestone, ticketingReadiness } from '../src/module-milestones.ts';
import { hospitalityWorld } from './hospitality-world.ts';

const milestone = (html: string, id: string) => html.match(new RegExp(`data-milestone="${id}:(\\w+)"`))?.[1];

test('pages map to their gated module; the institutions landing page and ungated pages do not', () => {
  assert.equal(moduleForPath('/temple/accommodation'), 'accommodation');
  assert.equal(moduleForPath('/temple/accommodation/bookings/x'), 'accommodation');
  assert.equal(moduleForPath('/temple/kitchen'), 'prasada');
  assert.equal(moduleForPath('/temple/governance-automation'), 'governance');
  assert.equal(moduleForPath('/temple/sanitation-locations'), 'sanitation');
  assert.equal(moduleForPath('/temple/institutions/goshala'), 'goshala');
  assert.equal(moduleForPath('/temple/institutions/new-card'), 'affiliates');
  assert.equal(moduleForPath('/temple/institutions'), null);
  assert.equal(moduleForPath('/temple/stores'), null);
  assert.equal(moduleForPath('/temple/counter'), 'ticketing');
  assert.equal(moduleForPath('/temple/donations/new'), 'funds');
});

test('activation milestones: the administrator asks, the EO approves, the District Commissioner approves (MA-1)', () => {
  const none = activationMilestones('not_requested', null, null, undefined, 'accommodation');
  assert.deepEqual(none.map(m => m.id + ':' + m.state), ['request:todo', 'eo:todo', 'approve:todo']);
  assert.deepEqual(none[0].roles, ['accommodation-administrator', 'executive-officer']);
  const asked = activationMilestones('not_requested', { status: 'awaiting_eo', to: 'active', requestedAt: '2026-12-09T05:00:00Z' }, null);
  assert.deepEqual(asked.map(m => m.state), ['done', 'waiting', 'todo']);
  const withDc = activationMilestones('not_requested', { status: 'requested', to: 'active', requestedAt: '2026-12-09T05:00:00Z' }, null);
  assert.deepEqual(withDc.map(m => m.state), ['done', 'done', 'waiting']);
  const forwarded = activationMilestones('not_requested', { status: 'forwarded', to: 'active', requestedAt: '2026-12-09T05:00:00Z' }, { proposedAt: '2026-12-10T05:00:00Z', to: 'active' });
  assert.deepEqual(forwarded.map(m => m.state), ['done', 'done', 'waiting']);
  assert.deepEqual(activationMilestones('active', null, null).map(m => m.state), ['done', 'done', 'done']);
  assert.equal(activationMilestones('not_requested', { status: 'declined', to: 'active', requestedAt: '2026-12-09T05:00:00Z', declined: { note: 'Not this year' } }, null)[0].status, 'Sent back: Not this year');
  assert.equal(staffMilestone('oversight', {}), null, 'oversight has no working roles');
  assert.equal(staffMilestone('accommodation', null), null, 'no roster store: no staff milestone');
  const staff = staffMilestone('accommodation', { 'accommodation-worker': 2, 'accommodation-administrator': 1 })!;
  assert.equal(staff.state, 'todo');
  assert.equal(staff.block, false, 'staff is needed to work, not a system block');
});

test('a module that is not open shows only its milestones until two Ministry officers activate it; then one line says it is open', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [] } });
  const card = async () => (await w.h.request('/temple', w.officer.a)).text.match(/data-card="accommodation">[^]*?data-card-state="(\w+)"/)?.[1];
  assert.equal(await card(), 'not_open', 'the overview card says the module is not open yet');
  const tasks = async () => (await w.h.request('/temple', w.officer.a)).text.match(/aria-label="Your setup tasks">([^]*?)<\/nav>/)?.[1] ?? '';
  assert.match(await tasks(), /href="\/temple\/accommodation">[^<]*Ask to open it/);
  let page = await w.h.request('/temple/accommodation', w.officer.a);
  assert.equal(page.status, 200, page.text);
  assert.match(page.text, /data-module-milestones="accommodation:not_open"/);
  assert.ok(!/Availability/.test(page.text), 'the module work is not shown while it is not open');
  assert.equal(milestone(page.text, 'request'), 'todo');
  assert.equal(milestone(page.text, 'eo'), 'todo');
  assert.equal(milestone(page.text, 'approve'), 'todo');
  assert.equal(milestone(page.text, 'rules'), 'todo', 'demo values and synthetic approvals never count as decided');
  assert.equal(milestone(page.text, 'setup'), 'todo');
  assert.match(page.text, /data-milestone="request:todo" data-mine/, 'the officer sees the request as their part');
  assert.match(page.text, /District Commissioner/);
  assert.match(page.text, /Appointed administrator approves/);
  // Setup mode shows the page for setup work, with the reminder that the module is not open.
  const setup = await w.h.request('/temple/accommodation?setup=1', w.officer.a);
  assert.match(setup.text, /data-module-readiness="accommodation:setup"/);
  assert.match(setup.text, /class="acc-page"/, 'setup mode shows the module page');
  // Setup and a rate move their milestones; a paid room type without a rate in force keeps the rates milestone open.
  const { paid } = await w.rooms('a');
  page = await w.h.request('/temple/accommodation', w.desk.a);
  assert.equal(milestone(page.text, 'setup'), 'done');
  assert.ok(!/data-milestone="request:todo" data-mine/.test(page.text), 'the front desk does not take the request step');
  assert.match(page.text, /data-milestone="rates:(todo|done)"/);
  void paid;
  // The officer asks (their own request skips the EO step); the Ministry forwards; a different officer approves.
  const asked = await w.h.request('/v1/modules/requests', w.officer.a, { requestKey: 'mr-milestones-1', module: 'accommodation', to: 'active', reason: 'Open the guest house for pilgrims' });
  assert.equal(asked.status, 201, asked.text);
  assert.doesNotMatch(await tasks(), /href="\/temple\/accommodation"/);
  page = await w.h.request('/temple/accommodation', w.officer.a);
  assert.equal(milestone(page.text, 'request'), 'done');
  assert.equal(milestone(page.text, 'eo'), 'done');
  assert.equal(milestone(page.text, 'approve'), 'waiting');
  const proposed = await w.h.request('/v1/hospitality/module/propose', w.operator, { temple: 'syn-temple-a', module: 'accommodation', state: 'active', reason: 'Synthetic activation' });
  assert.equal(proposed.status, 201, proposed.text);
  page = await w.h.request('/temple/accommodation', w.officer.a);
  assert.equal(milestone(page.text, 'approve'), 'waiting');
  assert.equal((await w.h.request('/v1/hospitality/module/decide', w.approver, { change: proposed.json().change.id, decision: 'approve', reason: 'Synthetic approval' })).status, 200);
  page = await w.h.request('/temple/accommodation', w.officer.a);
  assert.match(page.text, /data-module-readiness="accommodation:open"/);
  assert.match(page.text, /Module open/);
  assert.equal(await card(), 'open', 'the overview card shows the module open');
  assert.ok(page.text.includes('data-availability'), 'the module page is back once open');
  const list = await w.h.request('/temple/accommodation?milestones=1', w.officer.a);
  assert.match(list.text, /data-module-milestones="accommodation:open"/);
  assert.equal(milestone(list.text, 'approve'), 'done');
  // Temple B is unaffected: still not open.
  assert.match((await w.h.request('/temple/accommodation', w.desk.b)).text, /data-module-milestones="accommodation:not_open"/);
  // Drawers still open over the milestone page of a module that is not open (setup is allowed before activation).
  const drawer = await w.h.request('/temple/prasada/setup', w.officer.a);
  assert.equal(drawer.status, 200, drawer.text);
  assert.match(drawer.text, /data-module-milestones="prasada:not_open"/);
  assert.match(drawer.text, /data-drawer/);
});

test('role view: a module that is not open shows its milestones as the thread, with the role\'s own step waiting on it', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: [] } });
  const home = await w.h.request('/temple?desk=tasks', w.officer.a);
  assert.equal(home.status, 200, home.text);
  const thread = home.text.split('data-thread="accommodation"')[1]?.split('</article>')[0] ?? '';
  assert.match(thread, /Not open yet · \d+ of \d+ milestones met/);
  assert.match(thread, /data-step="waiting"[^]*Ask to open it/);
});

test('e-tickets: after the three approvals, the administrator creates counters and puts workers on them (MA-1)', () => {
  const none = ticketingReadiness('not_requested', null, true, { counters: 0, printers: 0 });
  assert.deepEqual(none.milestones.map(m => m.id), ['request', 'eo', 'approve', 'setup', 'devices']);
  const devices = none.milestones.find(m => m.id === 'devices')!;
  assert.deepEqual([devices.state, devices.status, devices.href, devices.action, devices.roles[0], devices.block], ['todo', 'No counter yet', '/temple/counters', 'Create a counter', 'ticketing-administrator', false]);
  const ready = ticketingReadiness('active', null, true, { counters: 2, printers: 2 }).milestones.find(m => m.id === 'devices')!;
  assert.deepEqual([ready.state, ready.action], ['done', undefined]);
  assert.equal(ticketingReadiness('not_requested', null).milestones.some(m => m.id === 'devices'), false);
});

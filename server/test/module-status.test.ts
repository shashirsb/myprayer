// Shashi 2026-12-18: one Modules page for every module's status (open or not, who asks, who decides next), reached from the left menu by the
// EO and the module administrators. A module that is not open is not in the left menu at all; workers never see the Modules link.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoModuleAdmin } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import { closeModules, templeNav } from '../src/temple.ts';

const sidebar = (html: string) => html.split('<ul class="nav-list">')[1]?.split('nav-footer')[0] ?? '';

test('module status: the sidebar leaves closed modules out; work lists keep a "Not open" line', () => {
  const all = new Proxy({}, { get: (_t, k) => k === 'closed' ? ['festivals', 'maintenance', 'ticketing', 'ticketing-setup'] : true }) as Parameters<typeof templeNav>[0];
  const side = templeNav(all, true).map(g => g.id), work = templeNav(all);
  assert.ok(side.includes('activation'), 'Modules link');
  for (const id of ['festivals', 'assets', 'eticketing', 'gate']) assert.ok(!side.includes(id), id + ' hidden');
  assert.ok(side.includes('accommodation'));
  assert.ok(work.find(g => g.id === 'festivals')?.closed, 'work list keeps the line');
  assert.deepEqual(closeModules([{ id: 'stores', label: 'Stores', icon: 'box' }], new Set(['prasada']), true).map(g => g.id), ['stores'], 'stores stay while procurement is open');
});

test('module status: the EO finds every module on one page from the menu, with who asks and what happens next', async () => {
  const w = await hospitalityWorld({}), h = w.h;
  const eo = w.officer.a;
  const home = await h.request('/temple', eo);
  assert.match(sidebar(home.text), /href="\/temple\/modules"/);
  assert.doesNotMatch(sidebar(home.text), /data-nav-closed=/);
  const admin = await h.signIn(demoModuleAdmin, 'festival-administrator@temple-a'); w.minute();
  await w.ok(h.request('/v1/modules/requests', admin, { requestKey: w.next('mr'), module: 'festivals', to: 'active', reason: 'Synthetic: festival season next month' }), 201);
  const page = (await h.request('/temple/modules', eo)).text;
  assert.match(page, /data-module-status/);
  assert.match(page, /data-ma-module="festivals:[a-z_]+" class="ma-row-now"/);
  assert.match(page, /data-ma-count="Waiting for you:1"/);
  assert.match(page, /Waiting for you/);
  for (const m of ['ticketing', 'funds', 'accommodation', 'heritage', 'procurement']) assert.match(page, new RegExp(`data-ma-module="${m}:`), m);
  assert.match(page, /Festival administrator/);
  assert.match(page, /You approve, then/);
  // The administrator sees the same list, with the step waiting on the EO.
  const theirs = (await h.request('/temple/modules', admin)).text;
  assert.match(theirs, /Waiting for the EO/);
  assert.match(sidebar((await h.request('/temple', admin)).text), /href="\/temple\/modules"/);
  // A worker has no Modules link.
  const worker = sidebar((await h.request('/temple', w.housekeeper)).text);
  assert.ok(worker.length > 50, 'worker sidebar rendered');
  assert.doesNotMatch(worker, /href="\/temple\/modules"/);
});

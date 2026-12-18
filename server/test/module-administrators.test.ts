// MA-1 (Shashi 2026-12-18): one administrator per module. The module's administrator asks to open or close it, the Executive Officer approves,
// the District Commissioner (the Ministry) approves, and the module is open or closed. E-tickets: the administrator creates a counter and puts
// a worker on it; when the worker closes the counter, the administrator counts the cash and confirms the worker's figure.
// Runs under MYPRAYER_MINISTRY_APPROVALS=cascade (npm test), so the Ministry side is the operator's forward and the approver's decision.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoModuleAdmin, demoSecondCounter } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import { administratorOf, isModuleAdministrator, moduleAdministrators, modulesOfAdministrator, replacedByAdministrator } from '../src/module-administrators.ts';
import { assignableRoles, isRetiredRole, roleTemplate } from '../src/roles.ts';
import { workingRoles } from '../src/module-milestones.ts';

test('MA-1: every module has one administrator role; the supervisor-type roles it replaces are retired for new grants', () => {
  for (const module of ['ticketing', 'funds', 'accommodation', 'prasada', 'rituals', 'sanitation', 'festivals', 'amenities', 'grievances', 'procurement',
    'maintenance', 'tenders', 'estate', 'heritage', 'governance', 'mantapa', 'goshala']) assert.ok(administratorOf(module), 'administrator for ' + module);
  for (const [old, admin] of Object.entries(replacedByAdministrator)) {
    assert.ok(isRetiredRole(old), old + ' retired');
    assert.ok(!assignableRoles().includes(old) || isRetiredRole(old));
    assert.ok(isModuleAdministrator(admin), admin);
  }
  assert.ok(roleTemplate('ticketing-administrator').includes('counter.manage'));
  assert.ok(roleTemplate('ticketing-administrator').includes('registry.module.request'));
  assert.ok(roleTemplate('ticketing-supervisor').every(p => roleTemplate('ticketing-administrator').includes(p)), 'the administrator keeps the supervisor\'s work');
  assert.deepEqual(modulesOfAdministrator('institutions-administrator'), ['mantapa', 'publications', 'education', 'goshala', 'scholarships', 'affiliates']);
  assert.ok(!Object.values(workingRoles).flat().some(r => isRetiredRole(r)), 'the staff milestone names no retired role');
  // Laptop, 2026-12-18: proposing the e-ticket administrator with every permission ticked was refused (slot.configure listed twice).
  for (const role of Object.keys(moduleAdministrators)) for (const eoFinal of [false, true]) for (const line of [false, true]) {
    const t = roleTemplate(role, eoFinal, line);
    assert.equal(new Set(t).size, t.length, role + ' has no duplicate permission');
  }
});

test('MA-1: a module opens after the administrator asks, the EO approves and the Ministry approves; nobody else asks', async () => {
  const w = await hospitalityWorld({}), h = w.h;
  const admin = await h.signIn(demoModuleAdmin, 'festival-administrator@temple-a'); w.minute();
  const eo = w.officer.a;
  // Only for their own module.
  const other = await h.request('/v1/modules/requests', admin, { requestKey: w.next('mr'), module: 'goshala', to: 'active', reason: 'Synthetic: not my module' });
  assert.equal(other.status, 403); assert.equal(other.json().error, 'not_module_administrator');
  const asked = (await w.ok(h.request('/v1/modules/requests', admin, { requestKey: w.next('mr'), module: 'festivals', to: 'active', reason: 'Synthetic: festival season next month' }), 201)).request;
  assert.equal(asked.status, 'awaiting_eo'); assert.equal(asked.requestedRole, 'festival-administrator');
  // The Ministry cannot act before the EO; the administrator cannot approve their own request.
  assert.equal((await h.request('/v1/modules/requests/handle', w.operator, { request: asked.id, outcome: 'forward', note: 'Synthetic early forward' })).status, 409);
  assert.equal((await h.request('/v1/modules/requests/eo', admin, { request: asked.id, outcome: 'approve', note: 'Synthetic self approval' })).status, 403);
  // The EO sees it on the Modules page and approves.
  assert.match((await h.request('/temple/modules', eo)).text, /data-ma-eo="festivals:active"/);
  const approved = (await w.ok(h.request('/v1/modules/requests/eo', eo, { request: asked.id, outcome: 'approve', note: 'Synthetic: checked, please open' }), 200)).request;
  assert.equal(approved.status, 'requested'); assert.ok(approved.eoApproved);
  const handled = await w.ok(h.request('/v1/modules/requests/handle', w.operator, { request: asked.id, outcome: 'forward', note: 'Synthetic forward' }), 200);
  await w.ok(h.request('/v1/hospitality/module/decide', w.approver, { change: handled.change.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  const after = await w.ok(h.request('/v1/modules/catalogue', admin), 200);
  assert.equal(after.modules.find((m: { module: string }) => m.module === 'festivals').state, 'active');
  // Closing goes the same way; the EO can send it back.
  const close = (await w.ok(h.request('/v1/modules/requests', admin, { requestKey: w.next('mr'), module: 'festivals', to: 'suspended', reason: 'Synthetic: season is over now' }), 201)).request;
  assert.equal(close.status, 'awaiting_eo');
  const back = (await w.ok(h.request('/v1/modules/requests/eo', eo, { request: close.id, outcome: 'send_back', note: 'Synthetic: not yet' }), 200)).request;
  assert.equal(back.status, 'declined');
  // A worker cannot ask; the EO's own request skips the EO step.
  assert.equal((await h.request('/v1/modules/requests', w.housekeeper, { requestKey: w.next('mr'), module: 'goshala', to: 'active', reason: 'Synthetic: not an administrator' })).status, 403);
  const own = (await w.ok(h.request('/v1/modules/requests', eo, { requestKey: w.next('mr'), module: 'goshala', to: 'active', reason: 'Synthetic: the EO asks himself' }), 201)).request;
  assert.equal(own.status, 'requested');
});

test('MA-1: e-tickets: the administrator creates a counter with a worker, the worker closes it, the administrator confirms the count', async () => {
  const w = await hospitalityWorld({}), h = w.h;
  const admin = await h.signIn(demoModuleAdmin, 'ticketing-administrator@temple-a'); w.minute();
  const cashier = await h.signIn(demoSecondCounter, 'cashier@temple-a@counter-02'); w.minute();
  const page = await h.request('/temple/counters', admin);
  assert.equal(page.status, 200); assert.match(page.text, /data-counter-create/);
  const created = await w.ok(h.request('/v1/counters/create', admin, { name: 'Counter North', person: demoSecondCounter }), 201);
  const id = created.counter.id;
  assert.match((await h.request('/temple/counters', admin)).text, new RegExp('data-counter="' + id + '"[^]*?Worker: '));
  // A worker cannot create counters or move people.
  assert.equal((await h.request('/v1/counters/create', cashier, { name: 'Counter South' })).status, 403);
  // The worker's assignment moved to the new counter: they sign in again and close it with their count (no till).
  assert.ok(created.assignment?.assignmentId);
  const moved = await h.signIn(demoSecondCounter, created.assignment.assignmentId);
  const closed = await h.request('/v1/ticketing/counter/close', moved, { denominations: { '100': 0 } });
  if (closed.status !== 201) assert.fail('close ' + closed.status + ' ' + closed.text);
  const till = closed.json().till;
  assert.equal(till.status, 'closing'); assert.equal(till.close.countedMinor, 0);
  assert.equal((await h.request('/v1/ticketing/counter/close', moved, { denominations: { '100': 0 } })).json().error, 'counter_close_pending');
  // The administrator sees it on the Counters page and confirms the same count.
  assert.match((await h.request('/temple/counters', admin)).text, new RegExp('data-handover="' + till.id + '"'));
  const received = await w.ok(h.request('/v1/ticketing/tills/receive', admin, { till: till.id, denominations: { '100': 0 }, returnTo: 'counters' }), 200);
  assert.equal(received.till.status, 'closed'); assert.equal(received.drawerUrl, '/temple/counters');
});

test('MA-1: e-tickets open the same way: the e-ticket administrator asks, the EO approves, the Ministry approves, and selling is on', async () => {
  const w = await hospitalityWorld({}), h = w.h;
  const admin = await h.signIn(demoModuleAdmin, 'ticketing-administrator@temple-b'); w.minute();
  const before = await w.ok(h.request('/v1/modules/catalogue', admin), 200);
  const ticketing = before.others.find((o: { module: string }) => o.module === 'ticketing');
  assert.ok(ticketing, 'e-tickets are listed with the modules');
  assert.notEqual(ticketing.state, 'active');
  const asked = (await w.ok(h.request('/v1/modules/requests', admin, { requestKey: w.next('mr'), module: 'ticketing', to: 'active', reason: 'Synthetic: counters are ready to sell' }), 201)).request;
  assert.equal(asked.status, 'awaiting_eo');
  await w.ok(h.request('/v1/modules/requests/eo', w.officer.b, { request: asked.id, outcome: 'approve', note: 'Synthetic: checked, please open' }), 200);
  const handled = await w.ok(h.request('/v1/modules/requests/handle', w.operator, { request: asked.id, outcome: 'forward', note: 'Synthetic forward' }), 200);
  assert.ok(handled.change?.id);
  await w.ok(h.request('/v1/registry/changes/approve', w.approver, { change: handled.change.id, reason: 'Synthetic approval' }), 200);
  const after = await w.ok(h.request('/v1/modules/catalogue', admin), 200);
  assert.equal(after.others.find((o: { module: string }) => o.module === 'ticketing').state, 'active');
});

test('MA-1: an ask to open a module rings the Executive Officer\'s approval bell, and stops once he decides', async () => {
  const w = await hospitalityWorld({}), h = w.h;
  const admin = await h.signIn(demoModuleAdmin, 'festival-administrator@temple-a'); w.minute();
  const eo = w.officer.a;
  const bell = async (cookie: string) => {
    const scope = (await h.request('/temple', cookie)).text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    const res = await h.once('/temple/workload?approvals=1', cookie, undefined, { 'x-work-scope': scope });
    assert.equal(res.status, 200, res.text);
    return (res.json().approvals as { label: string; href: string }[]).filter(a => a.href === '/temple/modules');
  };
  assert.deepEqual(await bell(eo), []);
  const asked = (await w.ok(h.request('/v1/modules/requests', admin, { requestKey: w.next('mr'), module: 'festivals', to: 'active', reason: 'Synthetic: festival season next month' }), 201)).request;
  const ring = await bell(eo);
  assert.equal(ring.length, 1);
  assert.match(ring[0].label, /^Open Festival control/);
  assert.deepEqual(await bell(admin), [], 'the administrator who asked is not asked to approve');
  await w.ok(h.request('/v1/modules/requests/eo', eo, { request: asked.id, outcome: 'approve', note: 'Synthetic: checked, please open' }), 200);
  assert.deepEqual(await bell(eo), []);
});

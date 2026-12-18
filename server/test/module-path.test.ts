import test from 'node:test';
import assert from 'node:assert/strict';
import { readinessStops, modulePathCard, modulePathStep, ministryRequestCard, ministryChangeCard, moduleRequestForm, prerequisiteMilestone } from '../src/module-path.ts';
import { activationMilestones, fundsReadiness } from '../src/module-milestones.ts';
import type { Readiness } from '../src/module-milestones.ts';

const people = { 'registry-operator': [{ name: 'Latha Kulkarni', phone: '9000010012', login: 'syn-latha-kulkarni' }], 'registry-approver': [{ name: 'Mahesh Shenoy', phone: '9000010013', login: 'syn-mahesh-shenoy' }],
  'executive-officer': [{ name: 'Rajesh Hebbar', phone: '9000020001', login: 'syn-rajesh-hebbar' }], 'module-supervisor': [{ name: 'Vidya Rao', phone: '9000020003', login: 'syn-vidya-rao' }] };
const setup = { id: 'setup', title: 'Record the setup', who: 'Module supervisor', roles: ['module-supervisor'], block: false, state: 'todo' as const, status: 'Festival plans 0', href: '', action: 'Set up' };
const rules = { id: 'rules', title: 'Decide rules', who: 'Ministry', roles: ['registry-operator', 'registry-approver'], block: true, state: 'todo' as const, status: '0 of 13 decided' };
const readiness = (state: string, request: Parameters<typeof activationMilestones>[1], pending: Parameters<typeof activationMilestones>[2]): Readiness =>
  ({ module: 'festivals', label: 'Festival control', state, open: state === 'active', milestones: [...activationMilestones(state, request, pending, undefined, 'festivals'), rules, setup] });

// MA-1: the module's administrator (or the EO) asks, the EO approves, the District Commissioner approves.
test('module path: the administrator asks first, with the request form; then the EO; then the District Commissioner', () => {
  const r = readiness('not_requested', null, null);
  const stops = readinessStops(r, { role: 'festival-administrator' }, { setupHref: '/temple/festivals?setup=1' });
  assert.deepEqual(stops.map(s => s.id + ':' + s.state), ['request:now', 'eo:later', 'approve:later', 'setup:later']);
  assert.equal(stops[0].form, 'request');
  assert.equal(readinessStops(r, { role: 'executive-officer' })[0].form, 'request', 'the EO may ask too');
  const html = modulePathCard(stops, people, { label: 'Festival control', forms: { request: moduleRequestForm('festivals', 'Festival control', 'mr-test-000000000001') } });
  assert.match(html, /action="\/v1\/modules\/requests"/);
  assert.match(html, /name="module" value="festivals"/);
  assert.match(html, /data-stay-here/);
  // Waiting for the EO: the EO's own turn, with the way to the Modules page.
  const eoTurn = readinessStops(readiness('not_requested', { status: 'awaiting_eo', to: 'active', requestedAt: '2026-12-14T10:00:00Z' }, null), { role: 'executive-officer' });
  assert.deepEqual(eoTurn.map(s => s.id + ':' + s.state), ['request:done', 'eo:now', 'approve:later', 'setup:later']);
  assert.equal(eoTurn[1].action?.href, '/temple/modules');
});

test('module path: while the District Commissioner has it, the card names the person and who to call', () => {
  const r = readiness('not_requested', { status: 'requested', to: 'active', requestedAt: '2026-12-14T10:00:00Z' }, null);
  const stops = readinessStops(r, { role: 'executive-officer' });
  assert.deepEqual(stops.map(s => s.id + ':' + s.state), ['request:done', 'eo:done', 'approve:waiting', 'setup:later']);
  const html = modulePathCard(stops, people, { label: 'Festival control' });
  assert.match(html, /Waiting on the Ministry/);
  assert.match(html, /Mahesh Shenoy[\s\S]*tel:\+919000010013/);
  assert.match(html, /Need help\?/);
  const step = modulePathStep(stops, people, 'Festival control', '/temple/festivals');
  assert.equal(step.status, 'With the Ministry');
  assert.equal(step.person?.name, 'Mahesh Shenoy');
  // A temple worker sees the same path, never a request form.
  const worker = readinessStops(readiness('not_requested', null, null), { role: 'crowd-worker' });
  assert.equal(worker[0].form, undefined);
});

test('module path: Ministry cards post to the same endpoints and keep the two-person rule visible', () => {
  const ctx = { templeName: 'Sri Vishnuvardhana Temple', label: 'Festival control', people, personId: 'syn-latha-kulkarni', canForward: true, canDecide: false,
    nameOf: (id: string) => Object.values(people).flat().find(p => p.login === id) };
  const req = { id: 'r1', institution: 't', module: 'festivals', to: 'active', reason: 'Please open it.', requestedAt: '2026-12-14T10:00:00Z', requestedBy: 'syn-rajesh-hebbar', preview: { missingDependencies: [], commitments: 0, rulesReady: false } };
  const fwd = ministryRequestCard(req, ctx);
  assert.match(fwd, /action="\/v1\/modules\/requests\/handle"[\s\S]*name="outcome" value="forward"/);
  assert.match(fwd, /name="outcome" value="decline"/);
  assert.match(fwd, /Asked by[\s\S]*Rajesh Hebbar/);
  const change = { id: 'c1', templeId: 't', module: 'festivals', from: 'not_requested', to: 'active', proposedBy: 'syn-latha-kulkarni', proposedAt: '2026-12-14T11:00:00Z', reason: 'TR-SYN-STATE-000003/MR/000001: Checked.' };
  const mine = ministryChangeCard(change, { ...ctx, canDecide: true });
  assert.doesNotMatch(mine, /module\/decide/);
  assert.match(mine, /You forwarded this/);
  const theirs = ministryChangeCard(change, { ...ctx, canDecide: true, personId: 'syn-mahesh-shenoy' });
  assert.match(theirs, /action="\/v1\/hospitality\/module\/decide"[\s\S]*name="decision" value="approve"/);
  assert.match(theirs, /“Checked\.”/);
});

test('module path: donations and hundi open the same way as every other module', () => {
  const r = fundsReadiness('not_active', null, null, true);
  const stops = readinessStops(r, { role: 'hundi-administrator' });
  assert.equal(stops[0].title, 'Ask to open it');
  assert.equal(stops[0].form, 'request');
  assert.deepEqual(stops.slice(0, 3).map(s => s.id), ['request', 'eo', 'approve']);
});

test('module path: a module that needs Donations and hundi open first shows that as its first stop, with the Ministry to call', () => {
  const r: Readiness = { module: 'heritage', label: 'Jewellery and heritage', state: 'not_requested', open: false, milestones: [prerequisiteMilestone([{ label: 'Donations and hundi', href: '/temple/donations', open: false }])!, ...activationMilestones('not_requested', null, null)] };
  const stops = readinessStops(r, { role: 'executive-officer' });
  assert.equal(stops[0].id, 'dependencies');
  assert.equal(stops[0].title, 'Donations and hundi must be open first');
  assert.equal(stops[0].ministry, true);
  assert.match(modulePathCard(stops, {}, { label: r.label }), /Waiting on the Ministry/);
  assert.equal(prerequisiteMilestone([{ label: 'Donations and hundi', href: '/temple/donations', open: true }])!.state, 'done');
});

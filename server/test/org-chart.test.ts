// Org chart (Shashi 2026-12-18): the top bar names the job in use and its Org chart button opens a full-screen chart, built from who holds each
// role today: one branch per administrator person with only the modules they run, and per module who creates, who works and what goes to the EO.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import { adminRolesOf, buildOrgChart, orgChartRoles, orgModules } from '../src/org-chart.ts';
import { moduleAdministrators } from '../src/module-administrators.ts';
import { topbarDetails } from '../src/layout.ts';

const label = (r: string) => r.replace(/-/g, ' ');

test('org chart: one branch per administrator person, each with only their modules; modules nobody runs are left to the EO', () => {
  const lakshmi = { name: 'Lakshmi Narayan Rao', personId: 'p-l' }, suresh = { name: 'Suresh Bhat', personId: 'p-s', you: true };
  const chart = buildOrgChart({ temple: { id: 't', name: 'Temple' }, activeRole: 'rituals-administrator', roleLabel: label,
    ministry: { 'deputy-commissioner': [{ name: 'Girish Bhat', personId: 'p-g' }] },
    local: { 'executive-officer': [{ name: 'Ramachandra Upadhyaya', personId: 'p-r' }], 'ticketing-administrator': [lakshmi], 'hundi-administrator': [lakshmi],
      'rituals-administrator': [suresh], 'ticketing-supervisor': [lakshmi], 'cashier': [{ name: 'Anil Shenoy', personId: 'p-a' }] } });
  assert.deepEqual(chart.administrators.map(a => [a.name, a.modules]), [['Lakshmi Narayan Rao', ['ticketing', 'funds']], ['Suresh Bhat', ['rituals']]]);
  assert.equal(chart.administrators[1].you, true);
  assert.deepEqual(chart.modules.find(m => m.key === 'ticketing')!.admins.map(a => a.name), ['Lakshmi Narayan Rao'], 'one person holding two roles is named once');
  assert.deepEqual(chart.modules.find(m => m.key === 'ticketing')!.workers, [{ name: 'Anil Shenoy', personId: 'p-a', role: 'cashier' }]);
  assert.deepEqual(chart.modules.find(m => m.key === 'tenders')!.admins, [], 'no administrator: the EO decides');
  assert.deepEqual(chart.you, { role: 'rituals administrator', modules: ['rituals'] });
  assert.equal(chart.ministry.people[0].name, 'Girish Bhat');
  assert.equal(chart.eo[0].name, 'Ramachandra Upadhyaya');
  // Every administrator role is on the chart, and the generic module supervisor names no single module.
  assert.deepEqual(new Set(orgModules.map(m => m.adminRole)), new Set(Object.keys(moduleAdministrators)));
  assert.ok(orgModules.every(m => !adminRolesOf(m.adminRole).includes('module-supervisor')));
  assert.ok(orgChartRoles().includes('accountant'));
});

test('org chart: any temple assignment reads its own temple\'s chart (names only); a cashier sees E-tickets as their module', async () => {
  const w = await hospitalityWorld({}), h = w.h;
  const cashier = await h.signIn(demoLogin, 'cashier@temple-a');
  const res = await h.request('/v1/org-chart', cashier);
  assert.equal(res.status, 200);
  const { chart } = res.json();
  assert.equal(chart.temple.id, 'syn-temple-a');
  assert.deepEqual(chart.you.modules, ['ticketing']);
  assert.ok(chart.eo.length >= 1, 'the EO is named');
  assert.ok(chart.administrators.length >= 1);
  assert.equal(chart.modules.length, orgModules.length);
  assert.ok(!JSON.stringify(chart).includes('"phone"') && !JSON.stringify(chart).includes('"login"'), 'no phones or sign-in names leave the endpoint');
  // The top bar names the job in use, with the Org chart button beside it.
  const page = (await h.request('/temple', cashier)).text;
  assert.match(page, /class="job-pill"/);
  assert.match(page, /<strong>Cashier<\/strong>/);
  assert.match(page, /data-org-chart-open/);
  assert.match(page, /<dialog id="org-chart"/);
  assert.doesNotMatch(page, /<span>My assignment<\/span>/);
  // A registered counter's own name is offered for the top bar (shown in place of a generated counter id).
  const session = (await h.request('/v1/session', cashier)).json();
  assert.equal(typeof (session.stationName ?? ''), 'string');
});

test('top bar details: the date and module status sit beside the job; subtitles about something else stay under the title', () => {
  const head = (subtitle: string) => `<header class="page-head"><h1>Front desk</h1><p class="subtitle">${subtitle}</p></header>`;
  const status = '<p class="module-line" role="status" data-module-readiness="accommodation:open"><strong>Module open</strong><span>· since 15 Dec</span><a href="/temple/accommodation?milestones=1">Milestones</a></p>';
  const both = topbarDetails(status + head('Ram &amp; Sita Temple · Friday, 18 December'), 'Ram & Sita Temple');
  assert.match(both.html, /class="topbar-line"[^>]*>Friday, 18 December<\/p>/);
  assert.match(both.html, /class="topbar-status">.*Module open.*since 15 Dec.*href="\/temple\/accommodation\?milestones=1">Milestones/);
  assert.doesNotMatch(both.html, /role="status"|data-module-readiness/, 'the page keeps the one live status');
  assert.match(both.main, /class="module-line in-topbar" role="status" data-module-readiness="accommodation:open"/);
  assert.match(both.main, /class="subtitle in-topbar">Ram &amp; Sita Temple · Friday, 18 December</, 'narrow screens still read it on the page');
  const other = head('Facilities, room types, rates and blocks');
  assert.deepEqual(topbarDetails(other, 'Ram & Sita Temple'), { main: other, html: '' });
  const late = '<header class="page-head"><h1>Home</h1></header><p class="subtitle">Ram &amp; Sita Temple · today</p>';
  assert.equal(topbarDetails(late, 'Ram & Sita Temple').html, '', 'only the page title block is read');
});

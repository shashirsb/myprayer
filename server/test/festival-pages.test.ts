// Festival control (module 13): the temple and Ministry screens render for each role, show only what the role may act on, and every form posts to a
// route that exists. Clock: Sunday 2027-01-10 10:00 IST. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hospitalityRoutes } from '../src/hospitality-http.ts';
import { festivalWorld } from './festival-world.ts';

const actionsOf = (html: string) => [...html.matchAll(/<form[^>]*>/g)].map(m => m[0]).filter(tag => /method="post"/.test(tag)).map(tag => /action="([^"]+)"/.exec(tag)![1]);

test('temple screens: board, plan sections, lifecycle, shifts, crowd, incidents, notices, sanitation, departures, operations, review; every form posts to a known route', async () => {
  const f = await festivalWorld();
  const { ok, req, p } = f;
  const draft = await f.create({ code: 'FES-DRAFT', name: 'Synthetic draft festival' });
  const plan = (await f.both()).a;
  const sh = await f.shift(plan, { start: '07:00', end: '12:00', headcount: 1 });
  await ok(f.assign(sh, 'demo-marshal'), 200);
  const seen = new Set<string>();
  const page = async (path: string, who: string, status = 200) => {
    const r = await req(path, who);
    assert.equal(r.status, status, path + ' ' + r.text.slice(0, 300));
    for (const a of actionsOf(r.text)) { seen.add(a); assert.ok(Object.hasOwn(hospitalityRoutes, a) || a.startsWith('/v1/hospitality/module/'), 'unknown form action ' + a + ' on ' + path); }
    return r.text;
  };
  const board = await page('/temple/festivals', p.officer.a);
  assert.match(board, /data-festival="FES-A"/); assert.match(board, /data-festival-status="FES-A:live"/); assert.match(board, /data-festival-pending/);
  assert.match(await page('/temple/festivals/new', p.officer.a), /data-form="festival-create"/);
  assert.doesNotMatch(await page('/temple/festivals/new', p.control.a), /data-form="festival-create"/, 'the control room does not draft plans');
  const base = '/temple/festivals/' + plan.id;
  const main = await page(base, p.officer.a);
  for (const m of [/data-festival-board/, /data-festival-processions/, /data-festival-contacts/, /data-festival-shuttles/, /data-festival-routes/, /data-zone-level="GATE1:none:stale"/]) assert.match(main, m);
  for (const section of ['zones', 'processions', 'gates', 'meals', 'counters', 'shuttles', 'routes', 'contacts']) assert.match(await page(base + '/plan?section=' + section, p.officer.a), new RegExp(`data-plan-current="${section}"`));
  for (const section of ['zones', 'processions', 'gates', 'meals', 'counters', 'shuttles', 'routes', 'contacts']) assert.match(await page('/temple/festivals/' + draft.id + '/plan?section=' + section, p.officer.a), new RegExp(`data-form="festival-${section}"`));
  assert.doesNotMatch(await page(base + '/plan?section=zones', p.officer.a), /data-form="festival-zones"/, 'a live plan is not editable');
  assert.match(await page('/temple/festivals/' + draft.id + '/lifecycle', p.officer.a), /data-form="festival-submit"/);
  assert.match(await page(base + '/plan?section=contacts', p.control.a), /data-form="festival-contacts"/, 'contacts remain editable live, by the control room');
  assert.match(await page(base + '/lifecycle', p.control.a), /data-form="festival-close"/);
  assert.match(await page(base + '/shifts', p.control.a), /data-form="festival-shift-create"/);
  assert.match(await page(base + '/shifts', p.control.a), /data-form="festival-unassign"/);
  assert.match(await page(base + '/crowd', p.control.a), /data-form="festival-queue-action"/);
  assert.match(await page(base + '/incidents', p.marshal.a), /data-form="festival-incident-report"/);
  assert.doesNotMatch(await page(base + '/incidents', p.volunteer.a), /data-form="festival-incident-report"/);
  assert.match(await page(base + '/notices', p.officer.a), /data-form="festival-notice-draft"/);
  assert.match(await page(base + '/sanitation', p.control.a), /data-form="festival-sanitation-request"/);
  assert.match(await page(base + '/departures', p.control.a), /data-form="festival-departure"/);
  assert.match(await page(base + '/operations', p.control.a), /data-form="festival-counter"/);
  await page(base + '/review', p.officer.a, 404);
  await page('/temple/festivals/notifications', p.control.a);
  // Marshals and volunteers: their own view, with the actions they have and none of the control room's.
  const mine = await page(base, p.marshal.a);
  assert.match(mine, /data-my-shift="/); assert.doesNotMatch(mine, /data-festival-contacts/); assert.doesNotMatch(mine, /data-festival-events/);
  assert.match(await page(base + '/crowd', p.marshal.a), /data-form="festival-count"/);
  assert.doesNotMatch(await page(base + '/crowd', p.marshal.a), /data-form="festival-queue-action"/);
  assert.doesNotMatch(await page(base + '/lifecycle', p.marshal.a), /<form/);
  await page(base + '/review', p.marshal.a, 404);
  await page('/temple/festivals', p.volunteer.a);
  // Another temple's festival is not found, and a person without the festival permissions has no festival pages.
  await page(base, p.officer.b, 403);
  await page('/temple/festivals', p.ministry1, 403);
  // Closed: the review panel and its forms.
  await ok(req('/v1/festival/plans/close', p.control.a, { festival: plan.id, note: 'Closing the festival early', early: 'yes' }), 200);
  const review = await page(base + '/review', p.officer.a);
  assert.match(review, /data-form="festival-review-save"/); assert.match(review, /data-festival-figures/);
  await ok(req('/v1/festival/reviews', p.officer.a, { festival: plan.id, requestKey: f.w.next('rev'), summary: 'The festival ran safely and the gates held (synthetic).' }));
  assert.match(await page(base + '/review', p.officer.a), /data-form="festival-review-submit"/);
  assert.ok(seen.size >= 15, 'forms exercised: ' + [...seen].join(' '));
});

test('Ministry screens: oversight table, temple drill-down, module enablement, FE-1 to FE-13 rules with their forms', async () => {
  const f = await festivalWorld();
  const { ok, req, p } = f;
  await f.both();
  const seen = new Set<string>();
  const page = async (path: string, who: string, status = 200) => {
    const r = await req(path, who);
    assert.equal(r.status, status, path + ' ' + r.text.slice(0, 300));
    for (const a of actionsOf(r.text)) { seen.add(a); assert.ok(Object.hasOwn(hospitalityRoutes, a) || a.startsWith('/v1/hospitality/module/'), 'unknown form action ' + a + ' on ' + path); }
    return r.text;
  };
  const home = await page('/ministry/festivals', p.ministry1);
  assert.match(home, /data-ministry-festival="syn-temple-a"/); assert.match(home, /data-ministry-festival-module="syn-temple-a:active"/); assert.match(home, /data-festival-rules-pending="13"/);
  assert.doesNotMatch(home, /data-form="festival-module-propose"/, 'a reviewer who cannot propose sees no enablement forms');
  const operator = await page('/ministry/festivals', p.operator);
  assert.match(operator, /data-form="festival-module-propose"/);
  assert.match(await page('/ministry/festivals/temples/syn-temple-a', p.ministry1), /data-ministry-festival-festivals/);
  await page('/ministry/festivals/temples/syn-temple-a', p.ministry2, 403);
  const rules = await page('/ministry/festivals/rules?jurisdiction=syn-dist-1', p.operator);
  for (let i = 1; i <= 13; i++) assert.match(rules, new RegExp(`data-rule-status="FE-${i}:pending"`));
  const rule = await page('/ministry/festivals/rules/FE-6?jurisdiction=syn-dist-1', p.operator);
  assert.match(rule, /data-form="rule-propose"/); assert.match(rule, /name="parameters\.amberPercent"/); assert.match(rule, /name="parameters\.queueActions\[\]"/);
  await f.rule('FE-6', { amberPercent: 60 });
  assert.match(await page('/ministry/festivals/rules?jurisdiction=syn-dist-1', p.operator), /data-rule-status="FE-6:synthetic"/);
  await page('/ministry/festivals/rules/FE-99?jurisdiction=syn-dist-1', p.operator, 404);
  // A module proposal made from the page lands back on the festival screen.
  const change = await ok(req('/v1/hospitality/module/propose', p.operator, { temple: 'syn-temple-c', module: 'festivals', state: 'active', reason: 'Synthetic activation' }));
  assert.equal(change.drawerUrl, '/ministry/festivals');
  void seen;
});

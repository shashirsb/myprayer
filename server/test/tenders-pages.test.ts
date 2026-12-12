// Module 16: the temple and Ministry screens render for each role, show only what the role may act on, and every form posts to a route that exists.
// Clock: Sunday 2027-01-10 10:00 IST. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hospitalityRoutes } from '../src/hospitality-http.ts';
import { tendersWorld } from './tenders-world.ts';

const actionsOf = (html: string) => [...html.matchAll(/<form[^>]*>/g)].map(m => m[0]).filter(tag => /method="post"/.test(tag)).map(tag => /action="([^"]+)"/.exec(tag)![1]);

test('temple screens: board, tender panels, vendor, contract panels; every form posts to a known route', async () => {
  const x = await tendersWorld();
  const { req, who } = x;
  const seen = new Set<string>();
  const page = async (path: string, session: string, status = 200) => {
    const r = await req(path, session);
    assert.equal(r.status, status, path + ' ' + r.text.slice(0, 300));
    for (const a of actionsOf(r.text)) { seen.add(a); assert.ok(Object.hasOwn(hospitalityRoutes, a) || a.startsWith('/v1/hospitality/module/') || a.startsWith('/v1/hospitality/rules/') || a === '/v1/role-view', 'unknown form action ' + a + ' on ' + path); }
    return r.text;
  };
  const draft = await x.create({ code: 'TND-7', title: 'Synthetic draft tender' });
  const a = await x.active({ code: 'TND-1' });
  const officer = await who.officer();
  const board = await page('/temple/tenders', officer);
  assert.match(board, /data-new-tender/); assert.match(board, new RegExp(a.tender.number.replace(/\//g, '\\/')));
  assert.match(await page('/temple/tenders/new', officer), /data-form="tender-create"/);
  assert.match(await page('/temple/tenders/vendors/new', officer), /data-form="vendor-register"/);
  assert.match(await page('/temple/tenders/vendors/' + a.vendors[0], officer), /data-vendor/);
  for (const panel of ['lifecycle', 'bids', 'evaluation', 'award']) await page(`/temple/tenders/${a.tender.id}/${panel}`, officer);
  assert.match(await page(`/temple/tenders/${draft.id}/lifecycle`, officer), /data-form="tender-route"/);
  assert.match(await page(`/temple/tenders/${a.tender.id}`, officer), /data-tender-checksum|data-tender-status/);
  for (const panel of ['lifecycle', 'amendments', 'milestones', 'measurements', 'bills']) await page(`/temple/tenders/contracts/${a.contract.id}/${panel}`, officer);
  await page('/temple/tenders/contracts/' + a.contract.id, officer);
  // Each role sees only the forms it may use.
  assert.doesNotMatch(await page(`/temple/tenders/${draft.id}/lifecycle`, await who.exec()), /data-form="tender-route"/);
  assert.match(await page(`/temple/tenders/contracts/${a.contract.id}/milestones`, await who.engineer()), /data-form="milestone-progress-/);
  await x.ok(req('/v1/works/milestones/progress', await who.engineer(), { contract: a.contract.id, milestone: a.contract.milestones[0]!.id, progress: 100, note: 'Synthetic progress' }), 200);
  assert.match(await page(`/temple/tenders/contracts/${a.contract.id}/milestones`, await who.vendor(1, 'TND-1')), /data-form="milestone-claim-/);
  assert.doesNotMatch(await page(`/temple/tenders/contracts/${a.contract.id}/milestones`, await who.vendor(1, 'TND-1')), /data-form="milestone-progress-/);
  assert.match(await page(`/temple/tenders/contracts/${a.contract.id}/bills`, await who.accountant()), /data-form="bill-record"/);
  // People bound to a tender code reach only that tender; another code and another temple get nothing.
  await page(`/temple/tenders/${a.tender.id}/evaluation`, await who.panel(0, 'TND-1'));
  await page(`/temple/tenders/${a.tender.id}`, await who.panel(0, 'TND-2'), 403);
  await page(`/temple/tenders/${a.tender.id}`, await who.officer('b'), 403);
  await page(`/temple/tenders/contracts/${a.contract.id}`, await who.vendor(0, 'TND-1'), 403);
  // Nav and overview: the module appears for those with a role in it.
  assert.match(await page('/temple', officer), /href="\/temple\/tenders"/);
  assert.match(await page('/temple', await who.panel(0, 'TND-1')), /href="\/temple\/tenders"/);
  assert.ok(seen.size >= 8, 'forms seen: ' + [...seen].join(' '));
  // Ministry screens: the oversight board, a temple, the rules; read only.
  const m = await x.ministry();
  assert.match(await page('/ministry/tenders', m.d1), /data-ministry-tenders|syn-temple-a|Synthetic Temple/i);
  await page('/ministry/tenders/temples/syn-temple-a', m.d1);
  await page('/ministry/tenders/temples/syn-temple-a', m.d2, 403);
  await page('/ministry/tenders/rules', m.d1);
  assert.match(await page('/ministry/tenders/rules/TW-6', m.d1), /TW-6/);
  await page('/ministry/tenders', officer, 403);
});

test('every form action in the tender and works drawers is a known route and every route is reachable by a form', async () => {
  const { readFile } = await import('node:fs/promises');
  // Pre-GCP batch 4: the market and controls drawers live in src/procurement-pages.ts.
  const source = await readFile(new URL('../src/tenders-pages.ts', import.meta.url), 'utf8') + await readFile(new URL('../src/procurement-pages.ts', import.meta.url), 'utf8');
  const actions = [...new Set([...source.matchAll(/form\('(\/v1\/[^']+)'/g)].map(m => m[1]!))];
  assert.ok(actions.length >= 35, 'actions: ' + actions.length);
  for (const a of actions) assert.ok(Object.hasOwn(hospitalityRoutes, a) || a.startsWith('/v1/hospitality/'), 'unknown ' + a);
  const routes = Object.keys(hospitalityRoutes).filter(r => r.startsWith('/v1/tenders') || r.startsWith('/v1/works'));
  for (const r of routes) assert.ok(actions.includes(r), 'no form posts to ' + r);
});

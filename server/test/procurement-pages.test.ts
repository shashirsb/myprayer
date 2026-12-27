// Pre-GCP batch 4: the procurement board and the tender market screens render for each role, show only the forms the role may use, stay inside
// the temple, and every form posts to a route that exists; every /v1/procurement route is reachable by a form. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hospitalityRoutes } from '../src/hospitality-http.ts';
import { procurementWorld } from './procurement-world.ts';
import { tendersWorld } from './tenders-world.ts';

const actionsOf = (html: string) => [...html.matchAll(/<form[^>]*>/g)].map(m => m[0]).filter(tag => /method="post"/.test(tag)).map(tag => /action="([^"]+)"/.exec(tag)![1]!);

test('procurement board: budgets, indents, invoices, onboarding drawers by role; temple B sees nothing of temple A', async () => {
  const p = await procurementWorld({ procurement: ['a'] });
  const { req, who } = p;
  const page = async (path: string, session: string, status = 200) => {
    const r = await req(path, session);
    assert.equal(r.status, status, path + ' ' + r.text.slice(0, 300));
    for (const a of actionsOf(r.text)) assert.ok(Object.hasOwn(hospitalityRoutes, a), 'unknown form action ' + a + ' on ' + path);
    return r.text;
  };
  const budgetId = await p.budget(40000);
  const rice = await p.ingredient('RICE', 'g');
  const indent = (await p.ok(p.indent(budgetId, `ingredient:${rice.id}; 1000; 0.20`))).indent;
  const board = await page('/temple/procurement', await who.accountant());
  assert.match(board, /data-budget="KITCHEN"/);
  assert.match(board, /data-procurement-rules/);
  assert.match(board, /Procurement journal \(balanced/);
  assert.match(await page('/temple/procurement/budgets', await who.accountant()), /data-form="budget-record"/);
  assert.doesNotMatch(await page('/temple/procurement/budgets', await who.kitchen()), /data-form="budget-record"/);
  assert.match(await page('/temple/procurement/indents', await who.kitchen()), /data-form="indent-raise"/);
  assert.match(await page('/temple/procurement/indents', await who.approver()), /data-form="indent-decide"/);
  assert.doesNotMatch(await page('/temple/procurement/indents', await who.kitchen()), /data-form="indent-decide"/);
  const inbox = async (cookie:string) => {
    const scope = (await req('/temple',cookie)).text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    const response = await p.h.once('/temple/workload?approvals=1',cookie,undefined,{'x-work-scope':scope});
    assert.equal(response.status,200);
    return response.json().approvals.filter((x:{href:string}) => x.href.includes('/procurement/indents'));
  };
  assert.deepEqual(await inbox(await who.kitchen()), []);
  const notifications = await inbox(await who.approver());
  assert.equal(notifications.length,1);
  assert.equal(notifications[0].href, '/temple/procurement/indents#approval-' + encodeURIComponent(indent.id));
  await p.approveIndent(indent.id);
  assert.deepEqual(await inbox(await who.approver()), []);
  const vendor = await p.vendor(1);
  const q = (await p.ok(p.quote(indent.id, vendor, { 1: '0.20' }))).quote;
  const higher = (await p.ok(p.quote(indent.id, await p.vendor(2), { 1: '0.25' }))).quote;
  const buyerPage = await page('/temple/procurement/indents', await who.buyer());
  assert.match(buyerPage, /data-form="quote-record"/);
  assert.ok(buyerPage.includes('data-lines='));
  assert.ok(buyerPage.includes('value="' + q.id + '" data-indent="' + indent.id + '"'));
  assert.ok(buyerPage.includes('value="' + higher.id + '" data-indent="' + indent.id + '" data-higher="true"'));
  for (const name of ['quote', 'rateContract', 'tender']) {
    assert.ok(buyerPage.includes('select name="' + name + '"'));
    assert.ok(!buyerPage.includes('input name="' + name + '"'));
  }
  assert.match(await page('/temple/procurement/onboarding', await who.buyer()), /data-form="onboarding-record"/);
  await page('/temple/procurement/invoices', await who.accountant());
  assert.match(await page('/temple/procurement/maintenance', await who.accountant()), /data-maintenance-module="not_requested"|Maintenance contractor bills/);
  // Temple B: its own empty board; temple A's indent is not there.
  const b = await page('/temple/procurement', await who.accountant('b'));
  assert.doesNotMatch(b, new RegExp(indent.number.replace(/\//g, '\\/')));
  await page('/temple/procurement/orders/' + indent.id, await who.accountant('b'), 404);
});

test('tender market: board, controls drawer per role; vendor staff see only the bidder forms; another temple gets nothing', async () => {
  const x = await tendersWorld();
  const { req, who } = x;
  const page = async (path: string, session: string, status = 200) => {
    const r = await req(path, session);
    assert.equal(r.status, status, path + ' ' + r.text.slice(0, 300));
    for (const a of actionsOf(r.text)) assert.ok(Object.hasOwn(hospitalityRoutes, a), 'unknown form action ' + a + ' on ' + path);
    return r.text;
  };
  const t = await x.published();
  await x.vendor(1);
  const officer = await who.officer();
  assert.match(await page('/temple/tender-market', officer), new RegExp(`data-market-tender="${t.code}"`));
  const asOfficer = await page('/temple/tender-market/tender/' + t.id, officer);
  assert.doesNotMatch(asOfficer, /data-form="vendor-bid"/);
  const asVendor = await page('/temple/tender-market/tender/' + t.id, await who.vendor(0, t.code));
  assert.match(asVendor, /data-form="vendor-bid"/);
  assert.match(asVendor, /data-form="clarification-ask"/);
  await x.ok(req('/v1/tenders/clarifications', await who.vendor(0, t.code), { tender: t.id, requestKey: x.w.next('clr'), question: 'Is lime mortar required for the plinth?' }));
  assert.match(await page('/temple/tender-market/tender/' + t.id, officer), /data-form="clarification-answer-/);
  assert.doesNotMatch(await page('/temple/tender-market/tender/' + t.id, await who.vendor(0, t.code)), /data-form="clarification-answer-/);
  assert.match(await page('/temple/tender-market/rate-contracts', officer), /Rate contracts/);
  assert.match(await page('/temple/tender-market/concessions', officer), /data-form="concession-create"/);
  await page('/temple/tender-market/tender/' + t.id, await who.vendor(0, 'TND-2'), 404);
  await page('/temple/tender-market/tender/' + t.id, await who.officer('b'), 404);
});

test('every /v1/procurement and /v1/maintenance route is reachable by a form in the procurement screens', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/procurement-pages.ts', import.meta.url), 'utf8');
  const actions = [...new Set([...source.matchAll(/form\('(\/v1\/[^']+)'/g)].map(m => m[1]!))];
  for (const a of actions) assert.ok(Object.hasOwn(hospitalityRoutes, a), 'unknown ' + a);
  // The supplier payment destination forms live on the stock ledger page (Phase 7), which has its own page test.
  const ledger = await readFile(new URL('../src/stores-ledger-pages.ts', import.meta.url), 'utf8');
  const elsewhere = new Set([...ledger.matchAll(/form\('(\/v1\/[^']+)'/g)].map(m => m[1]!));
  for (const r of Object.keys(hospitalityRoutes).filter(r => r.startsWith('/v1/procurement') || r.startsWith('/v1/maintenance'))) assert.ok(actions.includes(r) || elsewhere.has(r), 'no form posts to ' + r);
});

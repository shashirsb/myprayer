// Chrome journey for procurement and stores (module 7) against its own local demo (synthetic roster, stores seed for temples A and B;
// isolated development only): kitchen lead raises a purchase request in the right drawer → the same person as administrator cannot approve →
// a different approver approves with a reason → the storekeeper records a partial receipt (accepted and rejected) by supplier lot, an
// over-receipt is refused in the drawer → issue to the kitchen, an over-issue is refused, concurrent and duplicate issues in the page →
// a production batch consumes the lot → lineage forward from the request and backward from the batch, with refused actions → temple B
// isolation → Ministry scope (district 1 sees and traces temple A; district 2 sees only its own temple and is refused temple A).
// Screenshots go to OUT (default /tmp/stores-shots).
// Usage: node dev/browser/stores-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8098)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8098), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/stores-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_STORES_SEED: 'local' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.stack ?? e.message).slice(0, 900) }); } };
{
  let healthy = false;
  for (let i = 0; i < 80 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(250); }
  if (!healthy || demo.exitCode !== null) { demo.kill(); throw new Error('own demo did not start on port ' + port); }
}
const istDay = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const today = istDay(new Date()), plus = n => istDay(new Date(Date.now() + n * 86400000));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [];
const shotsTaken = [];
const signIns = new Map();
async function person(login, assignment) {
  const recent = (signIns.get(login) ?? []).filter(t => Date.now() - t < 61_000);
  if (recent.length >= 5) await wait(61_000 - (Date.now() - recent[0]));
  signIns.set(login, [...recent.filter(t => Date.now() - t < 61_000), Date.now()]);
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1366, height: 900 });
  page.on('pageerror', e => errors.push(login + ': ' + String(e)));
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  await page.waitForSelector('#dev-form', { visible: true });
  await page.type('#dev-form [name=login]', login); await page.type('#dev-form [name=password]', password);
  await Promise.all([page.click('#dev-form button'), page.waitForSelector('#assignment-form select:not([hidden]) option')]);
  await page.select('#assignment-form select', assignment);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
  await wait(300);
  return page;
}
const shot = async (page, name, fullPage = false) => { await page.screenshot({ path: `${out}/${name}.png`, fullPage }); shotsTaken.push(name); };
const submitIn = async (page, scope, formName) => { await page.click(`${scope} form[data-form="${formName}"] button[type=submit]`); await wait(1000); };
const formError = (page, scope, formName) => page.$eval(`${scope} form[data-form="${formName}"] [data-form-error]`, el => el.textContent).catch(() => '');
const fill = async (page, scope, formName, values) => { for (const [k, v] of Object.entries(values)) { const sel = `${scope} form[data-form="${formName}"] [name="${k}"]`; await page.$eval(sel, el => { el.value = ''; }); await page.type(sel, String(v)); } };
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, body);
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const D = 'dialog[open]';
const ok = async (reply, status = [200, 201]) => { const r = await reply; assert.ok(status.includes(r.status), JSON.stringify(r)); return r.body; };
const state = {};

try {
  const kitchen = await person('demo', 'kitchen-lead@temple-a');
  const selfAdmin = await person('demo', 'appointed-administrator@temple-a');
  const eo = await person('demo', 'executive-officer@temple-a');
  const approver = await person('demo-tariff-approver', 'appointed-administrator@temple-a');
  const keeper = await person('demo-asset-custodian', 'asset-custodian@temple-a');
  const keeperB = await person('demo-asset-custodian', 'asset-custodian@temple-b');

  await check('Seeded stores page for temple A; new purchase request in the right drawer', async () => {
    await open(kitchen, '/temple/stores');
    assert.ok(await kitchen.$('[data-stores-lot="GH-SEED-A1"]'), 'seeded lot for temple A');
    assert.equal(await kitchen.$('[data-stores-lot="JG-SEED-B1"]'), null, 'no temple B lot');
    await shot(kitchen, '01-stores-seeded-temple-a', true);
    state.rice = (await ok(api(kitchen, '/v1/kitchen/ingredients', { code: 'RICE', name: 'Rice', unit: 'g' }))).ingredient.id;
    await open(kitchen, '/temple/stores');
    await kitchen.click('[data-new-request]');
    await kitchen.waitForSelector(`${D} form[data-form="request-create"]`, { visible: true });
    await kitchen.select(`${D} form[data-form="request-create"] [name=ingredient]`, state.rice);
    await fill(kitchen, D, 'request-create', { quantity: 10000, purpose: 'Anna dana lunch for the week' });
    await kitchen.$eval(`${D} form[data-form="request-create"] [name=requiredBy]`, (el, v) => { el.value = v; }, plus(3));
    await shot(kitchen, '02-request-drawer-filled');
    await submitIn(kitchen, D, 'request-create');
    await kitchen.waitForSelector(`${D} [data-request-detail]`, { visible: true });
    const detail = await kitchen.$eval(`${D} [data-request-detail]`, el => el.dataset.requestDetail);
    assert.match(detail, /\/PR\/000003:pending$/);
    state.requestNumber = detail.split(':')[0];
    state.requestUrl = await kitchen.evaluate(() => location.pathname);
    await shot(kitchen, '03-request-pending');
  });

  await check('Self-approval refused (drawer offers no decision; the server refuses); a different approver approves with a reason', async () => {
    await open(selfAdmin, state.requestUrl);
    await selfAdmin.waitForSelector(`${D} [data-own-request]`, { visible: true });
    await shot(selfAdmin, '04-self-approval-not-offered');
    const id = state.requestUrl.split('/').pop();
    const self = await api(selfAdmin, '/v1/stores/requests/decide', { request: id, decision: 'approve', reason: 'Approving my own request' });
    assert.deepEqual([self.status, self.body.error], [403, 'self_review_refused']);
    await open(approver, state.requestUrl);
    await approver.waitForSelector(`${D} form[data-form="request-approve"]`, { visible: true });
    await fill(approver, D, 'request-approve', { reason: 'Within the weekly anna dana plan' });
    await shot(approver, '05-approver-decision-drawer');
    await submitIn(approver, D, 'request-approve');
    await approver.waitForSelector(`${D} [data-decision="approved"]`, { visible: true });
    await shot(approver, '06-request-approved');
  });

  await check('Partial goods receipt by supplier lot; over-receipt (5000 more after 6000 received, 1000 of it rejected) refused in the drawer; retry of the same receipt adds nothing', async () => {
    await open(keeper, state.requestUrl);
    await keeper.waitForSelector(`${D} form[data-form="receipt-record"]`, { visible: true });
    const key = await keeper.$eval(`${D} form[data-form="receipt-record"] [name=requestKey]`, el => el.value);
    await fill(keeper, D, 'receipt-record', { supplier: 'Synthetic Rice Mills', supplierRef: 'INV-SYN-0042', supplierLot: 'RL-UI-01', receivedQty: 6000, acceptedQty: 5000, rejectedQty: 1000, rejectionReason: 'Two damp bags returned' });
    await keeper.$eval(`${D} form[data-form="receipt-record"] [name=expiresOn]`, (el, v) => { el.value = v; }, plus(180));
    await shot(keeper, '07-receipt-drawer-filled');
    await submitIn(keeper, D, 'receipt-record');
    await keeper.waitForSelector(`${D} [data-request-detail$=":partially_received"]`, { visible: true });
    assert.equal(await keeper.$eval(`${D} [data-request-quantities]`, el => el.dataset.requestQuantities), '6000|5000|1000');
    await shot(keeper, '08-partially-received');
    const id = state.requestUrl.split('/').pop();
    const replay = await api(keeper, '/v1/stores/receipts', { request: id, requestKey: key, supplier: 'Synthetic Rice Mills', supplierRef: 'INV-SYN-0042', supplierLot: 'RL-UI-01',
      receivedQty: '6000', acceptedQty: '5000', rejectedQty: '1000', rejectionReason: 'Two damp bags returned', expiresOn: plus(180) });
    assert.deepEqual([replay.status, replay.body.replayed], [200, true]);
    await open(keeper, state.requestUrl);
    await keeper.waitForSelector(`${D} form[data-form="receipt-record"]`, { visible: true });
    // The received cap counts rejected goods: 6000 received (5000 accepted + 1000 rejected) leaves at most 4000 of the 10000 approved.
    assert.match(await keeper.$eval(`${D} form[data-form="receipt-record"]`, el => el.textContent), /at most 4000 more of 10000 approved/);
    await fill(keeper, D, 'receipt-record', { supplier: 'Synthetic Rice Mills', supplierRef: 'INV-SYN-0043', supplierLot: 'RL-UI-01', receivedQty: 5000, acceptedQty: 5000, rejectedQty: 0 });
    await keeper.$eval(`${D} form[data-form="receipt-record"] [name=expiresOn]`, (el, v) => { el.value = v; }, plus(180));
    await submitIn(keeper, D, 'receipt-record');
    assert.match(await formError(keeper, D, 'receipt-record'), /over_receipt|exceed|more than/i);
    await shot(keeper, '09-over-receipt-refused');
    const req = (await ok(getJson(keeper, '/v1/stores'))).requests.find(r => r.number === state.requestNumber);
    assert.deepEqual([req.receivedQty, req.acceptedQty, req.rejectedQty, req.status, req.receiptIds.length], [6000, 5000, 1000, 'partially_received', 1]);
  });

  await check('Issue to the kitchen in the lot drawer; over-issue refused; concurrent and duplicate issues never go negative', async () => {
    await open(keeper, '/temple/stores');
    const lotHref = await keeper.$eval('[data-stores-lot="RL-UI-01"]', a => a.getAttribute('href'));
    state.lotId = lotHref.split('/').pop();
    await open(keeper, lotHref);
    await keeper.waitForSelector(`${D} form[data-form="issue-record"]`, { visible: true });
    await fill(keeper, D, 'issue-record', { quantity: 3000 });
    await shot(keeper, '10-issue-drawer');
    await submitIn(keeper, D, 'issue-record');
    await keeper.waitForSelector(`${D} [data-lot-on-hand="2000"]`, { visible: true });
    await fill(keeper, D, 'issue-record', { quantity: 2500 });
    await submitIn(keeper, D, 'issue-record');
    assert.match(await formError(keeper, D, 'issue-record'), /not enough|insufficient/i);
    await shot(keeper, '11-over-issue-refused');
    const concurrent = await keeper.evaluate(async lot => Promise.all(Array.from({ length: 3 }, (_, i) => fetch('/v1/stores/issues', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ storesLot: lot, quantity: 800, requestKey: 'ui-concurrent-' + i + '-' + Date.now() }) }).then(async r => ({ status: r.status, body: await r.json() })))), state.lotId);
    assert.deepEqual(concurrent.map(r => r.status).sort(), [201, 201, 409]);
    const dup = await keeper.evaluate(async lot => Promise.all(Array.from({ length: 3 }, () => fetch('/v1/stores/issues', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ storesLot: lot, quantity: 100, requestKey: 'ui-duplicate-key-0001' }) }).then(async r => ({ status: r.status, body: await r.json() })))), state.lotId);
    assert.equal(new Set(dup.map(r => r.body.issue?.id)).size, 1);
    assert.deepEqual(dup.map(r => r.status).sort(), [200, 200, 201]);
    await open(keeper, lotHref);
    await keeper.waitForSelector(`${D} [data-lot-on-hand="300"]`, { visible: true });
    await shot(keeper, '12-lot-after-issues');
  });

  await check('A prasada batch consumes the issued lot; stores, kitchen and batch reconcile to RL-UI-01', async () => {
    const meal = (await ok(api(eo, '/v1/prasada/offerings', { code: 'ANNA-ST', name: 'Anna dana lunch', kind: 'meal', unit: 'plate', charge: 'free', perReservationLimit: 5 }))).offering;
    const slot = (await ok(api(eo, '/v1/prasada/slots', { offering: meal.id, date: today, start: '00:00', end: '23:59', capacity: 20 }))).slot;
    const plan = (await ok(api(kitchen, '/v1/kitchen/plans', { slot: slot.id, shift: 'midday', plannedQty: 20, menu: [{ ingredient: state.rice, perUnit: 150 }] }))).plan;
    await open(kitchen, '/temple/kitchen/plans/' + plan.id + '?day=' + today);
    await kitchen.waitForSelector(`${D} form[data-form="batch-produce"]`, { visible: true });
    await fill(kitchen, D, 'batch-produce', { quantity: 20 });
    await submitIn(kitchen, D, 'batch-produce');
    await kitchen.waitForSelector(`${D} [data-batch]`, { visible: true });
    state.batch = await kitchen.$eval(`${D} [data-batch]`, el => el.dataset.batch);
    assert.match(await kitchen.$eval(D, d => d.textContent), /RL-UI-01/);
    await shot(kitchen, '13-kitchen-batch-from-stores-lot');
    await open(kitchen, '/temple/kitchen');
    assert.ok(await kitchen.$('[data-from-stores="RL-UI-01"]'), 'kitchen lot marked as from stores: ' + (await kitchen.$eval('[data-lots]', b => b.outerHTML)).slice(0, 2500));
    await shot(kitchen, '14-kitchen-lots', true);
    const o = await ok(getJson(keeper, '/v1/stores'));
    const r = o.recon.find(x => x.lot.id === state.lotId);
    assert.equal(r.ok, true, JSON.stringify(r.checks));
    assert.deepEqual([r.accepted, r.onHand, r.issued, r.kitchenReceived, r.kitchenRemaining, r.batchConsumption], [5000, 300, 4700, 4700, 1700, 3000]);
    state.reconciliation = { decisionQty: 10000, accepted: r.accepted, storesOnHand: r.onHand, issued: r.issued, kitchenRemaining: r.kitchenRemaining, batchConsumption: r.batchConsumption };
    await open(keeper, '/temple/stores/lots/' + state.lotId);
    await keeper.waitForSelector(`${D} [data-check]`, { visible: true });
    await shot(keeper, '15-lot-reconciled');
  });

  await check('Lineage forward from the request and backward from the batch, with refused actions in the evidence', async () => {
    await open(kitchen, '/temple/stores/lineage?ref=' + encodeURIComponent(state.requestNumber));
    await kitchen.waitForSelector(`${D} [data-lineage-root^="request:"]`, { visible: true });
    assert.ok(await kitchen.$(`${D} [data-batch-consumed="${state.batch}:3000"]`), 'forward reaches the batch');
    assert.ok(await kitchen.$(`${D} [data-lineage-reconciled="RL-UI-01:true"]`));
    await shot(kitchen, '16-lineage-forward-from-request');
    await kitchen.$eval(`${D} [data-lineage-batches]`, el => el.scrollIntoView());
    await shot(kitchen, '17-lineage-forward-reaches-batch');
    await kitchen.click(`${D} [data-lineage-batch="${state.batch}"]`);
    await kitchen.waitForSelector(`${D} [data-lineage-root^="batch:"]`, { visible: true });
    assert.ok(await kitchen.$(`${D} [data-lineage-decision="${state.requestNumber}:approved"]`), 'backward reaches the decision');
    const events = await kitchen.$eval(`${D} [data-lineage-events]`, t => t.textContent);
    for (const reason of ['self_review_refused', 'over_receipt', 'insufficient_stores_stock']) assert.ok(events.includes(reason), reason);
    await shot(kitchen, '18-lineage-backward-from-batch');
    await kitchen.$eval(`${D} [data-lineage-events]`, el => el.scrollIntoView());
    await shot(kitchen, '19-lineage-evidence-with-refusals');
    const auditor = await person('demo', 'auditor@temple-a');
    const a = await ok(getJson(auditor, '/v1/stores/lineage?ref=' + encodeURIComponent(state.batch)));
    assert.equal(a.requests[0].number, state.requestNumber);
  });

  await check('Temple B sees only its own stores; temple A records are not found there', async () => {
    await open(keeperB, '/temple/stores');
    assert.ok(await keeperB.$('[data-stores-lot="JG-SEED-B1"]'));
    assert.equal(await keeperB.$('[data-stores-lot="RL-UI-01"]'), null);
    await shot(keeperB, '20-temple-b-own-stores', true);
    assert.equal((await keeperB.goto(base + state.requestUrl)).status(), 404);
    const refused = await api(keeperB, '/v1/stores/issues', { storesLot: state.lotId, quantity: 1, requestKey: 'ui-cross-temple-0001' });
    assert.equal(refused.status, 403);
  });

  await check('Ministry: district 1 sees temples A and B and traces A; district 2 sees only its temple and is refused A', async () => {
    const d1 = await person('demo', 'jurisdiction-reviewer@state@dist-1');
    await open(d1, '/ministry/stores');
    assert.ok(await d1.$('[data-ministry-stores="syn-temple-a"]') && await d1.$('[data-ministry-stores="syn-temple-b"]'));
    assert.equal(await d1.$('[data-ministry-stores="syn-temple-c"]'), null);
    await shot(d1, '21-ministry-district-1', true);
    await open(d1, '/ministry/stores/lineage?temple=syn-temple-a&ref=RL-UI-01');
    await d1.waitForSelector(`${D} [data-lineage-root^="storesLot:"]`, { visible: true });
    await shot(d1, '22-ministry-lineage-temple-a');
    const d2 = await person('demo', 'jurisdiction-reviewer@state@dist-2');
    await open(d2, '/ministry/stores');
    assert.ok(await d2.$('[data-ministry-stores="syn-temple-c"]'));
    assert.equal(await d2.$('[data-ministry-stores="syn-temple-a"]'), null);
    await shot(d2, '23-ministry-district-2', true);
    assert.equal((await d2.goto(base + '/ministry/stores/lineage?temple=syn-temple-a&ref=RL-UI-01')).status(), 403);
  });
  assert.deepEqual(errors, [], 'no page errors');
} catch (error) {
  results.push({ name: 'journey aborted', ok: false, error: String(error.stack ?? error).slice(0, 800) });
} finally {
  await browser.close(); demo.kill();
  console.log(JSON.stringify({ state, results, shots: shotsTaken, pageErrors: errors }, null, 1));
}
if (results.some(r => !r.ok)) process.exit(1);

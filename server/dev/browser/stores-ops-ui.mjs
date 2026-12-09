// Chrome journey for M07-02 stores operations (pre-GCP batch 2) against its own local demo (synthetic roster, stores seed for temples A and B;
// isolated development only). On the seeded temple A ghee lot GH-SEED-A1: the kitchen lead puts the lot on QC hold → issues are refused, the
// storekeeper cannot record QC → QC passed → the storekeeper dispatches a transfer to an annex → the dispatcher cannot receive it, temple B is
// refused, a second storekeeper receives it → issue from the annex → the kitchen acknowledges short (note required), the issuer cannot
// acknowledge their own issue → a count at the annex is approved by an independent approver (the counter cannot decide it) and the lot still
// reconciles → return to the supplier → QC failed blocks issues → temple B sees nothing of temple A → exceptions line.
// Screenshots go to OUT (default /tmp/stores-ops-shots).
// Usage: node dev/browser/stores-ops-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8096)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8096), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/stores-ops-shots';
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
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [], shotsTaken = [];
async function as(login, assignment) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1440, height: 900 });
  page.on('pageerror', e => errors.push(login + ': ' + String(e)));
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  for (let i = 0; i < 3; i++) {
    const s = await page.evaluate(async (l, p) => (await fetch('/v1/dev/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: l, password: p }) })).status, login, password);
    if (s === 200) break;
    if (s !== 429 || i === 2) throw new Error('sign-in ' + login + ' ' + s);
    await wait(61_000);
  }
  const a = await page.evaluate(async x => (await fetch('/v1/assignment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assignment: x }) })).status, assignment);
  if (a !== 200) throw new Error('assignment ' + assignment + ' ' + a);
  return page;
}
const api = (page, url, body) => page.evaluate(async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, url, body);
const status = (page, url) => page.evaluate(async u => (await fetch(u)).status, url);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const shot = async (page, name, fullPage = true) => { await page.screenshot({ path: `${out}/${name}.png`, fullPage }); shotsTaken.push(name); };
async function submit(page, selector, values = {}, selects = {}) {
  for (const [k, v] of Object.entries(selects)) await page.select(`${selector} [name="${k}"]`, v);
  for (const [k, v] of Object.entries(values)) { const f = `${selector} [name="${k}"]`; await page.$eval(f, el => { el.value = ''; }); await page.type(f, String(v)); }
  await page.click(`${selector} button[type=submit]`);
  await wait(1200);
}
const formError = (page, selector) => page.$eval(`${selector} [data-form-error]`, el => el.textContent.trim()).catch(() => '');
const attr = (page, selector, name) => page.$eval(selector, (el, n) => el.getAttribute(n), name).catch(() => null);
const LOT = 'GH-SEED-A1';
let k = 0;
const rk = p => `stores-ops-ui-${p}-${++k}-key`;
const state = {};
const openLot = async page => { await open(page, '/temple/stores'); state.lotUrl ??= await attr(page, `[data-stores-lot="${LOT}"]`, 'href'); await open(page, state.lotUrl); };

try {
  const kitchen = await as('demo', 'kitchen-lead@temple-a');
  const keeper = await as('demo-asset-custodian', 'asset-custodian@temple-a');
  const keeper2 = await as('demo-second-custodian', 'asset-custodian@temple-a');
  const approver = await as('demo-tariff-approver', 'appointed-administrator@temple-a');
  const keeperB = await as('demo-asset-custodian', 'asset-custodian@temple-b');

  await check('QC hold from the lot drawer blocks issues; the storekeeper cannot record QC; QC passed releases the lot', async () => {
    await openLot(kitchen);
    state.lot = state.lotUrl.split('/').pop();
    assert.equal(await attr(kitchen, '[data-lot-qc]', 'data-lot-qc'), 'none');
    await shot(kitchen, 's01-lot-drawer-before-qc');
    await submit(kitchen, 'form[data-form="qc-record"]', { note: 'Smell off, sample sent to the lab' }, { result: 'held' });
    await openLot(kitchen);
    assert.equal(await attr(kitchen, '[data-lot-qc]', 'data-lot-qc'), 'held');
    await shot(kitchen, 's02-qc-held');
    await openLot(keeper);
    assert.equal(await keeper.$('form[data-form="issue-record"]'), null, 'no issue form while on hold');
    assert.equal(await keeper.$('form[data-form="qc-record"]'), null, 'no QC form for the storekeeper');
    const held = await api(keeper, '/v1/stores/issues', { storesLot: state.lot, quantity: 100, requestKey: rk('iss') });
    assert.deepEqual([held.status, held.body.error], [409, 'stores_lot_qc_hold']);
    assert.equal((await api(keeper, '/v1/stores/qc', { storesLot: state.lot, result: 'passed', note: 'Storekeeper passing it', requestKey: rk('qc') })).status, 403);
    await openLot(kitchen);
    await submit(kitchen, 'form[data-form="qc-record"]', { note: 'Lab report clean', certificateRef: 'LAB-SYN-001' }, { result: 'passed' });
    await openLot(kitchen);
    assert.equal(await attr(kitchen, '[data-lot-qc]', 'data-lot-qc'), 'passed');
  });

  await check('Transfer to an annex: the dispatcher cannot receive it, temple B is refused, a second storekeeper receives it', async () => {
    await openLot(keeper);
    await submit(keeper, 'form[data-form="transfer-dispatch"]', { to: 'annex', quantity: 500 }, { from: 'main' });
    await open(keeper, '/temple/stores');
    state.trf = await keeper.$eval('[data-movement-status$=":in_transit"]', el => el.dataset.movementStatus.split(':')[0]);
    assert.match(state.trf, /\/TRF\//);
    assert.equal(await keeper.$('form[data-form="transfer-receive"]'), null, 'no receive form for the dispatcher');
    state.trfId = await (async () => { await open(keeper2, '/temple/stores'); return attr(keeper2, 'form[data-form="transfer-receive"] [name="movement"]', 'value'); })();
    const self = await api(keeper, '/v1/stores/transfers/receive', { movement: state.trfId });
    assert.deepEqual([self.status, self.body.error], [403, 'self_custody_refused']);
    // Another temple is refused exactly as for a reference that does not exist (no existence signal).
    const cross = await api(keeperB, '/v1/stores/transfers/receive', { movement: state.trfId });
    const missing = await api(keeperB, '/v1/stores/transfers/receive', { movement: crypto.randomUUID() });
    assert.deepEqual([cross.status, cross.body.error], [missing.status, missing.body.error]);
    assert.equal(cross.status, 403);
    await shot(keeper2, 's03-transfer-in-transit');
    await submit(keeper2, 'form[data-form="transfer-receive"]');
    await open(keeper2, '/temple/stores');
    assert.ok(await keeper2.$(`[data-movement-status="${state.trf}:received"]`));
    await openLot(keeper2);
    assert.equal(await attr(keeper2, '[data-lot-locations]', 'data-lot-locations'), 'main:1500,annex:500');
    await shot(keeper2, 's04-lot-two-locations');
    const again = await api(keeper2, '/v1/stores/transfers/receive', { movement: state.trfId });
    assert.deepEqual([again.status, again.body.error], [409, 'transfer_not_in_transit']);
  });

  await check('Issue from the annex; the kitchen acknowledges short with a note (note required); the issuer cannot acknowledge their own issue', async () => {
    await openLot(keeper);
    await submit(keeper, 'form[data-form="issue-record"]', { quantity: 200 }, { location: 'annex' });
    await open(kitchen, '/temple/stores');
    const ack = await kitchen.$$eval('form[data-form="issue-acknowledge"]', fs => fs.map(f => ({ issue: f.querySelector('[name=issue]').value, max: f.querySelector('[name=receivedQty]').max })));
    const mine = ack.find(a => a.max === '200');
    assert.ok(mine, JSON.stringify(ack));
    const form = `form[data-form="issue-acknowledge"]:has(input[name="issue"][value="${mine.issue}"])`;
    await submit(kitchen, form, { receivedQty: 190 });
    assert.match(await formError(kitchen, form), /note/i);
    await shot(kitchen, 's05-ack-short-needs-note', false);
    await submit(kitchen, form, { receivedQty: 190, note: 'One tin dented and leaking' });
    await open(kitchen, '/temple/stores');
    assert.ok(await kitchen.$('[data-issue-ack$=":false"]'), 'short receipt recorded');
    const twice = await api(kitchen, '/v1/stores/issues/acknowledge', { issue: mine.issue, receivedQty: 200 });
    assert.deepEqual([twice.status, twice.body.error], [409, 'issue_already_acknowledged']);
    await shot(kitchen, 's06-ack-short-recorded');
    // The same person issuing as storekeeper and acknowledging as kitchen lead is refused.
    const selfKeeper = await as('demo', 'asset-custodian@temple-a');
    const own = await api(selfKeeper, '/v1/stores/issues', { storesLot: state.lot, quantity: 50, location: 'main', requestKey: rk('iss') });
    assert.equal(own.status, 201, JSON.stringify(own));
    const selfAck = await api(kitchen, '/v1/stores/issues/acknowledge', { issue: own.body.issue.id, receivedQty: 50 });
    assert.deepEqual([selfAck.status, selfAck.body.error], [403, 'self_custody_refused']);
    await open(kitchen, '/temple/stores');
    assert.equal(await kitchen.$(`form[data-form="issue-acknowledge"]:has(input[name="issue"][value="${own.body.issue.id}"])`), null, 'no acknowledge form on your own issue');
  });

  await check('Count at the annex: the counter cannot decide it, an independent approver approves, and the lot still reconciles', async () => {
    await openLot(keeper2);
    await submit(keeper2, 'form[data-form="count-record"]', { counted: 290, reason: 'Spillage while decanting' }, { location: 'annex' });
    await open(keeper2, '/temple/stores');
    state.cnt = await keeper2.$eval('[data-movement-status$=":pending_approval"]', el => el.dataset.movementStatus.split(':')[0]);
    assert.match(state.cnt, /\/CNT\//);
    await open(approver, '/temple/stores');
    const cntId = await attr(approver, 'form[data-form="count-approve"] [name="movement"]', 'value');
    assert.equal((await api(keeper2, '/v1/stores/counts/decide', { movement: cntId, decision: 'approve', reason: 'Approving my own count' })).status, 403);
    assert.match(await approver.$eval('[data-stores-exceptions]', el => el.textContent), /1 counts awaiting approval/);
    await shot(approver, 's07-count-awaiting-approval');
    await submit(approver, 'form[data-form="count-approve"]', { reason: 'Spillage confirmed with the kitchen' });
    await open(approver, '/temple/stores');
    assert.ok(await approver.$(`[data-movement-status="${state.cnt}:approved"]`), 'count approved');
    assert.ok(await approver.$(`[data-lot-reconciled="${LOT}:true"]`), 'lot reconciles after the adjustment');
    await openLot(approver);
    assert.equal(await attr(approver, '[data-lot-locations]', 'data-lot-locations'), 'main:1450,annex:290');
    await shot(approver, 's08-count-approved');
  });

  await check('Return to the supplier from the lot drawer gets an RTS number', async () => {
    await openLot(keeper);
    await submit(keeper, 'form[data-form="return-record"]', { quantity: 100, reason: 'Short shelf life on delivery', supplierRef: 'DC-SYN-77' }, { location: 'main' });
    await open(keeper, '/temple/stores');
    const rts = await keeper.$eval('[data-movement*="/RTS/"]', el => el.dataset.movement).catch(() => null);
    assert.ok(rts, 'return number');
    await openLot(keeper);
    assert.equal(await attr(keeper, '[data-lot-locations]', 'data-lot-locations'), 'main:1350,annex:290');
    await shot(keeper, 's09-return-recorded');
  });

  await check('QC failed blocks every further issue and transfer from the lot', async () => {
    await openLot(kitchen);
    await submit(kitchen, 'form[data-form="qc-record"]', { note: 'Rancid on recheck, return the rest' }, { result: 'failed' });
    await openLot(keeper);
    assert.equal(await attr(keeper, '[data-lot-qc]', 'data-lot-qc'), 'failed');
    assert.equal(await keeper.$('form[data-form="issue-record"]'), null);
    assert.equal(await keeper.$('form[data-form="transfer-dispatch"]'), null);
    const failed = await api(keeper, '/v1/stores/issues', { storesLot: state.lot, quantity: 10, location: 'main', requestKey: rk('iss') });
    assert.deepEqual([failed.status, failed.body.error], [409, 'stores_lot_qc_failed']);
    await shot(keeper, 's10-qc-failed');
  });

  await check('Temple isolation: temple B storekeeper sees no temple A lot or movement and is refused on them', async () => {
    await open(keeperB, '/temple/stores');
    assert.equal(await keeperB.$(`[data-stores-lot="${LOT}"]`), null);
    assert.ok(await keeperB.$('[data-stores-lot="JG-SEED-B1"]'), 'temple B sees its own lot');
    assert.equal(await keeperB.$(`[data-movement="${state.trf}"]`), null);
    assert.equal(await keeperB.$(`[data-movement="${state.cnt}"]`), null);
    assert.notEqual(await status(keeperB, state.lotUrl), 200);
    for (const [url, body] of [['/v1/stores/returns', { location: 'main', quantity: 1, reason: 'Cross-temple attempt' }], ['/v1/stores/counts', { location: 'main', counted: 1, reason: 'Cross-temple attempt' }],
      ['/v1/stores/qc', { result: 'passed', note: 'Cross-temple attempt' }], ['/v1/stores/transfers', { from: 'main', to: 'annex', quantity: 1 }]]) {
      const cross = await api(keeperB, url, { ...body, storesLot: state.lot, requestKey: rk('x') });
      const missing = await api(keeperB, url, { ...body, storesLot: crypto.randomUUID(), requestKey: rk('x') });
      assert.deepEqual([cross.status, cross.body.error], [missing.status, missing.body.error], url);
      assert.equal(cross.status, 403, url);
    }
    await shot(keeperB, 's11-temple-b-isolated');
  });

  await check('Exceptions line and pending-rules note on the stores page', async () => {
    await open(keeper, '/temple/stores');
    const line = await keeper.$eval('[data-stores-exceptions]', el => el.textContent);
    assert.match(line, /1 received short/); assert.match(line, /0 counts awaiting approval/); assert.match(line, /1 lots on QC hold or failed/);
    assert.match(await keeper.$eval('[data-stores-pending]', el => el.textContent), /PS-7/);
    await shot(keeper, 's12-exceptions');
  });
} finally {
  await browser.close();
  demo.kill();
}
console.log(JSON.stringify({ results, shots: shotsTaken.length, pageErrors: errors }, null, 1));
if (results.some(r => !r.ok) || errors.length) process.exit(1);

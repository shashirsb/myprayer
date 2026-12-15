// Chrome journey for the temple asset register and maintenance (module 8) against its own local demo (synthetic roster, assets seed for
// temples A and B; isolated development only): the asset custodian registers a kitchen refrigerator in the right drawer → assigns its
// custodian (self-custody refused) → the custodian is refused verification → a second custodian verifies with a photo → the kitchen lead
// reports a fault with a photo → the maintenance supervisor assigns the order to a contractor → an unassigned contractor sees nothing and is
// refused → the contractor is refused without a photo, then records the repair with a photo → the works certifier signs off and closes the
// order → the audit trail shows allowed and refused steps → a self sign-off is refused → retries and races in the page → temple B isolation
// → Ministry: district 1 sees both temples (with overdue work), district 2 is refused temple A; evidence photos are never served to the Ministry.
// Screenshots go to OUT (default /tmp/assets-shots).
// Usage: node dev/browser/assets-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8099)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { encodeJpeg } from '../../src/receipt-image-process.ts';

const port = Number(process.env.UI_PORT ?? 8099), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/assets-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
// Synthetic photos (gradients), written to the screenshot folder's sibling scratch directory.
const scratch = out + '-photos';
mkdirSync(scratch, { recursive: true });
const photo = (name, seed) => { const path = `${scratch}/${name}.jpg`; writeFileSync(path, encodeJpeg({ width: 640, height: 480, rgb: Uint8Array.from({ length: 640 * 480 * 3 }, (_, i) => ((Math.floor(i / 3) % 640) * 255 / 640 + (Math.floor(i / 1920) % 480) * seed / 4) & 255) }, 85)); return path; };
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_ASSETS_SEED: 'local' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.stack ?? e.message).slice(0, 900) }); } };
{
  let healthy = false;
  for (let i = 0; i < 80 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(250); }
  if (!healthy || demo.exitCode !== null) { demo.kill(); throw new Error('own demo did not start on port ' + port); }
}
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
const D = 'dialog[open]';
const submitIn = async (page, formName) => { await page.click(`${D} form[data-form="${formName}"] button[type=submit]`); await wait(1000); };
const formError = (page, formName) => page.$eval(`${D} form[data-form="${formName}"] [data-form-error]`, el => el.textContent).catch(() => '');
const fill = async (page, formName, values) => { for (const [k, v] of Object.entries(values)) { const sel = `${D} form[data-form="${formName}"] [name="${k}"]`; await page.$eval(sel, el => { el.value = ''; }); await page.type(sel, String(v)); } };
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, body);
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const status = (page, path) => page.evaluate(async p => (await fetch(p)).status, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
// Attach a photo through the drawer's photo control (file chooser → preview → Attach photo → the page reloads with it listed).
async function attachPhoto(page, boxAttr, file, expected) {
  const input = await page.waitForSelector(`${D} [data-image-capture] input[data-image-file]`);
  await input.uploadFile(file);
  await page.waitForSelector(`${D} [data-image-preview]:not([hidden]) [data-image-attach]`, { visible: true });
  // Repair photos refresh in place (receipt-image.js keeps the worker's draft); the other photo boxes reload the drawer.
  if (boxAttr === 'data-repair-photos') await page.click(`${D} [data-image-attach]`);
  else await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click(`${D} [data-image-attach]`)]);
  await page.waitForSelector(`${D} [${boxAttr}="${expected}"]`, { visible: true });
}
const state = {};

try {
  const clerk = await person('demo-asset-custodian', 'asset-custodian@temple-a');
  const verifier = await person('demo-second-custodian', 'asset-custodian@temple-a');
  const kitchen = await person('demo', 'kitchen-lead@temple-a');
  const custodian = await person('demo', 'asset-custodian@temple-a');
  const supervisor = await person('demo-maintenance-supervisor', 'maintenance-supervisor@temple-a');
  const contractor = await person('demo-contractor', 'works-contractor@temple-a');
  const otherContractor = await person('demo-second-contractor', 'works-contractor@temple-a');
  const certifier = await person('demo-works-certifier', 'works-certifier@temple-a');
  const clerkB = await person('demo-asset-custodian', 'asset-custodian@temple-b');

  await check('Seeded register for temple A only; register a kitchen refrigerator in the right drawer with a permanent number', async () => {
    await open(clerk, '/temple/assets');
    assert.ok(await clerk.$('[data-asset$="/AST/000001"]'), 'seeded assets for temple A');
    const seeded = await clerk.$$eval('[data-asset]', els => els.map(e => e.textContent));
    assert.equal(seeded.length, 3, 'three seeded assets, none of temple B');
    await shot(clerk, '01-register-seeded-temple-a', true);
    await clerk.click('[data-new-asset]');
    await clerk.waitForSelector(`${D} form[data-form="asset-register"]`, { visible: true });
    // Make and serial number are optional and sit under a closed "More about it" section: open it as a person would.
    await clerk.click(`${D} form[data-form="asset-register"] details.asset-optional summary`);
    await fill(clerk, 'asset-register', { name: 'Kitchen refrigerator (double door)', location: 'Main kitchen, east wall', make: 'Synthetic Cool 450L', serialNumber: 'SYN-FR-UI-0001' });
    await clerk.select(`${D} form[data-form="asset-register"] [name=category]`, 'kitchen-equipment');
    await shot(clerk, '02-register-drawer-filled');
    await submitIn(clerk, 'asset-register');
    await clerk.waitForSelector(`${D} [data-asset-detail]`, { visible: true });
    const detail = await clerk.$eval(`${D} [data-asset-detail]`, el => el.dataset.assetDetail);
    assert.match(detail, /\/AST\/000004:in_service:good$/);
    state.number = detail.split(':')[0];
    state.assetUrl = await clerk.evaluate(() => location.pathname);
    state.assetId = state.assetUrl.split('/').pop();
    await shot(clerk, '03-asset-registered');
  });

  await check('Custody: the clerk cannot make themselves custodian (server refusal); custodian assigned in the drawer', async () => {
    const self = await api(clerk, '/v1/assets/custody', { asset: state.assetId, custodian: 'demo-asset-custodian', reason: 'Taking it myself' });
    assert.deepEqual([self.status, self.body.error], [403, 'self_custody_refused']);
    await open(clerk, state.assetUrl);
    await clerk.waitForSelector(`${D} form[data-form="custody-assign"]`, { visible: true });
    const options = await clerk.$$eval(`${D} form[data-form="custody-assign"] [name=custodian] option`, os => os.map(o => o.value));
    assert.ok(!options.includes('demo-asset-custodian') && !options.includes('demo-contractor'), 'neither the clerk nor a contractor is offered');
    await clerk.select(`${D} form[data-form="custody-assign"] [name=custodian]`, 'demo-operator');
    await fill(clerk, 'custody-assign', { reason: 'Kitchen lead uses it every day' });
    await submitIn(clerk, 'custody-assign');
    await clerk.waitForSelector(`${D} [data-custody="demo-operator"]`, { visible: true });
    await shot(clerk, '04-custodian-assigned');
  });

  await check('Independent verification: the custodian is refused; a second custodian attaches a photo and verifies', async () => {
    await open(custodian, state.assetUrl);
    await custodian.waitForSelector(`${D} [data-verify-blocked]`, { visible: true });
    const self = await api(custodian, '/v1/assets/verify', { asset: state.assetId, requestKey: 'ui-self-verify-0001', outcome: 'verified', conditionObserved: 'good', note: 'It is in my kitchen' });
    assert.deepEqual([self.status, self.body.error], [403, 'self_verification_refused']);
    await shot(custodian, '05-custodian-cannot-verify');
    await open(verifier, state.assetUrl);
    await verifier.waitForSelector(`${D} form[data-form="asset-verify"]`, { visible: true });
    await attachPhoto(verifier, 'data-verification-photos', photo('verification', 1), '1');
    await shot(verifier, '06-verification-photo-attached');
    await fill(verifier, 'asset-verify', { note: 'Seen in place; serial plate matches the register' });
    await submitIn(verifier, 'asset-verify');
    await verifier.waitForSelector(`${D} [data-verification-state="verified"]`, { visible: true });
    assert.ok(await verifier.$(`${D} [data-asset-photos="1"]`), 'the photo is linked to the verification');
    await shot(verifier, '07-verified-with-photo');
  });

  await check('Fault reported with a photo by the kitchen lead; the work order opens; a second report is refused', async () => {
    await open(kitchen, state.assetUrl);
    await kitchen.waitForSelector(`${D} form[data-form="fault-report"]`, { visible: true });
    await attachPhoto(kitchen, 'data-fault-photos', photo('fault', 2), '1');
    await fill(kitchen, 'fault-report', { description: 'Not cooling below 12 degrees since this morning' });
    await kitchen.select(`${D} form[data-form="fault-report"] [name=severity]`, 'high');
    await submitIn(kitchen, 'fault-report');
    await kitchen.waitForSelector(`${D} [data-order-detail]`, { visible: true });
    const detail = await kitchen.$eval(`${D} [data-order-detail]`, el => el.dataset.orderDetail);
    assert.match(detail, /\/WO\/\d{6}:reported$/);
    state.order = detail.split(':')[0];
    state.orderUrl = await kitchen.evaluate(() => location.pathname);
    state.orderId = state.orderUrl.split('/').pop();
    assert.ok(await kitchen.$(`${D} [data-fault-evidence="1"]`));
    await shot(kitchen, '08-fault-reported');
    const again = await api(kitchen, '/v1/assets/faults', { asset: state.assetId, requestKey: 'ui-second-fault-0001', description: 'Still not cooling properly', severity: 'high' });
    assert.deepEqual([again.status, again.body.error], [409, 'fault_already_open']);
  });

  await check('The maintenance supervisor assigns the order to a contractor in the drawer', async () => {
    await open(supervisor, state.orderUrl);
    await supervisor.waitForSelector(`${D} form[data-form="order-assign"]`, { visible: true });
    await supervisor.select(`${D} form[data-form="order-assign"] [name=assignee]`, 'demo-contractor|works-contractor@temple-a');
    await shot(supervisor, '09-assign-drawer');
    await submitIn(supervisor, 'order-assign');
    await supervisor.waitForSelector(`${D} [data-order-assignee="demo-contractor"]`, { visible: true });
    await shot(supervisor, '10-assigned-to-contractor');
  });

  await check('An unassigned contractor sees no orders and is refused the order, its photos and the repair', async () => {
    await open(otherContractor, '/temple/assets');
    await otherContractor.waitForSelector('[data-assigned-only]');
    assert.equal(await otherContractor.$(`[data-work-order="${state.order}"]`), null);
    await shot(otherContractor, '11-unassigned-contractor-empty', true);
    assert.equal((await otherContractor.goto(base + state.orderUrl)).status(), 403);
    await shot(otherContractor, '12-unassigned-contractor-refused');
    await open(otherContractor, '/temple/assets');
    const r = await api(otherContractor, '/v1/assets/work-orders/repair', { workOrder: state.orderId, summary: 'Trying to close someone else\'s work', conditionAfter: 'good' });
    assert.equal(r.status, 403);
    assert.equal(await status(otherContractor, '/v1/assets/asset?id=' + state.assetId), 403);
  });

  await check('The assigned contractor sees only this order; repair refused without a photo, then recorded with one', async () => {
    await open(contractor, '/temple/assets');
    assert.ok(await contractor.$(`[data-work-order="${state.order}"]`));
    assert.equal(await contractor.$('[data-assets]'), null, 'no register for a contractor');
    await shot(contractor, '13-contractor-assigned-list', true);
    await open(contractor, state.orderUrl);
    await contractor.waitForSelector(`${D} form[data-form="order-repair"]`, { visible: true });
    await fill(contractor, 'order-repair', { summary: 'Replaced the thermostat and recharged the refrigerant' });
    await submitIn(contractor, 'order-repair');
    assert.match(await formError(contractor, 'order-repair'), /repair_evidence_required|photo/i);
    await shot(contractor, '14-repair-refused-without-photo');
    await attachPhoto(contractor, 'data-repair-photos', photo('repair', 3), '1');
    await fill(contractor, 'order-repair', { summary: 'Replaced the thermostat and recharged the refrigerant' });
    await submitIn(contractor, 'order-repair');
    await contractor.waitForSelector(`${D} [data-order-detail$=":repaired"]`, { visible: true });
    await shot(contractor, '15-repair-recorded');
    const signOff = await api(contractor, '/v1/assets/work-orders/sign-off', { workOrder: state.orderId, decision: 'approve', note: 'Signing my own work' });
    assert.equal(signOff.status, 403);
  });

  await check('A different authorised person (works certifier) signs off; the order closes and the asset returns to service', async () => {
    await open(certifier, state.orderUrl);
    await certifier.waitForSelector(`${D} form[data-form="order-sign-off"]`, { visible: true });
    assert.ok(await certifier.$(`${D} [data-repair-evidence="1"]`), 'the repair photo is shown to the certifier');
    await fill(certifier, 'order-sign-off', { note: 'Checked: cooling to 4 degrees within an hour' });
    await shot(certifier, '16-sign-off-drawer');
    await submitIn(certifier, 'order-sign-off');
    await certifier.waitForSelector(`${D} [data-order-detail$=":closed"]`, { visible: true });
    await shot(certifier, '17-signed-off-closed');
    const twice = await api(certifier, '/v1/assets/work-orders/sign-off', { workOrder: state.orderId, decision: 'approve', note: 'Again' + ' checked' });
    assert.deepEqual([twice.status, twice.body.error], [409, 'work_order_already_closed']);
    const a = (await getJson(clerk, '/v1/assets/asset?id=' + state.assetId)).body;
    assert.deepEqual([a.asset.status, a.asset.openWorkOrderId], ['in_service', undefined]);
  });

  await check('Audit trail in the asset drawer: every step linked, refusals included', async () => {
    await open(clerk, state.assetUrl);
    // The trail sits under "More details" in its own tab.
    await clerk.$$eval(`${D} details.path-more`, ds => ds.forEach(d => { d.open = true; }));
    await clerk.evaluate(sel => { const t = [...document.querySelectorAll(sel + ' [role="tab"]')].find(b => /Audit trail/.test(b.textContent)); t?.click(); }, D);
    await clerk.waitForSelector(`${D} [data-asset-events]`, { visible: true });
    const outcomes = await clerk.$$eval(`${D} [data-event-outcome]`, els => els.map(e => e.dataset.eventOutcome));
    for (const want of ['assets.asset.register:allowed', 'assets.custody.assign:allowed', 'assets.verification.record:allowed', 'assets.evidence.attach:allowed', 'assets.fault.report:allowed',
      'assets.workorder.assign:allowed', 'assets.repair.record:allowed', 'assets.workorder.signoff.approve:allowed', 'assets.custody.assign:refused:self_custody_refused',
      'assets.verification.record:refused:self_verification_refused', 'assets.fault.report:refused:fault_already_open']) assert.ok(outcomes.includes(want), want);
    await clerk.$eval(`${D} [data-asset-events]`, el => el.scrollIntoView());
    await shot(clerk, '18-audit-trail');
  });

  await check('Self sign-off refused: a repair by temple maintenance staff cannot be signed off by the same person as works certifier', async () => {
    const list = (await getJson(supervisor, '/v1/assets')).body;
    const seededOrder = list.workOrders.find(w => w.status === 'reported');
    assert.ok(seededOrder, 'the seeded amplifier fault');
    await ok(api(supervisor, '/v1/assets/work-orders/assign', { workOrder: seededOrder.id, assignee: 'demo-operator|maintenance-worker@temple-a' }));
    const worker = await person('demo', 'maintenance-worker@temple-a');
    await open(worker, '/temple/assets/work-orders/' + seededOrder.id);
    await worker.waitForSelector(`${D} form[data-form="order-repair"]`, { visible: true });
    await attachPhoto(worker, 'data-repair-photos', photo('amplifier', 4), '1');
    await fill(worker, 'order-repair', { summary: 'Re-soldered the loose output connector and tested' });
    await submitIn(worker, 'order-repair');
    await worker.waitForSelector(`${D} [data-order-detail$=":repaired"]`, { visible: true });
    const selfCertifier = await person('demo', 'works-certifier@temple-a');
    await open(selfCertifier, '/temple/assets/work-orders/' + seededOrder.id);
    await selfCertifier.waitForSelector(`${D} [data-sign-off-blocked]`, { visible: true });
    const self = await api(selfCertifier, '/v1/assets/work-orders/sign-off', { workOrder: seededOrder.id, decision: 'approve', note: 'My own repair looks fine' });
    assert.deepEqual([self.status, self.body.error], [403, 'self_review_refused']);
    await shot(selfCertifier, '19-self-sign-off-refused');
  });

  await check('Retries and races in the page: same-key registration twice gives one asset; racing fault reports open one order', async () => {
    const body = { requestKey: 'ui-race-register-0001', name: 'Wet grinder', category: 'kitchen-equipment', location: 'Main kitchen', condition: 'good', serialNumber: 'SYN-WG-UI-1' };
    const both = await clerk.evaluate(async b => Promise.all([1, 2].map(async () => { const r = await fetch('/v1/assets/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { s: r.status, id: (await r.json()).asset?.id }; })), body);
    assert.deepEqual(both.map(x => x.s).sort(), [200, 201]); assert.equal(both[0].id, both[1].id);
    const grinder = both[0].id;
    const faults = await kitchen.evaluate(async a => Promise.all([1, 2, 3].map(async i => (await fetch('/v1/assets/faults', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ asset: a, requestKey: 'ui-race-fault-000' + i, description: 'Motor stalls under load', severity: 'normal' }) })).status)), grinder);
    assert.deepEqual(faults.sort(), [201, 409, 409]);
  });

  await check('Temple B: own register only; temple A\'s asset, order and photos are refused', async () => {
    await open(clerkB, '/temple/assets');
    const numbers = await clerkB.$$eval('[data-asset]', els => els.map(e => e.dataset.asset));
    assert.ok(numbers.length === 2 && !numbers.includes(state.number));
    await shot(clerkB, '20-temple-b-own-register', true);
    assert.equal((await clerkB.goto(base + state.assetUrl)).status(), 403);
    await open(clerkB, '/temple/assets');
    assert.equal(await status(clerkB, '/v1/assets/work-order?id=' + state.orderId), 403);
    const ev = (await getJson(clerk, '/v1/assets/asset?id=' + state.assetId)).body.evidence[0];
    state.evidenceId = ev.id;
    assert.equal(await status(clerkB, '/temple/assets/evidence/' + ev.id), 403);
    assert.equal(await status(clerk, '/temple/assets/evidence/' + ev.id), 200);
  });

  await check('Ministry: district 1 sees temples A and B with verification status and overdue work; district 2 is refused temple A; no photos for the Ministry', async () => {
    const d1 = await person('demo', 'jurisdiction-reviewer@state@dist-1');
    await open(d1, '/ministry/assets');
    assert.ok(await d1.$('[data-ministry-assets="syn-temple-a"]') && await d1.$('[data-ministry-assets="syn-temple-b"]'));
    assert.equal(await d1.$('[data-ministry-assets="syn-temple-c"]'), null);
    assert.equal(await d1.$eval('[data-ministry-overdue^="syn-temple-b:"]', el => el.dataset.ministryOverdue), 'syn-temple-b:1');
    await shot(d1, '21-ministry-district-1', true);
    await open(d1, '/ministry/assets/temples/syn-temple-b');
    await d1.waitForSelector(`${D} [data-ministry-order$=":overdue"]`, { visible: true });
    await shot(d1, '22-ministry-temple-b-overdue');
    assert.equal(await status(d1, '/temple/assets/evidence/' + state.evidenceId), 403);
    const d2 = await person('demo', 'jurisdiction-reviewer@state@dist-2');
    await open(d2, '/ministry/assets');
    assert.equal(await d2.$('[data-ministry-assets="syn-temple-a"]'), null);
    await shot(d2, '23-ministry-district-2', true);
    assert.equal((await d2.goto(base + '/ministry/assets/temples/syn-temple-a')).status(), 403);
    await shot(d2, '24-ministry-district-2-refused-temple-a');
  });
  assert.deepEqual(errors, [], 'no page errors');
} catch (error) {
  results.push({ name: 'journey aborted', ok: false, error: String(error.stack ?? error).slice(0, 800) });
} finally {
  await browser.close(); demo.kill();
  console.log(JSON.stringify({ state, results, shots: shotsTaken, pageErrors: errors }, null, 1));
}
async function ok(reply) { const r = await reply; assert.ok([200, 201].includes(r.status), JSON.stringify(r)); return r.body; }
if (results.some(r => !r.ok)) process.exit(1);

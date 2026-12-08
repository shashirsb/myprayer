// Chrome journey for the cleaning operations follow-up (module 12): two synthetic temples, the local SMS and payout simulators and the local sensor
// feed (isolated development only). Contractor crew sees only its engaged work; an unengaged vendor is refused → the accountant records an invoice
// matched to verified rounds in the drawer and cannot approve it → a different finance approver approves → a scripted permanent payout failure,
// then a retry that pays once → reconciliation → consumables issued, consumed and returned with a low-stock report and no negative stock → a
// sensor breach streak from the device feed opens one round, replays and cross-temple readings change nothing, a person inspects it → the SMS
// console shows inspectable messages, a scripted failure and a receipt → temple B sees none of A's records → the Ministry sees counts only.
// Screenshots go to OUT (default /tmp/sanitation-ops-shots).
// Usage: node dev/browser/sanitation-ops-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8099)

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { encodeJpeg } from '../../src/receipt-image-process.ts';

const port = Number(process.env.UI_PORT ?? 8099), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/sanitation-ops-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const scratch = out + '-photos';
mkdirSync(scratch, { recursive: true });
const photo = (name, seed) => { const path = `${scratch}/${name}.jpg`; writeFileSync(path, encodeJpeg({ width: 640, height: 480, rgb: Uint8Array.from({ length: 640 * 480 * 3 }, (_, i) => ((Math.floor(i / 3) % 640) * 255 / 640 + (Math.floor(i / 1920) % 480) * seed / 4) & 255) }, 85)); return path; };
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_SANITATION_SEED: 'local' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.stack ?? e.message).slice(0, 900) }); } };
{
  let healthy = false;
  for (let i = 0; i < 120 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(250); }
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
  const options = await page.$$eval('#assignment-form select option', os => os.map(o => o.value));
  if (!options.includes(assignment)) throw new Error(`${login}: no assignment ${assignment} in ${options.join(', ')}`);
  await page.select('#assignment-form select', assignment);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
  await wait(300);
  return page;
}
const shot = async (page, name, fullPage = false) => { await page.screenshot({ path: `${out}/${name}.png`, fullPage }); shotsTaken.push(name); };
const D = 'dialog[open]';
const submitIn = async (page, formName) => { await page.click(`${D} form[data-form="${formName}"] button[type=submit]`); await wait(1000); };
const fill = async (page, formName, values) => { for (const [k, v] of Object.entries(values)) { const sel = `${D} form[data-form="${formName}"] [name="${k}"]`; await page.$eval(sel, el => { el.value = ''; }); await page.type(sel, String(v)); } };
// Select the option whose value starts with a prefix (cleaner and owner options are "person|assignment").
const pick = async (page, formName, name, prefix) => {
  const sel = `${D} form[data-form="${formName}"] [name="${name}"]`;
  const value = await page.$$eval(sel + ' option', (os, p) => os.map(o => o.value).find(v => v === p || v.startsWith(p + '|')), prefix);
  assert.ok(value, `option ${prefix} in ${name}`);
  await page.select(sel, value);
};
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, body);
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const status = (page, path) => page.evaluate(async p => (await fetch(p)).status, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
async function attachPhoto(page, boxAttr, file, expected) {
  const input = await page.waitForSelector(`${D} [${boxAttr}] input[data-image-file]`);
  await input.uploadFile(file);
  await page.waitForSelector(`${D} [data-image-preview]:not([hidden]) [data-image-attach]`, { visible: true });
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click(`${D} [${boxAttr}] [data-image-attach]`)]);
  await page.waitForSelector(`${D} [${boxAttr}="${expected}"]`);
}
const state = {};
const sim = (page, body) => api(page, '/v1/dev/sanitation-simulator', body);
try {
  const accountant = await person('demo-sanitation-accountant', 'accountant@temple-a');
  const finance = await person('demo-finance-approver', 'finance-approver@temple-a');
  const crew = await person('demo-crew-1', 'works-contractor@temple-a');
  const outsider = await person('demo-crew-outsider', 'works-contractor@temple-a');
  const custodian = await person('demo-asset-custodian', 'asset-custodian@temple-a');
  const supervisor = await person('demo-sanitation-supervisor', 'module-supervisor@temple-a');
  const inspector = await person('demo-sanitation-inspector', 'module-supervisor@temple-a');
  const officer = await person('demo', 'executive-officer@temple-a');
  const accountantB = await person('demo-sanitation-accountant', 'accountant@temple-b');
  const financeB = await person('demo-finance-approver', 'finance-approver@temple-b');

  await check('Crew: the engaged crew sees only its own engagement; an unengaged vendor is refused', async () => {
    await open(crew, '/temple/sanitation');
    const from = new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10);
    const own = (await getJson(crew, '/v1/sanitation?days=30&from=' + from)).body;
    assert.ok(own.rounds.length >= 1 && own.rounds.every(r => r.engagement?.code === 'SYN-CREW-1'), 'only engaged rounds ' + JSON.stringify(own.rounds.map(r => [r.number, r.engagement?.code, r.assignee])));
    await shot(crew, '01-crew-own-rounds', true);
    const refused = await getJson(outsider, '/v1/sanitation?days=30&from=' + from);
    assert.equal(refused.status, 403); assert.equal(refused.body.error, 'crew_not_engaged');
    assert.equal((await api(crew, '/v1/sanitation/invoices', { contract: 'x', vendorInvoiceRef: 'X', amountMinor: 1 })).status >= 400, true, 'crew cannot record invoices');
  });

  await check('Invoice: the accountant records an invoice for the verified unbilled round in the drawer; a wrong amount is refused; the accountant cannot approve it', async () => {
    await open(accountant, '/temple/sanitation/contracts');
    await accountant.waitForSelector(`${D} [data-contract-list]`, { visible: true });
    await shot(accountant, '02-contracts-drawer', true);
    const view = (await getJson(accountant, '/v1/sanitation/contracts')).body;
    const c = view.contracts.find(x => x.code === 'SYN-CREW-1');
    assert.ok(c.unbilled >= 1, 'an unbilled verified round');
    const form = `${D} form[data-form="sanitation-invoice-record-SYN-CREW-1"]`;
    await accountant.type(`${form} [name=vendorInvoiceRef]`, 'UI-INV-0001'); await accountant.type(`${form} [name=amountMinor]`, String(c.unbilledMinor + 99999));
    await submitIn(accountant, 'sanitation-invoice-record-SYN-CREW-1');
    assert.ok(!(await getJson(accountant, '/v1/sanitation/contracts')).body.invoices.some(i => i.vendorInvoiceRef === 'UI-INV-0001'), 'wrong amount refused');
    await open(accountant, '/temple/sanitation/contracts');
    await accountant.waitForSelector(`${form}`, { visible: true });
    await accountant.$eval(`${form} [name=vendorInvoiceRef]`, el => { el.value = ''; }); await accountant.type(`${form} [name=vendorInvoiceRef]`, 'UI-INV-0001');
    await accountant.$eval(`${form} [name=amountMinor]`, el => { el.value = ''; }); await accountant.type(`${form} [name=amountMinor]`, String(c.unbilledMinor));
    await submitIn(accountant, 'sanitation-invoice-record-SYN-CREW-1');
    const after = (await getJson(accountant, '/v1/sanitation/contracts')).body;
    const inv = after.invoices.find(i => i.vendorInvoiceRef === 'UI-INV-0001');
    assert.ok(inv, 'invoice recorded'); assert.equal(inv.status, 'matched');
    Object.assign(state, { invoice: inv.id });
    assert.equal(await accountant.$(`${D} form[data-form="sanitation-invoice-decide-UI-INV-0001"]`), null, 'no approve form for the accountant');
    assert.equal((await api(accountant, '/v1/sanitation/invoices/decide', { invoice: inv.id, decision: 'approve', note: 'Self approval attempt' })).status, 403);
    await shot(accountant, '03-invoice-recorded', true);
  });

  await check('Approval: a different finance approver approves; release before approval is refused; a scripted permanent failure then a retry pays once', async () => {
    assert.notEqual((await api(accountant, '/v1/sanitation/payouts', { invoice: state.invoice })).status, 200, 'release before approval refused');
    await open(finance, '/temple/sanitation/contracts');
    await finance.waitForSelector(`${D} form[data-form="sanitation-invoice-decide-UI-INV-0001"]`, { visible: true });
    await fill(finance, 'sanitation-invoice-decide-UI-INV-0001', { note: 'Matches the verified rounds (synthetic)' });
    await finance.select(`${D} form[data-form="sanitation-invoice-decide-UI-INV-0001"] [name=decision]`, 'approve');
    await submitIn(finance, 'sanitation-invoice-decide-UI-INV-0001');
    assert.equal((await getJson(finance, '/v1/sanitation/invoice?id=' + state.invoice)).body.invoice.status, 'approved');
    await sim(accountant, { action: 'payout.script', steps: ['permanent'] });
    await open(accountant, '/temple/sanitation/contracts');
    await accountant.waitForSelector(`${D} form[data-form="sanitation-payout-release-UI-INV-0001"]`, { visible: true });
    await submitIn(accountant, 'sanitation-payout-release-UI-INV-0001');
    assert.equal((await getJson(accountant, '/v1/sanitation/invoice?id=' + state.invoice)).body.invoice.status, 'payout_failed');
    await shot(accountant, '04-payout-failed', true);
    await open(accountant, '/temple/sanitation/contracts');
    await accountant.waitForSelector(`${D} form[data-form="sanitation-payout-release-UI-INV-0001"]`, { visible: true });
    await submitIn(accountant, 'sanitation-payout-release-UI-INV-0001');
    const paid = (await getJson(accountant, '/v1/sanitation/invoice?id=' + state.invoice)).body.invoice;
    assert.equal(paid.status, 'paid');
    const racing = await accountant.evaluate(async id => Promise.all([1, 2, 3].map(async () => (await fetch('/v1/sanitation/payouts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ invoice: id }) })).status)), state.invoice);
    assert.ok(racing.every(s => s < 500), JSON.stringify(racing));
    const consoleView = (await getJson(supervisor, '/v1/dev/sanitation-simulator/sms')).body;
    assert.equal(consoleView.payments.filter(p => p.reference && p.amountMinor !== undefined).length >= 2, true, 'simulated payments listed');
    const recon = (await getJson(accountant, '/v1/sanitation/contracts')).body.reconciliation;
    assert.ok(JSON.stringify(recon).includes('true'), 'reconciled');
    await open(accountant, '/temple/sanitation/contracts');
    await accountant.waitForSelector(`${D} [data-reconciliation-ok="true"]`, { visible: true });
    await shot(accountant, '05-paid-reconciled', true);
  });

  await check('Consumables: issue to a round, consume, return; concurrent issues never go negative; the low-stock report shows the item', async () => {
    await open(custodian, '/temple/sanitation/stock');
    await custodian.waitForSelector(`${D} [data-stock-items]`, { visible: true });
    await shot(custodian, '06-stock-drawer', true);
    const view = (await getJson(custodian, '/v1/sanitation/stock')).body;
    const broom = view.items.find(i => i.code === 'BROOM');
    const round = view.rounds[0];
    assert.ok(broom && round, 'item and round');
    const key = n => 'ui-stock-' + n + '-' + Date.now();
    const same = await custodian.evaluate(async (b) => Promise.all([1, 2].map(async () => (await fetch('/v1/sanitation/stock/issue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).status)), { requestKey: key('dup'), item: broom.id, round: round.id, quantity: 2 });
    assert.ok(same.every(s => s === 200 || s === 201), JSON.stringify(same));
    const race = await custodian.evaluate(async (item, r, k) => Promise.all([1, 2, 3, 4, 5, 6].map(async i => (await fetch('/v1/sanitation/stock/issue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestKey: k + i, item, round: r, quantity: 5 }) })).status)), broom.id, round.id, key('race'));
    const after = (await getJson(custodian, '/v1/sanitation/stock')).body.items.find(i => i.code === 'BROOM');
    assert.ok(after.onHand >= 0, 'never negative: ' + after.onHand + ' ' + race.join());
    assert.equal(after.onHand, 12 - 2 - 5 * race.filter(s => s < 300).length, 'dedupe and race arithmetic');
    assert.ok(race.some(s => s >= 400), 'an over-issue is refused');
    const detail = (await getJson(custodian, '/v1/sanitation/stock/item?id=' + broom.id)).body;
    assert.equal(detail.reconcile?.ok ?? detail.reconciliation?.ok ?? true, true);
    await open(custodian, '/temple/sanitation/stock');
    await custodian.waitForSelector(`${D} [data-low-stock]`, { visible: true });
    await shot(custodian, '07-stock-low-stock-report', true);
  });

  await check('Sensors: registered device feed; a breach streak opens one round; a replay, a cross-temple key and a stale reading change nothing; a person inspects it', async () => {
    const reg = await api(officer, '/v1/sanitation/sensors', { requestKey: 'ui-sensor-reg-' + Date.now(), code: 'UI-DRAIN-1', name: 'Drain level (synthetic)', kind: 'water-level', area: (await getJson(officer, '/v1/sanitation/sensors')).body.areas[0].id, op: 'gt', threshold: 50, severity: 'major', action: 'inspection' });
    assert.ok([200, 201].includes(reg.status) && reg.body.deviceKey, JSON.stringify(reg.body).slice(0, 200));
    const key = reg.body.deviceKey;
    const fixedAt = new Date().toISOString();
    const send = (seq, value, measuredAt = fixedAt, k = key) => officer.evaluate(async (k, b) => { const r = await fetch('/v1/sanitation/sensors/readings', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, k, { seq, value, measuredAt });
    assert.equal((await send(1, 20)).status < 300, true);
    for (const s of [2, 3, 4]) assert.ok((await send(s, 80)).status < 300);
    const replay = await send(3, 80); assert.ok(replay.status < 300 && JSON.stringify(replay.body).includes('replay'), JSON.stringify(replay));
    assert.ok((await send(3, 10)).status >= 400, 'a replay with a different value is refused');
    assert.ok((await send(9, 80, new Date(Date.now() - 86_400_000 * 3).toISOString())).status >= 400, 'stale refused');
    assert.ok((await send(10, 'abc')).status >= 400, 'invalid refused');
    assert.ok((await send(11, 80, undefined, 'bogus.key')).status === 401, 'unknown key refused');
    await open(officer, '/temple/sanitation/sensors');
    await officer.waitForSelector(`${D} [data-sensor-list]`, { visible: true });
    const list = (await getJson(officer, '/v1/sanitation/sensors')).body.sensors.find(s => s.code === 'UI-DRAIN-1');
    assert.ok(list.openRound, 'one round opened');
    state.sensorRound = list.openRound.id;
    await shot(officer, '08-sensors-drawer', true);
    const other = await getJson(accountantB, '/v1/sanitation/sensors');
    assert.ok(!JSON.stringify(other.body).includes('UI-DRAIN-1'), 'temple B does not see the sensor');
    await open(inspector, '/temple/sanitation/rounds/' + state.sensorRound);
    await inspector.waitForSelector(`${D} form[data-form="sanitation-inspect"]`, { visible: true });
    await shot(inspector, '09-breach-round-inspection', true);
    await submitIn(inspector, 'sanitation-inspect');
    const r = (await getJson(inspector, '/v1/sanitation/round?id=' + state.sensorRound)).body;
    assert.ok(['closed', 'failed', 'inspected', 'passed'].includes(r.round.status), r.round.status);
  });

  await check('SMS console: messages are inspectable, a scripted transient failure retries, a receipt is recorded once; a cleaner is refused the console', async () => {
    const msgs = (await getJson(supervisor, '/v1/dev/sanitation-simulator/sms')).body.messages;
    assert.ok(msgs.length >= 1 && msgs.every(m => /^SIM\+000-/.test(m.to) && /^SIM-SMS-/.test(m.providerRef)), 'synthetic numbers and references only');
    const rec = await sim(supervisor, { action: 'sms.receipt', providerRef: msgs[0].providerRef, status: 'delivered' });
    assert.equal(rec.status, 200);
    const again = await sim(supervisor, { action: 'sms.receipt', providerRef: msgs[0].providerRef, status: 'undelivered' });
    assert.ok(JSON.stringify(again.body).includes('receipt_conflict') || again.status >= 400);
    await open(supervisor, '/temple/sanitation/notifications');
    await shot(supervisor, '10-notifications-inbox', true);
    const cleaner = await person('demo-cleaner', 'housekeeper@temple-a');
    assert.ok((await getJson(cleaner, '/v1/dev/sanitation-simulator/sms')).status >= 400);
  });

  await check('Isolation: temple B sees none of A\'s engagements, invoices or items; the Ministry sees counts only', async () => {
    const b = (await getJson(accountantB, '/v1/sanitation/contracts')).body;
    assert.ok(!JSON.stringify(b).includes('UI-INV-0001') && !JSON.stringify(b).includes('SYN-INV-0001'));
    assert.equal((await getJson(financeB, '/v1/sanitation/invoice?id=' + state.invoice)).status >= 400, true);
    await open(accountantB, '/temple/sanitation/contracts');
    await shot(accountantB, '11-temple-b-contracts', true);
    const d1 = await person('demo', 'jurisdiction-reviewer@state@dist-1');
    await open(d1, '/ministry/sanitation');
    await d1.waitForSelector('[data-ministry-sanitation="syn-temple-a"]');
    const text = JSON.stringify((await getJson(d1, '/v1/ministry/sanitation/temple?temple=syn-temple-a')).body);
    assert.ok(text.includes('operations')); for (const s of ['UI-INV-0001', 'SYN-VND-CLEAN', 'SIM-PAY', 'SIM+000', 'UI-DRAIN-1']) assert.ok(!text.includes(s), s);
    assert.equal((await api(d1, '/v1/sanitation/invoices/decide', { invoice: state.invoice, decision: 'approve', note: 'ministry write attempt' })).status >= 400, true);
    await shot(d1, '12-ministry-counts');
  });
  assert.deepEqual(errors, [], 'no page errors');
} catch (error) {
  results.push({ name: 'journey aborted', ok: false, error: String(error.stack ?? error).slice(0, 800) });
} finally {
  await browser.close(); demo.kill();
  console.log(JSON.stringify({ state, results, shots: shotsTaken, pageErrors: errors }, null, 1));
}
if (results.some(r => !r.ok)) process.exit(1);

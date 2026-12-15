// Chrome journey for devotee support (pre-GCP batch 5: M10-01 … M10-03) against its own local demo (synthetic roster, grievance seed for
// temples A and B; isolated development only): the help desk records a valuable found item in the support drawer and checks a claimant →
// the same person sees the block and is refused the release (self-review) → a second help-desk person releases it → a missing child is
// reported, marked found, and reunited by a second person while the executive officer sees only restricted details → a caller uses the
// simulated IVR to ask for a callback; the help desk sees a masked number, opens it (recorded) and closes the callback → a metadata export
// waits for the executive officer, then downloads without complaint text or contacts → record trails show allowed and refused steps →
// Kannada staff labels (GR-18 draft) → temple B's help desk is refused every temple A record and sees none of them; a grievance officer
// cannot record found items. GR-9 … GR-18 are provisional demo defaults, not policy. Screenshots go to OUT (default /tmp/support-shots).
// Usage: node dev/browser/grievance-support-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8095)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8095), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/support-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_GRIEVANCES_SEED: 'local' }, stdio: 'ignore' });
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
// The support drawer offers one "What happened?" choice at a time: open the one the step needs before filling its form.
const choose = (page, id) => page.$eval(`${D} details[data-choice="${id}"]`, el => { el.open = true; });
const submitIn = async (page, formName) => { await page.click(`${D} form[data-form="${formName}"] button[type=submit]`); await wait(1000); };
const formError = (page, formName) => page.$eval(`${D} form[data-form="${formName}"] [data-form-error]`, el => el.textContent).catch(() => '');
const fill = async (page, formName, values) => { for (const [k, v] of Object.entries(values)) { const sel = `${D} form[data-form="${formName}"] [name="${k}"]`; await page.$eval(sel, el => { el.value = ''; }); await page.type(sel, String(v)); } };
const setValue = (page, formName, name, value) => page.$eval(`${D} form[data-form="${formName}"] [name="${name}"]`, (el, v) => { el.value = v; }, value);
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, body);
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const state = {};

const outcomes = async page => page.$$eval(`${D} [data-event-outcome]`, els => els.map(e => e.dataset.eventOutcome));
const tick = async (page, formName, name) => page.click(`${D} form[data-form="${formName}"] [name="${name}"]`);
const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const recordUrl = id => '/temple/grievances/support/' + id;

try {
  const desk = await person('demo-helpdesk', 'helpdesk-operator@temple-a');
  const desk2 = await person('demo-second-helpdesk', 'helpdesk-operator@temple-a');
  const eo = await person('demo', 'executive-officer@temple-a');
  const officer = await person('demo-grievance-officer', 'grievance-officer@temple-a');
  const deskB = await person('demo-helpdesk', 'helpdesk-operator@temple-b');
  state.codeA = (await getJson(desk, '/v1/grievances')).body.temple.registryCode;

  await check('M10-01 found valuable: recorded in the support drawer; the checker is blocked and refused the release; a second person releases it', async () => {
    await open(desk, '/temple/grievances/support');
    await desk.waitForSelector(`${D} details[data-choice="found"]`);
    await choose(desk, 'found');
    await desk.waitForSelector(`${D} form[data-form="found-record"]`, { visible: true });
    await fill(desk, 'found-record', { description: 'Gold chain in a red pouch (synthetic)', foundAt: 'Main shrine steps', storage: 'Strong room tray 1', estimatedRupees: '30000' });
    await desk.select(`${D} form[data-form="found-record"] [name=category]`, 'jewellery');
    await shot(desk, '01-found-item-filled');
    await submitIn(desk, 'found-record');
    const item = (await getJson(desk, '/v1/grievances/support')).body.found.find(f => f.data.valuable && f.status === 'stored');
    assert.ok(item, 'valuable stored'); state.itemId = item.id;
    await open(desk, recordUrl(item.id));
    await desk.waitForSelector(`${D} form[data-form="found-claim"]`, { visible: true });
    await fill(desk, 'found-claim', { claimantName: 'Synthetic Owner Rao' });
    await tick(desk, 'found-claim', 'descriptionMatched'); await tick(desk, 'found-claim', 'identityChecked');
    await desk.select(`${D} form[data-form="found-claim"] [name=identityKind]`, 'photo-identity-seen');
    await submitIn(desk, 'found-claim');
    await open(desk, recordUrl(item.id));
    await desk.waitForSelector(`${D} [data-release-blocked]`, { visible: true });
    const self = await api(desk, '/v1/grievances/support/found-items/release', { item: item.id });
    assert.deepEqual([self.status, self.body.error], [403, 'self_review_refused']);
    await shot(desk, '02-found-release-blocked', true);
    await open(desk2, recordUrl(item.id));
    await desk2.waitForSelector(`${D} form[data-form="found-release"]`, { visible: true });
    await submitIn(desk2, 'found-release');
    await open(desk2, recordUrl(item.id));
    await desk2.waitForSelector(`${D} [data-grievance-events]`, { visible: true });
    assert.equal((await getJson(desk2, '/v1/grievances/support')).body.found.find(f => f.id === item.id).status, 'handed_over');
    const o = await outcomes(desk2);
    for (const x of ['grievance.found.record:allowed', 'grievance.found.claim:allowed', 'grievance.found.release:allowed', 'grievance.found.release:refused:self_review_refused']) assert.ok(o.includes(x), x + ' in ' + o.join(','));
    assert.doesNotMatch(await desk2.$eval(`${D} [data-grievance-events]`, el => el.textContent), /Rao|Gold chain/);
    await shot(desk2, '03-found-released-trail', true);
  });

  await check('M10-01 missing child: reported, found, reunited by a second person; the executive officer sees restricted details only', async () => {
    await open(desk, '/temple/grievances/support');
    await desk.waitForSelector(`${D} details[data-choice="missing"]`);
    await choose(desk, 'missing');
    await desk.waitForSelector(`${D} form[data-form="missing-record"]`, { visible: true });
    await desk.select(`${D} form[data-form="missing-record"] [name=kind]`, 'child');
    await fill(desk, 'missing-record', { name: 'Synthetic Child Ravi', ageYears: '7', description: 'Green shirt, blue shorts (synthetic)', lastSeenAt: 'Temple tank steps', reporterName: 'Synthetic Mother Lata', reporterPhone: '9876501234' });
    await tick(desk, 'missing-record', 'consent');
    await submitIn(desk, 'missing-record');
    const child = (await getJson(desk, '/v1/grievances/support')).body.missing.find(m => m.status === 'open');
    assert.ok(child); state.childId = child.id;
    await open(eo, recordUrl(child.id));
    await eo.waitForSelector(`${D} [data-restricted]`, { visible: true });
    assert.doesNotMatch(await eo.$eval(D, el => el.textContent), /Ravi|Lata|9876501234/);
    await shot(eo, '04-missing-child-eo-restricted', true);
    await open(desk, recordUrl(child.id));
    await desk.waitForSelector(`${D} form[data-form="missing-found"]`, { visible: true });
    await fill(desk, 'missing-found', { foundAt: 'Prasada hall entrance' });
    await submitIn(desk, 'missing-found');
    await open(desk, recordUrl(child.id));
    await desk.waitForSelector(`${D} [data-reunite-blocked]`, { visible: true });
    await shot(desk, '05-missing-child-reunite-blocked', true);
    await open(desk2, recordUrl(child.id));
    await desk2.waitForSelector(`${D} form[data-form="missing-reunite"]`, { visible: true });
    await fill(desk2, 'missing-reunite', { guardianName: 'Synthetic Mother Lata', relation: 'Mother' });
    await desk2.select(`${D} form[data-form="missing-reunite"] [name=identityKind]`, 'photo-identity-seen');
    await tick(desk2, 'missing-reunite', 'identityChecked');
    await submitIn(desk2, 'missing-reunite');
    await open(desk2, recordUrl(child.id));
    await desk2.waitForSelector(`${D} [data-grievance-events]`, { visible: true });
    assert.match((await getJson(desk2, '/v1/grievances/support')).body.missing.find(m => m.id === child.id).status, /reunited|closed/);
    await shot(desk2, '06-missing-child-reunited', true);
  });

  await check('M10-03 simulated IVR callback: masked number for the help desk, the number is opened on purpose (recorded), then the callback is closed', async () => {
    const caller = await (await browser.createBrowserContext()).newPage();
    await caller.goto(base + '/healthz');
    const ivr = await api(caller, `/v1/public/temples/${encodeURIComponent(state.codeA)}/grievances/ivr`, { caller: '9000000001', input: '2#' });
    assert.equal(ivr.status, 200, JSON.stringify(ivr.body)); assert.match(ivr.body.callback, /\/CBK\/\d+$/);
    const cb = (await getJson(desk, '/v1/grievances/support')).body.callbacks.find(c => c.status === 'requested');
    assert.equal(cb.data.caller, '••••••0001'); state.callbackId = cb.id;
    await open(desk, recordUrl(cb.id));
    await desk.waitForSelector(`${D} [data-callback-number]`, { visible: true });
    assert.doesNotMatch(await desk.$eval(D, el => el.textContent), /9000000001/);
    assert.equal((await getJson(desk, '/v1/grievances/support/callback-number?id=' + cb.id)).body.number, '9000000001');
    assert.equal((await getJson(deskB, '/v1/grievances/support/callback-number?id=' + cb.id)).status, 403);
    await shot(desk, '07-callback-masked', true);
    await desk.select(`${D} form[data-form="callback-close"] [name=outcome]`, 'answered');
    await submitIn(desk, 'callback-close');
    assert.notEqual((await getJson(desk, '/v1/grievances/support')).body.callbacks.find(c => c.id === cb.id).status, 'requested');
  });

  await check('M10-02 metadata export: waits for the executive officer; the CSV has no complaint text or contacts', async () => {
    await open(desk, '/temple/grievances/support');
    await desk.waitForSelector(`${D} details[data-choice="export"]`);
    await choose(desk, 'export');
    await desk.waitForSelector(`${D} form[data-form="export-request"]`, { visible: true });
    await desk.$eval(`${D} form[data-form="export-request"] [name=from]`, (el, v) => { el.value = v; }, today.slice(0, 8) + '01');
    await desk.$eval(`${D} form[data-form="export-request"] [name=to]`, (el, v) => { el.value = v; }, today);
    await submitIn(desk, 'export-request');
    const ex = (await getJson(desk, '/v1/grievances/support')).body.exports.find(x => x.status === 'requested');
    assert.ok(ex); state.exportId = ex.id;
    await open(desk, recordUrl(ex.id));
    await desk.waitForSelector(`${D} [data-export-blocked]`, { visible: true });
    assert.equal((await getJson(desk, '/v1/grievances/support/export?id=' + ex.id)).status, 409);
    await shot(desk, '08-export-awaiting-approval', true);
    await open(eo, recordUrl(ex.id));
    await eo.waitForSelector(`${D} form[data-form="export-approve"]`, { visible: true });
    await fill(eo, 'export-approve', { reason: 'Monthly review of complaint handling (synthetic)' });
    await submitIn(eo, 'export-approve');
    await open(desk, recordUrl(ex.id));
    await desk.waitForSelector(`${D} [data-export-download]`, { visible: true });
    const csv = await desk.evaluate(async id => { const r = await fetch('/v1/grievances/support/export?id=' + id); return { status: r.status, type: r.headers.get('content-type'), disposition: r.headers.get('content-disposition'), text: await r.text() }; }, ex.id);
    assert.equal(csv.status, 200); assert.match(csv.disposition ?? '', /attachment/);
    assert.ok(csv.text.split('\n').length >= 2, 'header and rows');
    assert.doesNotMatch(csv.text, /[6-9]\d{9}|ಪ್ರಸಾದ|queue display/i, 'no contacts or complaint text');
    await shot(desk, '09-export-approved', true);
  });

  await check('Kannada staff labels on request (GR-18 draft); English by default', async () => {
    await open(desk, '/temple/grievances/support?lang=kn');
    await desk.waitForSelector('[data-staff-kannada]', { visible: true });
    await shot(desk, '10-support-kannada-labels', true);
  });

  await check('RBAC and isolation: temple B is refused temple A records and sees none; a grievance officer cannot record found items', async () => {
    for (const id of [state.itemId, state.childId, state.exportId]) assert.equal((await deskB.goto(base + recordUrl(id))).status(), 403, id);
    await shot(deskB, '11-temple-b-refused');
    const view = (await getJson(deskB, '/v1/grievances/support')).body;
    assert.ok(![...view.found, ...view.missing, ...view.exports].some(r => [state.itemId, state.childId, state.exportId].includes(r.id)));
    const claim = await api(deskB, '/v1/grievances/support/found-items/claim', { item: state.itemId, claimantName: 'Other Temple', descriptionMatched: 'yes', identityKind: 'known-to-staff', identityChecked: 'yes' });
    assert.equal(claim.status, 403);
    const off = await api(officer, '/v1/grievances/support/found-items', { requestKey: 'fnd-ui-officer-0001', description: 'Umbrella (synthetic)', category: 'other', foundAt: 'East gate', storage: 'Locker 1' });
    assert.equal(off.status, 403);
  });
  assert.deepEqual(errors, [], 'no page errors');
} catch (error) {
  results.push({ name: 'journey aborted', ok: false, error: String(error.stack ?? error).slice(0, 800) });
} finally {
  await browser.close(); demo.kill();
  console.log(JSON.stringify({ state, results, shots: shotsTaken, pageErrors: errors }, null, 1));
}
if (results.some(r => !r.ok)) process.exit(1);

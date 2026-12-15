// Chrome journey for Government Oversight (module 18) against its own local demo (synthetic roster, oversight seed for temples A and B; isolated
// development only). District 1 deputy: dashboard counts by temple and level → drill-down list with filters → a flag's evidence drawer → escalates temple B's
// flag by hand. Temple A executive officer: board shows only temple A's flags → answers an unanswered flag with a remediation plan → reports both steps done.
// Temple B executive officer: sees only temple B's flags and is refused temple A's. The deputy schedules a follow-up visit for the answered flag; the inspector
// records it (every step verified); the deputy closes the flag (a different officer from the responder). A district 2 officer sees no district 1 count, record
// or export. The auditor requests an evidence export for district 1; the deputy approves it; the auditor downloads it (CSV holds district 1 rows only).
// Screenshots go to OUT (default /tmp/oversight-shots).
// Usage: node dev/browser/oversight-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8099)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8099), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/oversight-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_OVERSIGHT_SEED: 'local' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.stack ?? e.message).slice(0, 900) }); } };
{
  let healthy = false;
  for (let i = 0; i < 120 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(500); }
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
const fillForm = async (page, formName, values) => {
  for (const [k, v] of Object.entries(values)) {
    const sel = `${D} form[data-form="${formName}"] [name="${k}"]`;
    const tag = await page.$eval(sel, el => el.tagName);
    if (tag === 'SELECT') await page.select(sel, v);
    else await page.$eval(sel, (el, value) => { el.value = value; }, v);
  }
};
// Forms now sit inside the flag's path card; secondary ones are folded in named disclosures, so open those before clicking.
const submitIn = async (page, formName) => { await page.$eval(`${D} form[data-form="${formName}"]`, f => { for (let d = f.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true; }); await page.click(`${D} form[data-form="${formName}"] button[type=submit]`); await wait(1200); };
const formError = (page, formName) => page.$eval(`${D} form[data-form="${formName}"] [data-form-error]`, el => el.textContent.trim()).catch(() => '');
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const getText = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, text: await r.text() }; }, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const text = page => page.evaluate(() => document.body.innerText);
const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const state = {};

try {
  const deputy = await person('demo-ov-deputy', 'deputy-commissioner@syn-state@syn-dist-1');
  const deputy2 = await person('demo-ov-deputy', 'deputy-commissioner@syn-state@syn-dist-2');
  const auditor = await person('demo-ov-auditor', 'ministry-auditor@syn-state@syn-dist-1');
  const inspector = await person('demo-ov-second-inspector', 'inspector@syn-state@syn-dist-1');
  const officerA = await person('demo', 'executive-officer@temple-a');
  const officerB = await person('demo', 'executive-officer@temple-b');

  await check('dashboard: district 1 counts by temple and level match the seeded flags; only district 1 is named', async () => {
    await open(deputy, '/ministry/oversight');
    assert.match(await deputy.$eval('[data-oversight-scope]', e => e.textContent), /syn-dist-1/);
    assert.equal(await deputy.$eval('[data-total="live"]', e => e.textContent.trim()), '5');
    assert.equal(await deputy.$eval('[data-level="2"]', e => e.textContent.trim()), '2');
    assert.equal(await deputy.$eval('[data-level="1"]', e => e.textContent.trim()), '2');
    const temples = await deputy.$$eval('[data-oversight-by-temple] tbody tr', rows => rows.map(r => r.innerText));
    assert.equal(temples.length, 2);
    assert.equal(await deputy.$('[data-oversight-by-district]'), null, 'a district officer sees no district table');
    await shot(deputy, '01-ministry-dashboard-district1', true);
  });
  await check('drill-down: the live count opens exactly those five flags, filterable by signal and severity', async () => {
    await deputy.click('[data-total="live"]'); await wait(800);
    assert.match(deputy.url(), /\/ministry\/oversight\/flags/);
    const rows = await deputy.$$eval('[data-oversight-flags] tbody tr', r => r.length);
    assert.equal(rows, 5);
    await shot(deputy, '02-ministry-drilldown');
    // The filters now sit under "Filter, or see them as a table" (closed by default): open it first, as a person would.
    await deputy.$eval('[data-oversight-filters]', f => { const d = f.closest('details'); if (d) d.open = true; });
    await deputy.select('[data-oversight-filters] [name=severity]', 'high'); await Promise.all([deputy.waitForNavigation({ waitUntil: 'load' }), deputy.click('[data-oversight-filters] button')]);
    const high = await deputy.$$eval('[data-oversight-flags] tbody tr', r => r.length);
    assert.ok(high >= 1 && high <= 5);
    const all = await getJson(deputy, '/v1/oversight/flags');
    state.flags = all.body.flags;
    assert.equal(all.body.total, 5);
  });
  await check('flag drawer: a state-level flag shows its facts, escalation trail and the evidence chain', async () => {
    const top = state.flags.find(f => f.level === 2 && f.institution === 'syn-temple-a');
    await open(deputy, '/ministry/oversight/flags/' + top.id);
    await deputy.waitForSelector(D);
    assert.equal(await deputy.$eval(`${D} [data-flag-level]`, e => e.dataset.flagLevel), '2');
    assert.ok(await deputy.$(`${D} [data-flag-escalations]`));
    const lineage = await deputy.$$eval(`${D} [data-flag-lineage] tbody tr`, r => r.map(x => x.innerText));
    assert.ok(lineage.length >= 3, 'raise and two escalations');
    await shot(deputy, '03-flag-drawer-evidence');
  });
  await check('escalate by hand: the deputy moves temple B\'s district-level flag to the state officers with a reason', async () => {
    const b = state.flags.find(f => f.level === 1 && f.institution === 'syn-temple-b');
    await open(deputy, '/ministry/oversight/flags/' + b.id);
    await deputy.waitForSelector(D);
    await fillForm(deputy, 'oversight-escalate', { note: '' });
    await submitIn(deputy, 'oversight-escalate');
    await fillForm(deputy, 'oversight-escalate', { note: 'Synthetic: the executive officer has not answered' });
    await submitIn(deputy, 'oversight-escalate');
    await open(deputy, '/ministry/oversight/flags/' + b.id);
    await deputy.waitForSelector(D);
    assert.equal(await deputy.$eval(`${D} [data-flag-level]`, e => e.dataset.flagLevel), '2');
    await shot(deputy, '04-escalated-by-hand');
  });
  await check('temple A: the board lists only temple A\'s three flags; the executive officer answers one with a remediation plan', async () => {
    await open(officerA, '/temple/oversight');
    const rows = await officerA.$$eval('[data-oversight-flags] tbody tr', r => r.length);
    assert.equal(rows, 3);
    await shot(officerA, '05-temple-a-board', true);
    const unanswered = state.flags.find(f => f.institution === 'syn-temple-a' && f.status === 'open');
    state.unanswered = unanswered;
    await open(officerA, '/temple/oversight/flags/' + unanswered.id);
    await officerA.waitForSelector(D);
    await fillForm(officerA, 'oversight-respond', { text: 'Synthetic response: a notice has been served on the tenant.', remediation: 'Collect the arrears | 5\nIssue a receipt | 9' });
    await submitIn(officerA, 'oversight-respond');
    const after = await getJson(officerA, '/v1/oversight/flag?id=' + unanswered.id);
    assert.equal(after.body.flag.status, 'responded');
    assert.equal(after.body.remediations.length, 2);
    await shot(officerA, '06-temple-a-responded');
  });
  await check('temple B: sees only its own two flags and cannot read temple A\'s flag or the Ministry dashboard', async () => {
    await open(officerB, '/temple/oversight');
    assert.equal(await officerB.$$eval('[data-oversight-flags] tbody tr', r => r.length), 2);
    assert.equal((await getJson(officerB, '/v1/oversight/flag?id=' + state.unanswered.id)).status, 403);
    assert.equal((await getJson(officerB, '/v1/oversight/dashboard')).status, 403);
    assert.ok([403, 404].includes((await getText(officerB, '/ministry/oversight')).status));
    await shot(officerB, '07-temple-b-board', true);
  });
  await check('follow-up: the officer reports the seeded answered flag\'s steps done; the deputy books a visit; the inspector verifies; the deputy closes', async () => {
    const answered = state.flags.find(f => f.institution === 'syn-temple-a' && f.status === 'responded');
    const d = await getJson(officerA, '/v1/oversight/flag?id=' + answered.id);
    const open2 = d.body.remediations.filter(r => r.status === 'open');
    assert.equal(open2.length, 1, 'the seed reported the first step');
    await open(officerA, '/temple/oversight/flags/' + answered.id);
    await officerA.waitForSelector(D);
    await fillForm(officerA, 'oversight-step-report', { text: 'Synthetic report: the receipt was issued and filed.' });
    await submitIn(officerA, 'oversight-step-report');
    await open(deputy, '/ministry/oversight/visits/new?flag=' + answered.id);
    await deputy.waitForSelector(D);
    await fillForm(deputy, 'oversight-visit-new', { scheduledOn: today });
    await deputy.select(`${D} form[data-form="oversight-visit-new"] [name=inspector]`, 'demo-ov-second-inspector');
    await submitIn(deputy, 'oversight-visit-new');
    await shot(deputy, '08-visit-scheduled');
    await open(inspector, '/ministry/oversight/visits');
    const link = await inspector.waitForSelector('[data-oversight-my-visits] a[data-visit]');
    await Promise.all([inspector.waitForNavigation({ waitUntil: 'load' }), link.click()]);
    await inspector.waitForSelector(D);
    await fillForm(inspector, 'oversight-visit-record', { outcome: 'satisfactory', note: 'Synthetic visit note: both steps seen on site.' });
    // The step rows arrive filled (step number, "verified"); the inspector types a note on each, as a person would.
    const notes = await inspector.$$(`${D} form[data-form="oversight-visit-record"] .staff-row label:nth-child(3) input`);
    assert.ok(notes.length >= 1, 'one row per step');
    for (const n of notes) await n.type('Seen on site');
    await submitIn(inspector, 'oversight-visit-record');
    const visits = (await getJson(inspector, '/v1/oversight/visits')).body.visits;
    assert.ok(visits.some(v => v.status === 'done'), 'the visit is recorded');
    await shot(inspector, '09-visit-recorded');
    await open(deputy, '/ministry/oversight/flags/' + answered.id);
    await deputy.waitForSelector(D);
    await fillForm(deputy, 'oversight-close', { outcome: 'resolved', note: 'Synthetic closure: both steps verified on site.' });
    await submitIn(deputy, 'oversight-close');
    const closed = await getJson(deputy, '/v1/oversight/flag?id=' + answered.id);
    assert.equal(closed.body.flag.status, 'closed');
    assert.equal(closed.body.remediations.every(r => r.status === 'verified'), true);
    await shot(deputy, '10-flag-closed', true);
    await open(deputy, '/ministry/oversight');
    assert.equal(await deputy.$eval('[data-total="live"]', e => e.textContent.trim()), '4');
  });
  await check('district 2: the other district\'s officer sees no count, record or export of district 1', async () => {
    const d = (await getJson(deputy2, '/v1/oversight/dashboard')).body;
    assert.equal(d.totals.flags, 0);
    assert.equal((await getJson(deputy2, '/v1/oversight/flags')).body.total, 0);
    assert.equal((await getJson(deputy2, '/v1/oversight/flag?id=' + state.unanswered.id)).status, 403);
    const exp = (await getJson(deputy2, '/v1/oversight/exports')).body;
    assert.equal([...(exp.mine ?? []), ...(exp.toDecide ?? [])].length, 0);
    await open(deputy2, '/ministry/oversight');
    await shot(deputy2, '11-district2-dashboard', true);
  });
  await check('export: the auditor requests, the deputy approves, the auditor downloads a CSV with district 1 rows only; the approver cannot download', async () => {
    await open(auditor, '/ministry/oversight/exports/new');
    await auditor.waitForSelector(D);
    await fillForm(auditor, 'oversight-export-new', { kind: 'flags', purpose: 'Synthetic audit of rent flags in district 1 for the quarter' });
    await submitIn(auditor, 'oversight-export-new');
    const mine = (await getJson(auditor, '/v1/oversight/exports')).body.mine;
    const x = mine.find(m => m.status === 'requested');
    assert.ok(x, 'requested export listed');
    await shot(auditor, '12-export-requested');
    await open(deputy, '/ministry/oversight/exports/' + x.id);
    await deputy.waitForSelector(D);
    await fillForm(deputy, 'oversight-export-decide', { outcome: 'approved', note: 'Synthetic approval: purpose recorded' });
    await submitIn(deputy, 'oversight-export-decide');
    assert.equal((await getText(deputy, '/v1/oversight/exports/download?id=' + x.id)).status, 403);
    const csv = await getText(auditor, '/v1/oversight/exports/download?id=' + x.id);
    assert.equal(csv.status, 200);
    const lines = csv.text.trim().split('\n');
    assert.equal(lines.length - 1, 5, 'five flags of district 1');
    assert.ok(!/p-|demo-ov|@/.test(csv.text), 'no personal identifiers in the file');
    await open(auditor, '/ministry/oversight/exports/' + x.id);
    await auditor.waitForSelector(D);
    assert.match(await auditor.$eval('[data-export-sha]', e => e.textContent), /^[0-9a-f]{64}$/);
    await shot(auditor, '13-export-downloaded');
  });
  await check('no page errors in any session', async () => { assert.deepEqual(errors, []); });
} finally {
  await browser.close();
  demo.kill();
}
console.log(JSON.stringify({ passed: results.filter(r => r.ok).length, total: results.length, shots: shotsTaken.length, results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

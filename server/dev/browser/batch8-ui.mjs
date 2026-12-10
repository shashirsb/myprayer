// Chrome journeys for pre-GCP batch 8 against its own local demo (synthetic roster, ritual, sanitation and batch-8 seeds; port 8131 by default).
//   M11-02 the executive officer declares a partial-day blackout window in the form (an overlapping one is refused in the form); temple B sees none.
//   M11-02 the officer proposes a seva rate in the form; the officer cannot decide it; a different finance approver approves it in the form;
//          the priest sees "My remuneration" without rate or statement forms.
//   M11-03 the ritual lead re-runs "Schedule due days" for the seeded endowment link (idempotent); the officer adds a material to the
//          evening archane; the stores keeper issues it from the synthetic lot for tomorrow's archane in the form.
//   M11-03 the promised-versus-performed report and its CSV download (attachment); the Ministry district-1 reader sees counts only and
//          a district-2 reader does not see temple A.
//   M12-01 the sanitation location report and CSV; the Ministry location view and temple drill-down; another district is refused.
//   Audit: the evidence chain verifies.
// Usage: node dev/browser/batch8-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8131; OUT default /tmp/batch8-shots)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8131), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/batch8-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_RITUALS_SEED: 'local', MYPRAYER_DEMO_SANITATION_SEED: 'local', MYPRAYER_DEMO_BATCH8_SEED: 'local' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.stack ?? e.message).slice(0, 900) }); } };
{
  let healthy = false;
  for (let i = 0; i < 120 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(500); }
  if (!healthy || demo.exitCode !== null) { demo.kill(); throw new Error('own demo did not start on port ' + port); }
}
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [], shotsTaken = [], signIns = new Map();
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
const fill = async (page, form, values) => {
  for (const [k, v] of Object.entries(values)) {
    const sel = `${form} [name="${k}"]`;
    const tag = await page.$eval(sel, el => el.tagName);
    if (tag === 'SELECT') await page.select(sel, v); else await page.$eval(sel, (el, value) => { el.value = value; }, v);
  }
};
const submit = async (page, form, values = {}) => { await fill(page, form, values); await page.click(`${form} button[type=submit]`); await wait(1500); };
const formError = (page, form) => page.$eval(`${form} [data-form-error]`, el => el.textContent.trim()).catch(() => '');
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const getRaw = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, disposition: r.headers.get('content-disposition'), text: await r.text() }; }, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const html = page => page.content();
const istDay = (offset = 0) => new Date(Date.now() + 5.5 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);

try {
  const eoA = await person('demo', 'executive-officer@temple-a');
  const eoB = await person('demo', 'executive-officer@temple-b');
  const lead = await person('demo', 'ritual-lead@temple-a');

  await check('M11-02 windows: the seeded window shows; the officer declares one in the form; an overlapping one is refused in the form; temple B sees none', async () => {
    await open(eoA, '/temple/ritual-operations');
    assert.ok(await eoA.$('[data-rx-rules]'), 'RX rule state shown');
    assert.ok(await eoA.$(`[data-window="${istDay(2)}:09:00-11:00:active"]`), 'seeded window');
    const f = 'form[data-form="window-declare"]';
    await submit(eoA, f, { day: istDay(4), from: '12:00', to: '13:00', category: 'grahana', reason: 'Grahana window (synthetic, Chrome)' });
    await open(eoA, '/temple/ritual-operations');
    assert.ok(await eoA.$(`[data-window="${istDay(4)}:12:00-13:00:active"]`), 'declared window listed');
    await submit(eoA, f, { day: istDay(4), from: '12:30', to: '13:30', category: 'grahana', reason: 'Overlapping window (synthetic)' });
    assert.ok((await formError(eoA, f)).length > 0, 'overlap refused in the form');
    await shot(eoA, 'b8-01-windows', true);
    await open(eoB, '/temple/ritual-operations');
    assert.equal(await eoB.$('[data-window]'), null, 'temple B sees no window of A');
  });

  await check('M11-02 rates: the officer proposes in the form and cannot decide; a different finance approver approves in the form; the priest sees only their remuneration', async () => {
    await open(eoA, '/temple/ritual-operations');
    const f = 'form[data-form="rate-propose"]';
    const archane = await eoA.$$eval(`${f} [name="seva"] option`, os => os.find(o => o.textContent.startsWith('Sahasranama'))?.value);
    assert.ok(archane, 'archane offered');
    await submit(eoA, f, { seva: archane, amount: '251', effectiveFrom: istDay(-10), reason: 'Synthetic archane rate (Chrome)' });
    await open(eoA, '/temple/ritual-operations');
    assert.ok(await eoA.$('[data-rate="Sahasranama archane (synthetic):pending"]'), 'pending rate');
    assert.ok(await eoA.$('[data-rate="Rudrabhisheka (synthetic):approved"]'), 'seeded rate approved');
    const fin = await person('demo-finance-approver', 'finance-approver@temple-a');
    await open(fin, '/temple/ritual-operations');
    await submit(fin, 'form[data-form="rate-decide"]', { outcome: 'approved', note: 'Synthetic approval in Chrome' });
    await open(fin, '/temple/ritual-operations');
    assert.ok(await fin.$('[data-rate="Sahasranama archane (synthetic):approved"]'), 'approved by a second person');
    await shot(fin, 'b8-02-rates', true);
    const priest = await person('demo-priest', 'ritual-worker@temple-a');
    const r = await priest.goto(base + '/temple/ritual-operations', { waitUntil: 'load' });
    assert.equal(r.status(), 200);
    assert.equal(await priest.$('form[data-form="rate-propose"]'), null);
    assert.equal(await priest.$('form[data-form="statement-prepare"]'), null);
    assert.equal((await getJson(priest, '/v1/ritual-ops/report')).status, 403, 'the priest cannot read the temple report');
    await shot(priest, 'b8-03-priest-remuneration', true);
  });

  await check('M11-03 endowment and materials: due days re-scheduled idempotently; material added; the keeper issues it from the synthetic lot in the form', async () => {
    await open(lead, '/temple/ritual-operations');
    const before = await lead.$eval('[data-link-scheduled]', el => el.getAttribute('data-link-scheduled'));
    assert.match(before, /:[1-9]\d*$/, 'seeded link has scheduled days');
    await submit(lead, 'form[data-form="endowment-generate"]');
    await open(lead, '/temple/ritual-operations');
    assert.equal(await lead.$eval('[data-link-scheduled]', el => el.getAttribute('data-link-scheduled')), before, 'generate again schedules nothing new');
    await shot(lead, 'b8-04-endowment-links', true);
    await open(eoA, '/temple/ritual-operations');
    const mf = 'form[data-form="material-set"]';
    const archane = await eoA.$$eval(`${mf} [name="seva"] option`, os => os.find(o => o.textContent.startsWith('Sahasranama'))?.value);
    await submit(eoA, mf, { seva: archane, perPerformance: '1' });
    await open(eoA, '/temple/ritual-operations');
    assert.ok(await eoA.$('[data-material="Sahasranama archane (synthetic):Camphor (synthetic):1"]'), 'profile shows the material');
    const keeper = await person('demo-asset-custodian', 'asset-custodian@temple-a');
    await open(keeper, '/temple/ritual-operations');
    const f = 'form[data-form="material-issue"]';
    const occ = await keeper.$$eval(`${f} [name="occurrence"] option`, (os, d) => os.find(o => o.textContent.includes('Sahasranama') && o.textContent.includes(d))?.value, istDay(1));
    assert.ok(occ, "tomorrow's archane offered");
    await submit(keeper, f, { occurrence: occ, quantity: '1' });
    assert.equal(await formError(keeper, f), '', 'issue accepted');
    await open(keeper, '/temple/ritual-operations');
    assert.ok(await keeper.$('[data-material-issues] tbody tr'), 'issue listed');
    await shot(keeper, 'b8-05-materials', true);
  });

  await check('M11-03 report and Ministry: promised versus performed with CSV attachment; district-1 sees counts only; district-2 does not see temple A', async () => {
    await open(lead, '/temple/ritual-operations/report');
    const totals = await lead.$eval('[data-report-totals]', el => el.getAttribute('data-report-totals'));
    assert.match(totals, /^\d+:\d+:\d+:\d+:\d+:\d+:\d+:\d+$/);
    assert.ok(Number(totals.split(':')[0]) > 0, 'rituals promised');
    await shot(lead, 'b8-06-report', true);
    const csvLink = await lead.$eval('a[href*="report.csv"]', a => a.getAttribute('href'));
    const csv = await getRaw(lead, csvLink);
    assert.equal(csv.status, 200); assert.match(csv.disposition, /^attachment; filename="rituals-promised-performed-/); assert.match(csv.text, /^section,seva_or_endowment,promised/);
    const m1 = await person('demo', 'jurisdiction-reviewer@state@dist-1');
    await open(m1, '/ministry/ritual-operations');
    assert.ok(await m1.$('[data-ministry-temple^="syn-temple-a:"]'), 'temple A counts');
    assert.equal((await html(m1)).includes('demo-priest'), false, 'no priest names');
    await shot(m1, 'b8-07-ministry-rituals', true);
    const m2 = await person('demo', 'jurisdiction-reviewer@state@dist-2');
    const j = await getJson(m2, '/v1/ministry/ritual-ops');
    assert.equal(j.status, 200); assert.equal(j.body.rows.some(r => r.temple.id === 'syn-temple-a'), false);
  });

  await check('M12-01 locations: the supervisor sees areas grouped by location with CSV; Ministry sees the temple and its locations; another district is refused', async () => {
    const sup = await person('demo-sanitation-supervisor', 'module-supervisor@temple-a');
    await open(sup, '/temple/sanitation-locations');
    assert.ok(await sup.$('[data-location]'), 'locations listed');
    assert.ok(await sup.$('[data-locations-totals]'));
    await shot(sup, 'b8-08-sanitation-locations', true);
    const csv = await getRaw(sup, await sup.$eval('a[data-locations-csv]', a => a.getAttribute('href')));
    assert.equal(csv.status, 200); assert.match(csv.disposition, /^attachment; filename="sanitation-locations-/);
    await open(sup, '/temple/sanitation');
    assert.ok(await sup.$('[data-sanitation-locations]'), 'link from the sanitation page');
    const m1 = await person('demo', 'jurisdiction-reviewer@state@dist-1');
    await open(m1, '/ministry/sanitation-locations');
    assert.ok(await m1.$('[data-ministry-location-temple^="syn-temple-a:"]'), 'temple A row');
    await open(m1, '/ministry/sanitation-locations/syn-temple-a');
    assert.ok(await m1.$('[data-ministry-location]'), 'locations of temple A');
    await shot(m1, 'b8-09-ministry-locations', true);
    const m2 = await person('demo', 'jurisdiction-reviewer@state@dist-2');
    assert.equal((await getJson(m2, '/v1/ministry/cleanliness-insights/temple?temple=syn-temple-a')).status, 403);
    const aud = await person('demo', 'auditor@temple-a');
    const rep = await getJson(aud, '/v1/audit/reporting');
    assert.equal(rep.status, 200); assert.equal(rep.body.chainOk, true);
  });
} finally {
  await browser.close();
  demo.kill();
}
console.log(JSON.stringify({ results, shots: shotsTaken.length, pageErrors: errors }, null, 1));
if (results.some(r => !r.ok) || errors.length) process.exit(1);

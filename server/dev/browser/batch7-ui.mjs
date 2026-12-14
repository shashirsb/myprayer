// Chrome journeys for pre-GCP batch 7 against its own local demo (synthetic roster and data; isolated development only, port 8121 by default).
//   M02-01 the executive officer requests a module on the catalogue page; temple B does not see it; the Ministry operator forwards it and a
//          registry approver activates it, all through the page forms.
//   M02-02 the officer drafts the bilingual identity in the form, submits it; a registry approver publishes it; the public page shows Kannada;
//          temple B cannot reach the draft.
//   M18-01 dashboard counts link to drill-downs that list exactly that many flags; the flag page shows the verified evidence chain.
//   M18-02 the assistant prepares the monthly pack in the form, a deputy releases it; another district is refused; a disclosure is drafted and
//          published by a second deputy and shows on the public page; the auditor starts the privileged-access review and has no form on their own row.
//   M01/M08/M15/M17 batch-7 temple pages render for their roles; temple B is refused on temple A records. Audit: the evidence chain verifies.
// Usage: node dev/browser/batch7-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8121; OUT default /tmp/batch7-shots)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8121), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/batch7-shots';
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
const post = (page, url, body) => page.evaluate(async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, url, body);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const html = page => page.content();
const state = {};

try {
  const eoA = await person('demo', 'executive-officer@temple-a');
  const eoB = await person('demo', 'executive-officer@temple-b');
  const operator = await person('demo-registry-operator', 'registry-operator@syn-state');
  const approver = await person('demo-registry-approver', 'registry-approver@syn-state@syn-dist-1');
  const approver2 = await person('demo-registry-approver', 'registry-approver@syn-state@syn-dist-2');

  await check('M02-01: the officer requests goshala on the catalogue page; temple B does not see it; another district is refused', async () => {
    await open(eoA, '/temple/modules');
    assert.ok(await eoA.$('[data-module-catalogue]'), 'catalogue table');
    assert.ok(await eoA.$('[data-dependency="festivals>sanitation:recommended"]'), 'recommended dependency shown');
    await shot(eoA, 'b7-01-catalogue', true);
    const form = 'form[data-form="module-request"]:has(input[name="module"][value="goshala"])';
    await submit(eoA, form, { to: 'active', reason: 'Synthetic: a goshala is planned' });
    await open(eoA, '/temple/modules');
    assert.ok(await eoA.$('[data-request-open="goshala"]'), 'request shown as open');
    await open(eoB, '/temple/modules');
    assert.equal(await eoB.$('[data-request-open="goshala"]'), null, 'temple B sees no request of A');
    assert.equal((await getJson(approver2, '/v1/modules/catalogue?temple=syn-temple-a')).status, 403);
  });
  await check('M02-01: the operator forwards in the form; a registry approver activates; the catalogue shows goshala active', async () => {
    await open(operator, '/ministry/modules?temple=syn-temple-a');
    assert.ok(await operator.$('[data-ministry-requests]'));
    await shot(operator, 'b7-02-ministry-requests', true);
    await submit(operator, 'form[data-form="module-request-handle"]', { outcome: 'forward', note: 'Synthetic forward to the approver' });
    await open(approver, '/ministry/modules');
    await shot(approver, 'b7-03-pending-change', true);
    await submit(approver, 'form[data-form="module-decide"]', { decision: 'approve', reason: 'Synthetic approval' });
    await open(eoA, '/temple/modules');
    assert.ok(await eoA.$('[data-module-state="goshala:active"]'), 'goshala active');
  });
  await check('M02-02: the officer drafts the bilingual identity in the form; English in the Kannada field is refused', async () => {
    await open(eoA, '/temple/modules');
    const draft = 'form[data-form="identity-draft"]';
    const bad = { names: { en: 'Synthetic Temple A', kn: 'Synthetic Temple A' }, deity: { en: 'Sri Swamy', kn: 'ಶ್ರೀ ಸ್ವಾಮಿ' }, description: {}, campuses: [{ code: 'MAIN', names: { en: 'Main campus', kn: 'ಮುಖ್ಯ ಆವರಣ' } }], shrines: [] };
    await submit(eoA, draft, { contentJson: JSON.stringify(bad) });
    assert.ok((await formError(eoA, draft)).length > 0, 'translation refused in the form');
    const good = { ...bad, names: { en: 'Synthetic Temple A', kn: 'ಸಿಂಥೆಟಿಕ್ ದೇವಾಲಯ ಎ' }, shrines: [{ code: 'S1', campus: 'MAIN', names: { en: 'Inner shrine', kn: 'ಗರ್ಭಗುಡಿ' }, deity: { en: 'Sri Swamy', kn: 'ಶ್ರೀ ಸ್ವಾಮಿ' } }] };
    await submit(eoA, draft, { contentJson: JSON.stringify(good) });
    await open(eoA, '/temple/modules');
    await submit(eoA, 'form[data-form="identity-submit"]');
    await open(eoA, '/temple/modules');
    assert.ok(await eoA.$('[data-identity-version="1:submitted"]'), 'version 1 submitted');
    const v = await getJson(eoA, '/v1/temple-identity');
    state.profile = v.body.versions[0].id;
    assert.equal((await post(eoB, '/v1/temple-identity/submit', { profile: state.profile })).status, 404, 'temple B cannot reach it');
    await shot(eoA, 'b7-04-identity-submitted', true);
  });
  await check('M02-02: a registry approver publishes in the form; the public page shows the Kannada names', async () => {
    await open(approver, '/ministry/modules?temple=syn-temple-a');
    await submit(approver, 'form[data-form="identity-decide"]', { outcome: 'approved', note: 'Synthetic publish' });
    const pub = await browser.newPage();
    await pub.goto(base + '/temple-identity/syn-temple-a?lang=kn', { waitUntil: 'load' });
    assert.match(await html(pub), /ಸಿಂಥೆಟಿಕ್ ದೇವಾಲಯ ಎ/);
    assert.match(await html(pub), /ಗರ್ಭಗುಡಿ/);
    await shot(pub, 'b7-05-public-identity-kn', true);
    await pub.close();
  });

  const assistant = await person('demo-ov-assistant', 'assistant-commissioner@syn-state@syn-dist-1');
  const deputy = await person('demo-ov-deputy', 'deputy-commissioner@syn-state@syn-dist-1');
  const deputyDist2 = await person('demo-ov-deputy', 'deputy-commissioner@syn-state@syn-dist-2');
  const deputy2 = await person('demo-ov-second-deputy', 'deputy-commissioner@syn-state@syn-dist-1');
  const auditor = await person('demo-ov-auditor', 'ministry-auditor@syn-state@syn-dist-1');

  await check('M18-01: dashboard counts link to drill-downs of exactly that many flags; the flag page shows the verified chain', async () => {
    await open(deputy, '/ministry/oversight');
    const links = await deputy.$$eval('a[data-count]', as => as.map(a => ({ n: Number(a.textContent), href: a.getAttribute('href'), id: a.dataset.total ?? a.dataset.kind ?? a.dataset.age ?? a.dataset.week ?? a.dataset.level ?? '' })));
    assert.ok(links.length > 3, 'count links present');
    const esc = links.find(l => l.id === 'escalated'), over = links.find(l => l.id === 'overdue');
    assert.match(esc.href, /escalated=yes/); assert.match(over.href, /overdue=yes/);
    for (const l of links.filter(x => x.n > 0).slice(0, 8)) {
      const q = l.href.split('?')[1] ?? '';
      const list = await getJson(deputy, '/v1/oversight/flags?' + q);
      assert.equal(list.body.total, l.n, `link ${l.id} ${l.href}`);
    }
    await shot(deputy, 'b7-06-dashboard', true);
    const first = (await getJson(deputy, '/v1/oversight/flags?status=live')).body.flags[0];
    if (first) { await open(deputy, '/ministry/oversight/flags/' + first.id); assert.ok(await deputy.$('[data-evidence-integrity="verified"]')); await shot(deputy, 'b7-07-flag-evidence', true); }
  });
  await check('M18-02: the assistant prepares the monthly pack in the form; a deputy releases it; another district is refused', async () => {
    await open(assistant, '/ministry/oversight/packs');
    await submit(assistant, 'form[data-form="pack-prepare"]');
    const v = await getJson(assistant, '/v1/oversight/packs');
    state.pack = v.body.packs[0];
    assert.equal(state.pack.status, 'prepared');
    await open(assistant, '/ministry/oversight/packs/' + state.pack.id);
    assert.equal(await assistant.$('form[data-form="pack-decide"]'), null, 'the preparer has no release form');
    await open(deputy, '/ministry/oversight/packs/' + state.pack.id);
    await shot(deputy, 'b7-08-pack', true);
    await submit(deputy, 'form[data-form="pack-decide"]', { outcome: 'approved', note: 'Synthetic release' });
    await open(deputy, '/ministry/oversight/packs/' + state.pack.id);
    assert.ok(await deputy.$('[data-pack-integrity="sealed:0"]'), 'checksum verified, no drift');
    assert.equal((await getJson(deputyDist2, '/v1/oversight/pack?id=' + state.pack.id)).status, 403);
    assert.equal((await getJson(eoA, '/v1/oversight/pack?id=' + state.pack.id)).status, 403, 'a temple cannot read packs');
  });
  await check('M18-02: a disclosure is drafted in the form, published by a second deputy, and shows on the public page', async () => {
    await open(assistant, '/ministry/oversight/packs/' + state.pack.id);
    await submit(assistant, 'form[data-form="disclosure-prepare"]');
    const d = (await getJson(assistant, '/v1/oversight/packs')).body.disclosures[0];
    const pub0 = await browser.newPage();
    assert.equal((await pub0.goto(base + '/oversight-disclosures/' + d.id)).status(), 404, 'not public before approval');
    await open(deputy2, '/ministry/oversight/disclosures/' + d.id);
    await submit(deputy2, 'form[data-form="disclosure-decide"]', { outcome: 'approved', note: 'Synthetic publish' });
    await pub0.goto(base + '/oversight-disclosures/' + d.id, { waitUntil: 'load' });
    assert.match(await html(pub0), /data-public-disclosure="published"/);
    await shot(pub0, 'b7-09-public-disclosure', true);
    await pub0.close();
  });
  await check('M18-02: the auditor starts the privileged-access review in the form and has no decision form on their own row', async () => {
    await open(auditor, '/ministry/oversight/packs');
    await submit(auditor, 'form[data-form="access-review-start"]');
    await open(auditor, '/ministry/oversight/packs');
    const review = (await getJson(auditor, '/v1/oversight/packs')).body.reviews[0];
    assert.ok(review && review.items.length > 1);
    const own = review.items.find(i => i.personId === 'demo-ov-auditor');
    assert.ok(own && !own.canDecide, 'no self-review');
    assert.equal(await auditor.$(`form[data-form="access-review-decide"]:has(input[name="item"][value="${own.ref}"])`), null);
    await shot(auditor, 'b7-10-access-review', true);
  });
  await check('Batch-7 temple pages render for their roles; temple B is refused on A records; the evidence chain verifies', async () => {
    const pages = [['demo', 'executive-officer@temple-a', '/temple/identity-lifecycle', 'Identity lifecycle'], ['demo', 'accountant@temple-a', '/temple/governance-automation', 'Governance automation'],
      ['demo-asset-custodian', 'asset-custodian@temple-a', '/temple/assets/lifecycle', 'Values, moves and spares'], ['demo-asset-custodian', 'asset-custodian@temple-a', '/temple/heritage-records', 'Heritage records']];
    for (const [login, assignment, url, title] of pages) {
      const p = await person(login, assignment);
      const r = await p.goto(base + url, { waitUntil: 'load' });
      assert.equal(r.status(), 200, url); assert.match(await html(p), new RegExp(title));
      await shot(p, 'b7-11-' + url.split('/').filter(Boolean).join('-'), true);
    }
    const versionsB = await getJson(eoB, '/v1/temple-identity');
    assert.ok(versionsB.body.versions.every(v => v.institution === 'syn-temple-b'), 'B sees only B');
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

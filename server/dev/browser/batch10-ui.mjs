// Chrome journeys for pre-GCP batch 10 against its own local demo (synthetic roster and data; isolated development only, port 8130 by default).
//   M05-02 a remittance variance raises a fund alert; the sweep notifies temple finance (in-app and the local SMS simulator) and, for a large
//          variance, Ministry finance oversight. The finance approver opens the notices from the reconciliation page, sees the delivery log and
//          marks a notice read; temple B sees nothing of temple A; the Ministry reviewer sees only the escalation.
//   M19-02 the officer books a hall in the drawer form with the organiser's SMS consent ticked; after the advance the organiser's SMS is sent
//          through the simulator and the delivery log shows it with a masked number; the approver's inbox lists work waiting; the officer uploads
//          a publication's media file in the drawer; staff download it; once a different approver clears and publishes the card, the public page
//          offers the download; temple B is refused the staff download.
// Usage: node dev/browser/batch10-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8130; OUT default /tmp/batch10-shots)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8130), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/batch10-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { cwd: process.env.SERVER_DIR ?? process.cwd(), env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_FUNDS_SEED: 'local', MYPRAYER_DEMO_INSTITUTIONS: 'local' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.stack ?? e.message).slice(0, 900) }); } };
{
  let healthy = false;
  for (let i = 0; i < 160 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(500); }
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
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const api = (page, url, body) => page.evaluate(async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, url, body);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const html = page => page.content();
const sweep = page => api(page, '/v1/dev/sanitation-simulator', { action: 'sweep' });
const today = new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);
const plusDays = n => new Date(Date.parse(today + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

try {
  const counter = await person('demo', 'donation-counter-worker@temple-a');
  const accountant = await person('demo', 'accountant@temple-a');
  const finance = await person('demo-finance-approver', 'finance-approver@temple-a');
  const financeB = await person('demo-finance-approver', 'finance-approver@temple-b');
  const ministryFinance = await person('demo', 'ministry-finance-reviewer@state');

  await check('M05-02: a large remittance variance notifies temple finance (in-app and simulated SMS) and Ministry finance oversight; read in the browser; temple B sees nothing', async () => {
    const d = await api(counter, '/v1/funds/donations', { requestKey: 'b10-don-' + Date.now(), fund: 'general', amount: '20000', mode: 'cheque', reference: 'CHQ-B10-UI', donorKind: 'named', donor: { name: 'Synthetic Donor', phone: '9876500000' } });
    assert.equal(d.status, 201, JSON.stringify(d.body));
    const r = await api(accountant, '/v1/funds/remittances', { reference: 'DEP-B10-UI', kind: 'bank_deposit', depositedOn: today, amount: '9000', receipts: [d.body.receipt.id] });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await sweep(accountant)).status, 200);
    await open(finance, '/temple/donations/reconcile');
    await Promise.all([finance.waitForNavigation({ waitUntil: 'load' }), finance.click('[data-fund-notices-link]')]);
    assert.match(finance.url(), /\/temple\/notices\/funds$/);
    const text = await html(finance);
    assert.match(text, /DEP-B10-UI/);
    assert.ok(await finance.$('[data-fund-notice-log] [data-delivery^="alert_raise:sms:sent"]'), 'SMS sent through the simulator');
    assert.doesNotMatch(text, /Synthetic Donor|9876500000/);
    await shot(finance, 'b10-01-fund-notices', true);
    const unread = await finance.$$eval('[data-fund-notices] [data-notification$=":unread"]', els => els.length);
    assert.ok(unread >= 1);
    await finance.click('[data-fund-notices] form[data-form^="notice-read-"] button[type=submit]');
    await wait(1500);
    assert.equal(await finance.$$eval('[data-fund-notices] [data-notification$=":unread"]', els => els.length), unread - 1);
    await shot(finance, 'b10-02-fund-notice-read', true);
    await open(financeB, '/temple/notices/funds');
    assert.doesNotMatch(await html(financeB), /DEP-B10-UI/);
    await open(ministryFinance, '/ministry/funds');
    await Promise.all([ministryFinance.waitForNavigation({ waitUntil: 'load' }), ministryFinance.click('[data-ministry-fund-notices-link]')]);
    const m = await html(ministryFinance);
    assert.match(m, /Fund alert escalated: DEP-B10-UI/);
    assert.doesNotMatch(m, /Fund alert: /, 'only escalations reach the Ministry');
    await shot(ministryFinance, 'b10-03-ministry-fund-notices', true);
  });

  const eoA = await person('demo', 'executive-officer@temple-a');
  const approverA = await person('demo-tariff-approver', 'appointed-administrator@temple-a');
  const acctA = await person('demo-sanitation-accountant', 'accountant@temple-a');
  const eoB = await person('demo', 'executive-officer@temple-b');
  const state = {};

  await check('M19-02 notices: booking with SMS consent in the drawer; the organiser SMS goes through the simulator with a masked number in the log; the approver inbox lists work', async () => {
    const mantapa = await getJson(eoA, '/v1/institutional/mantapa');
    const hall = mantapa.body.halls.find(h => h.status === 'active');
    assert.ok(hall, 'a seeded active hall');
    await open(eoA, '/temple/institutions/new-programme?hall=' + hall.id);
    const form = 'form[data-form="programme-book"]';
    await eoA.waitForSelector(form);
    await fill(eoA, form, { kind: 'cultural', day: plusDays(33), start: '17:00', end: '19:00', title: 'Synthetic music evening', organiserName: 'Synthetic Organiser', organiserPhone: '9000066666', guests: '80' });
    await eoA.click(`${form} input[name="smsConsent"]`);
    await shot(eoA, 'b10-04-booking-consent', true);
    await eoA.click(`${form} button[type=submit]`); await wait(2000);
    const programmes = (await getJson(eoA, '/v1/institutional/mantapa')).body.programmes;
    const prg = programmes.find(p => p.title === 'Synthetic music evening');
    assert.ok(prg, 'booked');
    const paid = await api(acctA, '/v1/institutional/programmes/payments', { programme: prg.id, kind: 'advance', amount: String(Math.ceil(prg.advanceDueMinor / 100)), mode: 'cash' });
    assert.equal(paid.status, 200, JSON.stringify(paid.body));
    assert.equal((await sweep(eoA)).status, 200);
    await open(eoA, '/temple/institutions');
    await Promise.all([eoA.waitForNavigation({ waitUntil: 'load' }), eoA.click('[data-institutional-notices-link]')]);
    const log = await html(eoA);
    assert.ok(await eoA.$('[data-institutional-notice-log] [data-delivery="programme_confirmed:sms:sent"]'), 'organiser SMS sent');
    assert.match(log, /90••••••66/);
    assert.doesNotMatch(log, /9000066666/);
    await shot(eoA, 'b10-05-institution-notice-log', true);
    // The officer proposes a hall in the drawer; after the sweep the approver (not the officer) is told.
    await open(eoA, '/temple/institutions/new-hall');
    await submit(eoA, 'form[data-form="hall-propose"]', { code: 'B10UI', name: 'Synthetic second hall', capacity: '150', tariff: '8000' });
    assert.equal((await sweep(eoA)).status, 200);
    await open(approverA, '/temple/notices/institutions');
    assert.ok(await approverA.$('[data-institutional-notices] [data-notification^="hall_proposed:"][data-notification$=":unread"]'), 'work waiting for the approver');
    await open(eoA, '/temple/notices/institutions');
    assert.equal(await eoA.$('[data-institutional-notices] [data-notification^="hall_proposed:"]'), null, 'the proposer is not asked');
    await shot(approverA, 'b10-06-approver-inbox', true);
  });

  await check('M19-02 media: upload in the publication drawer, staff download, public download only after an independent publish; temple B refused', async () => {
    const created = await api(eoA, '/v1/institutional/publications', { requestKey: 'b10-pub-' + Date.now(), title: 'Synthetic sthala purana', kind: 'book', language: 'kn', author: 'Synthetic Author', summary: 'The temple history as a short booklet' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const pub = created.body.publication;
    state.pub = pub.id;
    const file = `${out}/synthetic-booklet.pdf`;
    writeFileSync(file, Buffer.concat([Buffer.from('%PDF-1.7\n% synthetic booklet\n'), Buffer.alloc(3000, 0x20), Buffer.from('\n%%EOF\n')]));
    await open(eoA, '/temple/institutions/publication/' + pub.id);
    await eoA.waitForSelector('form[data-media-upload] input[type=file]');
    await (await eoA.$('form[data-media-upload] input[type=file]')).uploadFile(file);
    await shot(eoA, 'b10-07-media-upload-form', true);
    await Promise.all([eoA.waitForNavigation({ waitUntil: 'load' }), eoA.click('form[data-media-upload] button[type=submit]')]);
    await eoA.waitForSelector('[data-media-stored]');
    await shot(eoA, 'b10-08-media-stored', true);
    const dl = await eoA.evaluate(async id => { const r = await fetch('/temple/institutions/publication/' + id + '/media'); return { status: r.status, disposition: r.headers.get('content-disposition'), size: (await r.arrayBuffer()).byteLength }; }, pub.id);
    assert.equal(dl.status, 200); assert.match(dl.disposition, /^attachment/); assert.ok(dl.size > 3000);
    const b = await eoB.evaluate(async id => (await fetch('/temple/institutions/publication/' + id + '/media')).status, pub.id);
    assert.equal(b, 403);
    // Permission, clearing by a different approver, card by the officer, publish by the approver (all through the drawers' endpoints).
    assert.equal((await api(eoA, '/v1/institutional/publications/rights', { publication: pub.id, basis: 'temple-authored', holder: 'Synthetic Temple Trust', evidenceRef: 'SYN-PERM-UI', grantedOn: today, expiresOn: plusDays(300) })).status, 200);
    await open(approverA, '/temple/institutions/publication/' + pub.id);
    await submit(approverA, 'form[data-form="publication-clear"]', { reason: 'Temple authored; permission on file' });
    const card = await api(eoA, '/v1/institutional/cards', { requestKey: 'b10-crd-' + Date.now(), source: { kind: 'publication', id: pub.id }, title_kn: 'ಸ್ಥಳ ಪುರಾಣ', summary_kn: 'ದೇವಾಲಯದ ಇತಿಹಾಸದ ಸಂಕ್ಷಿಪ್ತ ಪುಸ್ತಕ', title_en: 'Sthala purana', summary_en: 'A short booklet of the temple history' });
    assert.equal(card.status, 201, JSON.stringify(card.body));
    const code = (await getJson(eoA, '/v1/institutional')).body.temple.registryCode;
    const before = await (await fetch(base + '/v1/public/institutions/media/' + card.body.card.id)).status;
    assert.equal(before, 404, 'nothing public before publishing');
    assert.equal((await api(approverA, '/v1/institutional/cards/publish', { card: card.body.card.id })).status, 200);
    const pubPage = await browser.newPage();
    await pubPage.goto(base + '/temples/' + encodeURIComponent(code) + '/institutions?lang=en', { waitUntil: 'load' });
    assert.ok(await pubPage.$('[data-public-media]'), 'public download link');
    await shot(pubPage, 'b10-09-public-download', true);
    const anon = await fetch(base + '/v1/public/institutions/media/' + card.body.card.id);
    assert.equal(anon.status, 200); assert.match(anon.headers.get('content-disposition') ?? '', /^attachment/);
  });
} finally {
  await browser.close();
  demo.kill();
}
console.log(JSON.stringify({ results, shots: shotsTaken.length, pageErrors: errors }, null, 1));
if (results.some(r => !r.ok) || errors.length) process.exit(1);

// Chrome journeys for pre-GCP batch 9 (Festival Control extensions: M13-01, M13-02, M13-03) against its own local demo (synthetic roster; festival
// seed for temples A and B; isolated development only, port 8131 by default). Outside systems are simulators: SMS outbox, public address, UPI
// reference, gate-counter feed (dev/festival-feed-sim.ts) and agency referral.
//   M13-01 the control room records a devotee's SMS consent and texts a notice drafted by the officer; routine public-address announcement approved
//          by a second person, emergency plays at once; the officer drafts a price list, cannot approve it, a different approver does; a cashier on a
//          counter shift sells (cash and simulated UPI), asks to void one sale that the control room voids; the counter closes and the cashier's
//          declared cash shows a difference the control room accepts; a gate-counter feed is registered (key shown once) and the simulator posts
//          readings with a gap; occupancy shows on the page.
//   M13-02 a plan dated from an approved utsava calendar; a revised calendar moves the festival; the control room's scan opens a review; the officer
//          realigns the plan, which goes back to draft.
//   M13-03 the officer prepares a forecast (default share without history; actual from the day's counts); the control room refers an incident to an
//          agency (a summary with a phone number is refused), simulates the acknowledgement and closes it with an outcome.
//   Temple B is refused temple A's page and actions; the Ministry sees counts only; the FV rules are listed for the registry operator.
// Usage: node dev/browser/festival-ext-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8131; OUT default /tmp/festival-ext-shots)
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { promisify } from 'node:util';
import puppeteer from 'puppeteer-core';
import { utsavaProposal } from '../rituals-fixtures.ts';

const port = Number(process.env.UI_PORT ?? 8131), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/festival-ext-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_FESTIVAL_SEED: 'local' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.stack ?? e.message).slice(0, 900) }); } };
{
  let healthy = false;
  for (let i = 0; i < 160 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(250); }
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
const formSel = n => `${D} form[data-form="${n}"]`;
const submitIn = async (page, formName) => { await page.click(`${formSel(formName)} button[type=submit]`); await wait(1300); };
const fill = async (page, formName, values) => { for (const [k, v] of Object.entries(values)) { const sel = `${formSel(formName)} [name="${k}"]`; await page.$eval(sel, el => { el.value = ''; }); await page.type(sel, String(v)); } };
const setValue = (page, formName, name, value) => page.$eval(`${formSel(formName)} [name="${name}"]`, (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, value);
const pick = async (page, formName, name, prefix) => {
  const sel = `${formSel(formName)} [name="${name}"]`;
  const value = await page.$$eval(sel + ' option', (os, p) => os.map(o => o.value).find(v => v === p || v.startsWith(p + '|')), prefix);
  assert.ok(value, `option ${prefix} in ${name}`);
  await page.select(sel, value);
};
const formError = (page, formName) => page.$eval(`${formSel(formName)} [data-form-error]`, el => el.textContent.trim());
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, body);
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const status = (page, path) => page.evaluate(async p => (await fetch(p)).status, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const day = n => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);
const state = {};
const F = n => `form[data-form="${n}"]`;
const fillF = async (page, name, values) => {
  for (const [k, v] of Object.entries(values)) {
    const sel = `${F(name)} [name="${k}"]`;
    const tag = await page.$eval(sel, el => el.tagName);
    if (tag === 'SELECT') await page.select(sel, v); else await page.$eval(sel, (el, value) => { el.value = value; }, String(v));
  }
};
const submitF = async (page, name, values = {}, nth = 0) => {
  await fillF(page, name, values);
  const forms = await page.$$(F(name));
  assert.ok(forms[nth], 'form ' + name + ' #' + nth);
  await (await forms[nth].$('button[type=submit]')).click(); await wait(1500);
};
const errorOf = (page, name) => page.$eval(`${F(name)} [data-form-error]`, el => el.textContent.trim()).catch(() => '');
const attr = (page, sel, a) => page.$$eval(sel, (els, a) => els.map(e => e.getAttribute(a)), a);
const ext = id => '/temple/festival-extensions/' + id;

try {
  const officer = await person('demo', 'executive-officer@temple-a');
  const selfApprover = await person('demo', 'appointed-administrator@temple-a');
  const approver = await person('demo-tariff-approver', 'appointed-administrator@temple-a');
  const control = await person('demo-festival-control', 'module-supervisor@temple-a');
  const cashier = await person('demo-second-marshal', 'crowd-worker@temple-a');
  const controlB = await person('demo-festival-control', 'module-supervisor@temple-b');
  const live = (await getJson(control, '/v1/festival')).body.festivals.find(f => f.code === 'RATHA-DEMO');
  assert.ok(live, 'seeded live festival');
  state.live = live.id;

  await check('M13-01 devotee updates: consent at the control room; the officer drafts a notice, the control room (not the drafter) texts it to consenting devotees', async () => {
    await open(control, '/temple/festivals/' + state.live);
    const link = await control.$eval('[data-festival-extensions]', a => a.getAttribute('href')).catch(() => null);
    assert.equal(link, ext(state.live));
    await open(control, ext(state.live));
    await control.waitForSelector(F('festival-consent'));
    await shot(control, '01-extensions-page', true);
    await control.$eval(`${F('festival-consent')} [name=consent]`, el => { el.checked = true; });
    await submitF(control, 'festival-consent', { phone: '9876500011' });
    await control.$eval(`${F('festival-consent')} [name=consent]`, el => { el.checked = true; }).catch(() => undefined);
    await open(control, ext(state.live));
    await control.$eval(`${F('festival-consent')} [name=consent]`, el => { el.checked = true; });
    await submitF(control, 'festival-consent', { phone: '9876500012' });
    const n = (await api(officer, '/v1/festival/notices', { festival: state.live, requestKey: 'b9-ui-ntc-' + Date.now(), topic: 'WATER', title_kn: 'ಕುಡಿಯುವ ನೀರು', body_kn: 'ಕುಡಿಯುವ ನೀರಿನ ವ್ಯವಸ್ಥೆ ಲಭ್ಯವಿದೆ.', title_en: 'Drinking water', body_en: 'Drinking water points are open at every gate.' })).body.notice;
    assert.equal((await api(control, '/v1/festival/notices/publish', { notice: n.id })).status, 200);
    await open(control, ext(state.live));
    assert.equal(await control.$eval('[data-consents]', el => el.dataset.consents), '2');
    const rows = await control.$$eval('[data-current-notices] tr', trs => trs.map(t => t.textContent));
    const idx = (await control.$$(F('festival-broadcast'))).length;
    assert.ok(idx >= 1, 'a broadcast form for the officer\'s notice; rows ' + rows.join(' | '));
    // The WATER notice row: find the form whose row mentions WATER.
    const nth = await control.$$eval(F('festival-broadcast'), fs => fs.findIndex(f => f.closest('tr')?.textContent.includes('WATER')));
    await submitF(control, 'festival-broadcast', {}, nth);
    await open(control, ext(state.live));
    assert.ok((await attr(control, '[data-broadcast]', 'data-broadcast')).includes('WATER:sent'));
    assert.ok((await attr(control, '[data-broadcast-queued]', 'data-broadcast-queued')).some(x => x.endsWith(':2')));
    // The seeded PARKING notice was drafted by the control room: it cannot send it.
    assert.ok((await attr(control, '[data-broadcast]', 'data-broadcast')).includes('PARKING:not-sent'));
    await shot(control, '02-devotee-broadcast', true);
  });

  await check('M13-01 public address: routine announcement waits for a second person; emergency plays at once (simulator)', async () => {
    await open(control, ext(state.live));
    await submitF(control, 'festival-pa', { zones: 'GATE-E,MANTAPA', priority: 'routine', text_kn: 'ದಯವಿಟ್ಟು ಸಾಲಿನಲ್ಲಿ ನಿಲ್ಲಿ.', text_en: 'Please keep to the queue.', reason: 'Queue discipline at the east gate' });
    await open(control, ext(state.live));
    const pa = await attr(control, '[data-pa]', 'data-pa');
    assert.ok(pa.some(x => x.endsWith(':awaiting-approval')), pa.join(' '));
    assert.equal(await control.$(F('festival-pa-decide')), null, 'the drafter has no decision form');
    await open(officer, ext(state.live));
    await submitF(officer, 'festival-pa-decide', { decision: 'approve', note: 'Approved for the east gate' });
    await open(control, ext(state.live));
    await submitF(control, 'festival-pa', { zones: 'CAR-ST', priority: 'emergency', text_kn: 'ಮಗು ಕಾಣೆಯಾಗಿದೆ, ಸಹಾಯ ಕೇಂದ್ರಕ್ಕೆ ಬನ್ನಿ.', text_en: 'A child is missing; please come to the help desk.', reason: 'Lost child near the car street' });
    await open(control, ext(state.live));
    const after = await attr(control, '[data-pa]', 'data-pa');
    assert.equal(after.filter(x => x.endsWith(':played')).length, 2, after.join(' '));
    assert.ok((await attr(control, '[data-pa-play]', 'data-pa-play')).some(x => x.includes(':CAR-ST:played')));
    await shot(control, '03-public-address', true);
  });

  await check('M13-01 counter sales: price list approved by a different person; a cashier on shift sells; void decided by the control room; close with a difference accepted', async () => {
    await open(officer, ext(state.live));
    await submitF(officer, 'festival-prices', { items: 'DARSHAN|Special darshan|ticket|100\nLADDU|Laddu prasada|ticket|25' });
    await open(selfApprover, ext(state.live));
    assert.equal(await selfApprover.$(F('festival-prices-decide')), null, 'the drafter (same person) cannot approve');
    await open(approver, ext(state.live));
    await submitF(approver, 'festival-prices-decide', { decision: 'approve', note: 'Prices as agreed by the committee' });
    await open(approver, ext(state.live));
    assert.ok((await attr(approver, '[data-price-list]', 'data-price-list')).includes('1:approved'));
    // The control room opens the extra ticket counter and rosters the cashier there; the cashier checks in.
    const f = (await getJson(control, '/v1/festival/detail?id=' + state.live)).body.festival;
    assert.equal((await api(control, '/v1/festival/counters', { festival: state.live, counter: 'EXTRA-1', direction: 'open', version: f.version })).status, 200);
    const now = new Date(Date.now() + 330 * 60_000), hh = now.getUTCHours();
    const sh = await api(control, '/v1/festival/shifts', { festival: state.live, requestKey: 'b9-ui-shf-' + Date.now(), day: day(0), start: String(hh).padStart(2, '0') + ':00', end: hh >= 22 ? '23:59' : String(hh + 2).padStart(2, '0') + ':00', postKind: 'counter', postRef: 'EXTRA-1', staffKind: 'crowd-worker', headcount: 1 });
    assert.equal(sh.status, 201, JSON.stringify(sh.body));
    assert.equal((await api(control, '/v1/festival/shifts/assign', { shift: sh.body.shift.id, person: 'demo-second-marshal' })).status, 200);
    assert.equal((await api(cashier, '/v1/festival/shifts/attend', { shift: sh.body.shift.id, direction: 'in' })).status, 200);
    await open(cashier, ext(state.live));
    await submitF(cashier, 'festival-sale', { item: 'DARSHAN', quantity: '2', mode: 'cash' });
    await open(cashier, ext(state.live));
    await submitF(cashier, 'festival-sale', { item: 'LADDU', quantity: '1', mode: 'upi-sim' });
    await open(cashier, ext(state.live));
    const sales = await attr(cashier, '[data-sale]', 'data-sale');
    assert.equal(sales.filter(x => x.endsWith(':completed')).length, 2, sales.join(' '));
    await shot(cashier, '04-cashier-sales', true);
    const voidAt = await cashier.$$eval(F('festival-void'), fs => fs.findIndex(f => f.closest('tr')?.textContent.includes('Laddu')));
    await submitF(cashier, 'festival-void', { reason: 'Devotee changed their mind' }, voidAt);
    await open(control, ext(state.live));
    await submitF(control, 'festival-void-decide', { decision: 'approve' });
    await open(control, ext(state.live));
    assert.ok((await attr(control, '[data-sale]', 'data-sale')).some(x => x.endsWith(':voided')));
    // The control room closes the counter; the cashier declares ₹150 against ₹200 cash; the control room accepts the difference.
    const f2 = (await getJson(control, '/v1/festival/detail?id=' + state.live)).body.festival;
    assert.equal((await api(control, '/v1/festival/counters', { festival: state.live, counter: 'EXTRA-1', direction: 'close', version: f2.version })).status, 200);
    await open(cashier, ext(state.live));
    await submitF(cashier, 'festival-close', { declaredCash: '150' });
    await open(control, ext(state.live));
    assert.ok((await attr(control, '[data-close]', 'data-close')).includes('EXTRA-1:variance-pending:-5000'), (await attr(control, '[data-close]', 'data-close')).join(' '));
    await submitF(control, 'festival-close-accept', { note: 'Short by fifty; noted in the counter register' });
    await open(control, ext(state.live));
    assert.ok((await attr(control, '[data-close]', 'data-close')).includes('EXTRA-1:variance-accepted:-5000'));
    assert.ok(await control.$('[data-festival-journal]'));
    await shot(control, '05-sales-close-journal', true);
  });

  await check('M13-01 attendance feed: key shown once; simulator readings (with a gap) raise occupancy; a bad key is refused', async () => {
    await open(control, ext(state.live));
    await control.$eval('form[data-feed-register] [name=code]', el => { el.value = 'GC-EAST'; });
    await control.select('form[data-feed-register] [name=zone]', 'GATE-E');
    await control.click('form[data-feed-register] button[type=submit]');
    await control.waitForSelector('[data-feed-registered="GC-EAST"]', { visible: true });
    const text = await control.$eval('[data-feed-key]', el => el.textContent);
    const token = text.match(/fvf_[A-Za-z0-9_-]{32}/)[0];
    await shot(control, '06-feed-key-once');
    const run = await promisify(execFile)('node', ['dev/festival-feed-sim.ts', '--base', base, '--batches', '2', '--size', '3', '--skip', '2'], { env: { ...process.env, FEED_KEY: token } });
    const lines = run.stdout.trim().split('\n').map(l => JSON.parse(l));
    assert.ok(lines.every(l => l.status === 200), run.stdout);
    const bad = await fetch(base + '/v1/festival/feed/readings', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer fvf_' + 'x'.repeat(32) }, body: JSON.stringify({ readings: [{ seq: 1, at: new Date().toISOString(), entries: 1, exits: 0 }] }) });
    assert.equal(bad.status, 401);
    await open(control, ext(state.live));
    const occ = await attr(control, '[data-feed-occupancy]', 'data-feed-occupancy');
    assert.ok(occ.some(x => x.startsWith('GC-EAST:') && Number(x.split(':')[1]) > 0), occ.join(' '));
    assert.ok((await attr(control, '[data-feed-gaps]', 'data-feed-gaps')).some(x => x.startsWith('GC-EAST:') && Number(x.split(':')[1]) > 0));
    assert.ok(!(await control.content()).includes(token), 'the key is not shown again');
    await shot(control, '07-feed-occupancy', true);
  });

  await check('M13-03 forecast: prepared by the officer from history (default share here) with the day\'s actual alongside', async () => {
    await open(officer, ext(state.live));
    await submitF(officer, 'festival-forecast', { note: 'Before the evening procession' });
    await open(officer, ext(state.live));
    assert.match(await officer.$eval('[data-forecast-current]', el => el.dataset.forecastCurrent), /\/1$|:1$/);
    const rows = await attr(officer, '[data-forecast]', 'data-forecast');
    assert.ok(rows.some(x => x.includes(':GATE-E:') && x.endsWith(':default')), rows.join(' '));
    assert.ok((await attr(officer, '[data-forecast-actual]', 'data-forecast-actual')).some(x => x.startsWith('GATE-E:')));
    await shot(officer, '08-forecast', true);
  });

  await check('M13-03 referral: personal data in the summary is refused; sent through the simulator, acknowledged and closed with an outcome', async () => {
    await api(control, '/v1/festival/incidents', { festival: state.live, requestKey: 'b9-ui-inc-' + Date.now(), category: 'medical', severity: 'critical', zone: 'GATE-E', description: 'A devotee fainted at the east gate (synthetic)' });
    await open(control, ext(state.live));
    await submitF(control, 'festival-referral', { summary: 'Call the son on 9876543210' });
    assert.ok((await errorOf(control, 'festival-referral')).length > 0, 'refused with a message');
    await submitF(control, 'festival-referral', { summary: 'Adult devotee fainted near the east gate; conscious and breathing.' });
    await open(control, ext(state.live));
    const r = await attr(control, '[data-referral]', 'data-referral');
    assert.ok(r.some(x => x.endsWith(':sent')), r.join(' '));
    await submitF(control, 'festival-referral-sim');
    await open(control, ext(state.live));
    assert.ok((await attr(control, '[data-referral]', 'data-referral')).some(x => x.endsWith(':acknowledged')));
    await submitF(control, 'festival-referral-outcome', { note: 'Taken to the taluk hospital by the agency' });
    await open(control, ext(state.live));
    assert.ok((await attr(control, '[data-referral]', 'data-referral')).some(x => x.endsWith(':closed')));
    assert.ok(!(await control.content()).includes('9876543210'));
    await shot(control, '09-referrals', true);
  });

  await check('M13-02 calendar review: a revised utsava calendar moves the festival; the control room\'s scan opens a review; the officer realigns', async () => {
    const reviewer = await person('demo-catalogue-reviewer', process.env.CAT_ASSIGNMENT ?? 'catalogue-reviewer@syn-state@syn-dist-1');
    const today = day(0);
    const propose = async (offset) => {
      const s = await api(officer, '/v1/rituals/sources', { ...utsavaProposal(today, 'b9-ui-uts-' + offset + '-' + Date.now(), offset), edition: 'SYN-UTS-B9-' + offset });
      assert.equal(s.status, 201, JSON.stringify(s.body));
      const d = await api(reviewer, '/v1/rituals/sources/decide', { source: s.body.source.id, decision: 'approve', note: 'Synthetic decision on the fixture calendar' });
      assert.equal(d.status, 200, JSON.stringify(d.body));
      await wait(1100);
      return s.body.source;
    };
    const v1 = await propose(5);
    const entry = v1.entries.find(e => e.festival === 'Brahmotsava (synthetic)');
    const days = v1.entries.filter(e => e.festival === 'Brahmotsava (synthetic)').map(e => e.day).sort();
    const c = await api(officer, '/v1/festival/plans', { requestKey: 'b9-ui-fes-' + Date.now(), code: 'BRAHMA-B9', name: 'Synthetic Brahmotsava (batch 9)', startDay: days[0], endDay: days[days.length - 1], utsavaSource: v1.id, utsavaEntry: entry.ref, reason: 'Dated from the temple utsava calendar' });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    state.cal = c.body.festival.id;
    await propose(7);
    await open(control, ext(state.cal));
    await submitF(control, 'festival-calendar-scan');
    await open(officer, ext(state.cal));
    const rv = await attr(officer, '[data-calendar-review]', 'data-calendar-review');
    assert.ok(rv.some(x => x.endsWith(':open')), rv.join(' '));
    assert.ok((await attr(officer, '[data-finding]', 'data-finding')).includes('moved'));
    await shot(officer, '10-calendar-review-open', true);
    await submitF(officer, 'festival-calendar-resolve', { action: 'realign', shiftDays: '2', reason: 'Following the revised temple calendar' });
    await open(officer, ext(state.cal));
    assert.ok((await attr(officer, '[data-calendar-review]', 'data-calendar-review')).some(x => x.endsWith(':resolved')));
    const moved = (await getJson(officer, '/v1/festival/detail?id=' + state.cal)).body.festival;
    assert.equal(moved.startDay, new Date(Date.parse(days[0] + 'T00:00:00Z') + 2 * 86_400_000).toISOString().slice(0, 10));
    await shot(officer, '11-calendar-realigned', true);
  });

  await check('Temple isolation: temple B is refused temple A\'s extension page and actions', async () => {
    const st = await status(controlB, ext(state.live));
    assert.ok([403, 404].includes(st), String(st));
    assert.equal((await api(controlB, '/v1/festival/sales', { festival: state.live, requestKey: 'b9-ui-x-' + Date.now(), counter: 'EXTRA-1', item: 'DARSHAN', quantity: 1, mode: 'cash' })).status, 403);
    assert.equal((await api(controlB, '/v1/festival/forecasts', { festival: state.live, requestKey: 'b9-ui-x2-' + Date.now() })).status, 403);
  });

  await check('Ministry: district 1 sees counts only (no text, numbers or names); the registry operator sees FV-1 … FV-7 pending', async () => {
    const d1 = await person('demo', 'jurisdiction-reviewer@state@dist-1');
    await open(d1, '/ministry/festival-extensions');
    const m = await attr(d1, '[data-ministry-ext]', 'data-ministry-ext');
    assert.ok(m.some(x => x.startsWith('syn-temple-a') || x.includes(':')), m.join(' '));
    const html = await d1.content();
    for (const s of ['9876500011', '9876543210', 'fainted', 'Drinking water points']) assert.ok(!html.includes(s), s);
    await shot(d1, '12-ministry-counts', true);
    const op = await person('demo-registry-operator', 'registry-operator@syn-state');
    await open(op, '/ministry/festival-extensions?jurisdiction=syn-dist-1');
    const rules = await attr(op, '[data-fv-rule]', 'data-fv-rule');
    assert.equal(rules.length, 7, rules.join(' ')); assert.ok(rules.every(x => x.endsWith(':pending')));
    await shot(op, '13-ministry-fv-rules', true);
  });

  await check('Audit trail on the page lists allowed and refused steps', async () => {
    await open(control, ext(state.live));
    const ev = await control.$$eval('[data-extension-events] tr', trs => trs.map(t => t.textContent));
    // The trail shows the latest 80 events of the festival and its records, page reads left out.
    for (const a of ['festival.devotee.consent', 'festival.notice.broadcast', 'festival.counter.void.decide', 'festival.feed.register', 'festival.forecast.prepare', 'festival.referral.create', 'festival.counter.close.accept']) assert.ok(ev.some(x => x.includes(a)), a + ' in ' + ev.length + ' rows');
    assert.ok(ev.some(x => x.includes('summary_has_personal_data')), 'refusal recorded');
  });
} finally {
  await browser.close().catch(() => {});
  demo.kill();
}
console.log(JSON.stringify({ results, shots: shotsTaken, pageErrors: errors }, null, 1));
if (results.some(r => !r.ok) || errors.length) process.exit(1);

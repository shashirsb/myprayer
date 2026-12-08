// Chrome journey for the calendar and ritual fulfilment (module 11) against its own local demo (synthetic roster, ritual seed for temples A
// and B; isolated development only): the ritual lead sees the seeded calendar (performed, overdue and cancelled rituals, a blackout day) →
// the executive officer declares a blackout day in the right drawer and is refused one on a day with rituals → the ritual lead schedules a
// weekly recurrence that skips the blackout and is refused a ritual on the blackout day → assigns a priest, is refused an overlapping
// assignment, assigns another priest → a retried assignment replays and racing assignments of one priest never overlap → the assigned
// priest sees only their own rituals and records the overdue one as performed → the ritual lead cancels one with a reason → the audit
// trail shows allowed and refused steps → temple B sees only its own calendar and is refused temple A's records and sevas → Ministry:
// district 1 reads both temples without priest identities and with no forms, district 2 is refused temple A → the seva catalogue page
// still renders. Screenshots go to OUT (default /tmp/rituals-shots).
// Usage: node dev/browser/rituals-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8099)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8099), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/rituals-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_RITUALS_SEED: 'local' }, stdio: 'ignore' });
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
const setValue = (page, formName, name, value) => page.$eval(`${D} form[data-form="${formName}"] [name="${name}"]`, (el, v) => { el.value = v; }, value);
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, body);
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
// IST calendar arithmetic (the demo runs on the real clock).
const istToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const day = n => new Date(Date.parse(istToday + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const weekday = d => String(new Date(d + 'T12:00:00Z').getUTCDay());
const state = {};

try {
  const lead = await person('demo', 'ritual-lead@temple-a');
  const officer = await person('demo', 'executive-officer@temple-a');
  const priest = await person('demo-priest', 'ritual-worker@temple-a');
  const second = await person('demo-second-priest', 'ritual-worker@temple-a');
  const leadB = await person('demo', 'ritual-lead@temple-b');

  await check('Seeded calendar for temple A: performed, overdue and cancelled rituals, a blackout day and the schedulable sevas', async () => {
    await open(lead, '/temple/rituals?from=' + day(-1));
    const rows = await lead.$$eval('[data-occurrence-status]', els => els.map(e => e.dataset.occurrenceStatus));
    assert.ok(rows.some(r => r.endsWith(':fulfilled')) && rows.some(r => r.endsWith(':cancelled')) && rows.some(r => r.endsWith(':overdue')), rows.join(' '));
    assert.ok(await lead.$('[data-ritual-overdue]'));
    assert.deepEqual(await lead.$$eval('[data-blackout-day]', els => els.map(e => e.dataset.blackoutDay)), [day(3) + ':grahana']);
    const sevas = await lead.$$eval('[data-seva-eligible]', els => els.map(e => e.dataset.sevaEligible));
    assert.ok(sevas.includes('Rudrabhisheka (synthetic):yes') && sevas.includes('Kalyanotsava (synthetic, awaiting review):seva_not_approved'), sevas.join(' '));
    assert.ok(await lead.$('[data-rituals-pending]'));
    await shot(lead, '01-calendar-seeded-temple-a', true);
  });

  await check('Blackout: the executive officer declares a day in the right drawer; a day with rituals is refused', async () => {
    await open(officer, '/temple/rituals');
    await officer.click('[data-blackouts]');
    await officer.waitForSelector(`${D} form[data-form="blackout-declare"]`, { visible: true });
    await setValue(officer, 'blackout-declare', 'day', day(10));
    await officer.select(`${D} form[data-form="blackout-declare"] [name=category]`, 'festival-closure');
    await fill(officer, 'blackout-declare', { reason: 'Brahmotsava closure for regular sevas (synthetic)' });
    await shot(officer, '02-blackout-drawer-filled');
    await submitIn(officer, 'blackout-declare');
    await officer.waitForSelector(`${D} [data-blackout-list]`, { visible: true });
    assert.ok((await officer.$$eval(`${D} [data-blackout-list] tbody tr`, els => els.map(e => e.textContent))).some(t => t.includes(day(10))));
    await shot(officer, '03-blackout-declared');
    await setValue(officer, 'blackout-declare', 'day', day(1));
    await fill(officer, 'blackout-declare', { reason: 'Attempt on a day with rituals (synthetic)' });
    await submitIn(officer, 'blackout-declare');
    assert.match(await formError(officer, 'blackout-declare'), /still scheduled/);
    await shot(officer, '04-blackout-refused-rituals-scheduled');
    // The ritual lead has no blackout form.
    await open(lead, '/temple/rituals/blackouts');
    assert.equal(await lead.$(`${D} form[data-form="blackout-declare"]`), null);
  });

  await check('Weekly recurrence in IST skips the blackout day; a ritual on the blackout day is refused', async () => {
    await open(lead, '/temple/rituals');
    await lead.click('[data-new-ritual]');
    await lead.waitForSelector(`${D} form[data-form="ritual-schedule"]`, { visible: true });
    const sevaId = await lead.$eval(`${D} form[data-form="ritual-schedule"] [name=seva]`, (el) => [...el.options].find(o => o.textContent.startsWith('Rudrabhisheka')).value);
    await lead.select(`${D} form[data-form="ritual-schedule"] [name=seva]`, sevaId);
    await setValue(lead, 'ritual-schedule', 'date', day(8));
    await setValue(lead, 'ritual-schedule', 'start', '06:30');
    await fill(lead, 'ritual-schedule', { durationMinutes: '45', location: 'Garbhagriha' });
    await lead.select(`${D} form[data-form="ritual-schedule"] [name=repeat]`, 'weekly');
    await setValue(lead, 'ritual-schedule', 'until', day(24));
    for (const w of new Set([weekday(day(8)), weekday(day(10))])) await lead.click(`${D} form[data-form="ritual-schedule"] input[name="weekdays[]"][value="${w}"]`);
    await shot(lead, '05-schedule-drawer-weekly');
    await submitIn(lead, 'ritual-schedule');
    await lead.waitForSelector(`${D} [data-series-detail]`, { visible: true });
    const [, count, skipped] = (await lead.$eval(`${D} [data-series-detail]`, el => el.dataset.seriesDetail)).split(':');
    assert.equal(skipped, '1'); assert.ok(Number(count) >= 4, count);
    assert.match(await lead.$eval(`${D} [data-series-skipped]`, el => el.textContent), new RegExp(day(10)));
    state.seriesUrl = await lead.evaluate(() => location.pathname);
    state.first = await lead.$eval(`${D} [data-series-occurrences] a[data-occurrence]`, el => el.getAttribute('href'));
    await shot(lead, '06-series-blackout-skipped');
    await open(lead, '/temple/rituals/new');
    await lead.waitForSelector(`${D} form[data-form="ritual-schedule"]`, { visible: true });
    await setValue(lead, 'ritual-schedule', 'date', day(10));
    await setValue(lead, 'ritual-schedule', 'start', '05:00');
    await submitIn(lead, 'ritual-schedule');
    assert.match(await formError(lead, 'ritual-schedule'), /blackout day/);
    await shot(lead, '07-blackout-day-refused');
  });

  await check('Priest assignment in the drawer; an overlapping assignment of the same priest is refused; another priest is assigned', async () => {
    await open(lead, state.first);
    await lead.waitForSelector(`${D} form[data-form="ritual-assign"]`, { visible: true });
    await lead.select(`${D} form[data-form="ritual-assign"] [name=priest]`, 'demo-priest');
    await shot(lead, '08-assign-drawer');
    await submitIn(lead, 'ritual-assign');
    await lead.waitForSelector(`${D} [data-occurrence-detail$=":scheduled:demo-priest"]`, { visible: true });
    state.firstId = state.first.split('/').pop();
    await shot(lead, '09-priest-assigned');
    // A different seva overlapping 06:30–07:15 on the same day.
    const sevas = (await getJson(lead, '/v1/rituals')).body.sevas;
    const archane = sevas.find(s => s.name.startsWith('Sahasranama')).id;
    const overlapping = await api(lead, '/v1/rituals/occurrences', { requestKey: 'rit-ui-overlap-0001', seva: archane, date: day(8), start: '06:45', durationMinutes: '30' });
    assert.equal(overlapping.status, 201);
    state.overlapId = overlapping.body.occurrences[0].id;
    await open(lead, overlapping.body.drawerUrl);
    await lead.waitForSelector(`${D} form[data-form="ritual-assign"]`, { visible: true });
    await lead.select(`${D} form[data-form="ritual-assign"] [name=priest]`, 'demo-priest');
    await submitIn(lead, 'ritual-assign');
    assert.match(await formError(lead, 'ritual-assign'), /overlapping ritual/);
    await shot(lead, '10-overlap-refused');
    await lead.select(`${D} form[data-form="ritual-assign"] [name=priest]`, 'demo-second-priest');
    await submitIn(lead, 'ritual-assign');
    await lead.waitForSelector(`${D} [data-occurrence-detail$=":scheduled:demo-second-priest"]`, { visible: true });
  });

  await check('Retries replay; racing assignments of one priest never overlap', async () => {
    const body = { occurrence: state.firstId, priest: 'demo-second-priest', requestKey: 'asg-ui-retry-0001', reason: 'Swap for the retry check' };
    const r1 = await api(lead, '/v1/rituals/assign', body);
    assert.equal(r1.status, 409, 'the second priest already has the overlapping ritual: ' + JSON.stringify(r1.body));
    const sevas = (await getJson(lead, '/v1/rituals')).body.sevas;
    const rudra = sevas.find(s => s.name.startsWith('Rudrabhisheka')).id, archane = sevas.find(s => s.name.startsWith('Sahasranama')).id;
    const a = (await api(lead, '/v1/rituals/occurrences', { requestKey: 'rit-ui-race-0001', seva: rudra, date: day(12), start: '05:00', durationMinutes: '60' })).body.occurrences[0];
    const b = (await api(lead, '/v1/rituals/occurrences', { requestKey: 'rit-ui-race-0002', seva: archane, date: day(12), start: '05:30', durationMinutes: '30' })).body.occurrences[0];
    const raced = await lead.evaluate(async (ids) => Promise.all(ids.map((id, i) => fetch('/v1/rituals/assign', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ occurrence: id, priest: 'demo-priest', requestKey: 'asg-ui-race-000' + i }) }).then(async r => [r.status, (await r.json()).error ?? '']))), [a.id, b.id]);
    assert.deepEqual(raced.map(r => r[0]).sort(), [200, 409], JSON.stringify(raced));
    assert.equal(raced.find(r => r[0] === 409)[1], 'priest_unavailable');
    const again = await lead.evaluate(async (id) => (await fetch('/v1/rituals/assign', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ occurrence: id, priest: 'demo-priest', requestKey: 'asg-ui-race-0000' }) })).json(), a.id);
    assert.ok(again.replayed === true || again.error === 'priest_unavailable', JSON.stringify(again));
  });

  await check('The priest sees only their own rituals and records the overdue one as performed', async () => {
    await open(second, '/temple/rituals?from=' + day(-1));
    const mine = await second.$$eval('[data-occurrence-priest]', els => els.map(e => e.dataset.occurrencePriest.split(':').pop()));
    assert.ok(mine.length > 0 && mine.every(p => p === 'demo-second-priest'), mine.join(' '));
    assert.equal(await second.$('[data-new-ritual]'), null);
    await shot(second, '11-priest-own-calendar', true);
    const overdue = await second.$eval('[data-ritual-overdue] a[data-occurrence]', el => el.getAttribute('href'));
    await open(second, overdue);
    await second.waitForSelector(`${D} form[data-form="ritual-fulfil"]`, { visible: true });
    await fill(second, 'ritual-fulfil', { note: 'Performed late in the evening; register signed (synthetic)' });
    await shot(second, '12-fulfil-drawer');
    await submitIn(second, 'ritual-fulfil');
    await second.waitForSelector(`${D} [data-occurrence-detail*=":fulfilled:"]`, { visible: true });
    await shot(second, '13-fulfilled-by-priest');
    // Another priest's ritual is not visible to them.
    const res = await second.goto(base + state.first, { waitUntil: 'load' });
    assert.equal(res.status(), 403);
    // A ritual worker cannot schedule.
    const refused = await api(second, '/v1/rituals/occurrences', { requestKey: 'rit-ui-worker-0001', seva: state.firstId, date: day(5), start: '05:00' });
    assert.equal(refused.status, 403);
  });

  await check('The ritual lead cancels a ritual with a category and reason; the audit trail shows allowed and refused steps', async () => {
    await open(lead, '/temple/rituals/occurrences/' + state.overlapId);
    await lead.waitForSelector(`${D} form[data-form="ritual-cancel"]`, { visible: true });
    await lead.select(`${D} form[data-form="ritual-cancel"] [name=category]`, 'scheduled-in-error');
    await fill(lead, 'ritual-cancel', { reason: 'Archane moved to the evening (synthetic)' });
    await submitIn(lead, 'ritual-cancel');
    await lead.waitForSelector(`${D} [data-occurrence-detail*=":cancelled:"]`, { visible: true });
    const outcomes = await lead.$$eval(`${D} [data-event-outcome]`, els => els.map(e => e.dataset.eventOutcome));
    for (const o of ['ritual.series.create:allowed', 'ritual.occurrence.schedule:allowed', 'ritual.priest.assign:allowed', 'ritual.occurrence.cancel:allowed', 'ritual.priest.assign:refused:priest_unavailable']) {
      assert.ok(outcomes.includes(o), o + ' in ' + outcomes.join(' '));
    }
    await shot(lead, '14-cancelled-with-audit-trail', true);
  });

  await check('Temple B sees only its own calendar; temple A records and sevas are refused', async () => {
    await open(leadB, '/temple/rituals');
    const numbers = await leadB.$$eval('[data-occurrence]', els => els.map(e => e.dataset.occurrence));
    assert.ok(numbers.length > 0);
    const code = (await getJson(leadB, '/v1/rituals')).body.temple.registryCode;
    assert.ok(numbers.every(n => n.startsWith(code + '/')), numbers.join(' '));
    await shot(leadB, '15-temple-b-own-calendar');
    const res = await leadB.goto(base + state.first, { waitUntil: 'load' });
    assert.equal(res.status(), 403);
    const seva = (await getJson(lead, '/v1/rituals')).body.sevas[0].id;
    const foreign = await api(leadB, '/v1/rituals/occurrences', { requestKey: 'rit-ui-foreign-0001', seva, date: day(5), start: '05:00' });
    assert.deepEqual([foreign.status, foreign.body.error], [404, 'seva_not_found']);
    const assign = await api(leadB, '/v1/rituals/assign', { occurrence: state.firstId, priest: 'demo-priest', requestKey: 'asg-ui-foreign-0001', reason: 'Cross temple' });
    assert.equal(assign.status, 403);
  });

  await check('Ministry district 1 reads both temples without priest identities and without forms; district 2 is refused temple A', async () => {
    const m1 = await person('demo', 'jurisdiction-reviewer@state@dist-1');
    await open(m1, '/ministry/rituals');
    const rows = await m1.$$eval('[data-ministry-rituals]', els => els.map(e => e.dataset.ministryRituals));
    assert.deepEqual(rows.sort(), ['syn-temple-a', 'syn-temple-b']);
    await shot(m1, '16-ministry-district-1');
    await open(m1, '/ministry/rituals/temples/syn-temple-a');
    await m1.waitForSelector(`${D} [data-ministry-temple-rituals]`, { visible: true });
    const html = await m1.$eval(D, el => el.innerHTML);
    assert.ok(!/demo-priest|demo-second-priest|demo-operator/.test(html), 'no priest identities');
    assert.equal(await m1.$(`${D} form`), null, 'read only');
    assert.match(await m1.$eval(`${D} [data-ministry-temple-summary]`, el => el.dataset.ministryTempleSummary), /^\d+\|\d+\|\d+\|\d+\|\d+\|\d+$/);
    await shot(m1, '17-ministry-temple-a-read-only');
    const write = await api(m1, '/v1/rituals/blackouts', { requestKey: 'blk-ui-ministry-0001', day: day(20), category: 'other', reason: 'Ministry attempt' });
    assert.equal(write.status, 403);
    const m2 = await person('demo', 'jurisdiction-reviewer@state@dist-2');
    await open(m2, '/ministry/rituals');
    assert.ok(!(await m2.$$eval('[data-ministry-rituals]', els => els.map(e => e.dataset.ministryRituals))).includes('syn-temple-a'));
    const res = await m2.goto(base + '/ministry/rituals/temples/syn-temple-a', { waitUntil: 'load' });
    assert.equal(res.status(), 403);
    await shot(m2, '18-ministry-district-2-refused');
  });

  await check('Existing seva catalogue page still renders for the executive officer, and the overview links the calendar', async () => {
    const res = await officer.goto(base + '/temple/catalogue', { waitUntil: 'load' });
    assert.equal(res.status(), 200);
    await open(officer, '/temple');
    assert.ok(await officer.$('a[href="/temple/rituals"]'));
    await shot(officer, '19-temple-overview-with-calendar');
  });
} finally {
  await browser.close();
  demo.kill();
}
console.log(JSON.stringify({ results, shots: shotsTaken, pageErrors: errors }, null, 1));
if (results.some(r => !r.ok) || errors.length) process.exit(1);

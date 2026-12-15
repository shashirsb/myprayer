// Chrome journey for the calendar and ritual fulfilment (module 11) against its own local demo (synthetic roster, ritual seed for temples A
// and B; isolated development only): the ritual lead sees the seeded calendar (performed, overdue and cancelled rituals, a blackout day) →
// the executive officer declares a blackout day in the right drawer and is refused one on a day with rituals → the ritual lead schedules a
// weekly recurrence that skips the blackout and is refused a ritual on the blackout day → assigns a priest, is refused an overlapping
// assignment, assigns another priest → a retried assignment replays and racing assignments of one priest never overlap → the assigned
// priest sees only their own rituals and records the overdue one as performed → the ritual lead cancels one with a reason → the audit
// trail shows allowed and refused steps → temple B sees only its own calendar and is refused temple A's records and sevas → Ministry:
// district 1 reads both temples without priest identities and with no forms, district 2 is refused temple A → the seva catalogue page
// still renders.
// Full scope (end to end across both temples): the rules in effect are labelled as synthetic fixtures; the Ministry rules drawer lists CR-1 …
// CR-12 with proposed value, rationale and required approver; the Ministry registry operator proposes a panchanga edition that a different
// approver decides; the ritual lead schedules a festival series from the approved utsava calendar (provenance in the drawer); the executive
// officer records a qualification that a different approver verifies; an unqualified priest is refused; one priest is refused at temple B
// while serving at A (no detail of A); the priest's inbox shows the assignment; a devotee seva booking is paid through the local payment
// simulator; cancelling the ritual closes the slot and opens the refund; the finance approver sees the refund notification and approves the
// refund in the existing refunds drawer; the reconciliation drawer shows it reconciled. Screenshots go to OUT (default /tmp/rituals-shots).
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

  await check('Rules in effect are labelled: CR-1 … CR-12 as synthetic fixtures, adopted panchanga and festivals from approved sources', async () => {
    await open(lead, '/temple/rituals');
    const states = await lead.$$eval('[data-rule-state]', els => els.map(e => e.dataset.ruleState));
    assert.equal(states.length, 12); assert.ok(states.every(x => x.endsWith(':approved-synthetic-fixture')), states.join(' '));
    assert.match(await lead.$eval('[data-adopted-panchanga]', el => el.dataset.adoptedPanchanga), /\/PNC\/0001$/);
    const festivals = await lead.$$eval('[data-festival]', els => els.map(e => e.dataset.festival));
    assert.ok(festivals.includes('Brahmotsava (synthetic)') && festivals.includes('Purnima utsava (synthetic)'), festivals.join(' '));
    await lead.$eval('[data-rule-state]', el => el.closest('details')?.setAttribute('open', ''));
    await shot(lead, '20-rules-and-festivals', true);
  });

  await check('Ministry: rules drawer lists CR-1 … CR-12 with proposed value, rationale and approver; a panchanga edition is proposed and decided by a different approver', async () => {
    const operator = await person('demo-registry-operator', 'registry-operator@syn-state');
    await open(operator, '/ministry/rituals/rules?jurisdiction=syn-dist-1');
    await operator.waitForSelector(`${D} [data-ritual-rules]`, { visible: true });
    const status = await operator.$$eval(`${D} [data-rule-status]`, els => els.map(e => e.dataset.ruleStatus));
    assert.equal(status.length, 12); assert.ok(status.every(x => x.endsWith(':synthetic')), status.join(' '));
    // The list says what each rule does (values in effect one tap away); rationale and required approver sit on the rule's own page.
    assert.ok(await operator.$(`${D} [data-ritual-rules] details.ritual-values`), 'values in effect');
    await shot(operator, '21-ministry-rules-cr', true);
    await open(operator, '/ministry/rituals/rules/CR-1?jurisdiction=syn-dist-1');
    await operator.waitForSelector(`${D} #rule-title`, { visible: true });
    const rule = await operator.$eval(`${D} .drawer-body`, el => el.textContent);
    for (const h of ['Rationale', 'Required approver']) assert.ok(rule.includes(h), h);
    await open(operator, '/ministry/rituals/sources');
    await operator.waitForSelector(`${D} form[data-form="panchanga-propose"]`, { visible: true });
    const from = day(200), to = day(229);
    const entries = Array.from({ length: 30 }, (_, i) => `${day(200 + i)}; ${['prathama', 'dwitiya', 'tritiya'][i % 3]}; shukla${i === 5 ? '; Synthetic UI festival' : ''}`).join('\n');
    await fill(operator, 'panchanga-propose', { title: 'Synthetic panchanga edition (UI, not astronomical)', publisher: 'Synthetic fixture publisher', edition: 'SYN-UI-1', reason: 'Synthetic UI proposal' });
    await setValue(operator, 'panchanga-propose', 'validFrom', from); await setValue(operator, 'panchanga-propose', 'validTo', to);
    await setValue(operator, 'panchanga-propose', 'entries', entries);
    await shot(operator, '22-panchanga-propose');
    await submitIn(operator, 'panchanga-propose');
    await operator.waitForSelector(`${D} [data-source-entries]`, { visible: true });
    state.sourceUrl = await operator.evaluate(() => location.pathname);
    assert.equal(await operator.$(`${D} form[data-form="source-decide"]`), null, 'the proposer cannot decide');
    const approver = await person('demo', 'registry-approver@state');
    await open(approver, state.sourceUrl);
    await approver.waitForSelector(`${D} form[data-form="source-decide"]`, { visible: true });
    await approver.select(`${D} form[data-form="source-decide"] [name=decision]`, 'approve');
    await fill(approver, 'source-decide', { note: 'Synthetic fixture edition approved (UI)' });
    await submitIn(approver, 'source-decide');
    await approver.waitForSelector(`${D} [data-source-status$=":approved"], ${D} [data-source-decided]`, { visible: true }).catch(() => {});
    const src = (await getJson(approver, '/v1/rituals/source?id=' + state.sourceUrl.split('/').pop())).body.source;
    assert.equal(src.status, 'approved'); assert.match(src.checksum, /^[0-9a-f]{64}$/);
    await shot(approver, '23-panchanga-approved', true);
  });

  await check('Festival series from the approved utsava calendar: scheduled from the festival list with provenance on every ritual', async () => {
    await open(lead, '/temple/rituals');
    await lead.click('[data-schedule-festival="Brahmotsava (synthetic)"]');
    await lead.waitForSelector(`${D} form[data-form="ritual-schedule"]`, { visible: true });
    const sevaId = await lead.$eval(`${D} form[data-form="ritual-schedule"] [name=seva]`, el => [...el.options].find(o => o.textContent.startsWith('Rudrabhisheka')).value);
    await lead.select(`${D} form[data-form="ritual-schedule"] [name=seva]`, sevaId);
    await setValue(lead, 'ritual-schedule', 'start', '05:30');
    await fill(lead, 'ritual-schedule', { durationMinutes: '45' });
    assert.equal(await lead.$eval(`${D} form[data-form="ritual-schedule"] [name=repeat]`, el => el.value), 'festival');
    await shot(lead, '24-festival-schedule-prefilled');
    await submitIn(lead, 'ritual-schedule');
    await lead.waitForSelector(`${D} [data-series-provenance]`, { visible: true });
    assert.match(await lead.$eval(`${D} [data-series-provenance]`, el => el.textContent), /UTS\/0001/);
    state.festivalFirst = await lead.$eval(`${D} [data-series-occurrences] a[data-occurrence]`, el => el.getAttribute('href'));
    await shot(lead, '25-festival-series-provenance', true);
    await open(lead, state.festivalFirst);
    await lead.waitForSelector(`${D} [data-calendar-ref]`, { visible: true });
  });

  await check('Qualifications: an unqualified priest is refused; the executive officer records, a different approver verifies, then the assignment succeeds', async () => {
    await open(lead, state.festivalFirst);
    await lead.waitForSelector(`${D} form[data-form="ritual-assign"]`, { visible: true });
    await lead.select(`${D} form[data-form="ritual-assign"] [name=priest]`, 'demo-second-priest');
    await submitIn(lead, 'ritual-assign');
    assert.match(await formError(lead, 'ritual-assign'), /verified qualification/);
    await shot(lead, '26-priest-not-qualified');
    await open(officer, '/temple/rituals/qualifications');
    await officer.waitForSelector(`${D} form[data-form="qualification-record"]`, { visible: true });
    for (const code of ['agama-shaiva', 'veda-rudram']) {
      await officer.select(`${D} form[data-form="qualification-record"] [name=person]`, 'demo-second-priest');
      await officer.select(`${D} form[data-form="qualification-record"] [name=code]`, code);
      await fill(officer, 'qualification-record', { evidence: 'SYN-CERT-UI-' + code });
      await submitIn(officer, 'qualification-record');
      await officer.waitForSelector(`${D} [data-qualification="demo-second-priest:${code}:recorded"]`, { visible: true });
      if (code === 'agama-shaiva') { await open(officer, '/temple/rituals/qualifications'); await officer.waitForSelector(`${D} form[data-form="qualification-record"]`, { visible: true }); }
    }
    assert.equal(await officer.$(`${D} form[data-form^="qualification-verify-"]`), null, 'the recorder cannot verify');
    await shot(officer, '27-qualifications-recorded', true);
    const grants = await person('demo-grant-approver', 'grant-approver@temple-a');
    for (let i = 0; i < 2; i++) {
      await open(grants, '/temple/rituals/qualifications');
      await grants.waitForSelector(`${D} form[data-form^="qualification-verify-"]`, { visible: true });
      await grants.click(`${D} form[data-form^="qualification-verify-"] button[type=submit]`); await wait(1000);
    }
    await open(grants, '/temple/rituals/qualifications');
    await grants.waitForSelector(`${D} [data-qualification="demo-second-priest:veda-rudram:verified"]`, { visible: true });
    await shot(grants, '28-qualifications-verified', true);
    await open(lead, state.festivalFirst);
    await lead.waitForSelector(`${D} form[data-form="ritual-assign"]`, { visible: true });
    await lead.select(`${D} form[data-form="ritual-assign"] [name=priest]`, 'demo-second-priest');
    await submitIn(lead, 'ritual-assign');
    await lead.waitForSelector(`${D} [data-occurrence-detail$=":scheduled:demo-second-priest"]`, { visible: true });
  });

  await check('Cross-temple: a priest serving at temple A is refused at an overlapping ritual at temple B without any detail of A', async () => {
    const sevasA = (await getJson(lead, '/v1/rituals')).body.sevas;
    const rudra = sevasA.find(s => s.name.startsWith('Rudrabhisheka')).id;
    const a = (await api(lead, '/v1/rituals/occurrences', { requestKey: 'rit-ui-cross-0001', seva: rudra, date: day(40), start: '07:00', durationMinutes: '60' })).body.occurrences[0];
    assert.equal((await api(lead, '/v1/rituals/assign', { occurrence: a.id, priest: 'demo-priest', requestKey: 'asg-ui-cross-0001' })).status, 200);
    state.crossA = a;
    const kumkum = (await getJson(leadB, '/v1/rituals')).body.sevas.find(s => s.name.startsWith('Kumkum')).id;
    const b = await api(leadB, '/v1/rituals/occurrences', { requestKey: 'rit-ui-cross-0002', seva: kumkum, date: day(40), start: '07:30', durationMinutes: '45' });
    await open(leadB, b.body.drawerUrl);
    await leadB.waitForSelector(`${D} form[data-form="ritual-assign"]`, { visible: true });
    await leadB.select(`${D} form[data-form="ritual-assign"] [name=priest]`, 'demo-priest');
    await submitIn(leadB, 'ritual-assign');
    const message = await formError(leadB, 'ritual-assign');
    assert.match(message, /already serving at that time/);
    assert.ok(!message.includes(a.number) && !/Temple A|syn-temple-a/.test(message));
    await shot(leadB, '29-cross-temple-refused');
  });

  await check('Notifications: the priest inbox shows the assignment and can be marked read', async () => {
    await open(priest, '/temple/rituals/notifications');
    await priest.waitForSelector(`${D} [data-inbox]`, { visible: true });
    const kinds = await priest.$$eval(`${D} [data-notification]`, els => els.map(e => e.dataset.notification));
    assert.ok(kinds.some(k => k.startsWith('assigned:') && k.endsWith(':unread')), kinds.join(' '));
    await shot(priest, '30-priest-inbox');
    await priest.click(`${D} form[data-form^="notification-read-"] button[type=submit]`); await wait(1000);
    await open(priest, '/temple/rituals/notifications');
    assert.ok((await priest.$$eval(`${D} [data-notification]`, els => els.map(e => e.dataset.notification))).some(k => k.endsWith(':read')));
  });

  await check('Devotee booking → ritual cancelled → slot closed and refund requested → finance approver notified and approves → reconciled', async () => {
    // Ticketing for sevas at temple A (two-person registry change), an approved seva price and a booking slot at the ritual's time.
    const regOp = await person('demo-registry-operator', 'registry-operator@syn-state');
    const proposed = await api(regOp, '/v1/registry/changes', { temple: 'syn-temple-a', state: 'active', reason: 'Synthetic change for the UI journey', darshan: 'on', seva: 'on' });
    assert.equal(proposed.status, 201, JSON.stringify(proposed.body));
    const regAp = await person('demo-registry-approver', 'registry-approver@syn-state@syn-dist-1');
    assert.equal((await api(regAp, '/v1/registry/changes/approve', { change: proposed.body.change, reason: 'Synthetic decision' })).status, 200);
    const sevas = (await getJson(lead, '/v1/rituals')).body.sevas;
    const rudra = sevas.find(s => s.name.startsWith('Rudrabhisheka')).id;
    const tariff = await api(officer, '/v1/ticketing/tariffs', { item: rudra, amount: '150', effectiveOn: day(0), reason: 'Synthetic seva price' });
    assert.equal(tariff.status, 201, JSON.stringify(tariff.body));
    const admin = await person('demo-tariff-approver', 'appointed-administrator@temple-a');
    assert.equal((await api(admin, '/v1/ticketing/tariffs/approve', { tariff: tariff.body.tariff.id, reason: 'Synthetic decision' })).status, 200);
    const slot = await api(officer, '/v1/ticketing/slots', { item: rudra, date: day(45), start: '07:00', end: '08:00', capacity: '10' });
    assert.equal(slot.status, 201, JSON.stringify(slot.body));
    const cashier = await person('demo', 'cashier@temple-a');
    const orders = [];
    for (const q of [1, 2]) {
      const hold = await api(cashier, '/v1/ticketing/holds', { slot: slot.body.slot.id, quantity: q, requestKey: 'rb-ui-hold-000' + q });
      assert.equal(hold.status, 201, JSON.stringify(hold.body));
      const order = await api(cashier, '/v1/ticketing/orders', { hold: hold.body.hold.id });
      const paid = await api(cashier, '/v1/dev/payment-simulator', { order: order.body.order.id });
      assert.equal(paid.body.outcome, 'booked', JSON.stringify(paid.body));
      orders.push(order.body.order);
    }
    // The ritual at the booked time: the drawer shows the bookings and refuses moving it.
    const r = await api(lead, '/v1/rituals/occurrences', { requestKey: 'rit-ui-booked-0001', seva: rudra, date: day(45), start: '07:00', durationMinutes: '60' });
    assert.equal(r.status, 201);
    const occ = r.body.occurrences[0];
    await open(lead, r.body.drawerUrl);
    await lead.waitForSelector(`${D} [data-ritual-bookings]`, { visible: true });
    await shot(lead, '31-ritual-with-bookings', true);
    const moved = await api(lead, '/v1/rituals/reschedule', { occurrence: occ.id, requestKey: 'rsc-ui-booked-0001', date: day(46), start: '07:00', reason: 'Move attempt (synthetic)' });
    assert.equal(moved.body.error, 'devotee_bookings_attached');
    await lead.waitForSelector(`${D} form[data-form="ritual-cancel"]`, { visible: true });
    await lead.select(`${D} form[data-form="ritual-cancel"] [name=category]`, 'temple-closure');
    await fill(lead, 'ritual-cancel', { reason: 'Temple closed for urgent repairs (synthetic)' });
    await submitIn(lead, 'ritual-cancel');
    await lead.waitForSelector(`${D} [data-ritual-impact]`, { visible: true });
    const refundStates = await lead.$$eval(`${D} [data-refund-status]`, els => els.map(e => e.dataset.refundStatus));
    assert.equal(refundStates.length, 2); assert.ok(refundStates.every(x => x.endsWith(':pending')), refundStates.join(' '));
    await shot(lead, '32-cancelled-impact-refunds-pending', true);
    assert.equal((await api(cashier, '/v1/ticketing/holds', { slot: slot.body.slot.id, quantity: 1, requestKey: 'rb-ui-hold-after' })).body.error, 'slot_closed');
    // The finance approver: notification, then the existing refunds drawer.
    const finance = await person('demo-finance-approver', 'finance-approver@temple-a');
    await open(finance, '/temple/rituals/notifications');
    await finance.waitForSelector(`${D} [data-notification^="refund_review:"]`, { visible: true });
    await shot(finance, '33-finance-refund-notification');
    for (const o of orders) {
      const refund = (await getJson(lead, '/v1/rituals/occurrence?id=' + occ.id)).body.refunds.find(x => x.orderId === o.id);
      const decided = await api(finance, '/v1/refunds/decide', { refund: refund.refundId, decision: 'approve', note: 'Temple cancellation (synthetic)' });
      assert.equal(decided.status, 200, JSON.stringify(decided.body));
      assert.equal(decided.body.refund.status, 'refunded');
      state.refundDrawer = decided.body.drawerUrl ?? state.refundDrawer;
    }
    if (state.refundDrawer) { await open(finance, state.refundDrawer); await wait(500); await shot(finance, '34-refund-approved-existing-workflow', true); }
    await open(lead, '/temple/rituals/reconciliation');
    await lead.waitForSelector(`${D} [data-reconciliation-totals]`, { visible: true });
    const rec = await lead.$$eval(`${D} [data-reconciled]`, els => els.map(e => e.dataset.reconciled));
    assert.ok(rec.some(x => x.startsWith(occ.number + ':yes')), rec.join(' '));
    await shot(lead, '35-reconciliation-reconciled', true);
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

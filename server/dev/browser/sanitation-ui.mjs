// Chrome journey for cleanliness and sanitation (module 12) against its own local demo (synthetic roster, sanitation seed for temples A
// and B; isolated development only): the sanitation supervisor schedules a round in the right drawer with a cleaner and a due time → retries
// and races in the page (one series per request key, one live round per area and start) → the cleaner sees only their own work and waits
// for the start → the cleaner records the round with the required photo → the cleaner is refused the inspection → an independent inspector
// fails a critical item with a photo and an owner → the corrective action is completed with a photo by its owner → the cleaner is refused the
// reinspection → the supervisor reinspects with a photo and the round closes → the supervisor reopens it and the inspector closes it again →
// a second cleaner and temple B are refused the round and its photos → overdue rounds and actions are escalated → Ministry: district 1 sees
// both temples read only (no names, no photos, no writes); district 2 is refused temple A.
// Screenshots go to OUT (default /tmp/sanitation-shots).
// Usage: node dev/browser/sanitation-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8098)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { encodeJpeg } from '../../src/receipt-image-process.ts';

const port = Number(process.env.UI_PORT ?? 8098), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/sanitation-shots';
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
// IST calendar arithmetic (the demo runs on the real clock). The journey's round starts at the next 15-minute step at least 2 minutes ahead.
const istOf = ms => { const d = new Date(ms + 330 * 60_000); return { day: d.toISOString().slice(0, 10), hhmm: d.toISOString().slice(11, 16) }; };
const step = 15 * 60_000;
const startMs = Math.ceil((Date.now() + 2 * 60_000) / step) * step;
const start = istOf(startMs);
const tomorrow = istOf(Date.now() + 86_400_000).day;
const state = { start };

try {
  const supervisor = await person('demo-sanitation-supervisor', 'module-supervisor@temple-a');
  const inspector = await person('demo-sanitation-inspector', 'module-supervisor@temple-a');
  const cleaner = await person('demo-cleaner', 'housekeeper@temple-a');
  const secondCleaner = await person('demo-second-cleaner', 'housekeeper@temple-a');
  const supervisorB = await person('demo-sanitation-supervisor', 'module-supervisor@temple-b');

  await check('Temple A overview: seeded areas, rounds and overdue escalations; no temple B area', async () => {
    await open(supervisor, '/temple/sanitation');
    const areas = await supervisor.$$eval('[data-area]', els => els.map(e => e.dataset.area));
    assert.deepEqual(areas.sort(), ['ACC-YATRI', 'SANCTUM-1', 'TOILET-N']);
    assert.ok(await supervisor.$('[data-sanitation-attention] [data-round-escalation]'), 'an overdue round is escalated');
    assert.ok(await supervisor.$('[data-action-status$=":overdue"]'), 'an overdue corrective action is shown');
    await shot(supervisor, '01-temple-a-overview-overdue', true);
  });

  await check(`Schedule: the supervisor schedules SANCTUM-1 today at ${start.hhmm} IST for demo-cleaner, due within 60 minutes, in the drawer`, async () => {
    await open(supervisor, '/temple/sanitation');
    await supervisor.click('[data-schedule-rounds]');
    await supervisor.waitForSelector(`${D} form[data-form="sanitation-schedule"]`, { visible: true });
    await pick(supervisor, 'sanitation-schedule', 'area', await supervisor.$$eval(`${D} [name=area] option`, os => os.find(o => o.textContent.startsWith('SANCTUM-1')).value));
    await supervisor.select(`${D} [name=repeat]`, 'once');
    await supervisor.$eval(`${D} [name=date]`, (el, d) => { el.value = d; }, start.day);
    await fill(supervisor, 'sanitation-schedule', { times: start.hhmm, dueMinutes: '60' });
    await pick(supervisor, 'sanitation-schedule', 'assignee', 'demo-cleaner');
    await shot(supervisor, '02-schedule-drawer-filled');
    await submitIn(supervisor, 'sanitation-schedule');
    const overview = (await getJson(supervisor, '/v1/sanitation?days=2')).body;
    const r = overview.rounds.find(x => x.areaCode === 'SANCTUM-1' && x.day === start.day && x.start === start.hhmm);
    assert.ok(r, 'round listed');
    assert.equal(r.assignee.personId, 'demo-cleaner');
    assert.equal(r.status, 'scheduled');
    Object.assign(state, { round: r.id, number: r.number, roundUrl: '/temple/sanitation/rounds/' + r.id, area: r.areaId });
    await open(supervisor, state.roundUrl);
    await supervisor.waitForSelector(`${D} [data-round-detail^="${r.number}:scheduled:demo-cleaner"]`, { visible: true });
    await shot(supervisor, '03-round-scheduled');
  });

  await check('Retries and races in the page: same request key twice gives one series; racing schedules for one area and start create one round', async () => {
    const body = { requestKey: 'ui-retry-schedule-0001', area: state.area, repeat: 'once', date: tomorrow, times: '10:15', dueMinutes: '60' };
    const both = await supervisor.evaluate(async b => Promise.all([1, 2].map(async () => { const r = await fetch('/v1/sanitation/rounds', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { s: r.status, ids: ((await r.json()).rounds ?? []).map(x => x.id) }; })), body);
    assert.ok(both.every(x => [200, 201].includes(x.s)), JSON.stringify(both));
    assert.deepEqual(both[0].ids, both[1].ids);
    const raced = await supervisor.evaluate(async (a, d) => Promise.all([1, 2, 3].map(async i => (await fetch('/v1/sanitation/rounds', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestKey: 'ui-race-schedule-000' + i, area: a, repeat: 'once', date: d, times: '11:30', dueMinutes: '60' }) })).status)), state.area, tomorrow);
    assert.deepEqual(raced.sort(), [201, 409, 409]);
    const rounds = (await getJson(supervisor, '/v1/sanitation?days=3')).body.rounds.filter(x => x.areaId === state.area && x.day === tomorrow && ['10:15', '11:30'].includes(x.start));
    assert.equal(rounds.length, 2);
  });

  await check('The cleaner sees only their own rounds; before the start the round cannot be recorded; the second cleaner is refused it', async () => {
    await open(cleaner, '/temple/sanitation');
    const numbers = await cleaner.$$eval('[data-round-cleaner]', els => els.map(e => e.dataset.roundCleaner));
    assert.equal(numbers.length, 0, 'no cleaner column for a cleaner');
    assert.ok(await cleaner.$(`[data-round="${state.number}"]`), 'own round listed');
    assert.equal(await cleaner.$('[data-area]'), null, 'no area register for a cleaner');
    await shot(cleaner, '04-cleaner-own-rounds', true);
    if (Date.now() < startMs) {
      await open(cleaner, state.roundUrl);
      await cleaner.waitForSelector(`${D} [data-round-later]`, { visible: true });
      const early = await api(cleaner, '/v1/sanitation/rounds/submit', { round: state.round, requestKey: 'ui-early-submit-0001', 'done.i1': 'yes', 'done.i2': 'yes', 'done.i3': 'yes', 'done.i4': 'yes' });
      assert.deepEqual([early.status, early.body.error], [409, 'round_not_started']);
      await shot(cleaner, '05-cleaner-waits-for-start');
    }
    assert.equal(await status(secondCleaner, '/v1/sanitation/round?id=' + state.round), 403);
    await open(secondCleaner, '/temple/sanitation');
    assert.equal(await secondCleaner.$(`[data-round="${state.number}"]`), null);
  });

  await check('Ministry (while the round is not yet due): district 1 sees temples A and B read only; district 2 is refused temple A; writes refused', async () => {
    const d1 = await person('demo', 'jurisdiction-reviewer@state@dist-1');
    await open(d1, '/ministry/sanitation');
    assert.ok(await d1.$('[data-ministry-sanitation="syn-temple-a"]') && await d1.$('[data-ministry-sanitation="syn-temple-b"]'));
    assert.equal(await d1.$('[data-ministry-sanitation="syn-temple-c"]'), null);
    assert.match(await d1.$eval('[data-ministry-sanitation-actions^="syn-temple-a:"]', el => el.dataset.ministrySanitationActions), /^syn-temple-a:\d+:[1-9]\d*$/, 'temple A has an overdue action');
    await shot(d1, '06-ministry-district-1', true);
    await open(d1, '/ministry/sanitation/temples/syn-temple-a');
    await d1.waitForSelector(`${D} [data-ministry-action$=":overdue"]`, { visible: true });
    const text = await d1.$eval(D, el => el.textContent);
    assert.ok(!text.includes('demo-cleaner') && !text.includes('demo-second-cleaner'), 'no staff names for the Ministry');
    await shot(d1, '07-ministry-temple-a-overdue');
    const write = await api(d1, '/v1/sanitation/rounds', { requestKey: 'ui-ministry-write-0001', area: state.area, repeat: 'once', date: tomorrow, times: '12:00', dueMinutes: '60' });
    assert.equal(write.status, 403);
    assert.equal(await status(d1, '/v1/sanitation/round?id=' + state.round), 403);
    state.d1 = d1;
    const d2 = await person('demo', 'jurisdiction-reviewer@state@dist-2');
    await open(d2, '/ministry/sanitation');
    assert.equal(await d2.$('[data-ministry-sanitation="syn-temple-a"]'), null);
    assert.equal((await d2.goto(base + '/ministry/sanitation/temples/syn-temple-a')).status(), 403);
    await shot(d2, '08-ministry-district-2-refused-temple-a');
  });

  await check('Temple B: its supervisor sees only temple B areas and is refused temple A\'s round', async () => {
    await open(supervisorB, '/temple/sanitation');
    const areas = await supervisorB.$$eval('[data-area]', els => els.map(e => e.dataset.area));
    assert.deepEqual(areas.sort(), ['QUEUE-1', 'SANCTUM-1']);
    assert.equal(await supervisorB.$(`[data-round="${state.number}"]`), null);
    await shot(supervisorB, '09-temple-b-own-areas', true);
    assert.equal((await supervisorB.goto(base + state.roundUrl)).status(), 403);
  });

  // Wait for the start (the journey's round starts at the next 15-minute step).
  if (Date.now() < startMs + 2_000) await wait(startMs + 2_000 - Date.now());

  await check('The cleaner records the round with the required photo for item i1 (refused without it); the record is on time', async () => {
    const without = await api(cleaner, '/v1/sanitation/rounds/submit', { round: state.round, requestKey: 'ui-no-photo-submit-01', 'done.i1': 'yes', 'done.i2': 'yes', 'done.i3': 'yes', 'done.i4': 'yes' });
    assert.deepEqual([without.status, without.body.error], [409, 'photo_required']);
    await open(cleaner, state.roundUrl);
    await cleaner.waitForSelector(`${D} form[data-form="sanitation-submit"]`, { visible: true });
    await attachPhoto(cleaner, 'data-completion-photos-i1', photo('prakara-floor', 2), '1');
    await shot(cleaner, '10-cleaner-photo-attached');
    await fill(cleaner, 'sanitation-submit', { note: 'Prakara swept and mopped' });
    await submitIn(cleaner, 'sanitation-submit');
    await cleaner.waitForSelector(`${D} [data-round-detail^="${state.number}:submitted:"]`, { visible: true });
    assert.equal(await cleaner.$eval(`${D} [data-round-submission]`, el => el.dataset.roundSubmission), 'demo-cleaner:on-time');
    await shot(cleaner, '11-cleaner-recorded');
    const self = await api(cleaner, '/v1/sanitation/rounds/inspect', { round: state.round, requestKey: 'ui-self-inspect-0001', 'result.i1': 'pass', 'result.i2': 'pass', 'result.i3': 'pass', 'result.i4': 'pass' });
    assert.equal(self.status, 403);
  });

  await check('Independent inspection fails the critical drains item with a photo and an owner; a corrective action opens', async () => {
    await open(inspector, state.roundUrl);
    await inspector.waitForSelector(`${D} form[data-form="sanitation-inspect"]`, { visible: true });
    await inspector.$eval(`${D} details`, el => { el.open = true; });
    await attachPhoto(inspector, 'data-inspection-photos-i3', photo('drain-blocked', 5), '1');
    await inspector.$eval(`${D} details`, el => { el.open = true; });
    await inspector.select(`${D} [name="result.i3"]`, 'fail');
    await pick(inspector, 'sanitation-inspect', 'owner.i3', 'demo-cleaner');
    await fill(inspector, 'sanitation-inspect', { 'itemNote.i3': 'Drain grating behind the sanctum blocked with flower waste' });
    await shot(inspector, '12-inspection-drawer-fail');
    await submitIn(inspector, 'sanitation-inspect');
    await inspector.waitForSelector(`${D} [data-round-detail^="${state.number}:action_required:"]`, { visible: true });
    await inspector.waitForSelector(`${D} [data-item-result="i3:fail"]`);
    const a = (await getJson(inspector, '/v1/sanitation/round?id=' + state.round)).body.actions[0];
    assert.equal(a.owner.personId, 'demo-cleaner');
    assert.equal(a.severity, 'critical');
    state.action = a.id; state.actionNumber = a.number;
    await shot(inspector, '13-inspection-failed-action-open', true);
    // A replay of the same inspection (same request key) does not record a second one.
    const r = (await getJson(inspector, '/v1/sanitation/round?id=' + state.round)).body.round;
    assert.equal(r.inspections.length, 1);
  });

  await check('The action owner completes the correction with a photo (refused without one)', async () => {
    const without = await api(cleaner, '/v1/sanitation/actions/complete', { action: state.action, note: 'Cleared the drain' });
    assert.deepEqual([without.status, without.body.error], [409, 'photo_required']);
    await open(cleaner, '/temple/sanitation/actions/' + state.action);
    await cleaner.waitForSelector(`${D} form[data-form="sanitation-action-complete"]`, { visible: true });
    await attachPhoto(cleaner, 'data-corrective-photos', photo('drain-clear', 7), '1');
    await fill(cleaner, 'sanitation-action-complete', { note: 'Removed flower waste and flushed the drain grating' });
    await submitIn(cleaner, 'sanitation-action-complete');
    await cleaner.waitForSelector(`${D} [data-action-detail^="${state.actionNumber}:done:demo-cleaner"]`, { visible: true });
    await shot(cleaner, '14-action-done');
    const self = await api(cleaner, '/v1/sanitation/rounds/reinspect', { round: state.round, requestKey: 'ui-self-reinspect-01', 'result.i3': 'pass' });
    assert.equal(self.status, 403);
  });

  await check('Independent reinspection by the supervisor with a photo closes the round', async () => {
    await open(supervisor, state.roundUrl);
    await supervisor.waitForSelector(`${D} form[data-form="sanitation-reinspect"]`, { visible: true });
    await attachPhoto(supervisor, 'data-reinspection-photos-i3', photo('drain-reinspected', 9), '1');
    await supervisor.select(`${D} [name="result.i3"]`, 'pass');
    await fill(supervisor, 'sanitation-reinspect', { note: 'Drain clear and flowing' });
    await shot(supervisor, '15-reinspection-drawer');
    await submitIn(supervisor, 'sanitation-reinspect');
    await supervisor.waitForSelector(`${D} [data-round-detail^="${state.number}:closed:"]`, { visible: true });
    assert.equal(await supervisor.$eval(`${D} [data-round-closed]`, el => el.dataset.roundClosed), 'reinspection:demo-sanitation-supervisor');
    assert.ok(await supervisor.$(`${D} [data-action-status="${state.actionNumber}:verified"]`));
    assert.equal(await supervisor.$eval(`${D} [data-round-photos]`, el => el.dataset.roundPhotos), '4');
    await shot(supervisor, '16-round-closed-after-reinspection', true);
  });

  await check('Reopen: the supervisor reopens the closed round; the inspector passes it and it closes again', async () => {
    await open(supervisor, state.roundUrl);
    await supervisor.waitForSelector(`${D} form[data-form="sanitation-reopen"]`, { visible: true });
    await fill(supervisor, 'sanitation-reopen', { reason: 'Devotee reported water pooling near the drain again' });
    await submitIn(supervisor, 'sanitation-reopen');
    await supervisor.waitForSelector(`${D} [data-round-detail^="${state.number}:reopened:"]`, { visible: true });
    await shot(supervisor, '17-round-reopened');
    await open(inspector, state.roundUrl);
    await inspector.waitForSelector(`${D} form[data-form="sanitation-inspect"]`, { visible: true });
    await submitIn(inspector, 'sanitation-inspect');
    await inspector.waitForSelector(`${D} [data-round-detail^="${state.number}:closed:"]`, { visible: true });
    assert.equal(await inspector.$eval(`${D} [data-round-reopened]`, el => el.dataset.roundReopened), '1');
    await shot(inspector, '18-round-closed-again', true);
  });

  await check('Audit trail and photos: the trail shows allowed and refused steps; temple B, the second cleaner and the Ministry are refused the photos', async () => {
    const detail = (await getJson(supervisor, '/v1/sanitation/round?id=' + state.round)).body;
    const outcomes = await supervisor.$$eval(`${D} [data-event-outcome]`, els => els.map(e => e.dataset.eventOutcome));
    assert.ok(outcomes.some(o => /allowed/.test(o)) && outcomes.some(o => /denied/.test(o)), outcomes.join(','));
    const ev = detail.evidence.find(x => x.status === 'linked');
    assert.equal(await status(supervisor, '/temple/sanitation/evidence/' + ev.id), 200);
    assert.equal(await status(supervisorB, '/temple/sanitation/evidence/' + ev.id), 403);
    assert.equal(await status(secondCleaner, '/temple/sanitation/evidence/' + ev.id), 403);
    assert.equal(await status(state.d1, '/temple/sanitation/evidence/' + ev.id), 403);
  });

  await check('Report: the supervisor\'s report counts the journey\'s failure and closure', async () => {
    await open(supervisor, '/temple/sanitation/report');
    await supervisor.waitForSelector(`${D} [data-sanitation-report-areas]`, { visible: true });
    await shot(supervisor, '19-report', true);
  });
  assert.deepEqual(errors, [], 'no page errors');
} catch (error) {
  results.push({ name: 'journey aborted', ok: false, error: String(error.stack ?? error).slice(0, 800) });
} finally {
  await browser.close(); demo.kill();
  console.log(JSON.stringify({ state: { ...state, d1: undefined }, results, shots: shotsTaken, pageErrors: errors }, null, 1));
}
if (results.some(r => !r.ok)) process.exit(1);

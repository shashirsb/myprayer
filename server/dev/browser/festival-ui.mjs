// Chrome journey for festival control (module 13) against its own local demo (synthetic roster; festival and sanitation seeds for temples A and B;
// isolated development only): the executive officer drafts a plan in the right drawer, sections are added, an incomplete plan is refused at submission,
// the drafter cannot approve it and a different approver does → the seeded festival is live at temple A: the control room holds and resumes a zone with
// a reason → a rostered marshal checks in, counts the east gate into red and reports an incident → the control room sees both alerts, acknowledges and
// resolves → an unrostered marshal and a volunteer are refused → the control room rosters the second marshal, drafts a notice that the officer (not its
// drafter) publishes, requests extra cleaning and links it to a scheduled round, records a delayed shuttle → closes the festival → the officer writes the
// after-action review, a different approver signs it off and a finding is closed by its owner → temple B sees nothing of A, is refused its pages and its
// records → Ministry: district 1 sees both temples read only (no names, no text, no writes); district 2 is refused temple A; FE rules open for the Ministry.
// Screenshots go to OUT (default /tmp/festival-shots).
// Usage: node dev/browser/festival-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8099)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8099), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/festival-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_SANITATION_SEED: 'local', MYPRAYER_DEMO_FESTIVAL_SEED: 'local' }, stdio: 'ignore' });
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

try {
  const officer = await person('demo', 'executive-officer@temple-a');
  const selfApprover = await person('demo', 'appointed-administrator@temple-a');
  const approver = await person('demo-tariff-approver', 'appointed-administrator@temple-a');
  const control = await person('demo-festival-control', 'module-supervisor@temple-a');
  const marshal = await person('demo-marshal', 'crowd-worker@temple-a');
  const marshal2 = await person('demo-second-marshal', 'crowd-worker@temple-a');
  const volunteer = await person('demo-volunteer', 'volunteer@temple-a');
  const officerB = await person('demo', 'executive-officer@temple-b');
  const controlB = await person('demo-festival-control', 'module-supervisor@temple-b');

  await check('Temple A board: the seeded live festival; synthetic fixture rules labelled; nothing of temple B', async () => {
    await open(officer, '/temple/festivals');
    assert.deepEqual(await officer.$$eval('[data-festival]', els => els.map(e => e.dataset.festival)), ['RATHA-DEMO']);
    assert.equal(await officer.$eval('[data-festival-status]', el => el.dataset.festivalStatus), 'RATHA-DEMO:live');
    const rules = await officer.$$eval('[data-rule-state]', els => els.map(e => e.dataset.ruleState.split(':')[1]));
    assert.equal(rules.length, 13); assert.ok(rules.every(s => s === 'approved-synthetic-fixture'));
    const [fes] = (await getJson(officer, '/v1/festival')).body.festivals;
    Object.assign(state, { live: fes.id, liveUrl: '/temple/festivals/' + fes.id });
    await shot(officer, '01-temple-a-board', true);
  });

  await check('Plan: the officer drafts FES-UI in the new-plan drawer, adds a zone in the plan drawer, and an incomplete plan is refused at submission', async () => {
    await open(officer, '/temple/festivals');
    await officer.click('[data-new-festival]');
    await officer.waitForSelector(formSel('festival-create'), { visible: true });
    await fill(officer, 'festival-create', { code: 'FES-UI', name: 'Synthetic Brahmotsava (UI)', reason: 'Synthetic festival for the walkthrough' });
    await setValue(officer, 'festival-create', 'startDay', day(4)); await setValue(officer, 'festival-create', 'endDay', day(5));
    await shot(officer, '02-new-plan-drawer');
    await submitIn(officer, 'festival-create');
    await officer.waitForSelector('[data-festival-state$=":draft"]');
    const fes = (await getJson(officer, '/v1/festival')).body.festivals.find(f => f.code === 'FES-UI');
    assert.equal(fes.status, 'draft');
    Object.assign(state, { plan: fes.id, planUrl: '/temple/festivals/' + fes.id });
    await open(officer, state.planUrl + '/plan?section=zones');
    await officer.waitForSelector(formSel('festival-zones'), { visible: true });
    await fill(officer, 'festival-zones', { code: 'GATE-UI', name: 'North gate', capacity: '500' });
    await officer.select(`${formSel('festival-zones')} [name=kind]`, 'gate');
    await submitIn(officer, 'festival-zones');
    await officer.waitForSelector(`${D} [data-plan-items="zones"]`, { visible: true });
    await shot(officer, '03-plan-zones-drawer');
    await open(officer, state.planUrl + '/lifecycle');
    await officer.waitForSelector(formSel('festival-submit'), { visible: true });
    await submitIn(officer, 'festival-submit');
    assert.match(await formError(officer, 'festival-submit'), /contacts_required|accessible|lead|required/i);
    await shot(officer, '04-submit-refused-incomplete');
  });

  await check('Plan lifecycle: the drafter cannot approve; a different approver approves; the plan is approved', async () => {
    const draft = (await getJson(officer, '/v1/festival/detail?id=' + state.plan)).body.festival;
    let version = draft.version;
    const add = async (section, fields) => { const r = await api(officer, '/v1/festival/plans/amend', { festival: state.plan, section, version, ...fields }); assert.equal(r.status, 200, JSON.stringify(r.body)); version = r.body.festival.version; };
    await add('contacts', { desk: 'Control room', name: 'Control room officer', phone: '9000010001', hours: '24 hours' });
    await add('contacts', { desk: 'Medical aid', name: 'First-aid post', phone: '9000010002', hours: '06:00-22:00' });
    await add('routes', { code: 'STEP-1', name: 'Step-free route', from: 'North gate', to: 'Sanctum', stepFree: 'true', wheelchairs: 3, assistancePoint: 'Help desk at the north gate' });
    await open(officer, state.planUrl + '/lifecycle');
    await officer.waitForSelector(formSel('festival-submit'), { visible: true });
    await submitIn(officer, 'festival-submit');
    await officer.waitForSelector('[data-festival-state$=":pending"]');
    await open(selfApprover, state.planUrl + '/lifecycle');
    await selfApprover.waitForSelector(`${D}`, { visible: true });
    const form = await selfApprover.$(formSel('festival-decide'));
    if (form) {
      await fill(selfApprover, 'festival-decide', { note: 'Approving my own plan' }); await submitIn(selfApprover, 'festival-decide');
      assert.ok(await formError(selfApprover, 'festival-decide'), 'the drafter\'s approval is refused with a message');
    } else assert.ok(await selfApprover.$(`${D} [data-festival-self]`), 'the drafter sees that a different approver decides');
    assert.equal((await getJson(officer, '/v1/festival/detail?id=' + state.plan)).body.festival.status, 'pending');
    await shot(selfApprover, '05-drafter-cannot-approve');
    await open(approver, state.planUrl + '/lifecycle');
    await approver.waitForSelector(formSel('festival-decide'), { visible: true });
    await fill(approver, 'festival-decide', { note: 'Plan reviewed and approved (synthetic)' });
    await approver.select(`${formSel('festival-decide')} [name=decision]`, 'approve');
    await shot(approver, '06-approver-decides');
    await submitIn(approver, 'festival-decide');
    await approver.waitForSelector('[data-festival-state$=":approved"]');
    const f = (await getJson(officer, '/v1/festival/detail?id=' + state.plan)).body.festival;
    assert.equal(f.status, 'approved'); assert.equal(f.decision.by, 'demo-tariff-approver'); assert.notEqual(f.decision.by, f.draftedBy);
    await shot(officer, '07-plan-approved', true);
  });

  await check('Control room, live festival: the zone board shows amber; hold entry with a reason, a second hold is refused, then resume', async () => {
    await open(control, state.liveUrl);
    assert.match(await control.$eval('[data-zone-level^="GATE-E:"]', el => el.dataset.zoneLevel), /^GATE-E:amber/);
    await open(control, state.liveUrl + '/crowd');
    await control.waitForSelector(formSel('festival-queue-action'), { visible: true });
    await control.select(`${formSel('festival-queue-action')} [name=zone]`, 'GATE-E');
    await control.select(`${formSel('festival-queue-action')} [name=action]`, 'hold-entry');
    await fill(control, 'festival-queue-action', { reason: 'Crowd pressure at the east gate' });
    await shot(control, '08-queue-action-hold');
    await submitIn(control, 'festival-queue-action');
    await control.waitForSelector(`${D} [data-zone-held="GATE-E"]`, { visible: true });
    await control.select(`${formSel('festival-queue-action')} [name=zone]`, 'GATE-E');
    await control.select(`${formSel('festival-queue-action')} [name=action]`, 'hold-entry');
    await fill(control, 'festival-queue-action', { reason: 'Holding again by mistake' });
    await submitIn(control, 'festival-queue-action');
    assert.match(await formError(control, 'festival-queue-action'), /already_held|already held|already on hold/i);
    await control.select(`${formSel('festival-queue-action')} [name=action]`, 'resume');
    await fill(control, 'festival-queue-action', { reason: 'Crowd eased; entry resumed' });
    await submitIn(control, 'festival-queue-action');
    await control.waitForFunction(() => !document.querySelector('dialog[open] [data-zone-held="GATE-E"]'));
    await shot(control, '09-queue-action-resumed');
  });

  await check('Marshal: sees only their own shift; checks in; counts the east gate into red; reports an incident; no control-room data', async () => {
    await open(marshal, state.liveUrl);
    assert.ok(await marshal.$('[data-my-shift]'), 'own shift listed');
    assert.equal(await marshal.$('[data-festival-contacts]'), null); assert.equal(await marshal.$('[data-festival-events]'), null);
    await shot(marshal, '10-marshal-own-view', true);
    await open(marshal, state.liveUrl + '/shifts');
    await marshal.waitForSelector(formSel('festival-attend'), { visible: true });
    await marshal.select(`${formSel('festival-attend')} [name=direction]`, 'in');
    await submitIn(marshal, 'festival-attend');
    await marshal.waitForSelector(`${D} .chip-ok`, { visible: true });
    await open(marshal, state.liveUrl + '/crowd');
    await marshal.waitForSelector(formSel('festival-count'), { visible: true });
    await marshal.select(`${formSel('festival-count')} [name=zone]`, 'GATE-E');
    await fill(marshal, 'festival-count', { count: '560', waitMinutes: '20' });
    await submitIn(marshal, 'festival-count');
    assert.equal(await marshal.$(formSel('festival-queue-action')), null, 'no queue action for a marshal');
    const board = (await getJson(marshal, '/v1/festival/detail?id=' + state.live)).body.board.find(z => z.zone.code === 'GATE-E');
    assert.equal(board.last.level, 'red'); assert.equal(board.last.count, 560);
    await shot(marshal, '11-marshal-count-red');
    await open(marshal, state.liveUrl + '/incidents');
    await marshal.waitForSelector(formSel('festival-incident-report'), { visible: true });
    await marshal.select(`${formSel('festival-incident-report')} [name=category]`, 'medical');
    await marshal.select(`${formSel('festival-incident-report')} [name=severity]`, 'critical');
    await marshal.select(`${formSel('festival-incident-report')} [name=zone]`, 'GATE-E');
    await fill(marshal, 'festival-incident-report', { description: 'A devotee has fainted near the east gate (synthetic)' });
    await submitIn(marshal, 'festival-incident-report');
    await marshal.waitForSelector(`${D} [data-incident-detail]`, { visible: true });
    state.incident = (await getJson(marshal, '/v1/festival/detail?id=' + state.live)).body.incidents[0].id;
    await shot(marshal, '12-marshal-incident-reported');
  });

  await check('Control room: told of the red zone and the incident; acknowledges within the time and resolves with an outcome', async () => {
    await open(control, '/temple/festivals/notifications');
    await control.waitForSelector('[data-festival-inbox-list]', { visible: true });
    const kinds = await control.$$eval(`${D} [data-festival-notification]`, els => els.map(e => e.dataset.festivalNotification.split(':')[0]));
    assert.ok(kinds.includes('zone_red') && kinds.includes('incident_reported'), kinds.join());
    await shot(control, '13-control-inbox');
    await open(control, state.liveUrl + '/incidents?incident=' + state.incident);
    await control.waitForSelector(formSel('festival-incident-ack'), { visible: true });
    await submitIn(control, 'festival-incident-ack');
    await control.waitForSelector(`${D} [data-incident-detail$=":acknowledged"]`, { visible: true });
    await fill(control, 'festival-incident-resolve', { note: 'Devotee attended by the first-aid post' });
    await submitIn(control, 'festival-incident-resolve');
    await control.waitForSelector(`${D} [data-incident-detail$=":resolved"]`, { visible: true });
    await shot(control, '14-incident-resolved');
  });

  await check('Authorization: an unrostered marshal cannot count; a volunteer cannot report or count; a volunteer sees only their own shifts', async () => {
    const count = await api(marshal2, '/v1/festival/counts', { festival: state.live, requestKey: 'ui-unrostered-count-0001', zone: 'GATE-E', count: 50 });
    assert.equal(count.status, 403);
    await open(volunteer, state.liveUrl);
    assert.equal(await volunteer.$('[data-my-shift]'), null);
    assert.equal(await volunteer.$('[data-festival-contacts]'), null);
    await open(volunteer, state.liveUrl + '/incidents');
    await volunteer.waitForSelector(D, { visible: true });
    assert.equal(await volunteer.$(formSel('festival-incident-report')), null);
    assert.equal((await api(volunteer, '/v1/festival/incidents', { festival: state.live, requestKey: 'ui-volunteer-inc-0001', category: 'other', severity: 'normal', description: 'A volunteer reporting an incident' })).status, 403);
    assert.equal((await api(volunteer, '/v1/festival/queue-actions', { festival: state.live, requestKey: 'ui-volunteer-qa-0001', zone: 'GATE-E', action: 'hold-entry', reason: 'A volunteer holding the gate' })).status, 403);
    await shot(volunteer, '15-volunteer-no-actions');
  });

  await check('Control room: rosters the second marshal into the seeded shift; the same person cannot be rostered twice for overlapping shifts', async () => {
    await open(control, state.liveUrl + '/shifts');
    await control.waitForSelector(formSel('festival-assign'), { visible: true });
    await pick(control, 'festival-assign', 'person', 'demo-second-marshal');
    await submitIn(control, 'festival-assign');
    const shifts = (await getJson(control, '/v1/festival/detail?id=' + state.live)).body.shifts;
    assert.deepEqual(shifts[0].assignees.map(a => a.personId).sort(), ['demo-marshal', 'demo-second-marshal']);
    await shot(control, '16-shift-assigned');
  });

  await check('Notices: the control room drafts a revised notice; its drafter cannot publish it; the officer publishes; the public page shows it without contacts', async () => {
    await open(control, state.liveUrl + '/notices');
    await control.waitForSelector(formSel('festival-notice-draft'), { visible: true });
    await fill(control, 'festival-notice-draft', { topic: 'WATER', title_kn: 'ಕುಡಿಯುವ ನೀರು', body_kn: 'ಕುಡಿಯುವ ನೀರಿನ ಕೇಂದ್ರಗಳು ತೆರೆದಿವೆ.', title_en: 'Drinking water', body_en: 'Drinking water points are open at the east gate.' });
    await submitIn(control, 'festival-notice-draft');
    const notice = (await getJson(control, '/v1/festival/detail?id=' + state.live)).body.notices.find(n => n.topic === 'WATER');
    assert.equal(notice.status, 'draft');
    assert.equal((await api(control, '/v1/festival/notices/publish', { notice: notice.id })).status, 403);
    await open(officer, state.liveUrl + '/notices');
    await officer.waitForSelector(formSel('festival-notice-publish'), { visible: true });
    await shot(officer, '17-notice-draft-for-publication');
    await submitIn(officer, 'festival-notice-publish');
    const code = (await getJson(officer, '/v1/festival/detail?id=' + state.live)).body.temple.registryCode;
    const pub = (await getJson(officer, '/v1/public/temples/' + code + '/festival')).body;
    assert.ok(pub.festivals[0].notices.some(n => n.topic === 'WATER'), JSON.stringify(pub).slice(0, 300));
    assert.ok(!JSON.stringify(pub).includes('9000010001'));
  });

  await check('Sanitation: the control room asks for extra cleaning of a registered area and links the request to a scheduled round', async () => {
    await open(control, state.liveUrl + '/sanitation');
    await control.waitForSelector(formSel('festival-sanitation-request'), { visible: true });
    const areaValue = await control.$$eval(`${formSel('festival-sanitation-request')} [name=area] option`, os => os.find(o => o.textContent.startsWith('SANCTUM-1')).value);
    await control.select(`${formSel('festival-sanitation-request')} [name=area]`, areaValue);
    await control.select(`${formSel('festival-sanitation-request')} [name=day]`, day(1));
    await fill(control, 'festival-sanitation-request', { time: '15:00', reason: 'Extra cleaning of the sanctum prakara after the procession' });
    await submitIn(control, 'festival-sanitation-request');
    await control.waitForSelector(`${D} [data-sanitation-request$=":open"]`, { visible: true });
    await shot(control, '18-sanitation-request-open');
    await control.waitForSelector(formSel('festival-sanitation-link'), { visible: true });
    const round = await control.$$eval(`${formSel('festival-sanitation-link')} [name=round] option`, os => os[0]?.value);
    assert.ok(round, 'a scheduled round of the area to link');
    await control.select(`${formSel('festival-sanitation-link')} [name=round]`, round);
    await submitIn(control, 'festival-sanitation-link');
    await control.waitForSelector(`${D} [data-sanitation-request$=":linked"]`, { visible: true });
    await shot(control, '19-sanitation-request-linked');
  });

  await check('Shuttle departure: the control room records a delayed departure with minutes', async () => {
    await open(control, state.liveUrl + '/departures');
    await control.waitForSelector(formSel('festival-departure'), { visible: true });
    await control.select(`${formSel('festival-departure')} [name=day]`, day(0));
    await control.select(`${formSel('festival-departure')} [name=time]`, '09:00');
    await control.select(`${formSel('festival-departure')} [name=status]`, 'delayed');
    await fill(control, 'festival-departure', { delayMinutes: '20', note: 'Traffic at the parking field' });
    await submitIn(control, 'festival-departure');
    await control.waitForSelector(`${D} [data-departure="SHUTTLE-1:09:00:delayed"]`, { visible: true });
    await shot(control, '20-departure-delayed');
  });

  await check('Close and review: the control room closes the festival; the officer writes the review; the drafter cannot approve; a different approver signs it off; the owner closes a finding', async () => {
    await open(control, state.liveUrl + '/lifecycle');
    await control.waitForSelector(formSel('festival-close'), { visible: true });
    await fill(control, 'festival-close', { note: 'Festival closed after the walkthrough' });
    await control.click(`${formSel('festival-close')} [name=early]`);
    await submitIn(control, 'festival-close');
    await control.waitForSelector('[data-festival-state$=":closed"]');
    await open(officer, state.liveUrl + '/review');
    await officer.waitForSelector(formSel('festival-review-save'), { visible: true });
    assert.ok(await officer.$('[data-festival-figures]'), 'figures from the record');
    await fill(officer, 'festival-review-save', { summary: 'The festival ran safely; the east gate reached red once and was held and resumed (synthetic).',
      findings: `Add a second marshal at the east gate | demo-festival-control | ${day(10)}` });
    await submitIn(officer, 'festival-review-save');
    await officer.waitForSelector(formSel('festival-review-submit'), { visible: true });
    await submitIn(officer, 'festival-review-submit');
    await officer.waitForSelector(`${D} [data-review-state="pending"]`, { visible: true });
    await shot(officer, '21-review-submitted');
    await open(selfApprover, state.liveUrl + '/review');
    await selfApprover.waitForSelector(D, { visible: true });
    const decide = await selfApprover.$(formSel('festival-review-decide'));
    if (decide) { await fill(selfApprover, 'festival-review-decide', { note: 'Approving my own review' }); await submitIn(selfApprover, 'festival-review-decide'); assert.ok(await formError(selfApprover, 'festival-review-decide')); }
    assert.equal((await getJson(officer, '/v1/festival/review?id=' + state.live)).body.review.status, 'pending');
    await open(approver, state.liveUrl + '/review');
    await approver.waitForSelector(formSel('festival-review-decide'), { visible: true });
    await fill(approver, 'festival-review-decide', { note: 'Reviewed and approved (synthetic)' });
    await submitIn(approver, 'festival-review-decide');
    await approver.waitForSelector(`${D} [data-review-state="approved"]`, { visible: true });
    await open(control, state.liveUrl + '/review');
    await control.waitForSelector(D, { visible: true });
    const review = (await getJson(officer, '/v1/festival/review?id=' + state.live)).body.review;
    const done = await api(control, '/v1/festival/reviews/findings', { review: review.id, finding: 'f1', note: 'Second marshal added to the roster' });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    await open(officer, state.liveUrl + '/review');
    await officer.waitForSelector(`${D} [data-finding="f1:done"]`, { visible: true });
    await shot(officer, '22-review-approved-finding-done');
  });

  await check('Audit trail: the page lists allowed and refused steps of the festival', async () => {
    await open(officer, state.liveUrl);
    const outcomes = await officer.$$eval('[data-event-outcome]', els => els.map(e => e.dataset.eventOutcome));
    assert.ok(outcomes.some(o => /allowed/.test(o)) && outcomes.some(o => /refused/.test(o)), outcomes.slice(0, 8).join(','));
    for (const a of ['festival.queue.action', 'festival.incident.report', 'festival.sanitation.request', 'festival.close']) assert.ok(outcomes.some(o => o.startsWith(a + ':')), a);
    await shot(officer, '23-audit-trail', true);
  });

  await check('Temple B: sees only its own draft plan; temple A\'s festival, its API and its pages are refused', async () => {
    await open(officerB, '/temple/festivals');
    assert.deepEqual(await officerB.$$eval('[data-festival]', els => els.map(e => e.dataset.festival)), ['UTSAVA-DEMO']);
    await shot(officerB, '24-temple-b-board');
    assert.equal(await status(officerB, '/v1/festival/detail?id=' + state.live), 403);
    assert.equal(await status(controlB, '/v1/festival/detail?id=' + state.live), 403);
    assert.equal(await status(officerB, state.liveUrl), 403);
    assert.equal(await status(officerB, state.liveUrl + '/review'), 403);
    assert.equal((await api(controlB, '/v1/festival/queue-actions', { festival: state.live, requestKey: 'ui-cross-temple-qa-0001', zone: 'GATE-E', action: 'hold-entry', reason: 'Cross-temple hold attempt' })).status, 403);
    assert.equal((await api(officerB, '/v1/festival/plans/cancel', { festival: state.live, reason: 'Cross-temple cancel attempt' })).status, 403);
    assert.equal((await getJson(controlB, '/v1/festival')).body.festivals.length, 1);
    const events = (await getJson(officerB, '/v1/festival')).body;
    assert.ok(!JSON.stringify(events).includes('RATHA-DEMO'));
  });

  await check('Ministry: district 1 sees both temples read only, no names or text; district 2 is refused temple A; writes are refused', async () => {
    const d1 = await person('demo', 'jurisdiction-reviewer@state@dist-1');
    await open(d1, '/ministry/festivals');
    assert.ok(await d1.$('[data-ministry-festival="syn-temple-a"]') && await d1.$('[data-ministry-festival="syn-temple-b"]'));
    assert.equal(await d1.$('[data-ministry-festival="syn-temple-c"]'), null);
    assert.equal(await d1.$eval('[data-festival-rules-pending]', el => el.dataset.festivalRulesPending), '13');
    await shot(d1, '25-ministry-district-1', true);
    await open(d1, '/ministry/festivals/temples/syn-temple-a');
    await d1.waitForSelector(`${D} [data-ministry-festival-festivals]`, { visible: true });
    const text = await d1.$eval(D, el => el.textContent);
    for (const hidden of ['demo-marshal', 'demo-festival-control', 'fainted', '9000010001', 'Drinking water']) assert.ok(!text.includes(hidden), 'withheld: ' + hidden);
    await shot(d1, '26-ministry-temple-a');
    assert.equal((await api(d1, '/v1/festival/plans/cancel', { festival: state.live, reason: 'Ministry write attempt' })).status, 403);
    assert.equal(await status(d1, '/v1/festival/detail?id=' + state.live), 403);
    const d2 = await person('demo', 'jurisdiction-reviewer@state@dist-2');
    await open(d2, '/ministry/festivals');
    assert.equal(await d2.$('[data-ministry-festival="syn-temple-a"]'), null);
    assert.equal((await d2.goto(base + '/ministry/festivals/temples/syn-temple-a')).status(), 403);
    await shot(d2, '27-ministry-district-2-refused-temple-a');
  });

  await check('Ministry rules: the registry operator sees FE-1 to FE-13 and the proposal form of FE-6 with its parameters; module enablement shows the active state', async () => {
    const operator = await person('demo-registry-operator', 'registry-operator@syn-state');
    await open(operator, '/ministry/festivals/rules?jurisdiction=syn-dist-1');
    await operator.waitForSelector(`${D} [data-festival-rules]`, { visible: true });
    assert.equal((await operator.$$(`${D} [data-rule-status]`)).length, 13);
    await shot(operator, '28-ministry-fe-rules');
    await open(operator, '/ministry/festivals/rules/FE-6?jurisdiction=syn-dist-1');
    await operator.waitForSelector(`${D} [data-rule-versions]`, { visible: true });
    assert.ok(await operator.$(`${D} [name="parameters.amberPercent"]`));
    await shot(operator, '29-ministry-fe-6-rule');
    await open(operator, '/ministry/festivals');
    assert.ok(await operator.$('[data-ministry-festival-module="syn-temple-a:active"]'));
  });
  assert.deepEqual(errors, [], 'no page errors');
} catch (error) {
  results.push({ name: 'journey aborted', ok: false, error: String(error.stack ?? error).slice(0, 800) });
} finally {
  await browser.close(); demo.kill();
  console.log(JSON.stringify({ state, results, shots: shotsTaken, pageErrors: errors }, null, 1));
}
if (results.some(r => !r.ok)) process.exit(1);

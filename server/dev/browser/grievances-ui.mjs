// Chrome journey for devotee support and grievances (module 10) against its own local demo (synthetic roster, grievance seed for temples A
// and B; isolated development only): a devotee files a complaint in Kannada on temple A's public page and in English on temple B's → wrong
// access codes reveal nothing (same answer as an unknown reference) → the help desk records a complaint for a devotee in the right drawer and
// gets the reference and access code once → the help desk triages and assigns the Kannada complaint (a retry replays, a stale version is
// refused) → a second grievance officer is shown and refused (not the assignee) → the assigned officer responds and resolves in the drawer (a
// conflicting stale response is refused) → the devotee's private status shows the response and resolution → the case audit trail shows the
// allowed and refused steps → overdue and escalated cases for the help desk and the executive officer → temple B isolation → Ministry: district
// 1 sees overdue cases of A and B with restricted detail and the audit history, district 2 is refused → temple C (module not active) is closed.
// Screenshots go to OUT (default /tmp/grievance-shots).
// Usage: node dev/browser/grievances-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8099)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8099), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/grievance-shots';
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
async function devotee() {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 420, height: 900 });
  page.on('pageerror', e => errors.push('devotee: ' + String(e)));
  return page;
}
const shot = async (page, name, fullPage = false) => { await page.screenshot({ path: `${out}/${name}.png`, fullPage }); shotsTaken.push(name); };
const D = 'dialog[open]';
const submitIn = async (page, formName) => { await page.click(`${D} form[data-form="${formName}"] button[type=submit]`); await wait(1200); };
const formError = (page, formName) => page.$eval(`${D} form[data-form="${formName}"] [data-form-error]`, el => el.textContent).catch(() => '');
const fill = async (page, formName, values) => { for (const [k, v] of Object.entries(values)) { const sel = `${D} form[data-form="${formName}"] [name="${k}"]`; await page.$eval(sel, el => { el.value = ''; }); await page.type(sel, String(v)); } };
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, body);
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const state = {};
const kannadaText = 'ಪ್ರಸಾದ ಕೌಂಟರ್ ಮಧ್ಯಾಹ್ನಕ್ಕೆ ಮೊದಲೇ ಮುಚ್ಚಲಾಗಿತ್ತು; ಹಿರಿಯರು ಬಹಳ ಹೊತ್ತು ಕಾಯಬೇಕಾಯಿತು. (ಸಂಶ್ಲೇಷಿತ ಪರೀಕ್ಷೆ)';
async function fileComplaint(page, code, lang, values) {
  await open(page, `/temples/${encodeURIComponent(code)}/grievances${lang === 'en' ? '?lang=en' : ''}`);
  await page.waitForSelector('#grievance-form', { visible: true });
  assert.equal(await page.$eval('html', el => el.lang), lang);
  await page.select('#category', values.category);
  await page.type('#description', values.description);
  if (values.name) await page.type('#name', values.name);
  if (values.contactKind) { await page.select('#contactKind', values.contactKind); await page.type('#contact', values.contact); await page.click('#consent'); }
  await shot(page, `${values.shot}-filled`, true);
  await page.click('#grievance-form button[type=submit]');
  await page.waitForSelector('[data-result]:not([hidden]) [data-reference]', { visible: true });
  const reference = await page.$eval('[data-reference]', el => el.dataset.reference), accessCode = await page.$eval('[data-access-code]', el => el.dataset.accessCode);
  await shot(page, `${values.shot}-received`, true);
  return { reference, accessCode };
}
async function statusOf(page, code, lang, reference, accessCode) {
  await open(page, `/temples/${encodeURIComponent(code)}/grievances${lang === 'en' ? '?lang=en' : ''}`);
  await page.$eval('#reference', el => { el.value = ''; });
  await page.type('#reference', reference); await page.type('#status-form [name=accessCode]', accessCode);
  await page.click('#status-form button[type=submit]');
  await wait(800);
  const err = await page.$eval('#status-form [data-error]', el => el.textContent);
  const status = await page.$eval('[data-public-status-value]', el => el.dataset.publicStatusValue).catch(() => null);
  return { err, status };
}

try {
  const desk = await person('demo-helpdesk', 'helpdesk-operator@temple-a');
  const officer = await person('demo-grievance-officer', 'grievance-officer@temple-a');
  const otherOfficer = await person('demo-second-grievance-officer', 'grievance-officer@temple-a');
  const deskB = await person('demo-helpdesk', 'helpdesk-operator@temple-b');
  const eo = await person('demo', 'executive-officer@temple-a');
  state.codeA = (await getJson(desk, '/v1/grievances')).body.temple.registryCode;
  state.codeB = (await getJson(deskB, '/v1/grievances')).body.temple.registryCode;
  const pub = await devotee();

  await check('Kannada complaint on temple A\'s public page returns a reference and a private access code', async () => {
    const r = await fileComplaint(pub, state.codeA, 'kn', { shot: '01-public-kannada', category: 'prasada', description: kannadaText, name: 'ಸಂಶ್ಲೇಷಿತ ಭಕ್ತೆ', contactKind: 'phone', contact: '9000077777' });
    assert.match(r.reference, /^TR-SYN-[A-Z0-9-]+\/GRV\/\d{6}$/);
    assert.match(r.accessCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    Object.assign(state, { knRef: r.reference, knCode: r.accessCode });
  });

  await check('English complaint on temple B\'s public page; the language switch keeps the same temple', async () => {
    const r = await fileComplaint(pub, state.codeB, 'en', { shot: '02-public-english-temple-b', category: 'darshan', description: 'The darshan queue barricades blocked the wheelchair ramp this morning (synthetic test).' });
    assert.ok(r.reference.startsWith(state.codeB + '/GRV/'));
    Object.assign(state, { enRef: r.reference, enCode: r.accessCode });
  });

  await check('Private status: a guessed reference or wrong code reveals nothing (same answer as an unknown reference); the right code shows the status', async () => {
    const wrong = await statusOf(pub, state.codeA, 'en', state.knRef, 'AAAA-BBBB-CCCC');
    const next = state.knRef.replace(/(\d{6})$/, d => String(Number(d) + 50).padStart(6, '0'));
    const unknown = await statusOf(pub, state.codeA, 'en', next, 'AAAA-BBBB-CCCC');
    assert.equal(wrong.status, null); assert.ok(wrong.err.length > 0); assert.equal(wrong.err, unknown.err);
    await shot(pub, '03-status-wrong-code-refused', true);
    const crossTemple = await statusOf(pub, state.codeB, 'en', state.knRef, state.knCode);
    assert.equal(crossTemple.status, null, 'temple B\'s page does not answer for temple A references');
    const right = await statusOf(pub, state.codeA, 'kn', state.knRef, state.knCode);
    assert.equal(right.status, 'received');
    await shot(pub, '04-status-received-kannada', true);
  });

  await check('Help desk records a complaint for a devotee in the right drawer and gets the reference and access code once', async () => {
    await open(desk, '/temple/grievances');
    assert.ok(await desk.$('[data-grievance-pending]'), 'demo defaults are labelled');
    await shot(desk, '05-temple-a-register', true);
    await desk.click('[data-new-grievance]');
    await desk.waitForSelector(`${D} form[data-form="grievance-record"]`, { visible: true });
    await desk.select(`${D} form[data-form="grievance-record"] [name=channel]`, 'phone');
    await desk.select(`${D} form[data-form="grievance-record"] [name=language]`, 'en');
    await desk.select(`${D} form[data-form="grievance-record"] [name=category]`, 'cleanliness');
    await fill(desk, 'grievance-record', { description: 'Caller reports that drinking water taps near the east gate were dry all afternoon (synthetic, by telephone).', name: 'Synthetic Caller' });
    await submitIn(desk, 'grievance-record');
    // A name without the devotee's agreement is refused (data minimisation); tick the consent and submit again (same request key).
    assert.match(await formError(desk, 'grievance-record'), /consent/);
    await shot(desk, '06-help-desk-intake-consent-refused');
    await desk.click(`${D} form[data-form="grievance-record"] [name=consent]`);
    await submitIn(desk, 'grievance-record');
    await desk.waitForSelector(`${D} [data-access-code]`, { visible: true });
    state.deskCode = await desk.$eval(`${D} [data-access-code]`, el => el.dataset.accessCode);
    state.deskRef = (await desk.$eval(`${D} [data-grievance-detail]`, el => el.dataset.grievanceDetail)).split(':')[0];
    assert.match(state.deskCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    await shot(desk, '07-help-desk-issued-code');
    // Reopening the case later does not show the code again (no issued flag).
    const id = desk.url().split('/').pop().split('?')[0];
    await open(desk, '/temple/grievances/cases/' + id);
    assert.equal(await desk.$(`${D} [data-access-code]`), null);
    const desc = await desk.$eval(`${D} [data-grievance-text]`, el => el.textContent);
    assert.match(desc, /drinking water taps/);
  });

  await check('Help desk triages and assigns the Kannada complaint; a retry replays, a stale version is refused', async () => {
    const list = (await getJson(desk, '/v1/grievances')).body.cases;
    const kn = list.find(c => c.number === state.knRef);
    state.knId = kn.id;
    await open(desk, '/temple/grievances/cases/' + kn.id);
    await desk.waitForSelector(`${D} form[data-form="grievance-assign"]`, { visible: true });
    assert.match(await desk.$eval(`${D} [data-grievance-text]`, el => el.textContent), /ಪ್ರಸಾದ/);
    const assignee = await desk.$$eval(`${D} form[data-form="grievance-assign"] [name=assignee] option`, os => os.map(o => o.value).find(v => v.startsWith('demo-grievance-officer|')));
    assert.ok(assignee, 'the grievance officer is offered');
    await desk.select(`${D} form[data-form="grievance-assign"] [name=assignee]`, assignee);
    await desk.select(`${D} form[data-form="grievance-assign"] [name=priority]`, 'high');
    await shot(desk, '08-assign-drawer');
    await submitIn(desk, 'grievance-assign');
    await desk.waitForSelector(`${D} [data-grievance-detail$=":assigned:2"]`, { visible: true });
    await shot(desk, '09-assigned');
    const replay = await api(desk, '/v1/grievances/cases/assign', { case: kn.id, version: 1, category: 'prasada', priority: 'high', assignee });
    assert.deepEqual([replay.status, replay.body.case?.status ?? replay.body.replayed], [200, 'assigned']);
    const stale = await api(desk, '/v1/grievances/cases/assign', { case: kn.id, version: 1, category: 'prasada', priority: 'urgent', assignee });
    assert.deepEqual([stale.status, stale.body.error], [409, 'case_changed']);
    state.assignee = assignee;
  });

  await check('A second grievance officer sees the case is not theirs and is refused by the server', async () => {
    await open(otherOfficer, '/temple/grievances/cases/' + state.knId);
    await otherOfficer.waitForSelector(`${D} [data-not-assignee]`, { visible: true });
    assert.equal(await otherOfficer.$(`${D} form[data-form="grievance-respond"]`), null);
    const refused = await api(otherOfficer, '/v1/grievances/cases/respond', { case: state.knId, version: 2, requestKey: 'grs-ui-other-0001', text: 'Trying to answer a case that is not mine.' });
    assert.deepEqual([refused.status, refused.body.error], [403, 'not_case_assignee']);
    await shot(otherOfficer, '10-second-officer-not-assignee');
  });

  await check('The assigned officer adds an internal note, responds and resolves in the drawer; a conflicting stale response is refused', async () => {
    await open(officer, '/temple/grievances/cases/' + state.knId);
    await officer.waitForSelector(`${D} form[data-form="grievance-note"]`, { visible: true });
    await fill(officer, 'grievance-note', { text: 'Spoke to the kitchen supervisor; counter hours were cut for a staff shortage (internal).' });
    await submitIn(officer, 'grievance-note');
    await officer.waitForSelector(`${D} [data-grievance-notes] li`, { visible: true });
    await officer.waitForSelector(`${D} form[data-form="grievance-respond"]`, { visible: true });
    await fill(officer, 'grievance-respond', { text: 'ಪ್ರಸಾದ ಕೌಂಟರ್ ಈಗ ಮಧ್ಯಾಹ್ನ 2 ಗಂಟೆಯವರೆಗೆ ತೆರೆದಿರುತ್ತದೆ; ಹಿರಿಯರಿಗೆ ಪ್ರತ್ಯೇಕ ಸಾಲು. (Counter open until 2 pm, separate queue for elders.)' });
    await shot(officer, '11-respond-drawer');
    await submitIn(officer, 'grievance-respond');
    await officer.waitForSelector(`${D} [data-grievance-detail$=":responded:3"]`, { visible: true });
    const conflict = await api(officer, '/v1/grievances/cases/respond', { case: state.knId, version: 2, requestKey: 'grs-ui-stale-0001', text: 'A second, conflicting response from a stale tab.' });
    assert.deepEqual([conflict.status, conflict.body.error], [409, 'case_already_responded']);
    await officer.waitForSelector(`${D} form[data-form="grievance-resolve"]`, { visible: true });
    await officer.select(`${D} form[data-form="grievance-resolve"] [name=outcome]`, 'resolved');
    await fill(officer, 'grievance-resolve', { summary: 'Counter hours extended and an elders queue added; checked on two days.' });
    await submitIn(officer, 'grievance-resolve');
    await officer.waitForSelector(`${D} [data-grievance-detail$=":resolved:4"]`, { visible: true });
    await shot(officer, '12-resolved');
    const late = await api(officer, '/v1/grievances/cases/resolve', { case: state.knId, version: 3, requestKey: 'grz-ui-late-0001', outcome: 'not-upheld', summary: 'A conflicting resolution from a stale tab.' });
    assert.deepEqual([late.status, late.body.error], [409, 'case_resolved']);
  });

  await check('The devotee\'s private status shows the response and resolution, never the internal note', async () => {
    const r = await statusOf(pub, state.codeA, 'kn', state.knRef, state.knCode);
    assert.equal(r.status, 'resolved');
    const text = await pub.$eval('[data-status-result]', el => el.textContent);
    assert.match(text, /ಮಧ್ಯಾಹ್ನ 2 ಗಂಟೆ/); assert.match(text, /elders queue/);
    assert.ok(!/staff shortage|internal/.test(text), 'internal note never shown');
    await shot(pub, '13-status-resolved-kannada', true);
    const b = await statusOf(pub, state.codeB, 'en', state.enRef, state.enCode);
    assert.equal(b.status, 'received');
    await shot(pub, '14-status-temple-b-english', true);
  });

  await check('Audit trail in the case drawer shows allowed and refused steps, without complaint text', async () => {
    await open(desk, '/temple/grievances/cases/' + state.knId);
    await desk.waitForSelector(`${D} [data-grievance-events]`, { visible: true });
    const outcomes = await desk.$$eval(`${D} [data-event-outcome]`, els => els.map(e => e.dataset.eventOutcome));
    for (const o of ['grievance.case.submit:allowed', 'grievance.case.status:refused:access_code_mismatch', 'grievance.case.status:allowed', 'grievance.case.assign:allowed',
      'grievance.case.assign:refused:case_changed', 'grievance.case.respond:refused:not_case_assignee', 'grievance.case.note:allowed', 'grievance.case.respond:allowed',
      'grievance.case.respond:refused:case_already_responded', 'grievance.case.resolve:allowed', 'grievance.case.resolve:refused:case_resolved']) {
      assert.ok(outcomes.includes(o), o + ' in ' + outcomes.join(','));
    }
    const trail = await desk.$eval(`${D} [data-grievance-events]`, el => el.textContent);
    assert.ok(!/ಪ್ರಸಾದ ಕೌಂಟರ್|9000077777|staff shortage/.test(trail));
    await shot(desk, '15-audit-trail', true);
  });

  await check('Overdue cases: the help desk and the executive officer see overdue and escalated cases', async () => {
    await open(desk, '/temple/grievances');
    const overdue = await desk.$$eval('[data-grievance-overdue] [data-grievance]', els => els.map(e => e.dataset.grievance));
    assert.ok(overdue.length >= 2, overdue.join(','));
    assert.match(await desk.$eval('[data-grievance-overdue]', el => el.textContent), /Escalated to EO/);
    await shot(desk, '16-help-desk-overdue', true);
    await open(eo, '/temple/grievances');
    assert.deepEqual(await eo.$$eval('[data-grievance-overdue] [data-grievance]', els => els.map(e => e.dataset.grievance)), overdue);
    await shot(eo, '17-executive-officer-overdue', true);
    // The EO is an overseer: sees the case without the complaint text.
    await open(eo, '/temple/grievances/cases/' + state.knId);
    await eo.waitForSelector(`${D} [data-grievance-text-hidden]`, { visible: true });
    state.overdueA = overdue;
  });

  await check('Temple B sees only its own cases and is refused temple A\'s case', async () => {
    await open(deskB, '/temple/grievances');
    const numbers = await deskB.$$eval('[data-grievance]', els => els.map(e => e.dataset.grievance));
    assert.ok(numbers.length >= 3 && numbers.every(n => n.startsWith(state.codeB + '/')), numbers.join(','));
    await shot(deskB, '18-temple-b-own-cases', true);
    assert.equal((await deskB.goto(base + '/temple/grievances/cases/' + state.knId)).status(), 403);
    await open(deskB, '/temple/grievances');
    assert.equal((await getJson(deskB, '/v1/grievances/case?id=' + state.knId)).status, 403);
    const cross = await api(deskB, '/v1/grievances/cases/notes', { case: state.knId, requestKey: 'gnt-ui-cross-0001', text: 'Cross-temple note attempt' });
    assert.equal(cross.status, 403);
  });

  await check('Ministry: district 1 sees overdue cases of temples A and B with restricted detail and the audit history; district 2 is refused', async () => {
    const d1 = await person('demo', 'jurisdiction-reviewer@state@dist-1');
    await open(d1, '/ministry/grievances');
    for (const t of ['syn-temple-a', 'syn-temple-b']) assert.match(await d1.$eval(`[data-ministry-grievance-overdue^="${t}:"]`, el => el.dataset.ministryGrievanceOverdue), new RegExp('^' + t + ':[1-9]'));
    const listed = await d1.$$eval('[data-ministry-grievance]', els => els.map(e => [e.dataset.ministryGrievance, e.getAttribute('href')]));
    assert.ok(listed.length >= 3);
    await shot(d1, '19-ministry-district-1', true);
    const [ref, href] = listed.find(([n]) => n.startsWith(state.codeA + '/'));
    await open(d1, href);
    await d1.waitForSelector(`${D} [data-ministry-grievance-history]`, { visible: true });
    const text = await d1.$eval(D, el => el.textContent);
    assert.ok(text.includes(ref) && /grievance\.case\.submit/.test(text) && /grievance\.case\.assign/.test(text));
    assert.ok(!/ಬೆಳಗಿನ ಪ್ರಸಾದ|9000011111|devotee\.synthetic@example\.org|ಸಂಶ್ಲೇಷಿತ ಭಕ್ತ/.test(text), 'no complaint text or contact for the Ministry');
    await shot(d1, '20-ministry-case-history');
    const notOverdue = await getJson(d1, '/v1/ministry/grievances/case?id=' + state.knId);
    assert.deepEqual([notOverdue.status, notOverdue.body.error], [404, 'case_not_overdue']);
    state.ministryCase = href.split('/').pop();
    const d2 = await person('demo', 'jurisdiction-reviewer@state@dist-2');
    await open(d2, '/ministry/grievances');
    assert.equal(await d2.$('[data-ministry-grievance-overdue^="syn-temple-a:"]'), null);
    await shot(d2, '21-ministry-district-2', true);
    assert.equal((await d2.goto(base + href)).status(), 403);
    await shot(d2, '22-ministry-district-2-refused');
    // Temple staff cannot open the Ministry view.
    assert.equal((await getJson(desk, '/v1/ministry/grievances')).status, 403);
  });

  await check('Temple C (module not active) shows the page closed; intake is refused by the server', async () => {
    const d2 = await person('demo-helpdesk', 'helpdesk-operator@temple-b');
    const codeC = state.codeA.replace(/\d+$/, n => String(Number(n) + 2).padStart(n.length, '0'));
    await open(pub, `/temples/${encodeURIComponent(codeC)}/grievances?lang=en`);
    const closed = await pub.$('[data-closed]');
    if (closed) {
      await shot(pub, '23-temple-c-closed', true);
      const r = await pub.evaluate(async c => { const x = await fetch(`/v1/public/temples/${encodeURIComponent(c)}/grievances`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestKey: 'pub-ui-closed-0001', language: 'en', category: 'other', description: 'Should be refused: module not active.' }) }); return { status: x.status, body: await x.json() }; }, codeC);
      assert.equal(r.body.error, 'grievances_module_not_active');
    } else assert.fail('temple C page not closed at ' + codeC);
    await d2.close();
  });
  assert.deepEqual(errors, [], 'no page errors');
} catch (error) {
  results.push({ name: 'journey aborted', ok: false, error: String(error.stack ?? error).slice(0, 800) });
} finally {
  await browser.close(); demo.kill();
  console.log(JSON.stringify({ state: { ...state, knCode: state.knCode ? 'shown-once' : null, enCode: state.enCode ? 'shown-once' : null, deskCode: state.deskCode ? 'shown-once' : null }, results, shots: shotsTaken, pageErrors: errors }, null, 1));
}
if (results.some(r => !r.ok)) process.exit(1);

// Chrome journey for institutional extensions (module 19) against its own local demo (synthetic roster; institutional seed; isolated development only):
// temple A has all six capabilities active, temple B only mantapa and education. The executive officer proposes a hall in the right drawer and cannot approve it,
// a different approver does → the officer books a cultural programme, the accountant records its advance → a marriage booking can never get a public card →
// the officer drafts a public card, the author cannot publish it and a different approver does → the public no-script page shows it and nothing private →
// the help desk enrols a student, the teacher marks attendance, only the bound teacher may → the supervisor records feed and a death that a different person
// confirms → a scholarship application is verified, awarded by a third person within the budget and paid on the simulated rail → clinical data is refused on
// an affiliated charity → rescheduling the programme withdraws its public card → temple B (two capabilities) sees nothing of A, is refused A's records and its
// disabled capabilities → Ministry: district 1 sees both temples read only (no names, no text); district 2 is refused temple A; two Ministry people enable a capability
// for temple B; the IN rules open for the Ministry. Screenshots go to OUT (default /tmp/institutional-shots).
// Usage: node dev/browser/institutional-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8097)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8097), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/institutional-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_INSTITUTIONS: 'local' }, stdio: 'ignore' });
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
const setField = (page, formName, name, value) => page.$eval(`${formSel(formName)} [name="${name}"]`, (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, String(value));
const submitForm = async (page, formName, values = {}) => {
  await page.waitForSelector(formSel(formName), { visible: true });
  for (const [k, v] of Object.entries(values)) await setField(page, formName, k, v);
  await page.click(`${formSel(formName)} button[type=submit]`);
  await wait(1500);
};
const formError = async (page, formName) => (await page.$eval(`${formSel(formName)} [data-form-error]`, el => el.textContent.trim()).catch(() => ''));
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, body);
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const status = (page, path) => page.evaluate(async p => (await fetch(p)).status, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const day = n => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);
const state = {};
const rk = p => p + '-ui-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);

try {
  const officer = await person('demo', 'executive-officer@temple-a');
  const approver = await person('demo-tariff-approver', 'appointed-administrator@temple-a');
  const supervisor = await person('demo-institution-supervisor', 'module-supervisor@temple-a');
  const desk = await person('demo-helpdesk', 'helpdesk-operator@temple-a');
  const accountant = await person('demo-sanitation-accountant', 'accountant@temple-a');
  const teacher = await person('demo-priest', 'ritual-worker@temple-a');
  const officerB = await person('demo', 'executive-officer@temple-b');

  await check('Temple A hub: six capabilities active, IN rules labelled synthetic fixtures, public cards published; nothing of temple B', async () => {
    await open(officer, '/temple/institutions');
    const states = await officer.$$eval('[data-capability]', els => els.map(e => e.dataset.capability));
    assert.equal(states.length, 6); assert.ok(states.every(s => s.endsWith(':active')), states.join(','));
    const rules = await officer.$$eval('[data-rule-state]', els => els.map(e => e.dataset.ruleState.split(':')[1]));
    assert.equal(rules.length, 3); assert.ok(rules.every(s => s === 'approved-synthetic-fixture'));
    const hub = (await getJson(officer, '/v1/institutional')).body;
    Object.assign(state, { code: hub.temple.registryCode });
    assert.equal(hub.cards.published, 5);
    await shot(officer, '01-temple-a-hub', true);
  });

  await check('Hall: the officer proposes it in the drawer and cannot approve it; a different approver does', async () => {
    await open(officer, '/temple/institutions/new-hall');
    await submitForm(officer, 'hall-propose', { code: 'UI-HALL', name: 'Synthetic UI hall', capacity: 150, tariff: 12000 });
    const halls = (await getJson(officer, '/v1/institutional/mantapa')).body.halls;
    const hall = halls.find(h => h.code === 'UI-HALL');
    assert.ok(hall && hall.status === 'proposed'); state.hall = hall.id;
    assert.equal((await api(officer, '/v1/institutional/halls/decide', { hall: hall.id, decision: 'approve', reason: 'Self approval attempt' })).status, 403);
    await open(approver, '/temple/institutions/hall/' + hall.id);
    await submitForm(approver, 'hall-approve', { reason: 'Verified in the browser walkthrough' });
    assert.equal((await getJson(officer, '/v1/institutional/halls?id=' + hall.id)).body.hall.status, 'active');
    await shot(approver, '02-hall-approved');
  });

  await check('Programme: booked in the drawer, double booking refused, the accountant records the advance; a wedding never gets a card', async () => {
    await open(officer, '/temple/institutions/new-programme?hall=' + state.hall);
    await submitForm(officer, 'programme-book', { hall: state.hall, kind: 'cultural', title: 'Synthetic UI concert', day: day(15), start: '18:00', end: '20:30', guests: 100, organiserName: 'Synthetic UI Society', organiserPhone: '9000040001' });
    const prg = (await getJson(officer, '/v1/institutional/mantapa')).body.programmes.find(p => p.title === 'Synthetic UI concert');
    assert.ok(prg); state.programme = prg.id;
    const clash = await api(officer, '/v1/institutional/programmes', { hall: state.hall, requestKey: rk('prg'), kind: 'cultural', day: day(15), start: '19:00', end: '21:00', title: 'Clash', organiserName: 'Synthetic Other', organiserPhone: '9000040002', guests: 10 });
    assert.equal(clash.status, 409); assert.equal(clash.body.error, 'hall_not_available');
    await open(accountant, '/temple/institutions/programme/' + prg.id);
    await submitForm(accountant, 'programme-payment', { kind: 'advance', amount: 3000, mode: 'cash' });
    assert.equal((await getJson(officer, '/v1/institutional/programmes?id=' + prg.id)).body.programme.status, 'confirmed');
    await shot(accountant, '03-programme-paid');
    const wedding = await api(officer, '/v1/institutional/programmes', { hall: state.hall, requestKey: rk('prg'), kind: 'marriage', day: day(30), start: '09:00', end: '12:00', title: 'Synthetic UI wedding', organiserName: 'Synthetic UI Family', organiserPhone: '9000040003', guests: 80 });
    assert.equal(wedding.status, 201);
    const refused = await api(officer, '/v1/institutional/cards', { requestKey: rk('crd'), source: { kind: 'programme', id: wedding.body.programme.id }, title_kn: 'ಮದುವೆ', summary_kn: 'ಸಾರ್ವಜನಿಕ ವಿವರ ಇಲ್ಲಿ ಇರಬಾರದು', title_en: 'Wedding', summary_en: 'This must never be public' });
    assert.equal(refused.status, 409); assert.equal(refused.body.error, 'marriage_never_public');
  });

  await check('Public card: drafted in the drawer, the author cannot publish, a different approver does; the no-script page shows it and nothing private', async () => {
    await open(officer, `/temple/institutions/new-card?kind=programme&source=${state.programme}`);
    await submitForm(officer, 'card-draft', { title_kn: 'ಸಂಗೀತ ಕಾರ್ಯಕ್ರಮ', summary_kn: 'ಸಾರ್ವಜನಿಕ ಸಂಗೀತ ಕಾರ್ಯಕ್ರಮದ ವಿವರ', title_en: 'Concert', summary_en: 'A public concert in the temple hall' });
    const cards = (await getJson(officer, '/v1/institutional/cards')).body.cards;
    const card = cards.find(c => c.status === 'draft' && c.sourceId === state.programme);
    assert.ok(card); state.card = card.id;
    assert.equal((await api(officer, '/v1/institutional/cards/publish', { card: card.id })).status, 403);
    const before = await (await fetch(`${base}/v1/public/temples/${state.code}/institutions`)).json();
    assert.ok(!JSON.stringify(before).includes('A public concert'));
    await open(approver, '/temple/institutions/card/' + card.id);
    await submitForm(approver, 'card-publish');
    let html = '';
    for (let i = 0; i < 20 && !html.includes('A public concert'); i++) { html = await (await fetch(`${base}/temples/${state.code}/institutions?lang=en`)).text(); if (!html.includes('A public concert')) await wait(250); }
    assert.ok(html.includes('A public concert') && !/<script/i.test(html), html.slice(html.indexOf('<main'), html.indexOf('<main') + 900) + ' CARD ' + JSON.stringify((await getJson(officer, '/v1/institutional/cards')).body.cards.map(c => [c.sourceId === state.programme, c.status, c.current, c.texts?.en?.summary])));
    for (const secret of ['Synthetic UI Society', '9000040001', 'Synthetic UI wedding', 'Synthetic Family']) assert.ok(!html.includes(secret), secret);
    const pub = await browser.newPage(); await pub.setViewport({ width: 1100, height: 900 });
    await pub.goto(`${base}/temples/${state.code}/institutions?lang=en`, { waitUntil: 'load' }); await shot(pub, '04-public-page', true); await pub.close();
  });

  await check('Education: the help desk enrols a student; only the bound teacher marks attendance', async () => {
    const course = (await getJson(desk, '/v1/institutional/education')).body.courses.find(c => c.code === 'VEDA1');
    assert.ok(course); state.course = course.id;
    await open(desk, '/temple/institutions/course/' + course.id);
    await submitForm(desk, 'course-enrol', { studentName: 'Synthetic UI Student', dob: '2004-01-01' });
    const detail = (await getJson(officer, '/v1/institutional/courses?id=' + course.id)).body;
    const student = detail.roster.find(r => r.student.name === 'Synthetic UI Student');
    assert.ok(student);
    const sunday = day(-((new Date(day(0) + 'T00:00:00Z').getUTCDay() + 7) % 7 || 7) - 7);
    const other = await person('demo-second-priest', 'ritual-worker@temple-a');
    const refused = await api(other, '/v1/institutional/attendance', { course: course.id, day: sunday, marks: { [student.id]: 'present' } });
    assert.equal(refused.status, 403); assert.equal(refused.body.error, 'not_course_teacher');
    const marked = await api(teacher, '/v1/institutional/attendance', { course: course.id, day: sunday, marks: { [student.id]: 'present' } });
    assert.equal(marked.status, 200, JSON.stringify(marked.body));
    await open(teacher, '/temple/institutions/course/' + course.id); await shot(teacher, '05-course-teacher');
  });

  await check('Goshala: feed logged in the drawer; a death needs a different person to confirm', async () => {
    await open(supervisor, '/temple/institutions/feed');
    await submitForm(supervisor, 'feed-log', { shed: 'SHED1', day: day(0), item: 'dry-fodder', quantityKg: 25 });
    const animal = (await getJson(supervisor, '/v1/institutional/goshala')).body.animals.find(a => a.tag === 'CALF-0001');
    assert.ok(animal); state.animal = animal.id;
    const death = await api(supervisor, '/v1/institutional/animals/events', { animal: animal.id, type: 'death', day: day(0), reason: 'Found lifeless in the shed (synthetic)' });
    assert.equal(death.status, 200);
    assert.equal((await api(supervisor, '/v1/institutional/animals/confirm', { animal: animal.id, decision: 'confirm', note: 'Self confirmation' })).status, 403);
    await open(approver, '/temple/institutions/animal/' + animal.id); await shot(approver, '06-animal-confirm');
    await submitForm(approver, 'animal-confirm', { reason: 'Seen and recorded in the walkthrough' });
    assert.equal((await getJson(supervisor, '/v1/institutional/animals?id=' + animal.id)).body.animal.status, 'deceased');
  });

  await check('Scholarship: a new application is verified, awarded by a third person within the budget and paid on the simulated rail', async () => {
    const scheme = (await getJson(supervisor, '/v1/institutional/scholarships')).body.schemes.find(x => x.code === 'MERIT');
    assert.ok(scheme); state.scheme = scheme.id;
    await open(desk, '/temple/institutions/scheme/' + scheme.id);
    await submitForm(desk, 'application-create', { applicantName: 'Synthetic UI Applicant', dob: '2010-02-02', guardianName: 'Synthetic UI Guardian', guardianPhone: '9000040004', school: 'Synthetic UI School', className: 'Class 10', income: 90000,
      docType1: 'income-certificate', docRef1: 'SYN-INC-UI', docType2: 'school-letter', docRef2: 'SYN-SCH-UI' });
    const app = (await getJson(supervisor, `/v1/institutional/schemes?id=${scheme.id}`)).body.applications?.find?.(a => a.status === 'received') ?? null;
    assert.ok(app, 'application listed on the scheme'); state.application = app.id;
    assert.equal((await api(desk, '/v1/institutional/applications/verify', { application: app.id, outcome: 'verified', note: 'Self' })).status, 403);
    await open(supervisor, '/temple/institutions/application/' + app.id);
    await submitForm(supervisor, 'application-verify', { outcome: 'verified', note: 'Documents checked in the walkthrough' });
    const tooMuch = await api(approver, '/v1/institutional/applications/award', { application: app.id, amount: 11000, payee: 'institution', reason: 'Above the scheme maximum' });
    assert.ok(tooMuch.status === 400 || tooMuch.status === 409, 'award above the maximum is refused');
    await open(approver, '/temple/institutions/application/' + app.id);
    await submitForm(approver, 'application-award', { amount: 9000, payee: 'institution', reason: 'Within the remaining budget' });
    await open(accountant, '/temple/institutions/application/' + app.id);
    await submitForm(accountant, 'application-disburse', { amount: 9000, mode: 'bank-transfer' });
    const paid = (await getJson(accountant, '/v1/institutional/applications?id=' + app.id)).body.application;
    assert.equal(paid.disbursedMinor, 900_000);
    await shot(accountant, '07-application-paid');
  });

  await check('Affiliated charity: clinical data is refused; the card follows the programme: rescheduling withdraws it', async () => {
    const refused = await api(officer, '/v1/institutional/affiliates', { requestKey: rk('aff'), code: 'UIAFF', name: 'Synthetic UI charity', kind: 'charity', operatedBy: 'partner', linkUrl: 'https://charity.example.org/x', services: 'Visitor information', summary_kn: 'ಸಾರ್ವಜನಿಕ ಮಾಹಿತಿಯ ವಿವರ ಇಲ್ಲಿದೆ', summary_en: 'Public information about the charity', patientName: 'Synthetic patient' });
    assert.equal(refused.status, 400); assert.equal(refused.body.error, 'clinical_data_not_accepted');
    await open(officer, '/temple/institutions/affiliates'); await shot(officer, '08-affiliates');
    const moved = await api(officer, '/v1/institutional/programmes/reschedule', { programme: state.programme, day: day(16), start: '18:00', end: '20:30', reason: 'Moved a day in the walkthrough' });
    assert.equal(moved.status, 200);
    const view = await (await fetch(`${base}/v1/public/temples/${state.code}/institutions`)).json();
    assert.ok(!JSON.stringify(view).includes('A public concert'), 'the card is withdrawn until approved again');
  });

  await check('Temple B: two capabilities only; nothing of A; A\'s records are refused; disabled capabilities record nothing', async () => {
    await open(officerB, '/temple/institutions');
    const states = await officerB.$$eval('[data-capability]', els => els.map(e => e.dataset.capability));
    assert.deepEqual(states.filter(s => s.endsWith(':active')).map(s => s.split(':')[0]).sort(), ['education', 'mantapa']);
    await shot(officerB, '09-temple-b-hub', true);
    assert.equal(await status(officerB, '/temple/institutions/hall/' + state.hall), 404);
    assert.equal((await getJson(officerB, '/v1/institutional/halls?id=' + state.hall)).status, 403);
    assert.equal((await getJson(officerB, '/v1/institutional/courses?id=' + state.course)).status, 403);
    assert.equal((await api(officerB, '/v1/institutional/schemes/decide', { scheme: state.scheme, decision: 'approve', reason: 'Cross temple' })).status, 403);
    const own = await api(officerB, '/v1/institutional/animals', { requestKey: rk('ani'), tag: 'B-1', species: 'cow', sex: 'female', source: 'donated', arrivedOn: day(-3), shed: 'S1' });
    assert.equal(own.status, 409); assert.match(own.body.error, /module_not_active/);
    const pubB = await (await fetch(`${base}/v1/public/temples/${(await getJson(officerB, '/v1/institutional')).body.temple.registryCode}/institutions`)).json();
    assert.deepEqual(pubB.sections, {});
  });

  await check('Ministry: district 1 reads both temples read only, no names or text; district 2 is refused temple A; two Ministry people enable goshala at B; IN rules open', async () => {
    const d1 = await person('demo', 'jurisdiction-reviewer@state@dist-1');
    await open(d1, '/ministry/institutions');
    assert.ok(await d1.$('[data-ministry-institutions]'));
    const text = await d1.evaluate(() => document.body.innerText);
    for (const secret of ['Synthetic UI Society', 'Synthetic UI Student', 'Synthetic UI Applicant', '9000040001', 'Synthetic Sponsor']) assert.ok(!text.includes(secret), secret);
    await shot(d1, '10-ministry-hub', true);
    await open(d1, '/ministry/institutions/temples/syn-temple-a'); await d1.waitForSelector(`${D} [data-fig]`, { visible: true }); await shot(d1, '11-ministry-temple-a');
    assert.equal((await api(d1, '/v1/institutional/halls', { requestKey: rk('hal'), code: 'MIN', name: 'Ministry hall', capacity: 100, tariff: 100 })).status, 403);
    const d2 = await person('demo', 'jurisdiction-reviewer@state@dist-2');
    assert.equal((await d2.goto(base + '/ministry/institutions/temples/syn-temple-a')).status(), 403);
    const operator = await person('demo-registry-operator', 'registry-operator@syn-state');
    const proposed = await api(operator, '/v1/hospitality/module/propose', { temple: 'syn-temple-b', module: 'goshala', state: 'active', reason: 'Enable the goshala for the walkthrough' });
    assert.equal(proposed.status, 201); assert.equal(proposed.body.drawerUrl, '/ministry/institutions');
    assert.equal((await api(operator, '/v1/hospitality/module/decide', { change: proposed.body.change.id, decision: 'approve', reason: 'Self' })).status, 403);
    const regApprover = await person('demo-registry-approver', 'registry-approver@syn-state@syn-dist-1');
    assert.equal((await api(regApprover, '/v1/hospitality/module/decide', { change: proposed.body.change.id, decision: 'approve', reason: 'Approved in the walkthrough' })).status, 200);
    await open(officerB, '/temple/institutions');
    assert.ok((await officerB.$$eval('[data-capability]', els => els.map(e => e.dataset.capability))).includes('goshala:active'));
    await open(operator, '/ministry/institutions/rules?jurisdiction=syn-dist-1');
    await operator.waitForSelector(`${D} [data-institutional-rules]`, { visible: true });
    assert.equal((await operator.$$(`${D} [data-rule-status]`)).length, 16);   // IN-1..IN-16 (IN-15, IN-16 added in pre-GCP batch 10)
    await shot(operator, '12-ministry-in-rules');
    await open(operator, '/ministry/institutions/rules/IN-6?jurisdiction=syn-dist-1');
    await operator.waitForSelector(`${D} [data-rule-versions]`, { visible: true });
    await shot(operator, '13-ministry-in-6-rule');
  });
  assert.deepEqual(errors, [], 'no page errors');
} catch (error) {
  results.push({ name: 'journey aborted', ok: false, error: String(error.stack ?? error).slice(0, 800) });
} finally {
  await browser.close(); demo.kill();
  console.log(JSON.stringify({ state, results, shots: shotsTaken, pageErrors: errors }, null, 1));
}
if (results.some(r => !r.ok)) process.exit(1);

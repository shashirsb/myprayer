// Chrome journey for pilgrim amenities (module 14) against its own local demo (synthetic roster; amenities seed for temples A and B; isolated
// development only): the temple A board lists every amenity kind with AM rules as synthetic fixtures and nothing of temple B → the counter attendant
// takes a footwear deposit in the right drawer and sees the claim slip once → a wrong check code is refused, the right one returns the item and the
// token cannot be used twice → the attendant offers a handover, the second attendant counts blind and accepts; the first can no longer take deposits →
// tonsure: a walk-in is added and checked in to a barber on duty, the barber completes it from their work list, the slot is full for a further walk-in;
// an appointment is booked for tomorrow → parking: a car is let in, the same plate is refused a second pass, a wrong plate cannot take it out, the
// right one can → staff permissions: a barber cannot take deposits, an attendant cannot approve fees or open another station's counter →
// temple B sees nothing of A and cannot reclaim A's token → Ministry: district 1 sees counts for A and B only (no tokens, plates or names), cannot
// write; district 2 is refused temple A; the registry operator sees AM-1 to AM-12 → the public page shows the published route, not deposits.
// Screenshots go to OUT (default /tmp/amenities-shots).
// Usage: node dev/browser/amenities-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8099)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8099), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/amenities-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_AMENITIES_SEED: 'local' }, stdio: process.env.DEMO_LOG ? 'inherit' : 'ignore' });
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
const formError = (page, formName) => page.$eval(`${formSel(formName)} [data-form-error]`, el => el.textContent.trim());
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, body);
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const status = (page, path) => page.evaluate(async p => (await fetch(p)).status, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const day = n => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);
const state = {};
const pointsOf = async page => Object.fromEntries((await getJson(page, '/v1/amenities')).body.points.map(p => [p.code, p.id]));

try {
  const officer = await person('demo', 'executive-officer@temple-a');
  const supervisor = await person('demo-amenity-supervisor', 'module-supervisor@temple-a');
  const attendant = await person('demo-amenity-attendant', 'cashier@temple-a');
  const attendant2 = await person('demo-second-attendant', 'cashier@temple-a');
  const parking = await person('demo-parking-attendant', 'cashier@temple-a');
  const barber2 = await person('demo-second-barber', 'ritual-worker@temple-a');

  await check('Temple A board: every amenity kind, AM-1 to AM-12 as synthetic fixtures, nothing of temple B', async () => {
    await open(officer, '/temple/amenities');
    const codes = await officer.$$eval('[data-point]', els => els.map(e => e.dataset.point));
    for (const c of ['FW-A1', 'CL-A1', 'PH-A1', 'BG-A1', 'RH-A1', 'TN-A1', 'PK-A1', 'VS-A1']) assert.ok(codes.includes(c), 'board lists ' + c);
    assert.ok(!codes.includes('FW-B1'));
    const rules = await officer.$$eval('[data-rule-state]', els => els.map(e => e.dataset.ruleState.split(':')[1]));
    assert.equal(rules.length, 12); assert.ok(rules.every(s => s === 'approved-synthetic-fixture'), rules.join(','));
    Object.assign(state, { points: await pointsOf(officer) });
    await shot(officer, '01-temple-a-board', true);
  });

  await check('Deposit: the counter attendant takes a footwear deposit in the drawer and sees the claim slip once', async () => {
    await open(attendant, '/temple/amenities/' + state.points['FW-A1'] + '/deposit');
    await attendant.waitForSelector(formSel('amenity-deposit'), { visible: true });
    await fill(attendant, 'amenity-deposit', { items: '2', description: 'Two pairs, brown sandals (UI)' });
    await shot(attendant, '02-deposit-drawer');
    await submitIn(attendant, 'amenity-deposit');
    await attendant.waitForSelector(`${D} [data-claim-slip]`, { visible: true });
    state.token = await attendant.$eval(`${D} [data-claim-token]`, el => el.textContent.trim());
    state.code = await attendant.$eval(`${D} [data-claim-code]`, el => el.textContent.trim());
    assert.match(state.token, /^FW-A1-\d{4}$/); assert.match(state.code, /^\d{4,8}$/);
    await shot(attendant, '03-claim-slip');
    // Another attendant does not see the code: the slip is shown only to its issuer.
    const url = attendant.url().replace(base, '');
    await open(attendant2, url);
    assert.equal(await attendant2.$(`${D} [data-claim-code]`), null);
  });

  await check('Reclaim: a wrong check code is refused; the right one returns the item; the token cannot be used twice', async () => {
    await open(attendant, '/temple/amenities/' + state.points['FW-A1'] + '/return');
    await attendant.waitForSelector(formSel('amenity-return'), { visible: true });
    const wrong = String((Number(state.code[0]) + 1) % 10) + state.code.slice(1);
    await fill(attendant, 'amenity-return', { token: state.token, checkCode: wrong });
    await submitIn(attendant, 'amenity-return');
    assert.match(await formError(attendant, 'amenity-return'), /check code|does not match|wrong/i);
    await shot(attendant, '04-return-wrong-code');
    await fill(attendant, 'amenity-return', { token: state.token, checkCode: state.code });
    await submitIn(attendant, 'amenity-return');
    await open(attendant, '/temple/amenities/' + state.points['FW-A1']);
    await attendant.waitForSelector(`[data-deposit="${state.token}:returned"]`);
    await shot(attendant, '05-returned', true);
    const again = await api(attendant, '/v1/amenities/deposits/return', { token: state.token, checkCode: state.code });
    assert.equal(again.status, 409, JSON.stringify(again.body));
  });

  await check('Handover: the attendant offers custody, the second attendant counts blind and accepts; the first can no longer take deposits', async () => {
    const view = (await getJson(attendant, '/v1/amenities/point?id=' + state.points['FW-A1'])).body;
    const held = view.deposits.filter(d => d.status === 'held').length;
    await open(attendant, '/temple/amenities/' + state.points['FW-A1'] + '/custody');
    await attendant.waitForSelector(formSel('amenity-handover'), { visible: true });
    await fill(attendant, 'amenity-handover', { count: String(held) });
    await submitIn(attendant, 'amenity-handover');
    await attendant.waitForSelector(`${D} [data-handover$=":pending"]`, { visible: true });
    await shot(attendant, '06-handover-offered');
    assert.equal((await api(attendant, '/v1/amenities/deposits', { point: state.points['FW-A1'], requestKey: 'ui-blocked-1', items: 1, description: 'During handover' })).status, 409);
    await open(attendant2, '/temple/amenities/' + state.points['FW-A1'] + '/custody');
    await attendant2.waitForSelector(formSel('amenity-handover-accept'), { visible: true });
    await fill(attendant2, 'amenity-handover-accept', { count: String(held) });
    await submitIn(attendant2, 'amenity-handover-accept');
    await attendant2.waitForSelector(`${D} [data-custody="demo-second-attendant"]`, { visible: true });
    await shot(attendant2, '07-handover-accepted');
    await open(attendant, '/temple/amenities/' + state.points['FW-A1'] + '/deposit');
    await attendant.waitForSelector(`${D} [data-amenity-need-custody]`, { visible: true });
    assert.equal((await api(attendant, '/v1/amenities/deposits', { point: state.points['FW-A1'], requestKey: 'ui-blocked-2', items: 1, description: 'Not custodian' })).status, 403);
  });

  await check('Tonsure: a walk-in is checked in to a barber on duty, the barber completes it; the slot is full for one more; tomorrow is bookable', async () => {
    const hall = state.points['TN-A1'];
    await open(attendant, '/temple/amenities/' + hall + '/tonsure');
    await attendant.waitForSelector(formSel('amenity-tonsure-walkin'), { visible: true });
    await fill(attendant, 'amenity-tonsure-walkin', { devoteeName: 'Synthetic walk-in (UI)' });
    await submitIn(attendant, 'amenity-tonsure-walkin');
    const appts = (await getJson(attendant, '/v1/amenities/point?id=' + hall)).body.appointments;
    const mine = appts.find(a => a.devoteeName === 'Synthetic walk-in (UI)');
    assert.ok(mine, 'walk-in booked: ' + JSON.stringify(appts.map(a => [a.devoteeName, a.status])));
    await attendant.waitForSelector(`${D} [data-appointment="${mine.number}:booked"]`, { visible: true });
    await shot(attendant, '08-tonsure-walkin');
    const checkIn = await attendant.$$(`${D} form[data-form="amenity-tonsure-checkin"]`);
    let form;
    for (const f of checkIn) if (await f.$eval('[name=appointment]', (el, id) => el.value === id, mine.id)) form = f;
    assert.ok(form, 'check-in form for the walk-in');
    await form.$eval('[name=barber]', el => { el.value = 'demo-second-barber'; });
    await form.$eval('button[type=submit]', b => b.click()); await wait(1300);
    await attendant.waitForSelector(`${D} [data-appointment="${mine.number}:checked-in"]`, { visible: true });
    const more = await api(attendant, '/v1/amenities/tonsure', { point: hall, requestKey: 'ui-walkin-3', walkIn: 'true', persons: 1, devoteeName: 'One too many' });
    assert.equal(more.status, 409, JSON.stringify(more.body));
    await open(barber2, '/temple/amenities/work');
    await barber2.waitForSelector(`${D} [data-my-appointment="${mine.number}"]`, { visible: true });
    await shot(barber2, '09-barber-work');
    await barber2.click(`${formSel('amenity-tonsure-complete')} button[type=submit]`); await wait(1300);
    const done = (await getJson(attendant, '/v1/amenities/point?id=' + hall)).body.appointments.find(a => a.id === mine.id);
    assert.equal(done.status, 'completed');
    await open(attendant, '/temple/amenities/' + hall + '/tonsure?day=' + day(1));
    await attendant.waitForSelector(formSel('amenity-tonsure-book'), { visible: true });
    await attendant.$eval(`${formSel('amenity-tonsure-book')} [name=day]`, (el, v) => { el.value = v; }, day(1));
    await fill(attendant, 'amenity-tonsure-book', { devoteeName: 'Synthetic devotee tomorrow (UI)' });
    await submitIn(attendant, 'amenity-tonsure-book');
    const next = (await getJson(attendant, '/v1/amenities/point?id=' + hall + '&day=' + day(1))).body.appointments.find(a => a.devoteeName === 'Synthetic devotee tomorrow (UI)');
    assert.equal(next?.status, 'booked');
    await shot(attendant, '10-tonsure-tomorrow');
  });

  await check('Parking: a car is let in; the same plate cannot take a second pass; a wrong plate cannot take it out; the right one can', async () => {
    const lot = state.points['PK-A1'];
    await open(parking, '/temple/amenities/' + lot + '/parking');
    await parking.waitForSelector(formSel('amenity-park'), { visible: true });
    await parking.select(`${formSel('amenity-park')} [name=vehicleClass]`, 'car');
    await fill(parking, 'amenity-park', { plate: 'KA05UI0001' });
    await parking.select(`${formSel('amenity-park')} [name="payment.mode"]`, 'cash');
    await submitIn(parking, 'amenity-park');
    const v = (await getJson(parking, '/v1/amenities/point?id=' + lot)).body.vehicles.find(x => x.status === 'parked' && /UI0001/.test(x.plate ?? x.plateMasked ?? ''));
    assert.ok(v, 'parked');
    await parking.waitForSelector(`${D} [data-vehicle="${v.number}:parked"]`, { visible: true });
    await shot(parking, '11-parking-in');
    const twice = await api(parking, '/v1/amenities/parking', { point: lot, requestKey: 'ui-park-2', vehicleClass: 'car', plate: 'KA 05 UI 0001', payment: { mode: 'cash' } });
    assert.equal(twice.status, 409, JSON.stringify(twice.body));
    await fill(parking, 'amenity-unpark', { passNumber: v.number, plate: 'KA05UI9999' });
    await submitIn(parking, 'amenity-unpark');
    assert.match(await formError(parking, 'amenity-unpark'), /match|registration|plate/i);
    await shot(parking, '12-parking-wrong-plate');
    await fill(parking, 'amenity-unpark', { passNumber: v.number, plate: 'KA05UI0001' });
    await submitIn(parking, 'amenity-unpark');
    await parking.waitForSelector(`${D} [data-vehicle="${v.number}:exited"]`, { visible: true });
    await shot(parking, '13-parking-out');
  });

  await check('Staff permissions: a barber cannot take deposits; an attendant cannot approve fees; the parking attendant cannot open the footwear counter', async () => {
    assert.equal((await api(barber2, '/v1/amenities/deposits', { point: state.points['CL-A1'], requestKey: 'ui-barber', items: 1, description: 'Not a barber task' })).status, 403);
    assert.equal((await api(attendant2, '/v1/amenities/fees/decide', { point: state.points['FW-A1'], decision: 'approve', note: 'Attendant approving' })).status, 403);
    // The parking attendant's station holds no deposit counter: tokens of other counters are not found from it.
    const foreign = await api(parking, '/v1/amenities/deposits/return', { token: 'CL-A1-0001', checkCode: '0000' });
    assert.ok([403, 404].includes(foreign.status), JSON.stringify(foreign.body));
    assert.equal(await status(parking, '/v1/amenities/point?id=' + state.points['FW-A1']), 403);
    await open(parking, '/temple/amenities');
    const codes = await parking.$$eval('[data-point]', els => els.map(e => e.dataset.point));
    assert.deepEqual(codes.sort(), ['PK-A1', 'VS-A1']);
    await open(supervisor, '/temple/amenities/' + state.points['FW-A1'] + '/fees');
    await supervisor.waitForSelector(`${D} [data-fee-proposal]`, { visible: true });
    assert.equal(await supervisor.$(formSel('amenity-fee-decide')), null);
    await shot(supervisor, '14-supervisor-fees-read-only');
  });

  await check('Temple B: sees only its own stand, is refused A\'s pages and records, and cannot reclaim A\'s token', async () => {
    const officerB = await person('demo', 'executive-officer@temple-b');
    await open(officerB, '/temple/amenities');
    assert.deepEqual(await officerB.$$eval('[data-point]', els => els.map(e => e.dataset.point)), ['FW-B1']);
    await shot(officerB, '15-temple-b-board', true);
    assert.equal(await status(officerB, '/v1/amenities/point?id=' + state.points['FW-A1']), 403);
    assert.notEqual((await officerB.goto(base + '/temple/amenities/' + state.points['FW-A1'])).status(), 200);
    const attendantB = await person('demo-amenity-attendant', 'cashier@temple-b');
    const held = (await getJson(attendant2, '/v1/amenities/point?id=' + state.points['FW-A1'])).body.deposits.find(d => d.status === 'held');
    const r = await api(attendantB, '/v1/amenities/deposits/return', { token: held.token, checkCode: '0000' });
    assert.equal(r.status, 404, JSON.stringify(r.body));
  });

  await check('Ministry: district 1 sees counts for A and B only, read only; district 2 is refused temple A; AM-1 to AM-12 open for the registry operator', async () => {
    const d1 = await person('demo', 'jurisdiction-reviewer@state@dist-1');
    await open(d1, '/ministry/amenities');
    state.registryCode = (await getJson(d1, '/v1/ministry/amenities')).body.rows.find(r => r.temple.id === 'syn-temple-a').temple.registryCode;
    const temples = await d1.$$eval('[data-ministry-amenity]', els => els.map(e => e.dataset.ministryAmenity));
    assert.deepEqual(temples.sort(), ['syn-temple-a', 'syn-temple-b']);
    await shot(d1, '16-ministry-district-1', true);
    await open(d1, '/ministry/amenities/temples/syn-temple-a');
    await d1.waitForSelector(`${D} [data-ministry-amenity-points]`, { visible: true });
    const text = await d1.$eval(D, el => el.textContent);
    for (const hidden of [state.token, 'KA05UI0001', 'KA 01 MP 1001', 'demo-amenity-attendant', 'Synthetic devotee', 'sandals']) assert.ok(!text.includes(hidden), 'withheld: ' + hidden);
    await shot(d1, '17-ministry-temple-a');
    assert.equal((await api(d1, '/v1/amenities/points/status', { point: state.points['FW-A1'], status: 'closed', reason: 'Ministry write attempt' })).status, 403);
    assert.equal(await status(d1, '/v1/amenities/point?id=' + state.points['FW-A1']), 403);
    const d2 = await person('demo', 'jurisdiction-reviewer@state@dist-2');
    await open(d2, '/ministry/amenities');
    assert.equal(await d2.$('[data-ministry-amenity="syn-temple-a"]'), null);
    assert.equal((await d2.goto(base + '/ministry/amenities/temples/syn-temple-a')).status(), 403);
    await shot(d2, '18-ministry-district-2-refused');
    const operator = await person('demo-registry-operator', 'registry-operator@syn-state');
    await open(operator, '/ministry/amenities/rules?jurisdiction=syn-dist-1');
    await operator.waitForSelector(`${D} [data-rule-status]`, { visible: true });
    assert.equal((await operator.$$(`${D} [data-rule-status]`)).length, 12);
    await shot(operator, '19-ministry-am-rules');
  });

  await check('Public page: temple A shows open amenities and the published route; no deposits, plates or staff', async () => {
    const r = await fetch(base + '/v1/public/temples/' + encodeURIComponent(state.registryCode) + '/amenities');
    assert.equal(r.status, 200);
    const text = await r.text();
    assert.ok(text.includes('PADA-1')); assert.ok(!text.includes('SHUTTLE-RLY'));
    for (const hidden of ['KA 01 MP 1001', 'demo-amenity-attendant', 'sandals', 'FW-A1-0']) assert.ok(!text.includes(hidden), 'public withholds ' + hidden);
  });
  assert.deepEqual(errors, [], 'no page errors');
} catch (error) {
  results.push({ name: 'journey aborted', ok: false, error: String(error.stack ?? error).slice(0, 800) });
} finally {
  await browser.close(); demo.kill();
  console.log(JSON.stringify({ state: { ...state, code: state.code ? '(shown once)' : undefined }, results, shots: shotsTaken, pageErrors: errors }, null, 1));
}
if (results.some(r => !r.ok)) process.exit(1);

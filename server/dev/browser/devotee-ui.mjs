// Chrome journeys for pre-GCP batch 6 (devotee services) against an own local demo (synthetic roster, simulated payments and SMS; isolated
// development only; UI_PORT default 8110). Setup through the APIs (two-person module activation for temples A and B, a paid room type with
// an approved rate, a free meal slot, a tonsure hall with barbers on duty). In the browser:
//   1 public stay page (temple A): book a paid room, pay through the simulator form, status confirmed; temple B shows no rooms or meals
//   2 guest document: the desk attaches a synthetic sample through the photo control; lists show metadata only; the desk cannot view; the
//     supervisor states a reason and sees the picture once; temple B's desk sees nothing of temple A and is refused on its booking
//   3 deposits and linen: deposit taken, check-out with a linen set missing, the same person as supervisor is refused, another approves
//   4 meal dispatch: the kitchen dispatches; the same person cannot acknowledge; another person acknowledges a shortfall (flagged)
//   5 tonsure pre-booking on the public page; check-in at the counter; the call-out display shows the number, no name
//   6 audit: the temple auditor sees the allowed and refused events of temple A only, chain intact; the DS rules notes are on each page
// Screenshots go to OUT (default /tmp/devotee-shots).
// Usage: node dev/browser/devotee-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8110), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/devotee-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.stack ?? e.message).slice(0, 900) }); } };
{
  let healthy = false;
  for (let i = 0; i < 80 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(250); }
  if (!healthy || demo.exitCode !== null) { demo.kill(); throw new Error('own demo did not start on port ' + port); }
}
const istDay = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const today = istDay(new Date()), plus = n => istDay(new Date(Date.now() + n * 86400000));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [], shotsTaken = [];
const signIns = new Map();
async function person(login, assignment) {
  const recent = (signIns.get(login) ?? []).filter(t => Date.now() - t < 61_000);
  if (recent.length >= 5) await wait(61_500 - (Date.now() - recent[0]));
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
const publicPage = async () => { const page = await (await browser.createBrowserContext()).newPage(); await page.setViewport({ width: 420, height: 900 }); page.on('pageerror', e => errors.push('public: ' + String(e))); return page; };
const shot = async (page, name, fullPage = true) => { await page.screenshot({ path: `${out}/${name}.png`, fullPage }); shotsTaken.push(name); };
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, body);
const get = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, text: await r.text() }; }, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const ok = async (reply, status = [200, 201]) => { const r = await reply; assert.ok(status.includes(r.status), JSON.stringify(r)); return r.body; };
const submit = async (page, formName, scope = 'body') => { await page.click(`${scope} form[data-form="${formName}"] button[type=submit]`); await wait(1200); };
const formError = (page, formName) => page.$eval(`form[data-form="${formName}"] [data-form-error]`, el => el.textContent.trim()).catch(() => '');
const fill = async (page, selector, value) => { await page.$eval(selector, el => { el.value = ''; }); await page.type(selector, String(value)); };
const state = {};

try {
  const operator = await person('demo-registry-operator', 'registry-operator@syn-state');
  const approver = await person('demo-registry-approver', 'registry-approver@syn-state@syn-dist-1');
  const eo = await person('demo', 'executive-officer@temple-a');
  const desk = await person('demo', 'accommodation-worker@temple-a');
  const tariff = await person('demo-tariff-approver', 'appointed-administrator@temple-a');
  const supervisor = await person('demo-accommodation-supervisor', 'accommodation-supervisor@temple-a');
  const kitchen = await person('demo', 'kitchen-lead@temple-a');
  const selfSupervisor = await person('demo', 'accommodation-supervisor@temple-a');   // the same person as the desk
  const deskB = await person('demo', 'accommodation-worker@temple-b');
  const counter2 = await person('demo-second-counter', 'cashier@temple-a@counter-02');
  const amenitySup = await person('demo-amenity-supervisor', 'module-supervisor@temple-a');
  const attendant = await person('demo-amenity-attendant', 'cashier@temple-a');
  const auditor = await person('demo', 'auditor@temple-a');

  for (const [temple, module] of [['syn-temple-a', 'accommodation'], ['syn-temple-a', 'prasada'], ['syn-temple-a', 'amenities'], ['syn-temple-b', 'accommodation'], ['syn-temple-b', 'amenities']]) {
    const change = (await ok(api(operator, '/v1/hospitality/module/propose', { temple, module, state: 'active', reason: 'Synthetic pilot activation' }))).change;
    await ok(api(approver, '/v1/hospitality/module/decide', { change: change.id, decision: 'approve', reason: 'Synthetic approval' }));
  }
  const facility = (await ok(api(eo, '/v1/accommodation/facilities', { code: 'GH-DVT', name: 'Pilgrim guest house', location: 'North gate' }))).facility;
  const roomType = (await ok(api(eo, '/v1/accommodation/room-types', { facility: facility.id, code: 'DBL-DVT', name: 'Double room', units: 2, maxGuests: 3, charge: 'paid' }))).roomType;
  const rate = (await ok(api(eo, '/v1/hospitality/rates', { module: 'accommodation', target: roomType.id, amount: '800', effectiveFrom: today, reason: 'Pilot nightly rate' }))).rate;
  await ok(api(tariff, '/v1/hospitality/rates/decide', { rate: rate.id, decision: 'approve', reason: 'Checked' }));
  const meal = (await ok(api(eo, '/v1/prasada/offerings', { code: 'ANNA-DVT', name: 'Anna dana lunch', kind: 'meal', unit: 'plate', charge: 'free', perReservationLimit: 5 }))).offering;
  await ok(api(eo, '/v1/prasada/slots', { offering: meal.id, date: today, start: '00:00', end: '23:59', capacity: 60 }));
  const amenitySupB = await person('demo-amenity-supervisor', 'module-supervisor@temple-b');
  state.codeA = (await amenitySup.evaluate(async () => (await fetch('/v1/amenities')).json())).temple.registryCode;
  state.codeB = (await amenitySupB.evaluate(async () => (await fetch('/v1/amenities')).json())).temple.registryCode;
  assert.ok(state.codeA && state.codeB && state.codeA !== state.codeB, JSON.stringify(state));

  await check('1 public stay page: book a paid room, pay through the simulator, confirmed; temple B offers no rooms or meals', async () => {
    const page = await publicPage();
    await open(page, `/temples/${state.codeA}/stays`);
    assert.ok(await page.$('[data-policy-note]'), 'provisional rules note');
    await page.select('form[data-form="stays-room"] select[name=roomType]', roomType.id);
    await page.$eval('form[data-form="stays-room"] [name=checkIn]', (el, v) => { el.value = v; }, today);
    await page.$eval('form[data-form="stays-room"] [name=checkOut]', (el, v) => { el.value = v; }, plus(1));
    await fill(page, 'form[data-form="stays-room"] [name=name]', 'Synthetic Pilgrim Journey');
    await fill(page, 'form[data-form="stays-room"] [name=phone]', '9876500101');
    await page.click('form[data-form="stays-room"] [name=consent]');
    await submit(page, 'stays-room');
    assert.equal(await page.$eval('[data-room-result] [data-status]', el => el.dataset.status), 'awaiting_payment');
    state.booking = await page.$eval('form[data-form="stays-pay-booking"] input[name=booking]', el => el.value);
    await fill(page, 'form[data-form="stays-pay-booking"] [name=phone]', '9876500101');
    await submit(page, 'stays-pay-booking');
    assert.equal(await page.$eval('[data-room-result] [data-status]', el => el.dataset.status), 'confirmed');
    await shot(page, '01-public-stay-confirmed');
    await open(page, `/temples/${state.codeB}/stays`);
    assert.ok(await page.$('[data-meals-closed]'), 'temple B: prasada not active');
    assert.equal(await page.$('[data-room-type="Double room"]'), null, 'temple B shows none of temple A\'s rooms');
    await shot(page, '02-public-stay-temple-b');
  });

  await check('2 guest document: attached through the photo control, metadata-only list, reason-bound view, isolation and refusals', async () => {
    await open(desk, `/temple/devotee/guest-documents?booking=${state.booking}&docType=synthetic-id-card`);
    assert.ok(await desk.$('[data-fixture-only]'), 'synthetic fixture note');
    const input = await desk.$('input[data-image-file]');
    await input.uploadFile(new URL('../samples/guest-docs/synthetic-id-card-a.png', import.meta.url).pathname);
    await desk.waitForSelector('[data-image-attach]', { visible: true });
    await shot(desk, '03-guest-doc-preview');
    await Promise.all([desk.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), desk.click('[data-image-attach]')]);
    await wait(800);
    await open(desk, '/temple/devotee/guest-documents');
    assert.ok(await desk.$('[data-guest-doc-status$=":held"]'), 'held in the list');
    assert.equal(await desk.$('img[src*="/image"]'), null, 'no picture in the list');
    await shot(desk, '04-guest-doc-list');
    const href = await desk.$eval('[data-guest-doc]', a => a.getAttribute('href'));
    state.doc = href.split('/').pop();
    // The desk (no reveal permission) has no view form; the API refuses it.
    await open(desk, href);
    assert.equal(await desk.$('form[data-form="guest-doc-view"]'), null);
    assert.equal((await api(desk, '/v1/accommodation/guest-documents/view', { document: state.doc, reason: 'Curious about the guest' })).status, 403);
    // The supervisor states a reason and sees the picture once.
    await open(supervisor, href);
    await fill(supervisor, 'form[data-form="guest-doc-view"] [name=reason]', 'Police verification request 7');
    await submit(supervisor, 'guest-doc-view');
    await supervisor.waitForSelector('[data-guest-doc-image] img');
    await wait(800);
    assert.ok(await supervisor.$eval('[data-guest-doc-image] img', img => img.complete && img.naturalWidth > 0), 'picture shown');
    await shot(supervisor, '05-guest-doc-viewed');
    assert.equal((await get(supervisor, await supervisor.$eval('[data-guest-doc-image] img', i => i.getAttribute('src')))).status, 403, 'one read per reason');
    // Temple B's desk: nothing of temple A, and refused on its booking.
    await open(deskB, '/temple/devotee/guest-documents');
    assert.equal(await deskB.$('[data-guest-doc]'), null);
    const r = await deskB.evaluate(async b => (await fetch('/v1/accommodation/guest-documents?booking=' + b + '&docType=synthetic-id-card&sample=synthetic', { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: new Uint8Array([137, 80, 78, 71]) })).status, state.booking);
    assert.equal(r, 403);
    await shot(deskB, '06-guest-doc-temple-b');
  });

  await check('3 deposits and linen: deposit, linen short at check-out, self-approval refused, another supervisor approves', async () => {
    await open(desk, '/temple/devotee/stay-desk');
    assert.ok(await desk.$('[data-rule-states*="DS-10"]'));
    const form = `form[data-form="deposit-collect"]:has(input[name=booking][value="${state.booking}"])`;
    await desk.click(`${form} button[type=submit]`); await wait(1200);
    await open(desk, '/temple/devotee/stay-desk');
    await desk.waitForSelector('form[data-form="deposit-checkout"]');
    await fill(desk, 'form[data-form="deposit-checkout"] [name=linenReturned]', 1);
    await submit(desk, 'deposit-checkout');
    await open(desk, '/temple/devotee/stay-desk');
    assert.ok(await desk.$('[data-deposit-status$=":deduction_pending"]'));
    await shot(desk, '07-deposit-pending');
    await open(selfSupervisor, '/temple/devotee/stay-desk');
    await fill(selfSupervisor, 'form[data-form="deposit-decide"] [name=note]', 'Approving my own record');
    await submit(selfSupervisor, 'deposit-decide');
    assert.match(await formError(selfSupervisor, 'deposit-decide'), /self_review_refused|different authorized reviewer/i);
    await shot(selfSupervisor, '08-deposit-self-refused');
    await open(supervisor, '/temple/devotee/stay-desk');
    await fill(supervisor, 'form[data-form="deposit-decide"] [name=note]', 'One linen set not returned');
    await submit(supervisor, 'deposit-decide');
    await open(supervisor, '/temple/devotee/stay-desk');
    assert.ok(await supervisor.$('[data-deposit-status$=":settled"]'));
    await shot(supervisor, '09-deposit-settled');
  });

  await check('4 meal dispatch: kitchen dispatches; the same person cannot acknowledge; another person flags a shortfall', async () => {
    await open(kitchen, '/temple/devotee/meal-demand');
    assert.ok(await kitchen.$('[data-meal-demand]'));
    await fill(kitchen, 'form[data-form="dispatch-send"] [name=point]', 'North gate counter');
    await fill(kitchen, 'form[data-form="dispatch-send"] [name=portions]', 40);
    await submit(kitchen, 'dispatch-send');
    await open(kitchen, '/temple/devotee/meal-demand');
    await fill(kitchen, 'form[data-form="dispatch-ack"] [name=received]', 40);
    await submit(kitchen, 'dispatch-ack');
    assert.match(await formError(kitchen, 'dispatch-ack'), /self_review_refused|different authorized reviewer/i);
    await open(counter2, '/temple/devotee/meal-demand');
    await fill(counter2, 'form[data-form="dispatch-ack"] [name=received]', 37);
    await fill(counter2, 'form[data-form="dispatch-ack"] [name=note]', 'Three plates short on arrival');
    await submit(counter2, 'dispatch-ack');
    await open(counter2, '/temple/devotee/meal-demand');
    assert.ok(await counter2.$('[data-dispatch-status$=":discrepancy"]'));
    await shot(counter2, '10-dispatch-discrepancy');
  });

  await check('5 tonsure pre-booking on the public page; check-in at the counter; numbers only on the call-out display', async () => {
    // Independent of the time of day (pre-GCP batch 11): the hall's opening minute is chosen so that a 30-minute slot starts at the current IST
    // minute (latest 23:29, the last slot that ends by 23:59); check-in is allowed until 20 minutes after the slot starts (AM-8 proposed), so
    // the booking and the check-in fall inside it. In the last quarter hour of the IST day the check waits for midnight and uses the new day.
    const ist = () => { const t = new Date(Date.now() + 330 * 60000).toISOString(); return { day: t.slice(0, 10), min: Number(t.slice(11, 13)) * 60 + Number(t.slice(14, 16)) }; };
    if (ist().min >= 23 * 60 + 45) await wait((24 * 60 - ist().min + 1) * 60000);
    const now = ist(), slotStart = Math.min(now.min, 23 * 60 + 29), hhmm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    const hall = (await ok(api(eo, '/v1/amenities/points', { requestKey: 'dvt-hall-' + Date.now(), code: 'TN-DVT', kind: 'tonsure', name: 'Synthetic tonsure hall', location: 'East gate', station: 'syn-amenity-01',
      capacity: 3, opens: hhmm(slotStart % 30), closes: '23:59', reason: 'Synthetic registration' }))).point;
    await ok(api(amenitySup, '/v1/amenities/points/status', { point: hall.id, status: 'open', reason: 'Synthetic opening' }));
    await ok(api(amenitySup, '/v1/amenities/barbers', { point: hall.id, day: now.day, barbers: 'demo-barber\ndemo-second-barber' }));
    const info = await (await fetch(`${base}/v1/public/temples/${state.codeA}/amenity-booking`)).json();
    const ours = info.halls.find(h => h.id === hall.id);
    assert.ok(ours, 'the new hall is offered publicly');
    const current = ours.slots.find(s => s.start === hhmm(slotStart) && s.free > 0);
    assert.ok(current, 'a slot starts at ' + hhmm(slotStart) + ' IST: ' + JSON.stringify(ours.slots.slice(0, 3)));
    const form = `section[data-hall="Synthetic tonsure hall"] form[data-form="amenity-tonsure"]`;
    const page = await publicPage();
    await open(page, `/temples/${state.codeA}/amenity-booking`);
    await page.select(form + ' select[name=start]', current.start);
    await fill(page, form + ' [name=devoteeName]', 'Synthetic Devotee Journey');
    await fill(page, form + ' [name=phone]', '9876500102');
    await submit(page, 'amenity-tonsure', 'section[data-hall="Synthetic tonsure hall"]');
    const number = await page.$eval('[data-result] [data-number]', el => el.dataset.number);
    const id = await page.$eval('form[data-form="amenity-status"] input[name=booking]', el => el.value);
    await shot(page, '11-public-tonsure-booked');
    await ok(api(attendant, '/v1/amenities/tonsure/check-in', { appointment: id, barber: 'demo-barber' }));
    await open(page, `/temples/${state.codeA}/queue?area=amenities`);
    assert.equal(await page.$eval('[data-serving]', el => el.dataset.serving), number.split('/').pop());
    assert.equal((await page.evaluate(() => document.body.innerText)).includes('Synthetic Devotee Journey'), false, 'no name on the display');
    await shot(page, '12-callout-display');
  });

  await check('6 audit: temple A auditor sees allowed and refused batch 6 events, anonymous public actor, chain intact; nothing of temple B', async () => {
    const r = await auditor.evaluate(async () => (await fetch('/v1/audit/events')).json());
    assert.equal(r.chainOk, true);
    const ev = r.events;
    assert.ok(ev.some(e => e.action === 'accommodation.guest_doc.attach' && e.outcome === 'allowed'));
    assert.ok(ev.some(e => e.action === 'accommodation.guest_doc.view' && e.outcome === 'allowed'));
    assert.ok(ev.some(e => e.action === 'accommodation.deposit.decide' && e.outcome === 'denied'));
    assert.ok(ev.some(e => e.action === 'prasada.dispatch.acknowledge' && e.outcome === 'denied'));
    assert.ok(ev.some(e => e.actor === 'public:online' && e.actorType === 'anonymous'));
    assert.ok(ev.every(e => !e.institution || e.institution === 'syn-temple-a'), 'temple A only');
    assert.equal(JSON.stringify(ev).includes('9876500101'), false, 'no mobile numbers in evidence');
    await open(auditor, '/audit?action=accommodation.guest_doc.view');
    await shot(auditor, '13-audit-guest-doc-views');
  });
} finally {
  await browser.close();
  demo.kill();
}
console.log(JSON.stringify({ results, errors, shots: shotsTaken, out }, null, 1));
if (results.some(r => !r.ok) || errors.length) process.exit(1);

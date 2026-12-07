// Chrome journeys for the module 6 operations against their own local demo (synthetic roster, two temples; isolated development only):
//   housekeeping (room registration, check-out turnover, claim, clean, independent inspection, readiness release) → kitchen (ingredients, lot,
//   production plan, batch, serving from batches, wastage, close) → online payment through the local test provider (simulate buttons) →
//   guest ID capture under the synthetic policy (masked; the revealed number is never screenshotted) → printed slip, reprint request,
//   independent approval and DUPLICATE copy on the local test printer → hospitality accounts (trial balance, account map proposal and
//   independent approval, export to the local sandbox) → Ministry pilot rules (eight pending, HX-3 proposed, reviewed, decision recorded by a
//   third person from a fixture order) → temple B isolation → room readiness (one registered room: after check-out it is not for sale
//   tonight while dirty, cleaning, cleaned or inspected, only after the Ready release; then one booking and check-in). Screenshots go to OUT (default /tmp/hospitality-ops-shots).
// Usage: node dev/browser/hospitality-ops-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8097)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8097), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/hospitality-ops-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port), MYPRAYER_DEMO_ROSTER: 'synthetic' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.stack ?? e.message).slice(0, 700) }); } };
{
  let healthy = false;
  for (let i = 0; i < 80 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(250); }
  if (!healthy || demo.exitCode !== null) { demo.kill(); throw new Error('own demo did not start on port ' + port); }
}
const istDay = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const today = istDay(new Date()), plus = n => istDay(new Date(Date.now() + n * 86400000));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [];
const NUMBER = 'SYN55443322';
const shotsTaken = [];
// Password sign-in is throttled to 5 per login per minute: wait when a login would exceed it.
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
// Every screenshot is checked first: the guest ID number must never be on screen when one is taken.
const shot = async (page, name, fullPage = false) => {
  assert.equal((await page.evaluate(() => document.body.innerText)).includes(NUMBER), false, 'no guest ID number on screen for ' + name);
  await page.screenshot({ path: `${out}/${name}.png`, fullPage }); shotsTaken.push(name);
};
const setValue = (page, selector, value) => page.$eval(selector, (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, value);
const submitIn = async (page, scope, formName) => { await page.click(`${scope} form[data-form="${formName}"] button[type=submit]`); await wait(1000); };
const formError = (page, scope, formName) => page.$eval(`${scope} form[data-form="${formName}"] [data-form-error]`, el => el.textContent).catch(() => '');
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, body);
const get = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, text: await r.text() }; }, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const D = 'dialog[open]';
const ok = async (reply, status = [200, 201]) => { const r = await reply; assert.ok(status.includes(r.status), JSON.stringify(r)); return r.body; };
const state = {};

try {
  const operator = await person('demo-registry-operator', 'registry-operator@syn-state');
  const approver = await person('demo-registry-approver', 'registry-approver@syn-state@syn-dist-1');
  const decider = await person('demo', 'registry-approver@state');
  const eo = await person('demo', 'executive-officer@temple-a');
  const desk = await person('demo', 'accommodation-worker@temple-a');
  const tariff = await person('demo-tariff-approver', 'appointed-administrator@temple-a');
  const supervisor = await person('demo-accommodation-supervisor', 'accommodation-supervisor@temple-a');
  const housekeeper = await person('demo', 'housekeeper@temple-a');
  const kitchen = await person('demo', 'kitchen-lead@temple-a');
  const server = await person('demo', 'meal-worker@temple-a');
  const accountant = await person('demo', 'accountant@temple-a');
  const finance = await person('demo-finance-approver', 'finance-approver@temple-a');

  // Setup through the existing (already browser-tested) endpoints: activation, a paid room type with an approved rate, a free meal slot.
  for (const temple of ['syn-temple-a', 'syn-temple-b']) for (const module of ['accommodation', 'prasada']) {
    const change = (await ok(api(operator, '/v1/hospitality/module/propose', { temple, module, state: 'active', reason: 'Synthetic pilot activation' }))).change;
    await ok(api(approver, '/v1/hospitality/module/decide', { change: change.id, decision: 'approve', reason: 'Synthetic approval' }));
  }
  const facility = (await ok(api(eo, '/v1/accommodation/facilities', { code: 'GH-OPS', name: 'Pilgrim guest house', location: 'North gate' }))).facility;
  const roomType = (await ok(api(eo, '/v1/accommodation/room-types', { facility: facility.id, code: 'DBL-OPS', name: 'Double room', units: 2, maxGuests: 2, charge: 'paid' }))).roomType;
  const rate = (await ok(api(eo, '/v1/hospitality/rates', { module: 'accommodation', target: roomType.id, amount: '800', effectiveFrom: today, reason: 'Pilot nightly rate' }))).rate;
  await ok(api(tariff, '/v1/hospitality/rates/decide', { rate: rate.id, decision: 'approve', reason: 'Checked' }));
  const meal = (await ok(api(eo, '/v1/prasada/offerings', { code: 'ANNA-OPS', name: 'Anna dana lunch', kind: 'meal', unit: 'plate', charge: 'free', perReservationLimit: 5 }))).offering;
  const slot = (await ok(api(eo, '/v1/prasada/slots', { offering: meal.id, date: today, start: '00:00', end: '23:59', capacity: 10 }))).slot;
  const book = (fields = {}) => api(desk, '/v1/accommodation/bookings', { requestKey: 'ops-' + Math.random().toString(36).slice(2, 12), roomType: roomType.id, checkIn: today, checkOut: plus(1), rooms: 1, guests: 1,
    guest: { name: 'Synthetic Pilgrim Ops', phone: '9000077001' }, payment: { mode: 'cash' }, ...fields });

  await check('Housekeeping: rooms registered on the housekeeping page; check-out creates a turnover task; claim, clean, independent inspection, release', async () => {
    for (const label of ['101', '102']) {
      await open(eo, '/temple/accommodation/housekeeping');
      await eo.type('form[data-form="room-register"] [name=label]', label);
      await submitIn(eo, 'body', 'room-register');
    }
    await open(eo, '/temple/accommodation/housekeeping');
    assert.ok(await eo.$('[data-room-status="101:ready"]') && await eo.$('[data-room-status="102:ready"]'));
    await shot(eo, '01-housekeeping-rooms-registered', true);
    const b = (await ok(book())).booking;
    state.booking = b.number;
    await open(desk, '/temple/accommodation/bookings/' + b.id);
    await desk.waitForSelector(`${D} form[data-form="booking-checkin"]`, { visible: true });
    await submitIn(desk, D, 'booking-checkin');
    await open(desk, '/temple/accommodation/bookings/' + b.id);
    await desk.waitForSelector(`${D} form[data-form="booking-checkout"]`, { visible: true });
    await submitIn(desk, D, 'booking-checkout');
    await open(housekeeper, '/temple/accommodation/housekeeping');
    assert.ok(await housekeeper.$('[data-task="101:turnover"]'), 'turnover task in the queue');
    await shot(housekeeper, '02-housekeeping-task-queue', true);
    const taskHref = await housekeeper.$eval('[data-task="101:turnover"]', a => a.getAttribute('href'));
    for (const form of ['task-claim', 'task-start', 'task-complete']) {
      await open(housekeeper, taskHref);
      await housekeeper.waitForSelector(`${D} form[data-form="${form}"]`, { visible: true });
      if (form === 'task-complete') { await housekeeper.type(`${D} form[data-form="task-complete"] [name=note]`, 'Linen changed'); await shot(housekeeper, '03-housekeeping-task-drawer'); }
      await submitIn(housekeeper, D, form);
    }
    await open(housekeeper, taskHref);
    assert.equal(await housekeeper.$eval(`${D} [data-task-status]`, el => el.dataset.taskStatus), 'cleaned');
    assert.equal(await housekeeper.$(`${D} form[data-form="task-pass"]`), null, 'the cleaner cannot inspect');
    await open(supervisor, taskHref);
    await supervisor.waitForSelector(`${D} form[data-form="task-pass"]`, { visible: true });
    await supervisor.type(`${D} form[data-form="task-pass"] [name=note]`, 'Clean and ready');
    await submitIn(supervisor, D, 'task-pass');
    await open(supervisor, '/temple/accommodation/housekeeping');
    const roomHref = await supervisor.$eval('[data-room="101"]', a => a.getAttribute('href'));
    await open(supervisor, roomHref);
    await supervisor.waitForSelector(`${D} form[data-form="room-release"]`, { visible: true });
    await shot(supervisor, '04-housekeeping-release-drawer');
    await submitIn(supervisor, D, 'room-release');
    await open(supervisor, '/temple/accommodation/housekeeping');
    assert.ok(await supervisor.$('[data-room-status="101:ready"]'), 'released as ready');
    await shot(supervisor, '05-housekeeping-room-ready', true);
  });

  await check('Kitchen: ingredient and lot in the stock drawer; production plan for the slot; batch; serving draws from it; wastage and close', async () => {
    await open(kitchen, '/temple/kitchen/stock');
    await kitchen.waitForSelector(`${D} form[data-form="ingredient-create"]`, { visible: true });
    await kitchen.type(`${D} form[data-form="ingredient-create"] [name=code]`, 'RICE');
    await kitchen.type(`${D} form[data-form="ingredient-create"] [name=name]`, 'Rice');
    await submitIn(kitchen, D, 'ingredient-create');
    await open(kitchen, '/temple/kitchen/stock');
    const lot = `${D} form[data-form="lot-receive"]`;
    await kitchen.waitForSelector(lot, { visible: true });
    await kitchen.type(lot + ' [name=lotCode]', 'R-2027-01');
    await kitchen.type(lot + ' [name=supplier]', 'Synthetic Stores');
    await kitchen.type(lot + ' [name=quantity]', '5000');
    await setValue(kitchen, lot + ' [name=expiresOn]', plus(10));
    await shot(kitchen, '06-kitchen-stock-drawer');
    await submitIn(kitchen, D, 'lot-receive');
    await open(kitchen, '/temple/kitchen');
    const planHref = await kitchen.$eval('[data-plan-slot="Anna dana lunch"]', a => a.getAttribute('href'));
    await open(kitchen, planHref);
    const p = `${D} form[data-form="plan-create"]`;
    await kitchen.waitForSelector(p, { visible: true });
    await kitchen.type(p + ' [name=plannedQty]', '8');
    const rice = await kitchen.$eval(p + ' [name="menu.0.ingredient"]', s => [...s.options].find(o => o.textContent.includes('Rice')).value);
    await kitchen.select(p + ' [name="menu.0.ingredient"]', rice);
    await kitchen.type(p + ' [name="menu.0.perUnit"]', '150');
    await shot(kitchen, '07-kitchen-plan-drawer');
    await submitIn(kitchen, D, 'plan-create');
    await open(kitchen, '/temple/kitchen');
    const plan = await kitchen.$eval('[data-plan="Anna dana lunch"]', a => a.getAttribute('href'));
    await open(kitchen, plan);
    await kitchen.waitForSelector(`${D} form[data-form="batch-produce"]`, { visible: true });
    await kitchen.type(`${D} form[data-form="batch-produce"] [name=quantity]`, '5');
    await submitIn(kitchen, D, 'batch-produce');
    const coupon = (await ok(api(server, '/v1/prasada/coupons', { requestKey: 'ops-cpn-000001', slot: slot.id, quantity: 3 }))).coupon;
    const served = await ok(api(server, '/v1/prasada/fulfil', { coupon: coupon.id, requestKey: 'ops-srv-000001', quantity: 3 }));
    assert.equal(served.coupon.fulfilments[0].batches.length, 1, 'served from the batch');
    await open(kitchen, plan);
    assert.equal(await kitchen.$eval(`${D} [data-reconcile]`, el => el.dataset.reconcile), '5|3|0');
    const w = `${D} form[data-form="batch-waste"]`;
    await kitchen.waitForSelector(w, { visible: true });
    await kitchen.type(w + ' [name=quantity]', '2');
    await kitchen.type(w + ' [name=reason]', 'Cooled below serving temperature');
    await submitIn(kitchen, D, 'batch-waste');
    await open(kitchen, plan);
    await kitchen.waitForSelector(`${D} form[data-form="plan-close"]`, { visible: true });
    await submitIn(kitchen, D, 'plan-close');
    await open(kitchen, plan);
    assert.equal(await kitchen.$eval(`${D} [data-plan-status]`, el => el.dataset.planStatus), 'closed');
    assert.equal(await kitchen.$eval(`${D} [data-variance]`, el => el.dataset.variance), '0');
    await shot(kitchen, '08-kitchen-plan-closed');
  });

  await check('Online payment: the guest pays through the local test provider; the booking is held, then confirmed; no card data anywhere', async () => {
    await open(desk, '/temple/accommodation/bookings/new');
    const f = `${D} form[data-form="booking-create"]`;
    await desk.waitForSelector(f, { visible: true });
    await setValue(desk, f + ' [name=checkIn]', plus(1));
    await setValue(desk, f + ' [name=checkOut]', plus(2));
    await desk.type(f + ' [name="guest.name"]', 'Synthetic Online Guest');
    await desk.type(f + ' [name="guest.phone"]', '9000077002');
    await desk.select(f + ' [name="payment.mode"]', 'online');
    await shot(desk, '09-online-booking-drawer');
    await submitIn(desk, D, 'booking-create');
    await desk.waitForSelector(`${D} [data-payment-order="pending"]`, { visible: true });
    assert.match(await desk.$eval(`${D} [data-booking-status]`, el => el.dataset.bookingStatus), /awaiting_payment/);
    await shot(desk, '10-online-awaiting-payment');
    await submitIn(desk, D, 'payment-simulate-success');
    await desk.waitForSelector(`${D} [data-payment-order="captured"]`, { visible: true });
    assert.equal(await desk.$eval(`${D} [data-booking-status]`, el => el.dataset.bookingStatus), 'confirmed');
    state.onlineBookingUrl = await desk.evaluate(() => location.pathname);
    await shot(desk, '11-online-payment-captured');
  });

  await check('Guest ID: captured under the synthetic policy, shown masked; reveal needs a reason and the supervisor permission; never on screen in screenshots', async () => {
    await open(desk, state.onlineBookingUrl);
    const g = `${D} form[data-form="guest-id-capture"]`;
    await desk.waitForSelector(g, { visible: true });
    await desk.type(g + ' [name=number]', 'ABC1234567');
    await desk.click(g + ' [name=purposeAcknowledged]');
    await submitIn(desk, D, 'guest-id-capture');
    assert.match(await formError(desk, D, 'guest-id-capture'), /./, 'a non-synthetic number is refused');
    await desk.$eval(g + ' [name=number]', el => { el.value = ''; });
    await desk.type(g + ' [name=number]', NUMBER);
    await submitIn(desk, D, 'guest-id-capture');
    await desk.waitForSelector(`${D} [data-guest-id="held"]`, { visible: true });
    assert.match(await desk.$eval(`${D} [data-guest-id]`, el => el.textContent), /••••3322/);
    assert.equal(await desk.$(`${D} form[data-form="guest-id-reveal"]`), null, 'front desk cannot reveal');
    await shot(desk, '12-guest-id-masked');
    await open(supervisor, state.onlineBookingUrl);
    const r = `${D} form[data-form="guest-id-reveal"]`;
    await supervisor.waitForSelector(r, { visible: true });
    await supervisor.type(r + ' [name=reason]', 'Synthetic verification request');
    await supervisor.click(r + ' button[type=submit]');
    await supervisor.waitForFunction(sel => document.querySelector(sel)?.textContent.length > 0, {}, `${D} [data-revealed-id]`);
    assert.match(await supervisor.$eval(`${D} [data-revealed-id]`, el => el.textContent), new RegExp(NUMBER));
    // No screenshot while it is shown; clear it, then confirm the page no longer carries it.
    await supervisor.$eval(`${D} [data-revealed-id]`, el => { el.textContent = ''; });
    await shot(supervisor, '13-guest-id-after-reveal');
  });

  await check('Printed slip: original on the counter printer, reprint requested, approved by a different person, DUPLICATE copy printed once', async () => {
    await open(desk, state.onlineBookingUrl);
    const p = `${D} form[data-form="slip-print"]`;
    await desk.waitForSelector(p, { visible: true });
    await desk.type(p + ' [name=counter]', 'syn-counter-01');
    await desk.type(p + ' [name=printer]', 'syn-printer-01');
    await submitIn(desk, D, 'slip-print');
    await desk.waitForSelector(`${D} [data-slip-job="1:printed"]`, { visible: true });
    const req = `${D} form[data-form="slip-reprint-request"]`;
    await desk.waitForSelector(req, { visible: true });
    await desk.type(req + ' [name=reason]', 'Guest lost the slip');
    await submitIn(desk, D, 'slip-reprint-request');
    await desk.waitForSelector(`${D} [data-reprint-pending]`, { visible: true });
    assert.equal(await desk.$(`${D} form[data-form="slip-reprint-approve"]`), null, 'the requester cannot approve');
    await shot(desk, '14-slip-reprint-requested');
    await open(supervisor, state.onlineBookingUrl);
    const a = `${D} form[data-form="slip-reprint-approve"]`;
    await supervisor.waitForSelector(a, { visible: true });
    await supervisor.type(a + ' [name=reason]', 'Identity checked at the desk');
    await submitIn(supervisor, D, 'slip-reprint-approve');
    await open(desk, state.onlineBookingUrl);
    const d = `${D} form[data-form="slip-reprint-print"]`;
    await desk.waitForSelector(d, { visible: true });
    await desk.type(d + ' [name=counter]', 'syn-counter-01');
    await desk.type(d + ' [name=printer]', 'syn-printer-01');
    await submitIn(desk, D, 'slip-reprint-print');
    await desk.waitForSelector(`${D} [data-slip-job="2:printed"]`, { visible: true });
    assert.equal(await desk.$(`${D} form[data-form="slip-reprint-print"]`), null, 'the approval is used once');
    await shot(desk, '15-slip-duplicate-printed');
  });

  await check('Hospitality accounts: balanced trial balance; account map proposed and approved by a different person; export to the local sandbox', async () => {
    await open(accountant, '/temple/hospitality-accounts');
    assert.equal(await accountant.$eval('[data-balanced]', el => el.dataset.balanced), 'true');
    await shot(accountant, '16-accounts-trial-balance', true);
    const m = 'form[data-form="map-propose"]';
    await accountant.waitForSelector(m, { visible: true });
    await accountant.type(m + ' [name=reason]', 'Sandbox chart for the local pilot');
    await submitIn(accountant, 'body', 'map-propose');
    await open(accountant, '/temple/hospitality-accounts');
    assert.ok(await accountant.$('[data-pending-map]'));
    assert.equal(await accountant.$('form[data-form="map-approve"]'), null, 'the proposer cannot approve');
    await open(finance, '/temple/hospitality-accounts');
    await finance.type('form[data-form="map-approve"] [name=reason]', 'Sandbox chart approved');
    await submitIn(finance, 'body', 'map-approve');
    await open(accountant, '/temple/hospitality-accounts');
    await submitIn(accountant, 'body', 'accounts-export');
    await open(accountant, '/temple/hospitality-accounts');
    assert.match(await accountant.$eval('[data-journal]', el => el.textContent), /Exported/);
    await shot(accountant, '17-accounts-exported', true);
  });

  await check('Ministry pilot rules: eight pending; HX-3 proposed, reviewed by another person and the departmental decision recorded by a third', async () => {
    await open(operator, '/ministry/hospitality/rules?jurisdiction=syn-dist-1');
    assert.equal((await operator.$$eval('[data-pilot-rules] tbody tr', rows => rows.filter(r => r.textContent.includes('Pending departmental decision')).length)), 8);
    await shot(operator, '18-pilot-rules-pending', true);
    await open(operator, '/ministry/hospitality/rules/HX-3?jurisdiction=syn-dist-1');
    const f = `${D} form[data-form="rule-propose"]`;
    await operator.waitForSelector(f, { visible: true });
    await operator.type(f + ' [name=text]', 'Guest ID: synthetic card only, for guest registration, kept 15 days after check-out (fixture text, not a real order).');
    await setValue(operator, f + ' [name="parameters.idCapture"]', 'true');
    await operator.type(f + ' [name="parameters.docTypes"]', 'synthetic-id-card');
    await operator.type(f + ' [name="parameters.retentionDays"]', '15');
    await operator.type(f + ' [name="parameters.purpose"]', 'guest_registration');
    await operator.type(f + ' [name=reason]', 'Pilot district proposal');
    await shot(operator, '19-pilot-rule-propose');
    await submitIn(operator, D, 'rule-propose');
    await open(approver, '/ministry/hospitality/rules/HX-3?jurisdiction=syn-dist-1');
    const r = `${D} form[data-form="rule-review"]`;
    await approver.waitForSelector(r, { visible: true });
    await approver.type(r + ' [name=note]', 'Matches the draft circular (synthetic)');
    await submitIn(approver, D, 'rule-review');
    await open(approver, '/ministry/hospitality/rules/HX-3?jurisdiction=syn-dist-1');
    assert.equal(await approver.$(`${D} form[data-form="rule-decide"]`), null, 'the reviewer cannot record the decision');
    await open(decider, '/ministry/hospitality/rules/HX-3?jurisdiction=syn-dist-1');
    const d = `${D} form[data-form="rule-decide"]`;
    await decider.waitForSelector(d, { visible: true });
    await decider.type(d + ' [name=orderReference]', 'SYN-FIXTURE-ORDER-HX-3');
    await setValue(decider, d + ' [name=orderDate]', today);
    await decider.type(d + ' [name=authority]', 'Synthetic department (fixture)');
    await decider.type(d + ' [name=note]', 'Recorded from a fixture order');
    await submitIn(decider, D, 'rule-decide');
    await open(decider, '/ministry/hospitality/rules?jurisdiction=syn-dist-1');
    assert.match(await decider.$eval('[data-pilot-rules]', el => el.textContent), /HX-3.*Approved v1/s);
    assert.equal((await decider.$$eval('[data-pilot-rules] tbody tr', rows => rows.filter(r => r.textContent.includes('Pending departmental decision')).length)), 7);
    await open(decider, '/ministry/hospitality/rules/HX-3?jurisdiction=syn-dist-1');
    await shot(decider, '20-pilot-rule-decision-recorded');
  });

  await check('Temple B staff see none of temple A housekeeping, kitchen or accounts', async () => {
    const housekeeperB = await person('demo', 'housekeeper@temple-b');
    await open(housekeeperB, '/temple/accommodation/housekeeping');
    assert.equal(await housekeeperB.$('[data-room="101"]'), null);
    await shot(housekeeperB, '21-temple-b-housekeeping-empty', true);
    const accountantB = await person('demo', 'accountant@temple-b');
    await open(accountantB, '/temple/hospitality-accounts');
    assert.equal((await accountantB.evaluate(() => document.body.innerText)).includes(state.booking), false);
    const g = await get(housekeeperB, state.onlineBookingUrl);
    assert.ok(g.status === 403 || g.status === 404, 'booking drawer of temple A: ' + g.status);
  });
  await check('Room readiness: one registered room; after check-out the dirty room is not for sale tonight (dirty, cleaned, inspected) until it is released Ready; then one booking and check-in', async () => {
    const single = (await ok(api(eo, '/v1/accommodation/room-types', { facility: facility.id, code: 'SGL-OPS', name: 'Single room', units: 1, maxGuests: 1, charge: 'paid' }))).roomType;
    const singleRate = (await ok(api(eo, '/v1/hospitality/rates', { module: 'accommodation', target: single.id, amount: '500', effectiveFrom: today, reason: 'Pilot nightly rate' }))).rate;
    await ok(api(tariff, '/v1/hospitality/rates/decide', { rate: singleRate.id, decision: 'approve', reason: 'Checked' }));
    const s1 = (await ok(api(eo, '/v1/accommodation/rooms', { roomType: single.id, label: 'S1' }))).room;
    const f = `${D} form[data-form="booking-create"]`;
    const bookInDrawer = async (name, phone) => {
      await open(desk, '/temple/accommodation/bookings/new');
      await desk.waitForSelector(f, { visible: true });
      await desk.select(f + ' [name=roomType]', single.id);
      await setValue(desk, f + ' [name=checkIn]', today); await setValue(desk, f + ' [name=checkOut]', plus(1));
      await setValue(desk, f + ' [name=guests]', '1');
      await desk.type(f + ' [name="guest.name"]', name); await desk.type(f + ' [name="guest.phone"]', phone);
      await desk.select(f + ' [name="payment.mode"]', 'cash');
      await submitIn(desk, D, 'booking-create');
    };
    const tonight = async () => { await open(desk, '/temple/accommodation'); return desk.$eval(`[data-night="SGL-OPS|${today}"]`, el => el.dataset.available); };
    const refusedNow = async (stage, shotName) => {
      await bookInDrawer('Synthetic Pilgrim Same Day', '9000077011');
      assert.match(await formError(desk, D, 'booking-create'), /available|availability/i, stage);
      if (shotName) await shot(desk, shotName);
      assert.equal(await tonight(), '0', stage + ': tonight not for sale');
    };
    await bookInDrawer('Synthetic Pilgrim First', '9000077010');
    await desk.waitForSelector(`${D} form[data-form="booking-checkin"]`, { visible: true });
    const firstUrl = await desk.evaluate(() => location.pathname);
    await refusedNow('while booked');
    await open(desk, firstUrl); await desk.waitForSelector(`${D} form[data-form="booking-checkin"]`, { visible: true }); await submitIn(desk, D, 'booking-checkin');
    await open(desk, firstUrl); await desk.waitForSelector(`${D} form[data-form="booking-checkout"]`, { visible: true }); await submitIn(desk, D, 'booking-checkout');
    await open(desk, firstUrl);
    assert.equal(await desk.$eval(`${D} [data-booking-status]`, el => el.dataset.bookingStatus), 'checked_out');
    await refusedNow('dirty', '22-dirty-room-booking-refused');
    await open(desk, '/temple/accommodation');
    assert.ok((await desk.content()).includes('data-not-ready="1"'), 'the grid says one room is not ready');
    assert.equal(await desk.$eval(`[data-night="SGL-OPS|${plus(1)}"]`, el => el.dataset.available), '1', 'tomorrow stays for sale');
    await shot(desk, '23-dirty-room-not-for-sale-tonight', true);
    await open(housekeeper, '/temple/accommodation/housekeeping');
    const taskHref = await housekeeper.$eval('[data-task="S1:turnover"]', a => a.getAttribute('href'));
    const taskId = taskHref.split('/').pop();
    for (const step of ['assign', 'start']) await ok(api(housekeeper, '/v1/housekeeping/tasks/' + step, { task: taskId }));
    await refusedNow('cleaning');
    await ok(api(housekeeper, '/v1/housekeeping/tasks/complete', { task: taskId, note: 'Linen changed' }));
    await refusedNow('cleaned, awaiting inspection');
    await ok(api(supervisor, '/v1/housekeeping/tasks/inspect', { task: taskId, result: 'pass', note: 'Clean' }));
    await refusedNow('inspected, before Ready release', '24-inspected-not-released-refused');
    await open(supervisor, '/temple/accommodation/housekeeping');
    await open(supervisor, await supervisor.$eval('[data-room="S1"]', a => a.getAttribute('href')));
    await supervisor.waitForSelector(`${D} form[data-form="room-release"]`, { visible: true });
    await submitIn(supervisor, D, 'room-release');
    assert.equal(await tonight(), '1', 'released Ready: for sale tonight');
    await bookInDrawer('Synthetic Pilgrim Same Day', '9000077011');
    await desk.waitForSelector(`${D} form[data-form="booking-checkin"]`, { visible: true });
    const secondUrl = await desk.evaluate(() => location.pathname);
    await submitIn(desk, D, 'booking-checkin');
    await open(desk, secondUrl);
    assert.equal(await desk.$eval(`${D} [data-booking-status]`, el => el.dataset.bookingStatus), 'checked_in');
    assert.match(await desk.$eval(D, d => d.textContent), /S1/);
    await shot(desk, '25-ready-room-booked-and-checked-in');
    assert.equal(s1.label, 'S1');
  });
  assert.deepEqual(errors, [], 'no page errors');
} catch (error) {
  results.push({ name: 'journey aborted', ok: false, error: String(error.stack ?? error).slice(0, 800) });
} finally {
  await browser.close(); demo.kill();
  console.log(JSON.stringify({ state, results, shots: shotsTaken, pageErrors: errors }, null, 1));
}
if (results.some(r => !r.ok)) process.exit(1);

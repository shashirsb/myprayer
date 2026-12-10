// Chrome journey for temple property and lease revenue (module 9) against its own local demo (synthetic roster, estate seed for temples A
// and B; isolated development only): the estate clerk registers a shop in the right drawer → proposes its lease → an approver who proposed a
// lease is blocked and refused (self-approval) → a different appointed administrator activates it → the clerk raises this month's demand
// (a retry replays, a second demand for the month is refused) → the accountant records a part payment, is refused an over-allocation, then
// settles → racing receipts never over-allocate → reconciliation and the audit trail (allowed and refused) → temple B isolation → Ministry:
// district 1 sees arrears for temples A and B without lessee details, district 2 is refused temple A.
// Screenshots go to OUT (default /tmp/estate-shots).
// Usage: node dev/browser/estate-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8098)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8098), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/estate-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_ESTATE_SEED: 'local' }, stdio: 'ignore' });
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
const state = {};

try {
  const clerk = await person('demo-asset-custodian', 'asset-custodian@temple-a');
  const approver = await person('demo-tariff-approver', 'appointed-administrator@temple-a');
  const selfClerk = await person('demo', 'asset-custodian@temple-a');
  const selfApprover = await person('demo', 'appointed-administrator@temple-a');
  const accountant = await person('demo', 'accountant@temple-a');
  const clerkB = await person('demo-asset-custodian', 'asset-custodian@temple-b');

  await check('Seeded register for temple A only; register a shop in the right drawer with a permanent number', async () => {
    await open(clerk, '/temple/estate');
    const seeded = await clerk.$$eval('[data-property]', els => els.map(e => e.dataset.property));
    assert.equal(seeded.length, 3, 'three seeded properties for temple A');
    assert.match(await clerk.$eval('[data-estate-reconciliation]', el => el.dataset.estateReconciliation), /\|reconciled$/);
    assert.ok(await clerk.$('[data-estate-pending]'));
    await shot(clerk, '01-estate-seeded-temple-a', true);
    await clerk.click('[data-new-property]');
    await clerk.waitForSelector(`${D} form[data-form="property-register"]`, { visible: true });
    await fill(clerk, 'property-register', { reference: 'SYN-KHATA-UI-9', name: 'Shop No. 9, car street', location: 'Car street, north side (synthetic)', areaSqm: '15' });
    await clerk.select(`${D} form[data-form="property-register"] [name=kind]`, 'shop');
    await shot(clerk, '02-property-drawer-filled');
    await submitIn(clerk, 'property-register');
    await clerk.waitForSelector(`${D} [data-property-detail]`, { visible: true });
    const detail = await clerk.$eval(`${D} [data-property-detail]`, el => el.dataset.propertyDetail);
    assert.match(detail, /\/PRP\/000004:vacant$/);
    state.propertyUrl = await clerk.evaluate(() => location.pathname);
    state.propertyId = state.propertyUrl.split('/').pop();
    await shot(clerk, '03-property-registered');
    // The same reference again is refused.
    const dup = await api(clerk, '/v1/estate/properties', { requestKey: 'prp-ui-dup-0001', reference: 'SYN-KHATA-UI-9', name: 'Duplicate', kind: 'shop', location: 'Car street' });
    assert.deepEqual([dup.status, dup.body.error], [409, 'property_reference_taken']);
  });

  await check('Lease proposed in the drawer with lessee, rent, term and due schedule; it stays proposed', async () => {
    await open(clerk, state.propertyUrl);
    await clerk.waitForSelector(`${D} form[data-form="lease-propose"]`, { visible: true });
    await fill(clerk, 'lease-propose', { lesseeName: 'Synthetic Bangle Stores', lesseePhone: '9000054321', purpose: 'Bangles and pooja articles', rent: '6000', termMonths: '11', dueDay: '7' });
    await clerk.select(`${D} form[data-form="lease-propose"] [name=lesseeKind]`, 'organisation');
    state.month = await clerk.$eval(`${D} form[data-form="lease-propose"] [name=startMonth]`, el => el.value);
    await shot(clerk, '04-lease-propose-drawer');
    await submitIn(clerk, 'lease-propose');
    await clerk.waitForSelector(`${D} [data-lease-detail$=":proposed"]`, { visible: true });
    state.leaseUrl = await clerk.evaluate(() => location.pathname);
    state.leaseId = state.leaseUrl.split('/').pop();
    state.lease = (await clerk.$eval(`${D} [data-lease-detail]`, el => el.dataset.leaseDetail)).split(':')[0];
    const early = await api(clerk, '/v1/estate/demands', { lease: state.leaseId, period: state.month, requestKey: 'dmd-ui-early-0001' });
    assert.deepEqual([early.status, early.body.error], [409, 'lease_not_active']);
    await shot(clerk, '05-lease-proposed');
  });

  await check('Self-approval: a person who proposed a lease sees the block and is refused by the server', async () => {
    // The seeded hall carries an open auction (batch 5), which blocks a direct lease; this step registers its own vacant hall.
    const hall = await api(selfClerk, '/v1/estate/properties', { requestKey: 'prp-ui-self-hall-0001', reference: 'SYN-SY-UI-31', name: 'Synthetic community hall', kind: 'hall', location: 'West gate (synthetic)' });
    assert.equal(hall.status, 201, JSON.stringify(hall.body));
    await open(selfClerk, '/temple/estate/properties/' + hall.body.property.id);
    await selfClerk.waitForSelector(`${D} form[data-form="lease-propose"]`, { visible: true });
    await fill(selfClerk, 'lease-propose', { lesseeName: 'Synthetic Wedding Services', purpose: 'Weekend functions', rent: '9000', termMonths: '6' });
    await submitIn(selfClerk, 'lease-propose');
    await selfClerk.waitForSelector(`${D} [data-lease-detail$=":proposed"]`, { visible: true });
    state.ownLeaseUrl = await selfClerk.evaluate(() => location.pathname);
    await open(selfApprover, state.ownLeaseUrl);
    await selfApprover.waitForSelector(`${D} [data-decide-blocked]`, { visible: true });
    assert.equal(await selfApprover.$(`${D} form[data-form="lease-approve"]`), null);
    const refused = await api(selfApprover, '/v1/estate/leases/decide', { lease: state.ownLeaseUrl.split('/').pop(), decision: 'approve', reason: 'Approving my own proposal' });
    assert.deepEqual([refused.status, refused.body.error], [403, 'self_review_refused']);
    await shot(selfApprover, '06-self-approval-blocked');
  });

  await check('A different appointed administrator activates the lease in the drawer; the property becomes leased', async () => {
    await open(approver, state.leaseUrl);
    await approver.waitForSelector(`${D} form[data-form="lease-approve"]`, { visible: true });
    await fill(approver, 'lease-approve', { reason: 'Rent within the approved range; synthetic approval' });
    await shot(approver, '07-approve-drawer');
    await submitIn(approver, 'lease-approve');
    await approver.waitForSelector(`${D} [data-lease-detail$=":active"]`, { visible: true });
    assert.match(await approver.$eval(`${D} [data-lease-decision]`, el => el.dataset.leaseDecision), /^demo-tariff-approver:approved$/);
    await shot(approver, '08-lease-active');
    assert.equal((await getJson(clerk, '/v1/estate/property?id=' + state.propertyId)).body.property.status, 'leased');
  });

  await check('Demand for this month raised once in the drawer; the same request replays; another demand for the month is refused', async () => {
    await open(clerk, state.leaseUrl);
    await clerk.waitForSelector(`${D} form[data-form="demand-raise"]`, { visible: true });
    state.demandKey = await clerk.$eval(`${D} form[data-form="demand-raise"] [name=requestKey]`, el => el.value);
    await submitIn(clerk, 'demand-raise');
    await clerk.waitForSelector(`${D} [data-demand-detail]`, { visible: true });
    const detail = await clerk.$eval(`${D} [data-demand-detail]`, el => el.dataset.demandDetail);
    assert.match(detail, /:open:0:600000/);
    state.demandUrl = await clerk.evaluate(() => location.pathname);
    state.demandId = state.demandUrl.split('/').pop();
    await shot(clerk, '09-demand-raised');
    const replay = await api(clerk, '/v1/estate/demands', { lease: state.leaseId, period: state.month, requestKey: state.demandKey });
    assert.deepEqual([replay.status, replay.body.demand.id, replay.body.replayed], [200, state.demandId, true]);
    const again = await api(clerk, '/v1/estate/demands', { lease: state.leaseId, period: state.month, requestKey: 'dmd-ui-again-0001' });
    assert.deepEqual([again.status, again.body.error], [409, 'demand_already_raised']);
    await open(clerk, state.leaseUrl);
    await clerk.waitForSelector(`${D} [data-lease-schedule]`, { visible: true });
    assert.equal(await clerk.$(`${D} form[data-form="demand-raise"]`), null, 'no month left to raise');
  });

  await check('Accountant: part payment, over-allocation refused in the drawer, then settled by UPI', async () => {
    await open(accountant, state.demandUrl);
    await accountant.waitForSelector(`${D} form[data-form="receipt-record"]`, { visible: true });
    await fill(accountant, 'receipt-record', { amount: '2500' });
    await shot(accountant, '10-receipt-drawer');
    await submitIn(accountant, 'receipt-record');
    await accountant.waitForSelector(`${D} [data-demand-detail*=":part_paid:250000:350000"]`, { visible: true });
    await shot(accountant, '11-part-paid');
    await fill(accountant, 'receipt-record', { amount: '5000' });
    await submitIn(accountant, 'receipt-record');
    assert.match(await formError(accountant, 'receipt-record'), /more than is still outstanding/);
    await shot(accountant, '12-over-allocation-refused');
    await fill(accountant, 'receipt-record', { amount: '3500', reference: 'SYN-UPI-445566' });
    await accountant.select(`${D} form[data-form="receipt-record"] [name=mode]`, 'upi');
    await submitIn(accountant, 'receipt-record');
    await accountant.waitForSelector(`${D} [data-demand-detail*=":paid:600000:0"]`, { visible: true });
    assert.equal(await accountant.$(`${D} form[data-form="receipt-record"]`), null);
    await shot(accountant, '13-demand-paid');
  });

  await check('Racing receipts on a seeded overdue demand never over-allocate; reconciliation and journal agree', async () => {
    const v = (await getJson(accountant, '/v1/estate')).body;
    const overdue = v.demands.find(d => d.overdue && d.receivedMinor === 0);
    assert.ok(overdue, 'a seeded overdue demand');
    const racing = await accountant.evaluate(async id => Promise.all([1, 2, 3, 4].map(async i => { const r = await fetch('/v1/estate/receipts', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ demand: id, amount: '2000', mode: 'cash', requestKey: 'rrc-ui-race-000' + i }) }); return { status: r.status, body: await r.json() }; })), overdue.id);
    assert.equal(racing.filter(r => r.status === 201).length, 2, JSON.stringify(racing.map(r => r.status + ':' + (r.body.error ?? ''))));
    const after = (await getJson(accountant, '/v1/estate/demand?id=' + overdue.id)).body.demand;
    assert.deepEqual([after.receivedMinor, after.status], [400000, 'part_paid']);
    const rec = (await getJson(accountant, '/v1/estate/reconciliation')).body;
    assert.equal(rec.reconciled, true, JSON.stringify(rec.exceptions));
    state.reconciliation = { demandedMinor: rec.demandedMinor, receivedMinor: rec.receivedMinor, outstandingMinor: rec.outstandingMinor, overdueMinor: rec.overdueMinor, books: rec.books };
    await open(accountant, '/temple/estate');
    assert.match(await accountant.$eval('[data-estate-reconciliation]', el => el.dataset.estateReconciliation), /\|reconciled$/);
    await shot(accountant, '14-reconciliation', true);
  });

  await check('Audit trail in the lease drawer shows allowed and refused steps', async () => {
    await open(clerk, state.leaseUrl);
    await clerk.waitForSelector(`${D} [data-estate-events]`, { visible: true });
    const outcomes = await clerk.$$eval(`${D} [data-event-outcome]`, els => els.map(e => e.dataset.eventOutcome));
    for (const o of ['estate.property.register:allowed', 'estate.lease.propose:allowed', 'estate.lease.approve:allowed', 'estate.demand.raise:allowed', 'estate.demand.raise:refused:lease_not_active', 'estate.demand.raise:refused:demand_already_raised']) {
      assert.ok(outcomes.includes(o), o + ' in ' + outcomes.join(','));
    }
    await shot(clerk, '15-audit-trail', true);
  });

  await check('Temple B sees only its own property and is refused temple A\'s lease', async () => {
    await open(clerkB, '/temple/estate');
    const numbers = await clerkB.$$eval('[data-property]', els => els.map(e => e.dataset.property));
    assert.equal(numbers.length, 1);
    await shot(clerkB, '16-temple-b-own-register', true);
    assert.equal((await clerkB.goto(base + state.leaseUrl)).status(), 403);
    await open(clerkB, '/temple/estate');
    assert.equal((await getJson(clerkB, '/v1/estate/demand?id=' + state.demandId)).status, 403);
  });

  await check('Ministry: district 1 sees arrears for temples A and B without lessee details; district 2 is refused temple A', async () => {
    const d1 = await person('demo', 'jurisdiction-reviewer@state@dist-1');
    await open(d1, '/ministry/estate');
    assert.ok(await d1.$('[data-ministry-estate="syn-temple-a"]') && await d1.$('[data-ministry-estate="syn-temple-b"]'));
    assert.match(await d1.$eval('[data-ministry-overdue^="syn-temple-b:"]', el => el.dataset.ministryOverdue), /^syn-temple-b:[1-9]/);
    assert.equal(await d1.$eval('[data-ministry-reconciled^="syn-temple-a:"]', el => el.dataset.ministryReconciled), 'syn-temple-a:true');
    await shot(d1, '17-ministry-district-1', true);
    await open(d1, '/ministry/estate/temples/syn-temple-a');
    await d1.waitForSelector(`${D} [data-ministry-temple-leases]`, { visible: true });
    const text = await d1.$eval(D, el => el.textContent);
    assert.ok(!/Synthetic Bangle Stores|Synthetic Flowers|9000054321/.test(text), 'no lessee details for the Ministry');
    await shot(d1, '18-ministry-temple-a-arrears');
    const d2 = await person('demo', 'jurisdiction-reviewer@state@dist-2');
    await open(d2, '/ministry/estate');
    assert.equal(await d2.$('[data-ministry-estate="syn-temple-a"]'), null);
    await shot(d2, '19-ministry-district-2', true);
    assert.equal((await d2.goto(base + '/ministry/estate/temples/syn-temple-a')).status(), 403);
    await shot(d2, '20-ministry-district-2-refused-temple-a');
  });
  assert.deepEqual(errors, [], 'no page errors');
} catch (error) {
  results.push({ name: 'journey aborted', ok: false, error: String(error.stack ?? error).slice(0, 800) });
} finally {
  await browser.close(); demo.kill();
  console.log(JSON.stringify({ state, results, shots: shotsTaken, pageErrors: errors }, null, 1));
}
if (results.some(r => !r.ok)) process.exit(1);

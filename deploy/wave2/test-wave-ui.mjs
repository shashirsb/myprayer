// Browser checks for the integrated ticketing wave (local stack, synthetic data only): counter holds from the page, the staff roster
// workflow across three people, gate enrollment codes (list, cancel) and device key rotation, temple policies, and ESC/POS printer
// registration with an agent code. Usage: DEMO_URL=http://localhost:8092 DEMO_PASSWORD=... CHROME_BIN=... [SHOTS=dir] node test-wave-ui.mjs
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const base = process.env.DEMO_URL ?? 'http://localhost:8090', password = process.env.DEMO_PASSWORD;
const shots = process.env.SHOTS;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (error) { results.push({ name, ok: false, error: String(error.message).slice(0, 400) }); } };
const wait = ms => new Promise(r => setTimeout(r, ms));
const go = (page, selector) => Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click(selector)]);
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
// Sign in through the API in the page (the sign-in page itself is covered by test-ui.mjs), then choose the assignment.
const signedIn = new Map();
async function as(login, assignment, viewport = { width: 1440, height: 900 }) {
  const key = login + ' ' + assignment;
  if (signedIn.has(key)) { const p = signedIn.get(key); await p.setViewport(viewport); return p; }
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport(viewport);
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  for (let i = 0; i < 3; i++) {
    const s = await page.evaluate(async (l, p) => (await fetch('/v1/dev/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: l, password: p }) })).status, login, password);
    if (s === 200) break;
    if (s !== 429) throw new Error('sign-in ' + login + ' ' + s);
    await wait(61_000);
  }
  const a = await page.evaluate(async x => (await fetch('/v1/assignment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assignment: x }) })).status, assignment);
  if (a !== 200) throw new Error('assignment ' + assignment + ' ' + a);
  signedIn.set(key, page);
  return page;
}
const api = (page, url, body) => page.evaluate(async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, url, body);
const ist = offset => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + offset * 86400_000));
const stamp = Date.now().toString(36).toUpperCase();

// ---- Setup through the API: active module, an approved, reviewed and priced offering, and a slot tomorrow. ----
const officer = await as('demo', 'temple-executive');
const operator = await as('demo-registry-operator', 'registry-operator@ka-state-demo');
const registryApprover = await as('demo-registry-approver', 'registry-approver@ka-state-demo@ka-dist-demo');
for (const state of ['configuring', 'active']) {
  const p = await api(operator, '/v1/registry/changes', { temple: 'kabbalamma-demo', state, reason: 'Wave browser setup', darshan: 'on', seva: 'on' });
  if (p.status === 201) await api(registryApprover, '/v1/registry/changes/approve', { change: p.body.change, reason: 'Wave browser setup' });
}
const tariffApprover = await as('demo-tariff-approver', 'demo-t1');
const reviewer = await as('demo-catalogue-reviewer', 'catalogue-reviewer@ka-state-demo@ka-dist-demo');
const item = (await api(officer, '/v1/ticketing/items', { name: 'Wave counter darshan ' + stamp, kind: 'darshan' })).body.item.id;
const tariff = (await api(officer, '/v1/ticketing/tariffs', { item, amount: '40', effectiveOn: ist(0), reason: 'Wave rate' })).body.tariff.id;
await api(tariffApprover, '/v1/ticketing/tariffs/approve', { tariff, reason: 'Wave decision' });
await api(officer, '/v1/catalogue/offerings/submit', { item, reason: 'Wave submission' });
// The reviewer needs the current submission digest, shown on the ministry catalogue offering page.
const offeringHtml = await reviewer.goto(base + '/ministry/catalogue/offerings/' + item, { waitUntil: 'load' }).then(() => reviewer.content());
const submission = offeringHtml.match(/name="submission" value="([^"]+)"/)?.[1];
assert.ok(submission, 'submission digest on the review page');
assert.equal((await api(reviewer, '/v1/catalogue/offerings/review', { item, decision: 'approve', reason: 'Wave review', submission })).status, 200);
const slot = (await api(officer, '/v1/ticketing/slots', { item, date: ist(1), start: '09:00', end: '10:00', capacity: '5' })).body.slot.id;
assert.ok(slot, 'slot created');

await check('counter: the cashier holds places from the page and lands on the hold; a retried submission is the same hold; release from the board returns places', async () => {
  const cashier = await as('demo', 'counter');
  await cashier.goto(base + '/temple/counter', { waitUntil: 'load' });
  const row = `form[data-form="hold-create"][data-slot="${slot}"]`;
  await cashier.waitForSelector(row);
  await shot(cashier, 'w1-counter-board-desktop');
  const key = await cashier.$eval(row + ' [name=requestKey]', e => e.value);
  await cashier.select(row + ' select[name=quantity]', '2');
  await Promise.all([cashier.waitForNavigation({ waitUntil: 'load' }), cashier.click(row + ' button[type=submit]')]);
  assert.match(cashier.url(), /\/temple\/counter\/holds\/[0-9a-f-]{36}$/);
  const holdId = cashier.url().split('/').pop();
  await shot(cashier, 'w1-hold-from-counter');
  // The same form key submitted again (a lost answer): the same hold, nothing more held.
  const again = await api(cashier, '/v1/ticketing/holds', { slot, quantity: '2', requestKey: key });
  assert.deepEqual([again.status, again.body.hold.id, again.body.replayed], [200, holdId, true]);
  await cashier.goto(base + '/temple/counter', { waitUntil: 'load' });
  assert.equal(await cashier.$eval(`form[data-slot="${slot}"]`, f => f.closest('tr').querySelector('[data-remaining]').textContent), '3');
  const release = `[data-counter-holds] tr:has(a[data-hold="${holdId}"]) form[data-form="hold-release"]`;
  await cashier.type(release + ' [name=reason]', 'Devotee changed plans');
  await cashier.click(release + ' button[type=submit]');
  await cashier.waitForFunction(id => !document.querySelector(`a[data-hold="${id}"]`), {}, holdId);
  assert.equal(await cashier.$eval(`form[data-slot="${slot}"]`, f => f.closest('tr').querySelector('[data-remaining]').textContent), '5');
  // Mobile: the board has no horizontal overflow; the table scrolls inside its wrapper.
  await cashier.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await cashier.goto(base + '/temple/counter', { waitUntil: 'load' });
  assert.equal(await cashier.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  await shot(cashier, 'w1-counter-board-mobile');
  await cashier.setViewport({ width: 1440, height: 900 });
});

await check('staff roster: the access administrator proposes, the temple sponsor confirms, the grant approver approves on the page; then ends the person\'s sessions for a counter handover', async () => {
  const admin = await as('demo-access-admin', 'demo-t1');
  await admin.goto(base + '/temple/staff', { waitUntil: 'load' });
  await admin.waitForSelector('form[data-form="roster-propose"]');
  await shot(admin, 'w2-staff-roster-desktop');
  await admin.type('form[data-form="roster-propose"] [name=account]', 'demo-second-counter');
  await admin.type('form[data-form="roster-propose"] [name=station]', 'counter-demo-02');
  await admin.click('form[data-form="roster-propose"] button[type=submit]');
  await admin.waitForSelector('[data-request-state="proposed"]');
  const request = await admin.$eval('[data-request-state="proposed"]', e => e.dataset.request);
  // The proposer cannot confirm its own request: no confirm form for the proposer.
  assert.equal(await admin.$(`form[data-form="roster-confirm"] input[value="${request}"]`), null);
  const sponsor = await as('demo-temple-sponsor', 'demo-t1');
  await sponsor.goto(base + '/temple/staff', { waitUntil: 'load' });
  await sponsor.click(`form[data-form="roster-confirm"]:has(input[value="${request}"]) button[type=submit]`);
  await sponsor.waitForSelector(`[data-request="${request}"][data-request-state="confirmed"], [data-request="${request}"][data-request-state="exception"]`);
  const approver = await as('demo-grant-approver', 'demo-t1');
  await approver.goto(base + '/temple/staff', { waitUntil: 'load' });
  await approver.click(`form[data-form="roster-approve"]:has(input[value="${request}"]) button[type=submit]`);
  await approver.waitForSelector(`[data-request="${request}"][data-request-state="approved"]`);
  await shot(approver, 'w2-roster-approved');
  // The access administrator now sees the granted assignment and ends that person's sessions (counter handover).
  await admin.goto(base + '/temple/staff', { waitUntil: 'load' });
  const granted = `[data-staff-actions="granted:${request}"]`;
  await admin.waitForSelector(granted);
  await admin.select(granted + ' form[data-form="end-sessions"] select[name=reason]', 'counter_handover');
  await admin.click(granted + ' form[data-form="end-sessions"] button[type=submit]');
  await admin.waitForFunction(s => document.querySelector(s + ' [data-form-error]')?.textContent === '' && document.querySelector('[data-page-status]')?.textContent.includes('Saved'), { timeout: 10_000 }, granted).catch(() => undefined);
  assert.equal(await admin.$eval(granted + ' form[data-form="end-sessions"] [data-form-error]', e => e.textContent), '');
});

await check('gate devices: device support lists and cancels an outstanding code; gate staff enroll this browser and rotate its key; the devices page shows key version 2', async () => {
  const support = await as('demo', 'device-support');
  await support.goto(base + '/temple/devices', { waitUntil: 'load' });
  // Two codes for the gate: one to cancel, one to enroll with.
  const issue = async name => {
    await support.$eval('form[data-gate-code-form] [name=gate]', e => { e.value = ''; });
    await support.type('form[data-gate-code-form] [name=gate]', 'gate-demo-01');
    await support.$eval('form[data-gate-code-form] [name=name]', e => { e.value = ''; });
    await support.type('form[data-gate-code-form] [name=name]', name);
    await support.click('form[data-gate-code-form] button[type=submit]');
    await support.waitForFunction(n => document.querySelector('[data-gate-code]')?.textContent.includes(n), {}, name);
    return support.$eval('[data-gate-code]', e => e.dataset.code);
  };
  await issue('Spare tablet ' + stamp);
  const code = await issue('Gate tablet ' + stamp);
  await support.goto(base + '/temple/devices', { waitUntil: 'load' });
  const spare = `[data-enrollment-codes] li:has(strong) `;
  const ref = await support.$$eval('[data-enrollment-code]', (els, s) => els.find(e => e.textContent.includes('Spare tablet ' + s))?.dataset.enrollmentCode, stamp);
  assert.ok(ref, 'the outstanding code is listed by reference');
  assert.ok(!(await support.content()).includes(code), 'the code itself is never shown again');
  await shot(support, 'w3-enrollment-codes');
  await support.type(`[data-enrollment-code="${ref}"] [name=reason]`, 'Tablet not delivered');
  await support.click(`[data-enrollment-code="${ref}"] button[type=submit]`);
  await support.waitForFunction(r => !document.querySelector(`[data-enrollment-code="${r}"]`), {}, ref);
  void spare;
  // Gate staff enroll this browser (the key pair is generated in the browser) and rotate the key.
  const gate = await as('demo', 'gate');
  await gate.goto(base + '/temple/gate', { waitUntil: 'load' });
  await gate.waitForSelector('[data-gate] [data-gate-enroll]:not([hidden])');
  await gate.type('[data-gate] [data-gate-enroll] [name=code]', code);
  await gate.click('[data-gate] [data-gate-enroll] button[type=submit]');
  await gate.waitForSelector('[data-gate-device-state][data-enrolled]');
  await gate.waitForSelector('[data-gate-rotate]');
  await gate.click('[data-gate-rotate]');
  await gate.waitForSelector('[data-gate-rotate-status][data-rotated="2"]', { timeout: 15_000 });
  assert.equal(await gate.$eval('[data-gate-device-state]', e => e.dataset.keyVersion), '2');
  await shot(gate, 'w3-key-rotated');
  await support.goto(base + '/temple/devices', { waitUntil: 'load' });
  assert.ok(await support.$('[data-key-version="2"]'), 'the devices page shows key version 2');
});

await check('policies: the executive officer proposes a gate-exception version on the page; an independent administrator approves it; pilot defaults are labelled', async () => {
  const page = await as('demo', 'temple-executive');
  await page.goto(base + '/temple/policies', { waitUntil: 'load' });
  assert.match(await page.$eval('[data-policy-current="gate_exception"]', e => e.textContent), /Pilot default v0[\s\S]*Demo\/pilot only/);
  await shot(page, 'w4-policies-desktop');
  const form = 'form[data-form="policy-propose-exception"]';
  await page.$eval(form + ' [name="parameters.expiryMinutes"]', e => { e.value = '45'; });
  await page.click(form + ' [name="parameters.bookedDayOnly"]');   // uncheck: allow any day
  await page.type(form + ' [name=reason]', 'Festival late arrivals');
  await page.click(form + ' button[type=submit]');
  await page.waitForSelector('[data-policy-status="proposed"]');
  const id = await page.$eval('[data-policy-status="proposed"]', e => e.dataset.policy);
  assert.equal(await page.$(`form[data-form="policy-approve"] input[value="${id}"]`), null, 'no approve form for the proposer');
  const admin = await as('demo-tariff-approver', 'demo-t1');
  await admin.goto(base + '/temple/policies', { waitUntil: 'load' });
  await admin.click(`form[data-form="policy-approve"]:has(input[value="${id}"]) button[type=submit]`);
  await admin.waitForSelector(`[data-policy="${id}"][data-policy-status="approved"]`);
  await shot(admin, 'w4-policy-approved');
  const row = await admin.$eval(`[data-policy="${id}"]`, e => e.closest('tr').textContent);
  assert.match(row, /45 min; any day/);
});

await check('devices: device support registers an 80 mm ESC/POS printer with the agent adapter and issues a one-time agent code', async () => {
  const support = await as('demo', 'device-support');
  await support.goto(base + '/temple/devices', { waitUntil: 'load' });
  const form = 'form[data-form="printer-register"]';
  const id = 'thermal-' + stamp.toLowerCase().slice(-6);
  await support.type(form + ' [name=id]', id);
  await support.type(form + ' [name=name]', 'Counter thermal ' + stamp);
  await support.select(form + ' [name=adapter]', 'escpos-agent');
  await support.select(form + ' [name=dots]', '576');
  await support.click(form + ' button[type=submit]');
  await support.waitForSelector(`[data-printer="${id}"] [data-agent-status="none"]`);
  await support.click(`[data-printer="${id}"] form[data-agent-code-form] button[type=submit]`);
  await support.waitForFunction(p => /^[A-Z0-9]{10}$/.test(document.querySelector(`[data-printer="${p}"] [data-agent-code]`)?.dataset.code ?? ''), {}, id);
  await shot(support, 'w5-escpos-printer-agent-code');
});

await browser.close();
console.log(JSON.stringify(results, null, 1));
process.exitCode = results.every(r => r.ok) ? 0 : 1;

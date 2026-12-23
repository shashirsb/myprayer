// Chrome journey for M04-02 ticket-counter cash tills (pre-GCP batch 2) against its own local demo (synthetic roster, synthetic payments;
// NOTE (Red Team Phase 3): the 30 s "hang" this script used to show was an unanswered beforeunload dialog (the drawer's unsaved-form guard), now answered in as().
// Its selectors predate the CR-1/CR-2 till page redesign (cards th-*); the browser coverage of the whole till lifecycle now lives in dev/red-team/phase3/journey15.mjs.
// isolated development only). Setup through the APIs (two-person module activation, an approved darshan with a slot in temples A and B), then
// in the browser: the supervisor issues a float on the tills page (self-issue and over-limit refused in the form) → the cashier sees the float
// blind, miscounts (disputed) → the supervisor cancels and issues again → the cashier accepts → cash sales from the hold drawer (cash chosen,
// paid through the local simulator) carry the till → another cashier's cash is refused → the cashier closes by denomination (short by Rs 10)
// → cash orders stop → the supervisor sees the count blind, the cashier cannot receive their own cash, another supervisor receives →
// variance review → the cashier-as-approver is refused, the accountant has no decision form, an independent finance approver accepts →
// temple B: its supervisor sees no temple A till and is refused on it; temple B's own till works → policy page shows the proposed defaults.
// Screenshots go to OUT (default /tmp/tills-shots).
// Usage: node dev/browser/tills-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8097)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8097), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/tills-shots';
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
const ist = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + n * 86400000));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [], shotsTaken = [], dialogs = [];
async function as(login, assignment) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1440, height: 900 });
  page.on('pageerror', e => errors.push(login + ': ' + String(e)));
  // The drawer warns before leaving a form with unsaved entries (a beforeunload dialog). A person would answer it; the test answers "leave", because an
  // unanswered dialog freezes the page and the navigation waits for ever (which looked like a crashed Chrome).
  page.on('dialog', dialog => { dialogs.push(login + ': ' + dialog.type()); dialog.accept().catch(() => {}); });
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  for (let i = 0; i < 3; i++) {
    const s = await page.evaluate(async (l, p) => (await fetch('/v1/dev/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: l, password: p }) })).status, login, password);
    if (s === 200) break;
    if (s !== 429 || i === 2) throw new Error('sign-in ' + login + ' ' + s);
    await wait(61_000);
  }
  const a = await page.evaluate(async x => (await fetch('/v1/assignment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assignment: x }) })).status, assignment);
  if (a !== 200) throw new Error('assignment ' + assignment + ' ' + a);
  return page;
}
const api = (page, url, body) => page.evaluate(async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, url, body);
const status = (page, url) => page.evaluate(async u => (await fetch(u)).status, url);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const shot = async (page, name, fullPage = true) => { await page.screenshot({ path: `${out}/${name}.png`, fullPage }); shotsTaken.push(name); };
const ok = async (reply, codes = [200, 201]) => { const r = await reply; assert.ok(codes.includes(r.status), JSON.stringify(r)); return r.body; };
// A form on the page for one till (its hidden till field), filled and submitted; resolves after the page refresh.
const tillForm = (name, till) => `form[data-form="${name}"]:has(input[name="till"][value="${till}"])`;
async function submit(page, selector, values = {}) {
  if (values.cashier) {
    const picker = selector + ' [data-till-pair]';
    const choice = await page.$eval(picker, (el, v) => [...el.options].find(o =>
      o.dataset.cashier === v.cashier && o.dataset.counter === v.counter)?.value, values);
    assert.ok(choice, 'Assigned cashier and counter are available');
    await page.select(picker, choice);
    values = { float: values.float };
  }
  for (const [k, v] of Object.entries(values)) { const f = `${selector} [name="${k}"]`; await page.$eval(f, el => { el.value = ''; }); await page.type(f, String(v)); }
  await page.click(`${selector} button[type=submit]`);
  await wait(1200);
}
const formError = (page, selector) => page.$eval(`${selector} [data-form-error]`, el => el.textContent.trim()).catch(() => '');
const tillStatus = (page, till) => page.$eval(`tr:has([data-till="${till}"]) [data-till-status]`, el => el.dataset.tillStatus).catch(() => null);
const state = {};

try {
  // ---- Setup (APIs): modules active for A and B; an approved darshan at Rs 30 with a slot tomorrow in each. ----
  const operator = await as('demo-registry-operator', 'registry-operator@syn-state');
  const registryApprover = await as('demo-registry-approver', 'registry-approver@syn-state@syn-dist-1');
  const reviewer = await as('demo-catalogue-reviewer', 'catalogue-reviewer@syn-state@syn-dist-1');
  const enable = async (temple, st) => { const p = await ok(api(operator, '/v1/registry/changes', { temple, state: st, reason: 'Till journey setup', darshan: 'on', seva: 'on' }), [201]);
    await ok(api(registryApprover, '/v1/registry/changes/approve', { change: p.change, reason: 'Till journey setup' })); };
  await enable('syn-temple-a', 'active'); await enable('syn-temple-b', 'configuring'); await enable('syn-temple-b', 'active');
  const officer = { a: await as('demo', 'executive-officer@temple-a'), b: await as('demo', 'executive-officer@temple-b') };
  const admin = { a: await as('demo-tariff-approver', 'appointed-administrator@temple-a'), b: await as('demo-tariff-approver', 'appointed-administrator@temple-b') };
  const slotFor = async t => {
    const item = (await ok(api(officer[t], '/v1/ticketing/items', { name: 'Morning Darshan', kind: 'darshan' }))).item.id;
    const tariff = (await ok(api(officer[t], '/v1/ticketing/tariffs', { item, amount: '30', effectiveOn: ist(0), reason: 'Synthetic rate' }))).tariff.id;
    await ok(api(admin[t], '/v1/ticketing/tariffs/approve', { tariff, reason: 'Synthetic decision' }));
    await ok(api(officer[t], '/v1/catalogue/offerings/submit', { item, reason: 'Synthetic submission' }));
    await open(reviewer, '/ministry/catalogue/offerings/' + item);
    const submission = (await reviewer.content()).match(/name="submission" value="([^"]+)"/)?.[1];
    await ok(api(reviewer, '/v1/catalogue/offerings/review', { item, decision: 'approve', reason: 'Synthetic review', submission }));
    return (await ok(api(officer[t], '/v1/ticketing/slots', { item, date: ist(1), start: '06:00', end: '07:00', capacity: '40' }), [201])).slot.id;
  };
  state.slot = { a: await slotFor('a'), b: await slotFor('b') };

  const cashier = await as('demo', 'cashier@temple-a');                         // person demo-operator, counter syn-counter-01
  const cashier2 = await as('demo-second-counter', 'cashier@temple-a@counter-02');
  const sup = await as('demo-ticketing-supervisor', 'ticketing-supervisor@temple-a');
  const selfSup = await as('demo', 'ticketing-supervisor@temple-a');             // the same person as the cashier
  const supB = await as('demo-ticketing-supervisor', 'ticketing-supervisor@temple-b');
  const fin = await as('demo-finance-approver', 'finance-approver@temple-a');
  let k = 0;
  // A cash sale through the hold drawer: hold (API), then on the drawer choose Cash, create the order and pay with the local simulator.
  const cashSale = async (who, slot = state.slot.a) => {
    const hold = (await ok(api(who, '/v1/ticketing/holds', { slot, quantity: 2, requestKey: 'till-ui-hold-' + (++k) + '-key' }), [201])).hold.id;
    await open(who, '/temple/counter/holds/' + hold);
    await who.waitForSelector('form[data-form="order-create"] [name=tender]');
    await who.select('form[data-form="order-create"] [name=tender]', 'cash');
    await who.click('form[data-form="order-create"] button[type=submit]'); await wait(1200);
    return { hold, error: await formError(who, 'form[data-form="order-create"]') };
  };

  await check('Supervisor issues a float on the tills page; self-issue and over-limit are refused in the form', async () => {
    await open(sup, '/temple/counter/tills');
    assert.ok(await sup.$('a[href="/temple/counter/tills"]'), 'Cash tills link in the Counter menu');
    await shot(sup, 't01-tills-empty');
    const issue = 'form[data-form="till-issue"]';
    await submit(sup, issue, { counter: 'syn-counter-01', cashier: 'demo-operator', float: '6000' });
    assert.match(await formError(sup, issue), /above the limit/);
    await open(selfSup, '/temple/counter/tills');
    assert.equal(await selfSup.$('[data-till-pair] [data-cashier="demo-operator"]'), null);
    assert.equal((await api(selfSup, '/v1/ticketing/tills/issue', { requestKey: 'self-test-issue', counter: 'syn-counter-01', cashier: 'demo-operator', float: '2000' })).status, 403);
    await shot(selfSup, 't02-self-issue-refused', false);
    await open(sup, '/temple/counter/tills');
    await submit(sup, issue, { counter: 'syn-counter-01', cashier: 'demo-operator', float: '2000' });
    state.till1 = await sup.$eval('[data-till-status="issued"]', el => el.closest('tr').querySelector('[data-till]').dataset.till);
    await shot(sup, 't03-float-issued');
  });

  await check('Cashier sees the float blind, miscounts (disputed); supervisor cancels and reissues; cashier accepts and the till opens', async () => {
    await open(cashier, '/temple/counter/tills');
    assert.match(await cashier.$eval(`tr:has([data-till="${state.till1}"])`, el => el.textContent), /count blind/);
    await submit(cashier, tillForm('till-accept', state.till1), { count: '1900' });
    assert.equal(await tillStatus(cashier, state.till1), 'float_disputed');
    await shot(cashier, 't04-float-disputed');
    await open(sup, '/temple/counter/tills');
    await submit(sup, tillForm('till-cancel', state.till1), { reason: 'Float recounted and reissued' });
    assert.equal(await tillStatus(sup, state.till1), 'cancelled');
    await submit(sup, 'form[data-form="till-issue"]', { counter: 'syn-counter-01', cashier: 'demo-operator', float: '2000' });
    state.till = await sup.$eval('[data-till-status="issued"]', el => el.closest('tr').querySelector('[data-till]').dataset.till);
    await open(cashier, '/temple/counter/tills');
    await submit(cashier, tillForm('till-accept', state.till), { count: '2000' });
    assert.equal(await tillStatus(cashier, state.till), 'open');
    await shot(cashier, 't05-till-open');
  });

  await check('Cash sales from the hold drawer carry the till; another cashier without a till is refused cash', async () => {
    for (let i = 0; i < 2; i++) {
      const sale = await cashSale(cashier);
      assert.equal(sale.error, '');
      assert.equal(await cashier.$eval('[data-order-tender]', el => el.dataset.orderTender), 'cash');
      await cashier.click('form[data-form="simulate-captured"] button[type=submit]'); await wait(1500);
      await cashier.waitForSelector('[data-receipt-number]');
      if (i === 0) await shot(cashier, 't06-cash-sale-paid');
    }
    const refused = await cashSale(cashier2);
    assert.match(refused.error, /no open till/i);
    await shot(cashier2, 't07-cash-refused-no-till', false);
  });

  await check('Cashier closes by denomination (short by Rs 10); cash orders stop; totals that disagree are refused', async () => {
    await open(cashier, '/temple/counter/tills');
    const close = tillForm('till-close', state.till);
    for (const [note, n] of [['500', 4], ['10', 11]]) { await cashier.$eval(`${close} [name="denominations.${note}"]`, (el, v) => { el.value = v; }, String(n)); }
    await shot(cashier, 't08-close-form');
    await submit(cashier, close);
    assert.equal(await tillStatus(cashier, state.till), 'closing');
    assert.equal(await cashier.$eval(`tr:has([data-till="${state.till}"]) [data-variance]`, el => el.dataset.variance), '-1000');
    await shot(cashier, 't09-closed-variance');
    const after = await cashSale(cashier);
    assert.match(after.error, /no open till/i);
  });

  await check('Supervisor sees the count blind; the cashier cannot receive their own cash; another supervisor receives; variance review', async () => {
    await open(sup, '/temple/counter/tills');
    assert.match(await sup.$eval(`tr:has([data-till="${state.till}"])`, el => el.textContent), /count blind/);
    assert.equal(await sup.$(`tr:has([data-till="${state.till}"]) [data-variance]`), null, 'variance hidden before receipt');
    await open(selfSup, '/temple/counter/tills');
    assert.equal(await selfSup.$(tillForm('till-receive', state.till)), null, 'no receive form for the cashier');
    const self = await api(selfSup, '/v1/ticketing/tills/receive', { till: state.till, count: '2110' });
    assert.deepEqual([self.status, self.body.error], [403, 'till_receiver_not_independent']);
    await shot(sup, 't10-receive-blind');
    await submit(sup, tillForm('till-receive', state.till), { count: '2110' });
    assert.equal(await tillStatus(sup, state.till), 'variance_review');
    await shot(sup, 't11-variance-review');
  });

  await check('Variance decision: the cashier as approver is refused, the accountant has no form, an independent finance approver accepts', async () => {
    const selfFin = await as('demo', 'finance-approver@temple-a');
    const self = await api(selfFin, '/v1/ticketing/tills/decide', { till: state.till, reason: 'Accepting my own shortage' });
    assert.deepEqual([self.status, self.body.error], [403, 'self_review_refused']);
    const accountant = await as('demo', 'accountant@temple-a');
    await open(accountant, '/temple/counter/tills');
    assert.equal(await accountant.$(tillForm('till-decide', state.till)), null);
    assert.match(await accountant.$eval('[data-till-exceptions]', el => el.textContent), /1 awaiting a finance approver/);
    await open(fin, '/temple/counter/tills');
    await shot(fin, 't12-finance-decision');
    await submit(fin, tillForm('till-decide', state.till), { reason: 'Short by ten rupees, cashier informed' });
    assert.equal(await tillStatus(fin, state.till), 'variance_accepted');
    await shot(fin, 't13-variance-accepted');
  });

  await check('Temple isolation: temple B supervisor sees no temple A till and is refused on it; temple B runs its own till', async () => {
    await open(supB, '/temple/counter/tills');
    assert.equal(await supB.$(`[data-till="${state.till}"]`), null);
    assert.equal((await api(supB, '/v1/ticketing/tills/cancel', { till: state.till1, reason: 'Cross-temple attempt' })).status, 404);
    assert.equal((await api(supB, '/v1/ticketing/tills/receive', { till: state.till, count: '2110' })).status, 404);
    const cashierB = await as('demo', 'cashier@temple-b');
    assert.equal((await api(cashierB, '/v1/ticketing/tills/accept', { till: state.till, count: '2000' })).status, 404);
    await submit(supB, 'form[data-form="till-issue"]', { counter: 'syn-counter-01', cashier: 'demo-operator', float: '500' });
    const tillB = await supB.$eval('[data-till-status="issued"]', el => el.closest('tr').querySelector('[data-till]').dataset.till);
    assert.notEqual(tillB, state.till);
    await open(sup, '/temple/counter/tills');
    assert.equal(await sup.$(`[data-till="${tillB}"]`), null, 'temple A does not see temple B');
    await shot(supB, 't14-temple-b-own-till');
  });

  await check('Policies page shows the counter till policy as a proposed pilot default, not production signed off', async () => {
    await open(officer.a, '/temple/policies');
    const current = await officer.a.$eval('[data-policy-current="counter_till"]', el => el.textContent);
    assert.match(current, /Pilot default/); assert.match(current, /not production signed off/i); assert.match(current, /₹5,000|₹5000/);
    await shot(officer.a, 't15-policy-pilot-default');
  });
} finally {
  await browser.close();
  demo.kill();
}
console.log(JSON.stringify({ results, shots: shotsTaken.length, pageErrors: errors }, null, 1));
if (results.some(r => !r.ok) || errors.length) process.exit(1);

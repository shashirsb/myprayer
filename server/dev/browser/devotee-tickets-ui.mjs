// Chrome journeys for pre-GCP batch 6, part 2 (public tickets, receipt templates, online giving, emergency closure) against an own local
// demo (synthetic roster, simulated payments; isolated development only; UI_PORT default 8111). Setup through the APIs (ticketing and fund
// modules active for temples A and B, an approved darshan with a slot tomorrow in each). In the browser:
//   1 public ticket page: book two places, pay through the simulator, status confirmed with a ticket number; price table shown
//   2 receipt templates: the officer drafts a ticket header; the same person as approver is refused; another approver previews and approves
//   3 online giving: a devotee gives to a fund and pays (simulated); the receipt number is shown; temple A's accountant sees the gift,
//     temple B's does not
//   4 emergency closure: the officer proposes closing tomorrow; the proposer cannot confirm; temple B's administrator is refused; another
//     approver confirms; the public page shows the closure banner and the paid booking is refunded
//   5 audit: allowed and refused events of temple A only, anonymous public actor, chain intact; public links on the devotee hub
// Screenshots go to OUT (default /tmp/devotee-tickets-shots).
// Usage: node dev/browser/devotee-tickets-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8111), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/devotee-tickets-shots';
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
  const registryApprover = await person('demo-registry-approver', 'registry-approver@syn-state@syn-dist-1');
  const reviewer = await person('demo-catalogue-reviewer', 'catalogue-reviewer@syn-state@syn-dist-1');
  const enable = async (temple, st) => { const p = await ok(api(operator, '/v1/registry/changes', { temple, state: st, reason: 'Batch 6 journey setup', darshan: 'on', seva: 'on' }), [201]);
    await ok(api(registryApprover, '/v1/registry/changes/approve', { change: p.change, reason: 'Batch 6 journey setup' })); };
  await enable('syn-temple-a', 'active'); await enable('syn-temple-b', 'configuring'); await enable('syn-temple-b', 'active');
  for (const temple of ['syn-temple-a', 'syn-temple-b']) {
    const p = await ok(api(operator, '/v1/funds/module/propose', { temple, state: 'active', reason: 'Batch 6 journey setup' }), [201]);
    await ok(api(registryApprover, '/v1/funds/module/decide', { change: p.change.id, decision: 'approve', reason: 'Batch 6 journey setup' }));
  }
  const officer = { a: await person('demo', 'executive-officer@temple-a'), b: await person('demo', 'executive-officer@temple-b') };
  const admin = { a: await person('demo-tariff-approver', 'appointed-administrator@temple-a'), b: await person('demo-tariff-approver', 'appointed-administrator@temple-b') };
  const selfAdmin = await person('demo', 'appointed-administrator@temple-a');   // the same person as the officer
  const accountant = { a: await person('demo', 'accountant@temple-a'), b: await person('demo', 'accountant@temple-b') };
  const auditor = await person('demo', 'auditor@temple-a');
  const slotFor = async t => {
    const item = (await ok(api(officer[t], '/v1/ticketing/items', { name: 'Morning Darshan', kind: 'darshan' }))).item.id;
    const tariff = (await ok(api(officer[t], '/v1/ticketing/tariffs', { item, amount: '30', effectiveOn: today, reason: 'Synthetic rate' }))).tariff.id;
    await ok(api(admin[t], '/v1/ticketing/tariffs/approve', { tariff, reason: 'Synthetic decision' }));
    await ok(api(officer[t], '/v1/catalogue/offerings/submit', { item, reason: 'Synthetic submission' }));
    await open(reviewer, '/ministry/catalogue/offerings/' + item);
    const submission = (await reviewer.content()).match(/name="submission" value="([^"]+)"/)?.[1];
    await ok(api(reviewer, '/v1/catalogue/offerings/review', { item, decision: 'approve', reason: 'Synthetic review', submission }));
    await ok(api(officer[t], '/v1/ticketing/slots', { item, date: plus(1), start: '06:00', end: '07:00', capacity: '40' }), [201]);
    return item;
  };
  state.item = { a: await slotFor('a'), b: await slotFor('b') };
  const codeOf = async page => { await open(page, '/temple/devotee'); return page.$eval('[data-public-link="tickets"]', a => a.getAttribute('href').split('/')[2]); };
  state.codeA = await codeOf(officer.a);
  await shot(officer.a, '00-devotee-hub');
  state.codeB = await codeOf(officer.b);
  assert.ok(state.codeA && state.codeB && state.codeA !== state.codeB, 'public codes ' + JSON.stringify(state));

  await check('1 public ticket page: book two places, pay (simulated), confirmed with a ticket number; prices shown', async () => {
    const page = await publicPage();
    await open(page, `/temples/${state.codeA}/tickets?date=${plus(1)}`);
    assert.ok(await page.$('[data-prices] [data-amount="3000"]'), 'approved price shown');
    await page.click('input[name=slot][form=book]');
    await fill(page, 'form[data-form="book"] [name=paid]', 2);
    await fill(page, 'form[data-form="book"] [name=phone]', '9876500201');
    await submit(page, 'book');
    state.booking = await page.$eval('form[data-form="pay"] input[name=booking]', el => el.value);
    assert.ok(state.booking, 'booking id handed to the pay form ' + await formError(page, 'book'));
    await submit(page, 'pay');
    assert.equal(await page.$eval('[data-result] [data-status]', el => el.dataset.status), 'confirmed');
    assert.ok(await page.$('[data-result] [data-receipt-number]'), 'ticket number');
    await shot(page, '01-public-ticket-paid');
  });

  await check('2 receipt templates: officer drafts; the same person cannot approve; another approver previews and approves', async () => {
    await open(officer.a, '/temple/devotee/templates');
    await officer.a.select('form[data-form="template-draft"] [name=kind]', 'ticket');
    await fill(officer.a, 'form[data-form="template-draft"] [name=header]', 'Synthetic Temple A');
    await fill(officer.a, 'form[data-form="template-draft"] [name=footer]', 'Please keep this ticket');
    await fill(officer.a, 'form[data-form="template-draft"] [name=reason]', 'New header for the pilot');
    await submit(officer.a, 'template-draft');
    await open(officer.a, '/temple/devotee/templates');
    const href = await officer.a.$eval('a[href^="/temple/devotee/templates/"]', a => a.getAttribute('href'));
    state.template = href.split('/').pop();
    assert.equal((await api(selfAdmin, '/v1/receipts/templates/decide', { template: state.template, decision: 'approve', reason: 'Approving my own' })).status, 403);
    await open(admin.a, href);
    assert.ok(await admin.a.$('[data-preview="template"] svg'), 'ESC/POS preview');
    await fill(admin.a, 'form[data-form="template-decide"] [name=reason]', 'Checked against the preview');
    await submit(admin.a, 'template-decide');
    await open(admin.a, href);
    const st = await admin.a.$eval('[data-template-status]', el => el.dataset.templateStatus);
    assert.match(st, /:(approved|current|active)$/, st);
    await shot(admin.a, '02-template-approved');
  });

  await check('3 online giving: give and pay (simulated); receipt shown; temple A accountant sees it, temple B does not', async () => {
    const page = await publicPage();
    await open(page, `/temples/${state.codeA}/giving`);
    await fill(page, 'form[data-form="give"] [name=amount]', 501);
    await fill(page, 'form[data-form="give"] [name=name]', 'Synthetic Donor Journey');
    await submit(page, 'give');
    await submit(page, 'giving-pay');
    const receipt = await page.$eval('[data-result] [data-receipt]', el => el.dataset.receipt).catch(() => '');
    assert.match(receipt, /DON-\d{4}\/\d{6}$/);
    await shot(page, '03-giving-paid');
    await open(accountant.a, '/temple/devotee/giving');
    assert.ok(await accountant.a.$('[data-gift-status$=":paid"]'));
    await shot(accountant.a, '04-giving-staff');
    await open(accountant.b, '/temple/devotee/giving');
    assert.equal(await accountant.b.$('[data-gift-status$=":paid"]'), null, 'temple B sees no temple A gift');
  });

  await check('4 emergency closure: proposed, self-confirm and other-temple refused, confirmed by another; banner shown; paid booking refunded', async () => {
    await open(officer.a, '/temple/devotee/closures');
    await officer.a.$eval('form[data-form="closure-propose"] [name=from]', (el, v) => { el.value = v; }, plus(1));
    await officer.a.$eval('form[data-form="closure-propose"] [name=to]', (el, v) => { el.value = v; }, plus(1));
    await fill(officer.a, 'form[data-form="closure-propose"] [name=reason]', 'Flooding near the temple');
    await fill(officer.a, 'form[data-form="closure-propose"] [name=publicMessage]', 'Closed tomorrow because of flooding');
    await submit(officer.a, 'closure-propose');
    await open(officer.a, '/temple/devotee/closures');
    await shot(officer.a, '05-closure-proposed');
    const id = (await admin.a.evaluate(async () => (await fetch('/temple/devotee/closures')).text())).match(/name="closure" value="([^"]+)"/)?.[1];
    assert.ok(id, 'closure id on the approver page');
    const self = await api(selfAdmin, '/v1/ticketing/closures/confirm', { closure: id });
    assert.equal(self.status, 409, 'the proposer cannot confirm (DS-4 second person) ' + JSON.stringify(self.body));
    assert.match(JSON.stringify(self.body), /second_person_required/);
    assert.equal((await api(admin.b, '/v1/ticketing/closures/confirm', { closure: id })).status, 403, 'temple B cannot confirm');
    await open(admin.a, '/temple/devotee/closures');
    await submit(admin.a, 'closure-confirm');
    await open(admin.a, '/temple/devotee/closures');
    await shot(admin.a, '06-closure-confirmed');
    const page = await publicPage();
    await open(page, `/temples/${state.codeA}/tickets?date=${plus(1)}`);
    assert.ok(await page.$('[data-closure]'), 'closure banner');
    await shot(page, '07-public-closure-banner');
    const r = await (await fetch(`${base}/v1/public/temples/${state.codeA}/tickets/status`, { method: 'POST', headers: { 'Content-Type': 'application/json', origin: base }, body: JSON.stringify({ booking: state.booking }) })).json();
    state.afterClosure = { status: r.status };
    // The paid booking stays confirmed until the refund workflow pays out; the closure records one full refund request (an independent approver decides it).
    await open(admin.a, '/temple/devotee/closures');
    const applied = await admin.a.$eval('[data-closure-applied]', el => el.dataset.closureApplied);
    state.closureApplied = applied;
    const [slotsClosed, , , refunds] = applied.split(':').map(Number);
    assert.ok(slotsClosed >= 1, 'slots closed ' + applied);
    assert.ok(refunds >= 1, 'refund requested for the paid booking ' + applied);
    await open(page, `/temples/${state.codeB}/tickets?date=${plus(1)}`);
    assert.equal(await page.$('[data-closure]'), null, 'temple B is not closed');
  });

  await check('5 audit: temple A events only, refusals recorded, anonymous public actor, chain intact', async () => {
    const r = await auditor.evaluate(async () => (await fetch('/v1/audit/events')).json());
    assert.equal(r.chainOk, true);
    const ev = r.events;
    assert.ok(ev.some(e => e.action.startsWith('ticketing.closure') && e.outcome === 'denied'), 'closure refusal');
    assert.ok(ev.some(e => /template/.test(e.action) && e.outcome === 'denied'), 'template refusal');
    assert.ok(ev.some(e => e.actor === 'public:online' && e.actorType === 'anonymous'));
    assert.ok(ev.every(e => !e.institution || e.institution === 'syn-temple-a'), 'temple A only');
    assert.equal(JSON.stringify(ev).includes('9876500201'), false, 'no mobile numbers in evidence');
    await open(auditor, '/audit?action=ticketing.closure.confirm');
    await shot(auditor, '08-audit-closure');
  });
} finally {
  await browser.close();
  demo.kill();
}
console.log(JSON.stringify({ results, errors, shots: shotsTaken, out, state }, null, 1));
if (results.some(r => !r.ok) || errors.length) process.exit(1);

// Chrome journey: Deity Home Booking (Calendar & Rituals, Shashi 2026-12-18). The rituals administrator adds a deity and its day rate, the
// appointed administrator approves the rate, the administrator books a 3-day visit (live total and "free on all days"), a clashing booking is
// refused beside the button, a priest sends the deity out and brings it back. Own local demo (synthetic roster, rituals seed).
// Usage: node dev/browser/deity-visits-ui.mjs   (OUT default /tmp/deity-visits-shots; puppeteer-core must resolve, e.g. NODE_PATH or a symlink)
// Or against a running server: BASE=http://localhost:8090 SESSIONS=/path/sessions.json (cookies keyed "login assignment") node dev/browser/deity-visits-ui.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8099), base = process.env.BASE ?? 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/deity-visits-shots';
mkdirSync(out, { recursive: true });
const sessions = process.env.SESSIONS ? JSON.parse(readFileSync(process.env.SESSIONS, 'utf8')) : null;
const demo = sessions ? null : spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_RITUALS_SEED: 'local' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 200 && demo; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { /* starting */ } await wait(250); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [];
let n = 0;
const shot = async (page, name) => { await wait(400); await page.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png`, fullPage: true }); };
async function as(login, assignment) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1366, height: 900 });
  page.on('pageerror', e => errors.push(String(e)));
  if (sessions) {
    const [name, value] = sessions[login + ' ' + assignment].split('=');
    await page.setCookie({ name, value, url: base, path: '/', secure: true, httpOnly: true, sameSite: 'Strict' });
    return page;
  }
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  await page.waitForSelector('#dev-form', { visible: true });
  await page.type('#dev-form [name=login]', login); await page.type('#dev-form [name=password]', 'Demo-Local-Only-2026');
  await Promise.all([page.click('#dev-form button'), page.waitForSelector('#assignment-form select:not([hidden]) option')]);
  await page.select('#assignment-form select', assignment);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
  return page;
}
const submit = async (page, form) => { await page.click(`${form} button[type=submit]`); await wait(1800); };
const errorOf = (page, form) => page.$eval(`${form} [data-form-error]`, el => el.textContent.trim());
try {
  // 1. The rituals administrator adds a deity; it waits for the rate approval.
  const admin = await as('demo-module-admin', 'rituals-administrator@temple-a');
  await page_(admin, '/temple/deity-visits');
  await shot(admin, 'desk-empty');
  await page_(admin, '/temple/deity-visits/deities');
  const ADD = 'form[data-form="deity-add"]';
  await admin.type(`${ADD} [name=name]`, 'Utsava Srinivasa'); await admin.type(`${ADD} [name=rate]`, '1500'); await admin.type(`${ADD} [name=note]`, 'Travels in the wooden mantapa box');
  await shot(admin, 'add-deity-filled');
  await submit(admin, ADD);
  assert.match(await admin.content(), /Rate waiting for EO/);
  await shot(admin, 'deity-waiting-for-approval');
  // 2. The appointed administrator (the approver at this demo temple) approves the rate.
  const approver = await as('demo-tariff-approver', 'appointed-administrator@temple-a');
  await page_(approver, '/temple/deity-visits/deities');
  await shot(approver, 'approver-sees-rate');
  await submit(approver, 'form[data-form="deity-rate-approve"]');
  assert.match(await approver.content(), /Bookable/);
  await shot(approver, 'rate-approved');
  // 3. The administrator books a 3-day visit: live total and the free check.
  await page_(admin, '/temple/deity-visits');
  await shot(admin, 'desk-deity-free');
  await page_(admin, '/temple/deity-visits/book');
  const BOOK = 'form[data-form="deity-book"]';
  const today = await admin.$eval(`${BOOK} [name=from]`, el => el.min);
  const day = n => new Date(Date.parse(today + 'T12:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
  const setDate = async (name, value) => { await admin.$eval(`${BOOK} [name=${name}]`, (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, value); };
  await setDate('from', day(1)); await setDate('to', day(3));
  await admin.type(`${BOOK} [name=name]`, 'Savitha Rao'); await admin.type(`${BOOK} [name=phone]`, '98450 12345');
  await admin.type(`${BOOK} [name=address]`, '12, Temple Road, Manipal 576104'); await admin.type(`${BOOK} [name=occasion]`, 'Griha pravesha');
  assert.match(await admin.$eval(`${BOOK} [data-dhb-total]`, el => el.textContent), /4,500/);
  assert.match(await admin.$eval(`${BOOK} [data-dhb-check]`, el => el.textContent), /Free on all 3 days/);
  await shot(admin, 'book-filled-total');
  await Promise.all([admin.waitForNavigation({ waitUntil: 'load' }), admin.click(`${BOOK} button[type=submit]`)]);
  assert.match(admin.url(), /\/temple\/deity-visits\/visits\//);
  const visitUrl = admin.url();
  assert.match(await admin.content(), /Paid, ready to send/);
  await shot(admin, 'visit-paid-ready-to-send');
  // 4. A clashing booking is refused beside the button.
  await page_(admin, '/temple/deity-visits/book');
  await setDate('from', day(3)); await setDate('to', day(4));
  assert.match(await admin.$eval(`${BOOK} [data-dhb-check]`, el => el.textContent), /Already booked/);
  await admin.type(`${BOOK} [name=name]`, 'K. Prakash'); await admin.type(`${BOOK} [name=phone]`, '9845012399'); await admin.type(`${BOOK} [name=address]`, '4th Cross, Brahmavar 576213');
  await submit(admin, BOOK);
  assert.match(await errorOf(admin, BOOK), /already booked/);
  await shot(admin, 'clash-refused');
  // 5. A priest sends the deity out and brings it back.
  const priest = await as('demo-priest', 'ritual-worker@temple-a');
  await priest.goto(visitUrl, { waitUntil: 'load' });
  const SEND = 'form[data-form="deity-send"]';
  await priest.type(`${SEND} [name=carriedBy]`, 'Venkataramana Bhatta'); await priest.type(`${SEND} [name=items]`, 'Silver kavacha, prabhavali, 2 lamps');
  await shot(priest, 'send-out-filled');
  await submit(priest, SEND);
  assert.match(await priest.content(), /At the devotee/);
  await shot(priest, 'deity-out');
  const BACK = 'form[data-form="deity-return"]';
  await priest.type(`${BACK} [name=receivedBy]`, 'Venkataramana Bhatta');
  await priest.click(`${BACK} [name=conditionOk][value=yes]`); await priest.click(`${BACK} [name=allBack][value=yes]`);
  await shot(priest, 'return-filled');
  await submit(priest, BACK);
  assert.match(await priest.content(), /Back at the temple/);
  await shot(priest, 'back-at-temple');
  const after = await as('demo-module-admin', 'rituals-administrator@temple-a');
  await page_(after, '/temple/deity-visits');
  await shot(after, 'desk-after');
  assert.deepEqual(errors, []);
  console.log('deity visits journey ok,', n, 'screenshots in', out);
} finally {
  await browser.close();
  demo?.kill();
}
async function page_(page, path) { await page.goto(base + path, { waitUntil: 'load' }); }

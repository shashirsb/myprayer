// Chrome journey: photos and documents on "Record a new ornament" (Shashi 2026-12-18). The custodian chooses a photo and a PDF, records the
// intake, and the item drawer shows both; a second photo is added from the item drawer. Own local demo (synthetic roster, heritage seed).
// Usage: PHOTO=/path/a.jpg PHOTO2=/path/b.jpg PDF=/path/deed.pdf node dev/browser/heritage-files-ui.mjs   (OUT default /tmp/heritage-files-shots)
// Or against a running server: BASE=http://localhost:8090 COOKIE='__Host-myp_session=…' (a temple-A asset custodian session) node dev/browser/heritage-files-ui.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8098), base = process.env.BASE ?? 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/heritage-files-shots';
const photo = process.env.PHOTO ?? '/tmp/hx/necklace.jpg', photo2 = process.env.PHOTO2 ?? '/tmp/hx/necklace2.jpg', pdf = process.env.PDF ?? '/tmp/hx/deed.pdf';
mkdirSync(out, { recursive: true });
const demo = process.env.COOKIE ? null : spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_HERITAGE_SEED: 'local' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 160 && demo; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { /* starting */ } await wait(250); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [];
try {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1366, height: 900 });
  page.on('pageerror', e => errors.push(String(e)));
  if (process.env.COOKIE) {
    const [name, value] = process.env.COOKIE.split('=');
    await page.setCookie({ name, value, url: base, path: '/', secure: true, httpOnly: true, sameSite: 'Strict' });
  } else {
    await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
    await page.waitForSelector('#dev-form', { visible: true });
    await page.type('#dev-form [name=login]', 'demo-asset-custodian'); await page.type('#dev-form [name=password]', 'Demo-Local-Only-2026');
    await Promise.all([page.click('#dev-form button'), page.waitForSelector('#assignment-form select:not([hidden]) option')]);
    await page.select('#assignment-form select', 'asset-custodian@temple-a');
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
  }
  await page.goto(base + '/temple/heritage/new', { waitUntil: 'load' });
  const F = 'dialog[open] form[data-form="heritage-intake"]';
  await page.waitForSelector(F);
  await page.$eval(`${F} [data-hx-files]`, el => el.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: `${out}/01-form-nothing-chosen.png` });
  // Required: sending without a file is stopped in the form.
  for (const [k, v] of Object.entries({ reference: 'GIFT-UI-777', description: 'Synthetic gold necklace with ruby pendant', weight: '42.500' })) await page.type(`${F} [name="${k}"]`, v);
  await page.click(`${F} button[type=submit]`); await wait(500);
  assert.match(await page.$eval(`${F} [data-hx-error]`, el => el.textContent), /Add a photo or document/);
  const inputs = await page.$$(`${F} [data-hx-file]`);
  await inputs[1].uploadFile(photo, pdf);
  await wait(500);
  assert.equal(await page.$$eval(`${F} [data-hx-item]`, l => l.length), 2);
  await page.$eval(`${F} [data-hx-files]`, el => el.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: `${out}/02-form-photo-and-pdf-chosen.png` });
  await page.click(`${F} button[type=submit]`);
  await wait(3000);
  console.log('after save:', page.url());
  if (!await page.$('dialog[open] [data-heritage-files]')) {
    const link = await page.$$eval('[data-heritage-items] a[data-opens-drawer]', as => as.map(a => [a.textContent, a.getAttribute('href')]).find(([t]) => /ruby pendant/.test(t))?.[1]);
    assert.ok(link, 'new item in the register');
    await page.goto(base + link, { waitUntil: 'load' });
  }
  await page.waitForSelector('dialog[open] [data-heritage-files]');
  assert.equal(await page.$eval('dialog[open] [data-item-files]', el => el.dataset.itemFiles), '2');
  await wait(500);
  assert.ok(await page.$eval('dialog[open] [data-item-files] img', img => img.complete && img.naturalWidth > 0), 'photo loads');
  await page.$eval('dialog[open] [data-heritage-files]', el => el.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: `${out}/03-item-photo-and-pdf.png` });
  const add = await page.$('dialog[open] [data-hx-add] [data-hx-file]:not([capture])');
  await add.uploadFile(photo2);
  await wait(300);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('dialog[open] [data-hx-add] button[type=submit]')]);
  console.log('after add:', page.url());
  await page.waitForSelector('dialog[open] [data-heritage-files]');
  assert.equal(await page.$eval('dialog[open] [data-item-files]', el => el.dataset.itemFiles), '3');
  await page.$eval('dialog[open] [data-heritage-files]', el => el.scrollIntoView({ block: 'center' }));
  await wait(500);
  await page.screenshot({ path: `${out}/04-item-photo-added.png` });
  assert.deepEqual(errors, []);
  console.log('heritage-files-ui: ok');
} finally { await browser.close(); demo?.kill(); }

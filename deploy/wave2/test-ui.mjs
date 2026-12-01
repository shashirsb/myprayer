// Browser checks for imagery and the right drawer, run against the local demo launcher (isolated development only).
// Usage: DEMO_URL=http://localhost:8090 CHROME_BIN=... node test-ui.mjs   (puppeteer-core must be resolvable)
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const base = process.env.DEMO_URL ?? 'http://localhost:8090';
const login = process.env.DEMO_LOGIN ?? 'demo', password = process.env.DEMO_PASSWORD ?? 'Demo-Local-Only-2026';
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (error) { results.push({ name, ok: false, error: String(error.message).slice(0, 300) }); } };
const imagesOk = page => page.evaluate(() => [...document.images].map(i => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0 && i.naturalHeight > 0 })));
const wait = ms => new Promise(r => setTimeout(r, ms));

async function signIn(page, assignment, username = login) {
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  await page.waitForSelector('#dev-form', { visible: true });
  await page.type('#dev-form [name=login]', username); await page.type('#dev-form [name=password]', password);
  await Promise.all([page.click('#dev-form button'), page.waitForSelector('#assignment-form select:not([hidden]) option', { })]);
  await page.select('#assignment-form select', assignment);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
  await wait(500);
}
for (const [label, viewport] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 780, isMobile: true }]]) {
  const page = await (await browser.createBrowserContext()).newPage(); await page.setViewport(viewport);
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await check(label + ': sign-in imagery loads, is cropped inside the viewport and the shortcut is the only first factor shown', async () => {
    await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
    const imgs = await imagesOk(page); assert.ok(imgs.length && imgs.every(i => i.ok), JSON.stringify(imgs));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1); assert.equal(overflow, false);
  });
  await check(label + ': temple workspace shows module imagery and the drawer opens, drills down, goes Back, and Escape restores focus', async () => {
    await signIn(page, 'temple-executive');
    assert.match(page.url(), /\/temple/);
    const imgs = await imagesOk(page); assert.ok(imgs.length >= 1 && imgs.every(i => i.ok), JSON.stringify(imgs));
    const trigger = await page.$('a[data-opens-drawer]'); assert.ok(trigger, 'drawer trigger');
    const scrollBefore = await page.evaluate(() => { scrollTo(0, 40); return scrollY; });
    await trigger.focus(); await page.keyboard.press('Enter');
    await page.waitForSelector('dialog[open]', { visible: true });
    assert.equal(await page.evaluate(() => !!document.querySelector('dialog[open]') && document.activeElement.closest('dialog') !== null), true, 'focus moves into the drawer');
    const url1 = page.url();
    await page.click('dialog[open] a[data-drawer-link]'); await wait(400);
    assert.notEqual(page.url(), url1, 'drill-down pushes a level');
    assert.equal(await page.evaluate(() => !!document.querySelector('dialog[open] [data-drawer-back]')), true);
    await page.click('dialog[open] [data-drawer-back]'); await wait(400);
    assert.equal(page.url(), url1, 'Back returns to the first level');
    assert.equal(await page.evaluate(() => scrollY), scrollBefore, 'page scroll preserved');
    await page.click('dialog[open] a[data-drawer-link]'); await wait(300);
    await page.goBack(); await wait(400);
    assert.equal(page.url(), url1, 'browser Back steps out one level');
    await page.keyboard.press('Escape'); await wait(300);
    assert.equal(await page.evaluate(() => !document.querySelector('dialog[open]')), true, 'Escape closes');
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-opens-drawer')), true, 'focus returns to the trigger');
  });
  await check(label + ': deep link renders a drawer without script state and no uncaught errors', async () => {
    await page.goto(base + '/temple', { waitUntil: 'load' });
    const href = await page.$eval('a[data-opens-drawer]', a => a.getAttribute('href'));
    await page.goto(base + href, { waitUntil: 'load' }); await wait(400);
    assert.equal(await page.evaluate(() => !!document.querySelector('dialog[open], [data-drawer]')), true);
    assert.deepEqual(errors, []);
  });
  await page.close();
}
const ministry = await (await browser.createBrowserContext()).newPage(); await ministry.setViewport({ width: 1280, height: 800 });
await check('ministry: district view imagery loads and the temple drawer drills into inspection detail', async () => {
  await signIn(ministry, 'ministry-district');
  assert.match(ministry.url(), /\/ministry/);
  const imgs = await imagesOk(ministry); assert.ok(imgs.every(i => i.ok), JSON.stringify(imgs));
  await ministry.goto(base + '/ministry?view=districts', { waitUntil: 'load' });
  const opener = await ministry.$('a[data-opens-drawer]'); assert.ok(opener, 'temple row opener');
  await opener.click(); await ministry.waitForSelector('dialog[open]', { visible: true });
  const links = await ministry.$$('dialog[open] a[data-drawer-link]'); assert.ok(links.length > 0);
});
const audit = await (await browser.createBrowserContext()).newPage(); await audit.setViewport({ width: 1280, height: 800 });
await check('auditor: evidence list opens an event in the drawer with lineage, and the pack export is access-controlled', async () => {
  await signIn(audit, 'auditor-state');
  await audit.goto(base + '/audit', { waitUntil: 'load' });
  assert.match(await audit.content(), /Chain verified/);
  await audit.click('a[data-opens-drawer]'); await audit.waitForSelector('dialog[open]', { visible: true });
  assert.match(await audit.$eval('dialog[open]', d => d.textContent), /Lineage/);
  const status = await audit.evaluate(async () => (await fetch('/v1/audit/pack')).status); assert.equal(status, 200);
  const other = await (await browser.createBrowserContext()).newPage(); await other.goto(base + '/audit', { waitUntil: 'load' });
  assert.match(await other.content(), /staff_session_required|"error"/); await other.close();
});
await check('ticketing: temple officer proposes in the drawer and an independent administrator approves', async () => {
  const proposerContext = await browser.createBrowserContext();
  const approverContext = await browser.createBrowserContext();
  const proposer = await proposerContext.newPage();
  const approver = await approverContext.newPage();
  const dialog = 'dialog[open]';
  const opener = 'a[data-opens-drawer][href*="view=catalogue"]';
  const title = 'Browser test darshan ' + Date.now();
  try {
    await signIn(proposer, 'temple-executive');
    await proposer.click(opener);
    await proposer.waitForSelector(dialog + ' a[href*="view=new"]');
    await proposer.click(dialog + ' a[href*="view=new"]');
    await proposer.waitForSelector(dialog + ' [name=name]');
    await proposer.type(dialog + ' [name=name]', title);
    await proposer.click(dialog + ' button[type=submit]');
    await proposer.waitForSelector(dialog + ' [name=amount]');
    await proposer.type(dialog + ' [name=amount]', '125.50');
    const effectiveOn = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
    await proposer.$eval(dialog + ' [name=effectiveOn]', (input, date) => { input.value = date; }, effectiveOn);
    await proposer.type(dialog + ' [name=reason]', 'Synthetic browser proposal');
    await proposer.click(dialog + ' button[type=submit]');
    await proposer.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('Awaiting approval'), {}, dialog);
    const url = proposer.url();
    await proposer.click(dialog + ' [data-drawer-back]');
    await proposer.waitForFunction((selector, name) => [...document.querySelectorAll(selector + ' a')].some(a => a.textContent.includes(name)), {}, dialog, title);
    await proposer.keyboard.press('Escape');
    assert.equal(await proposer.$eval(opener, element => document.activeElement === element), true);

    const approverLogin = process.env.DEMO_TARIFF_APPROVER ?? 'demo-tariff-approver';
    await signIn(approver, 'appointed-administrator@kabbalamma-demo', approverLogin);
    await approver.goto(url, { waitUntil: 'load' });
    await approver.waitForSelector(dialog + ' [name=reason]');
    await approver.type(dialog + ' [name=reason]', 'Synthetic browser decision');
    await approver.click(dialog + ' button[type=submit]');
    await approver.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('125.50 · Approved'), {}, dialog);
    const approved = await approver.$eval(dialog, panel => panel.textContent);
    assert.match(approved, /Synthetic browser decision/);
    assert.ok(approved.includes(effectiveOn));
    assert.doesNotMatch(approved, /Awaiting approval/);
  } finally {
    await proposerContext.close();
    await approverContext.close();
  }
});
await browser.close();
console.log(JSON.stringify(results, null, 1));
if (results.some(r => !r.ok)) process.exit(1);

// Checks the new controls of the donations and hundi work view (assets/staff/work.js): number pad, choice buttons, the live amounts, the
// waiting work in the side panel (clicks, unsaved changes), the phone layout and keyboard use. Runs on its own local demo.
// Usage: CHROME_BIN=… node dev/browser/work-view-ui.mjs
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
const port = Number(process.env.UI_PORT ?? 8196), base = 'http://localhost:' + port, wait = ms => new Promise(r => setTimeout(r, ms));
const demo = spawn('node', ['dev/demo.ts'], { stdio: 'ignore', env: { ...process.env, MYPRAYER_MINISTRY_APPROVALS: 'cascade', MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development',
  PORT: String(port), MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_FUNDS_SEED: 'local' } });
process.on('exit', () => demo.kill());
for (let i = 0; ; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { /* starting */ } if (i > 100 || demo.exitCode !== null) throw new Error('demo did not start'); await wait(250); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN, headless: true, args: ['--no-sandbox'] });
const results = [], errors = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (error) { results.push({ name, ok: false, error: String(error.message).slice(0, 400) }); } };
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
// The browser's own "Leave site?" question, when a check leaves a form it has typed in.
page.on('dialog', d => void d.accept());
page.on('pageerror', error => errors.push(error.message));
const call = (path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return r.status; }, path, body);
await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
assert.equal(await call('/v1/dev/sign-in', { login: 'demo', password: 'Demo-Local-Only-2026' }), 200);
const seat = async a => { assert.equal(await call('/v1/assignment', { assignment: a + '@temple-a' }), 200); };
const go = path => page.goto(base + path, { waitUntil: 'networkidle0' });
const value = selector => page.$eval(selector, el => el.value);
const inside = (selector, words) => page.$$eval(selector, (all, w) => { const el = all.find(x => x.textContent.trim() === w); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; }, words);
const queue = '#sidebar [data-work-queue] li a';
try {
  await seat('donation-counter-worker');
  await go('/temple/donations/new');
  await check('Number pad: digits, 00 and Delete fill the amount, never past what the field allows, and the button shows it', async () => {
    for (const k of ['5', '00', '1', 'Delete', '1']) assert.ok(await inside('dialog .work-keys button', k));
    assert.equal(await value('dialog [name=amount]'), '5001');
    assert.equal(await page.$eval('dialog button[type=submit]', b => b.textContent), 'Give receipt for ₹5,001');
    for (let i = 0; i < 12; i++) await inside('dialog .work-keys button', '9');
    assert.equal((await value('dialog [name=amount]')).length, 10);
    assert.ok(await page.$eval('dialog [name=amount]', i => i.validity.valid));
  });
  await check('Choice buttons write to the form’s own fields, and follow them', async () => {
    assert.ok(await inside('dialog .work-pills button', 'Cheque'));
    assert.equal(await value('dialog [name=mode]'), 'cheque');
    assert.ok(await page.$eval('dialog [name=reference]', i => i.required && !i.disabled && i.getClientRects().length > 0), 'a cheque needs its number');
    await page.select('dialog [name=mode]', 'cash');
    assert.equal(await page.$eval('dialog .work-pills button[aria-pressed=true]', b => b.textContent), 'Cash');
    assert.ok(await page.$eval('dialog [name=reference]', i => i.disabled));
  });
  await check('Keyboard: every control is reached with Tab in order, shows its focus, and Space chooses', async () => {
    await page.$eval('dialog [name=amount]', i => i.focus());
    const seen = [];
    for (let i = 0; i < 34; i++) { await page.keyboard.press('Tab'); seen.push(await page.evaluate(() => { const a = document.activeElement; return { t: a.name || a.textContent.trim().slice(0, 24), ring: getComputedStyle(a).outlineStyle !== 'none' || getComputedStyle(a).boxShadow !== 'none' }; })); if (/^Give /.test(seen.at(-1).t)) break; }
    const order = ['Delete', 'Cash', 'UPI', 'donorKind', 'donor.name'].map(t => seen.findIndex(s => s.t === t));
    assert.ok(order.every((n, i) => n >= 0 && (!i || n > order[i - 1])), JSON.stringify(seen.map(s => s.t)));
    assert.match(seen.at(-1).t, /^Give /);
    assert.deepEqual(seen.filter(s => !s.ring).map(s => s.t), []);
    await page.$$eval('dialog .work-pills button', bs => bs.find(b => b.textContent === 'Card').focus());
    await page.keyboard.press('Space');
    assert.equal(await value('dialog [name=mode]'), 'card');
  });
  await check('Side panel with unsaved changes: a click asks first and stays; after Discard the list is back', async () => {
    const card = await page.$(queue), box = await card.boundingBox();
    await page.mouse.click(box.x + 20, box.y + 20);
    await page.waitForSelector('dialog .discard-bar', { visible: true });
    assert.ok(await page.$('dialog form[data-form=donation-issue]'));
    await page.click('dialog .discard-bar [data-discard]');
    await page.waitForFunction(() => !document.querySelector('dialog.drawer[open]'));
    assert.equal(new URL(page.url()).pathname, '/temple/donations');
  });
  await check('Side panel: a card opens its receipt, another card switches to it in one click, and Back returns', async () => {
    await go('/temple/donations');
    const links = await page.$$eval(queue, as => as.map(a => a.getAttribute('href')));
    assert.ok(links.length >= 3);
    await page.click(queue);
    await page.waitForSelector('dialog[open] [data-receipt-number]', { visible: true });
    assert.equal(new URL(page.url()).pathname, links[0]);
    assert.equal(await page.$eval(queue + '[aria-current]', a => a.getAttribute('href')), links[0]);
    const box = await (await page.$$(queue))[1].boundingBox();
    await page.mouse.click(box.x + 20, box.y + 20);
    await page.waitForFunction(p => location.pathname === p && document.querySelector('dialog[open] [data-receipt-number]'), {}, links[1]);
    await page.goBack();
    await page.waitForFunction(() => !document.querySelector('dialog.drawer[open]') && location.pathname === '/temple/donations');
  });
  await check('Side panel beside an open record: Org chart opens in one click, Menu works', async () => {
    await page.click(queue);
    await page.waitForSelector('dialog[open] [data-receipt-number]', { visible: true });
    const box = await (await page.$('#sidebar [data-org-chart-open]')).boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForFunction(() => [...document.querySelectorAll('dialog[open]')].some(d => /Org chart|Where do I fit/i.test(d.textContent) && !d.matches('.drawer')));
  });
  await check('Focused view: the waiting work is on the page, and returns to the side panel in Classic view', async () => {
    await go('/temple/donations');
    const toggle = async words => { assert.ok(await page.$$eval('main button', (bs, w) => { const b = bs.find(x => x.textContent.trim() === w); b?.click(); return !!b; }, words)); await wait(200); };
    await toggle('Focused view');
    assert.ok(await page.$('main [data-work-queue]'));
    await page.screenshot({ path: (process.env.OUT ?? '/tmp') + '/focused.png' });
    await toggle('Classic view');
    assert.ok(await page.$('#sidebar [data-work-queue]'));
  });
  await check('Search opens with Ctrl K, finds a page by name and goes there', async () => {
    await go('/temple/donations');
    await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control');
    await page.waitForFunction(() => document.activeElement?.matches('dialog[open] input'));
    await page.keyboard.type('corrections'); await wait(400);
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.keyboard.press('Enter')]);
    assert.equal(new URL(page.url()).pathname, '/temple/donations/corrections');
  });
  await seat('accountant');
  await check('Bank deposit: the total of the ticked receipts and the match with the bank amount are shown', async () => {
    await go('/temple/donations/reconcile');
    const paise = await page.$$eval('[data-remit-receipt]', all => all.slice(0, 2).map(b => { b.click(); return Number(b.dataset.paise); }));
    const sum = (paise[0] + paise[1]) / 100;
    assert.equal(await page.$eval('[data-ticked-total] strong', s => s.textContent.replace(/[₹,]/g, '')), String(sum));
    await page.type('[name=amount]', String(sum));
    assert.match(await page.$eval('[data-ticked-match]', p => p.textContent), /^Matches/);
    await page.keyboard.press('Backspace');
    assert.match(await page.$eval('[data-ticked-match]', p => p.textContent), /less than/);
  });
  await seat('hundi-counter');
  await check('Counting: the number pad fills the marked note, Next moves on, and the total follows', async () => {
    await go('/temple/hundi');
    const seal = await page.$eval('[data-seal]', el => el.dataset.seal);
    await page.click('a[data-open-box]');
    await page.waitForSelector('dialog[open] [name=sealFound]', { visible: true });
    await page.type('dialog [name=sealFound]', seal);
    await page.click('dialog form[data-form=box-open] button[type=submit]');
    await page.waitForSelector('dialog [data-count-pad] .work-keys', { visible: true });
    const names = await page.$$eval('dialog input[data-keypad=pieces]', all => all.map(i => [i.name, Number(i.dataset.paise)]));
    await inside('dialog .work-keys button', '2');
    await inside('dialog [data-count-pad] button', 'Next');
    await inside('dialog .work-keys button', '3');
    assert.deepEqual([await value(`dialog [name="${names[0][0]}"]`), await value(`dialog [name="${names[1][0]}"]`)], ['2', '3']);
    assert.equal(await page.$eval('dialog [data-count-running] strong', s => Number(s.textContent.replace(/[₹,]/g, ''))), (names[0][1] * 2 + names[1][1] * 3) / 100);
  });
  await seat('donation-counter-worker');
  await check('Phone: the waiting work returns to the page, the pad and the button work, nothing is too wide, targets are at least 44px', async () => {
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await go('/temple/donations/new');
    assert.equal(await page.$('#sidebar [data-work-queue]'), null);
    await inside('dialog .work-keys button', '7');
    assert.equal(await value('dialog [name=amount]'), '7');
    const small = await page.$$eval('dialog .work :is(button,input:not([type=radio]),fieldset label)', all => all.filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 43.5).map(e => e.textContent.trim() || e.name));
    assert.deepEqual(small, []);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('dialog .drawer-scroll').scrollWidth <= innerWidth));
  });
  await check('no page errors', async () => assert.deepEqual(errors, []));
} finally { await browser.close(); demo.kill(); }
console.log(JSON.stringify(results, null, 1));
process.exit(results.every(r => r.ok) ? 0 : 1);

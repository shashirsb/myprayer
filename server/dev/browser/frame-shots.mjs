// Pictures of the shared frame (side panel, menu, Org chart, How it works) for several roles at laptop and phone size, on its own local demo.
// Also reports page errors and anything wider than the screen. Usage: CHROME_BIN=… OUT=dir node dev/browser/frame-shots.mjs [filter]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const port = Number(process.env.UI_PORT ?? 8097), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/frame-shots', only = process.argv[2] ?? '';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_MINISTRY_APPROVALS: 'cascade', MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port), MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_PASSWORD: password }, stdio: ['ignore', 'ignore', 'inherit'] });
process.on('exit', () => demo.kill());
const wait = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; ; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { /* starting */ } if (i > 100 || demo.exitCode !== null) throw new Error('demo did not start'); await wait(250); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const people = [
  ['demo-registry-operator', 'registry-operator@syn-state', ['/ministry', '/ministry/registry']],
  ['demo', 'donation-counter-worker@temple-b', ['/temple']],
  ['demo', 'cashier@temple-a', ['/temple', '/temple/counter/work']],
  ['demo', 'executive-officer@temple-a', ['/temple', '/temple/catalogue', '/temple/users']],
  ['demo', 'auditor@temple-a', ['/audit', '/temple']],
].filter(p => p[1].includes(only));
let bad = 0;
for (const [login, seat, pages] of people) {
  const page = await (await browser.createBrowserContext()).newPage(); let where = '';
  page.on('pageerror', e => { bad++; console.log('PAGE ERROR', seat, where, String(e)); });
  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  if (login !== 'demo' || seat.startsWith('donation')) await page.screenshot({ path: `${out}/sign-in.png` });
  await page.waitForSelector('#dev-form', { visible: true });
  await page.type('#dev-form [name=login]', login); await page.type('#dev-form [name=password]', password);
  await Promise.all([page.click('#dev-form button'), page.waitForSelector('#assignment-form select:not([hidden]) option')]);
  await page.select('#assignment-form select', seat);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
  for (const [size, width, height] of [['laptop', 1280, 800], ['phone', 390, 844]]) {
    await page.setViewport({ width, height });
    for (const path of pages) {
      where = size + ' ' + path;
      const response = await page.goto(base + path, { waitUntil: 'load' }); await wait(700);
      const name = `${seat.split('@')[0]}${path.replaceAll('/', '-')}-${size}`;
      await page.screenshot({ path: `${out}/${name}.png` });
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (wide > 1) console.log(await page.evaluate(() => [...document.querySelectorAll('main *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 6).map(e => e.tagName + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().right))));
      if (wide > 1) { bad++; console.log('TOO WIDE', name, wide); }
      if (response.status() !== 200) console.log('status', response.status(), name);
    }
    const show = async (label, selector, done) => {
      const hit = await page.evaluate(s => { const b = [...document.querySelectorAll(s)].find(x => x.getClientRects().length); b?.click(); return !!b; }, selector);
      if (!hit) { console.log('not on screen:', size, seat, label); return; }
      await wait(900); await page.screenshot({ path: `${out}/${seat.split('@')[0]}-${label}-${size}.png` });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (over > 1) { bad++; console.log('TOO WIDE', seat, label, size, over); }
      await done(); await wait(200);
    };
    if (size === 'phone') await page.evaluate(() => document.querySelector('[data-menu-button]').click());
    await wait(250);
    if (size === 'phone') await page.screenshot({ path: `${out}/${seat.split('@')[0]}-menu-${size}.png` });
    const close = () => page.evaluate(() => document.querySelector('dialog[open]')?.close());
    await show('org', '[data-org-chart-open]', close);
    await page.evaluate(() => document.querySelector('[data-nav-close]')?.getClientRects().length && document.querySelector('[data-nav-close]').click()); await wait(250);
    await show('role', '.assignment-trigger', () => page.evaluate(() => document.querySelector('#assignment-card')?.hidePopover()));
    await show('approvals', '.approval-bell', () => page.evaluate(() => document.querySelector('#approval-center')?.hidePopover()));
    await show('search', '.side-find [data-palette-open], .topbar [data-palette-open]', () => page.evaluate(() => document.querySelector('dialog[open]')?.close()));
    if (size === 'laptop') await show('rail', '[data-menu-button]', () => page.evaluate(() => document.querySelector('[data-menu-button]').click()));
    await show('focused', '[data-toggle-task]', () => page.evaluate(() => document.querySelector('[data-toggle-task]')?.click()));
    if (size === 'phone') { await page.evaluate(() => document.querySelector('[data-menu-button]').click()); await wait(250); }
    await show('how', '[data-side-guide], [data-open-guide], #sidebar [data-how]', close);
  }
  await page.close();
}
await browser.close(); demo.kill();
console.log(bad, 'problems'); process.exit(bad ? 1 : 0);

// Clicks a link in every menu group and checks that the side menu keeps its place (assets/staff/menu.js). Runs on its own local demo.
// Usage: OUT=/tmp CHROME_BIN=… node dev/browser/menu-place.mjs [role]
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';
const port = 8201, base = 'http://localhost:' + port, wait = ms => new Promise(r => setTimeout(r, ms));
const demo = spawn('node', ['dev/demo.ts'], { stdio: 'ignore', env: { ...process.env, MYPRAYER_MINISTRY_APPROVALS: 'cascade', MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port), MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_FUNDS_SEED: 'local' } });
process.on('exit', () => demo.kill());
for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch {} await wait(250); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN, headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage(); page.on('pageerror', e => console.log('PAGEERROR', e.message)); page.on('dialog', d => void d.accept());
await page.setViewport({ width: 1280, height: 800 });
await page.goto(base + '/staff/sign-in');
const call = (p, b) => page.evaluate(async (p, b) => (await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).status, p, b);
console.log(await call('/v1/dev/sign-in', { login: 'demo', password: 'Demo-Local-Only-2026' }), await call('/v1/assignment', { assignment: (process.argv[2] ?? 'executive-officer') + '@temple-a' }));
await page.goto(base + '/temple', { waitUntil: 'networkidle0' });
const groups = await page.$$eval('#sidebar details.nav-group', all => all.map((g, i) => ({ i, name: g.querySelector('summary').textContent.trim().slice(0, 26), n: g.querySelectorAll('ul a:not([data-how]):not([href^="/staff/"])').length })));
let moved = 0;
for (const g of groups) {
  const k = g.n - 1; if (k < 0) continue;
  const before = await page.evaluate((i, k) => { const d = document.querySelectorAll('#sidebar details.nav-group')[i]; if (!d) return null; d.open = true; const a = d.querySelectorAll('ul a:not([data-how]):not([href^="/staff/"])')[k]; a.scrollIntoView({ block: 'center' }); return { href: a.getAttribute('href'), y: Math.round(a.getBoundingClientRect().top), s: Math.round(document.querySelector('#sidebar').scrollTop) }; }, g.i, k);
  if (!before) continue;
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 6000 }).catch(() => console.log('  no page load', before.href)), page.evaluate((i, k) => document.querySelectorAll('#sidebar details.nav-group')[i].querySelectorAll('ul a:not([data-how]):not([href^="/staff/"])')[k].click(), g.i, k)]);
  await wait(300);
  const after = await page.evaluate(h => { const s = document.querySelector('#sidebar'), a = [...s.querySelectorAll('a')].find(x => x.getAttribute('href') === h && x.closest('.nav-group')), c = s.querySelector('[aria-current=page]'), f = s.querySelector('.side-foot').getBoundingClientRect().top; const y = a && Math.round(a.getBoundingClientRect().top); return { s: Math.round(s.scrollTop), y, seen: y != null && y > s.getBoundingClientRect().top && y + 20 < f, current: c?.textContent.trim().slice(0, 30), open: [...s.querySelectorAll('details.nav-group[open]')].map(d => d.querySelector('summary').textContent.trim().slice(0, 20)) }; }, before.href);
  const jump = after.y == null ? 'gone' : after.y - before.y; if (jump !== 0) moved++;
  console.log(g.name, '|', before.href, '| menu', before.s, '->', after.s, '| row', before.y, '->', after.y, '| seen', after.seen, '| current', after.current, '| open', after.open.join());
}
await page.goto(base + '/temple/donations', { waitUntil: 'networkidle0' });
console.log('direct', await page.evaluate(() => { const s = document.querySelector('#sidebar'), r = s.querySelector('.nav-group [aria-current=page]').getBoundingClientRect(); return { top: s.scrollTop, row: Math.round(r.top), foot: Math.round(s.querySelector('.side-foot').getBoundingClientRect().top), queue: !!s.querySelector('[data-work-queue]') }; }));
await page.screenshot({ path: process.env.OUT + '/menu-after.png' });
await page.setViewport({ width: 390, height: 800, isMobile: true, hasTouch: true }); await page.goto(base + '/temple/donations/corrections', { waitUntil: 'networkidle0' });
await page.click('[data-menu-button]'); await wait(400);
console.log('phone', await page.evaluate(() => { const s = document.querySelector('#sidebar'), r = s.querySelector('.nav-group [aria-current=page]').getBoundingClientRect(); return { top: s.scrollTop, row: Math.round(r.top), bottom: Math.round(s.getBoundingClientRect().bottom) }; }));
await page.screenshot({ path: process.env.OUT + '/menu-phone.png' });
console.log('moved', moved, 'of', groups.length);
await browser.close(); demo.kill(); process.exit(moved ? 1 : 0);

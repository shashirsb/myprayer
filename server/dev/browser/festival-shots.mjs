// Pictures of the Festival Control screens per role from the local preview (dev/browser/festival-preview.ts), at laptop and phone size.
// Reports page errors and anything wider than the screen. Usage: OUT=dir node dev/browser/festival-shots.mjs /tmp/festival-sessions.json [filter]
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(process.env.PUPPETEER_FROM ?? '/tmp/pp/package.json');
const puppeteer = require('puppeteer-core');
const { port, sessions, ids, temple } = JSON.parse(readFileSync(process.argv[2] ?? '/tmp/festival-sessions.json', 'utf8'));
const base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/festival-shots', only = new RegExp(process.argv[3] ?? '.');
const sizes = [['laptop', 1280, 800], ['phone', 390, 844]].filter(s => !process.env.SIZE || process.env.SIZE === s[0]);
mkdirSync(out, { recursive: true });
const f = '/temple/festivals', at = (k, panel = '') => f + '/' + ids[k] + (panel ? '/' + panel : '');
const screens = [
  ...['finalOfficer', 'administrator', 'officer', 'control', 'marshal', 'volunteer'].map(who => [who, 'today', f]),
  ['finalOfficer', 'plan-pending', at('pend')], ['finalOfficer', 'live', at('live')], ['finalOfficer', 'notices', at('live', 'notices')], ['finalOfficer', 'extras', '/temple/festival-extensions/' + ids.live],
  ['finalOfficer', 'review', at('closed', 'review')], ['administrator', 'draft', at('draft')], ['administrator', 'plan', at('draft', 'plan')], ['administrator', 'live', at('live')],
  ['control', 'live', at('live')], ['control', 'crowd', at('live', 'crowd')], ['control', 'shifts', at('live', 'shifts')], ['marshal', 'live', at('live')], ['volunteer', 'live', at('live')],
  ['officer', 'new', f + '/new'], ['officer', 'notifications', f + '/notifications'],
  ['ministry1', 'festivals', '/ministry/festivals'], ['ministry1', 'temple', '/ministry/festivals/temples/' + temple], ['operator', 'rules', '/ministry/festivals/rules?jurisdiction=syn-dist-1'],
].filter(([who, name]) => only.test(who + '-' + name));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const problems = [];
for (const [who, name, path] of screens) for (const [size, width, height] of sizes) {
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  if (sessions[who]) { const [n, ...v] = sessions[who].split('='); await page.setCookie({ name: n, value: v.join('='), url: base, secure: true, httpOnly: true, sameSite: 'Strict' }); }
  page.on('pageerror', e => problems.push(`${who} ${name} ${size}: ${e.message}`));
  const r = await page.goto(base + path, { waitUntil: 'networkidle0' });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  if (wide) problems.push(`${who} ${name} ${size}: wider than the screen`);
  if (r.status() !== 200) problems.push(`${who} ${name} ${size}: status ${r.status()}`);
  await page.screenshot({ path: `${out}/${who}-${name}-${size}.png`, fullPage: true });
  await page.close();
}
await browser.close();
console.log(screens.length * sizes.length, 'pictures in', out);
for (const x of problems) console.log('PROBLEM', x);

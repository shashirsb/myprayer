// Pictures of the Property and leases screens per role from the local preview (dev/browser/estate-preview.ts), laptop and phone size.
// Reports page errors, anything wider than the screen, and any colour that is not black, white, red, yellow or a shade. Usage: OUT=dir node dev/browser/estate-preview-shots.mjs /tmp/estate-sessions.json [filter]
import { mkdirSync, readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const { port, sessions, ids, temple } = JSON.parse(readFileSync(process.argv[2] ?? '/tmp/estate-sessions.json', 'utf8'));
const base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/estate-shots', only = new RegExp(process.argv[3] ?? '.');
mkdirSync(out, { recursive: true });
const e = '/temple/estate';
const screens = [];
for (const who of ['administrator', 'clerk', 'accountant', 'finalOfficer', 'selfClerk', 'worker']) screens.push([who, '01-today', e], [who, '02-properties', e + '/properties'], [who, '03-leases', e + '/leases'], [who, '04-rent', e + '/rent']);
screens.push(['administrator', '10-new', e + '/new'], ['administrator', '11-property-let', e + '/properties/' + ids['main.p']], ['administrator', '12-property-empty', e + '/properties/' + ids.empty],
  ['administrator', '13-lease-main', e + '/leases/' + ids['main.l']], ['administrator', '14-lease-proposed', e + '/leases/' + ids['proposed.l']], ['finalOfficer', '15-lease-proposed', e + '/leases/' + ids['proposed.l']],
  ['accountant', '16-demand-overdue', e + '/demands/' + ids.dDec], ['accountant', '17-bank', e + '/bank'], ['administrator', '18-record-auction', e + '/records/' + ids.auction], ['clerkB', '19-foreign-lease', e + '/leases/' + ids['main.l']],
  ['operator', '20-ministry', '/ministry/estate'], ['ministryReviewer', '21-ministry', '/ministry/estate'], ['ministryReviewer', '22-ministry-temple', '/ministry/estate/temples/' + temple], ['worker', '23-home', '/temple']);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--no-sandbox'] });
const problems = [];
const palette = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c); if (!m) return true; const [r, g, b] = m.slice(1).map(Number); return !(g > r + 25 && g > b + 25) && !(b > r + 25 && b > g + 5); };
for (const [who, name, path] of screens.filter(([w, n]) => only.test(w + '-' + n))) for (const [size, width, height] of [['laptop', 1280, 800], ['phone', 390, 844]]) {
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  if (sessions[who]) { const [n, ...v] = sessions[who].split('='); await page.setCookie({ name: n, value: v.join('='), url: base, secure: true, httpOnly: true, sameSite: 'Strict' }); }
  page.on('pageerror', x => problems.push(`${who} ${name} ${size}: ${x.message}`));
  const r = await page.goto(base + path, { waitUntil: 'networkidle0' });
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) problems.push(`${who} ${name} ${size}: wider than the screen`);
  const off = await page.evaluate(() => { const bad = new Set(); for (const el of document.querySelectorAll('main *')) { const s = getComputedStyle(el); for (const p of ['color', 'backgroundColor', 'borderTopColor']) { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(s[p]); if (m) { const [r, g, b] = m.slice(1).map(Number); if ((g > r + 25 && g > b + 25) || (b > r + 25 && b > g + 5)) bad.add(s[p]); } } } return [...bad]; });
  if (off.length) problems.push(`${who} ${name} ${size}: off-palette ${off.join(' ')}`);
  problems.push(`INFO ${who} ${name} ${size}: ${r.status()} ${(await page.title()).slice(0, 50)}`);
  await page.screenshot({ path: `${out}/${who}-${name}-${size}.png`, fullPage: true });
  await page.close();
}
await browser.close();
for (const x of problems) console.log(x);

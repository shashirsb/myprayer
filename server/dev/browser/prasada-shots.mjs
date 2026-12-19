// Pictures of the Prasada and meals screens per role from the local preview (dev/browser/prasada-preview.ts), at laptop and phone size.
// Reports page errors and anything wider than the screen. Usage: OUT=dir node dev/browser/prasada-shots.mjs /tmp/prasada-sessions.json [filter]
import { mkdirSync, readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const { port, sessions, ids, today, tomorrow } = JSON.parse(readFileSync(process.argv[2] ?? '/tmp/prasada-sessions.json', 'utf8'));
const base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/prasada-shots', only = new RegExp(process.argv[3] ?? '.');
const sizes = [['laptop', 1280, 800], ['phone', 390, 844]].filter(s => !process.env.SIZE || process.env.SIZE === s[0]);
mkdirSync(out, { recursive: true });
const p = '/temple/prasada', k = '/temple/kitchen';
const screens = [
  ['admin', '01-home', '/temple'], ['admin', '02-prasada', p], ['admin', '03-setup', p + '/setup'], ['admin', '03b-times', p + '/times'], ['admin', '04-tomorrow', p + '?day=' + tomorrow],
  ['admin', '05-kitchen', k], ['admin', '06-kitchen-stock', k + '/stock'], ['admin', '07-plan-new', k + '/plans/new?slot=' + ids.paidSlot + '&day=' + today],
  ['admin', '08-plan', k + '/plans/' + ids.plan], ['admin', '09-plan-closed', k + '/plans/' + ids.donePlan + '?day=' + today],
  ['officer', '01-home', '/temple'], ['officer', '02-prasada', p], ['officer', '03-setup', p + '/setup'],
  ['finalOfficer', '01-home', '/temple'], ['finalOfficer', '02-prasada', p],
  ['server', '01-home', '/temple'], ['server', '02-prasada', p], ['server', '03-issue', p + '/issue?slot=' + ids.freeSlot + '&day=' + today],
  ['server', '04-coupon', p + '/coupons/' + ids.notServed], ['server', '05-coupon-partly', p + '/coupons/' + ids.partly], ['server', '06-coupon-served', p + '/coupons/' + ids.served],
  ['server', '07-coupon-cancelled', p + '/coupons/' + ids.cancelled], ['server', '08-setup', p + '/setup'], ['server', '09-kitchen', k],
  ['cashier', '01-home', '/temple'], ['cashier', '02-prasada', p], ['cashier', '03-issue-paid', p + '/issue?slot=' + ids.paidSlot + '&day=' + today], ['cashier', '04-coupon-paid', p + '/coupons/' + ids.couponPaid],
  ['kitchen', '01-kitchen', k], ['kitchen', '02-plan', k + '/plans/' + ids.plan],
  ['approver', '01-ministry', '/ministry/hospitality'], ['operator', '01-ministry', '/ministry/hospitality'],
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

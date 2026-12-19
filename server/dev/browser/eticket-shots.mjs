// Pictures of the E-ticket screens per role from the local preview (dev/browser/eticket-preview.ts), at laptop and phone size. Reports page
// errors and anything wider than the screen. Usage: OUT=dir node dev/browser/eticket-shots.mjs /tmp/eticket-sessions.json [filter]
import { mkdirSync, readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const { port, code, sessions, ids } = JSON.parse(readFileSync(process.argv[2] ?? '/tmp/eticket-sessions.json', 'utf8'));
const base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/eticket-shots', only = new RegExp(process.argv[3] ?? '.');
const sizes = [['laptop', 1280, 800], ['phone', 390, 844]].filter(s => !process.env.SIZE || process.env.SIZE === s[0]);
mkdirSync(out, { recursive: true });
const screens = [
  ['admin', 'today', '/temple'], ['admin', 'tickets', '/temple/catalogue'], ['admin', 'ticket-new', '/temple/catalogue/new'], ['admin', 'ticket', '/temple/catalogue/items/' + ids.draft],
  ['admin', 'days', '/temple/catalogue/items/' + ids.item + '/slots'], ['admin', 'day', '/temple/slots/' + ids.slot], ['admin', 'counters', '/temple/counters'], ['admin', 'devices', '/temple/devices'],
  ['admin', 'sells', '/temple/counter/tickets'], ['admin', 'cash', '/temple/counter/tills'], ['admin', 'reprints', '/temple/reprints'], ['admin', 'gate-exceptions', '/temple/gate/exceptions'],
  ['admin', 'closures', '/temple/devotee/closures'], ['admin', 'modules', '/temple/modules'], ['admin', 'revisions', '/temple/devotee/revisions'], ['admin', 'how', '/temple?desk=guides'],
  ['cashier', 'today', '/temple'], ['cashier', 'sell', '/temple/counter'], ['cashier', 'sale', '/temple/counter/holds/' + ids.hold], ['cashier', 'sale-paid', '/temple/counter/holds/' + ids.paidHold],
  ['cashier', 'online', '/temple/devotee/tickets'], ['cashier', 'waitlist', '/temple/devotee/waitlist'], ['cashier', 'queue', '/temple/devotee/queue'], ['cashier', 'cash', '/temple/counter/tills'],
  ['moved', 'sell', '/temple/counter'], ['gate', 'gate', '/temple/gate'],
  ['officer', 'today', '/temple'], ['officer', 'ticket-asked', '/temple/catalogue/items/' + ids.priced], ['officer', 'refunds', '/temple/refunds'], ['officer', 'rules', '/temple/policies'],
  ['officer', 'statewide', '/temple/catalogue/statewide'], ['officer', 'settings', '/temple/settings'], ['appointed', 'ticket-asked', '/temple/catalogue/items/' + ids.priced],
  ['finance', 'refunds', '/temple/refunds'], ['reviewer', 'review', '/ministry/catalogue/offerings/' + ids.submitted], ['approver', 'modules', '/ministry/modules'],
  ['public', 'booking', '/temples/' + encodeURIComponent(code) + '/tickets'],
].filter(([who, name]) => only.test(who + '-' + name));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const problems = [];
for (const [who, name, path] of screens) for (const [size, width, height] of sizes) {
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  if (sessions[who]) { const [n, v] = sessions[who].split('='); await page.setCookie({ name: n, value: v, url: base, secure: true, httpOnly: true, sameSite: 'Strict' }); }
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
for (const p of problems) console.log('PROBLEM', p);

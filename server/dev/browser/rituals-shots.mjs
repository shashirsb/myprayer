// Pictures of the Calendar and rituals screens per role from the local preview (dev/browser/rituals-preview.ts), at laptop and phone size.
// Reports page errors and anything wider than the screen. Usage: OUT=dir node dev/browser/rituals-shots.mjs /tmp/rituals-sessions.json [filter]
import { mkdirSync, readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const { port, sessions, ids, temple } = JSON.parse(readFileSync(process.argv[2] ?? '/tmp/rituals-sessions.json', 'utf8'));
const base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/rituals-shots', only = new RegExp(process.argv[3] ?? '.');
const sizes = [['laptop', 1280, 800], ['phone', 390, 844]].filter(s => !process.env.SIZE || process.env.SIZE === s[0]);
mkdirSync(out, { recursive: true });
const t = '/temple/rituals', d = '/temple/deity-visits', m = '/ministry/rituals';
const screens = [
  ['lead', '01-today', t], ['lead', '02-new', t + '/new'], ['lead', '03-new-weekly', t + '/new?repeat=weekly'], ['lead', '04-open', t + '/occurrences/' + ids.open], ['lead', '05-given', t + '/occurrences/' + ids.given],
  ['lead', '06-cancelled', t + '/occurrences/' + ids.cancelled], ['lead', '07-series', t + '/series/' + ids.series], ['lead', '08-calendar', t + '/calendar'], ['lead', '09-notifications', t + '/notifications'],
  ['lead', '10-reconciliation', t + '/reconciliation'], ['lead', '11-ops', '/temple/ritual-operations'], ['lead', '12-calendar-later', t + '/calendar?from=2027-01-17'],
  ['officer', '01-today', t], ['officer', '02-blackouts', t + '/blackouts'], ['officer', '03-sources', t + '/sources'], ['officer', '04-qualifications', t + '/qualifications'], ['officer', '05-calendar', t + '/calendar'],
  ['admin', '01-today', t], ['admin', '02-blackouts', t + '/blackouts'], ['admin', '03-deities', d + '/deities'], ['admin', '04-deity-today', d], ['admin', '05-book', d + '/book'], ['admin', '06-visit', d + '/visits/' + ids.visit],
  ['approver', '01-today', t], ['approver', '02-deities', d + '/deities'],
  ['priest', '01-today', t], ['priest', '02-ritual', t + '/occurrences/' + ids.given], ['priest', '03-ops', '/temple/ritual-operations'], ['priest', '04-notifications', t + '/notifications'],
  ['grantApprover', '01-qualifications', t + '/qualifications'],
  ['ministry', '01-ministry', m], ['ministry', '02-temple', m + '/temples/' + temple], ['registryOperator', '01-sources', m + '/sources'], ['registryOperator', '02-rule', m + '/rules/CR-1?jurisdiction=syn-dist-1'],
  ['registryApprover', '01-ministry', m],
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

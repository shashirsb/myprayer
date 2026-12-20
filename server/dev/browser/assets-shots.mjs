// Pictures of the Assets and maintenance screens per role from the local preview (dev/browser/assets-preview.ts), at laptop and phone size.
// Reports page errors and anything wider than the screen. Usage: OUT=dir node dev/browser/assets-shots.mjs /tmp/assets-sessions.json [filter]
import { mkdirSync, readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const { port, sessions, ids, temple } = JSON.parse(readFileSync(process.argv[2] ?? '/tmp/assets-sessions.json', 'utf8'));
const base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/assets-shots', only = new RegExp(process.argv[3] ?? '.');
const sizes = [['laptop', 1280, 800], ['phone', 390, 844]].filter(s => !process.env.SIZE || process.env.SIZE === s[0]);
mkdirSync(out, { recursive: true });
const a = '/temple/assets', l = a + '/lifecycle';
const screens = [
  ['admin', '01-home', '/temple'], ['admin', '02-assets', a], ['admin', '03-new', a + '/new'], ['admin', '04-item-no-custodian', a + '/items/' + ids.noCustodian],
  ['admin', '05-item-verified', a + '/items/' + ids.verified], ['admin', '06-order-reported', a + '/work-orders/' + ids.reported], ['admin', '07-order-repaired', a + '/work-orders/' + ids.repaired],
  ['admin', '08-lifecycle', l], ['admin', '09-valuation-pending', l + '/valuations/' + ids.valuePending], ['admin', '10-disposal', l + '/disposals/' + ids.disposal],
  ['admin', '11-transfer', l + '/transfers/' + ids.transfer], ['admin', '12-spare', l + '/spares/' + ids.spare], ['admin', '13-tag', l + '/tags/' + ids.tag], ['admin', '14-bills', '/temple/procurement/maintenance'],
  ['finalOfficer', '01-home', '/temple'], ['finalOfficer', '02-assets', a], ['finalOfficer', '03-lifecycle', l], ['finalOfficer', '04-disposal', l + '/disposals/' + ids.disposal],
  ['custodian', '01-assets', a], ['custodian', '02-item', a + '/items/' + ids.unverified],
  ['verifier', '01-item-verify', a + '/items/' + ids.unverified],
  ['valuer', '01-lifecycle', l], ['valuer', '02-asset', l + '/assets/' + ids.verified],
  ['contractor', '01-home', '/temple'], ['contractor', '02-assets', a], ['contractor', '03-order', a + '/work-orders/' + ids.assigned], ['contractor', '04-bills', '/temple/procurement/maintenance'],
  ['certifier', '01-assets', a], ['certifier', '02-order-signoff', a + '/work-orders/' + ids.repaired],

  ['accountant', '01-bills', '/temple/procurement/maintenance'],
  ['admin', '20-register', a + '/register'], ['admin', '21-register-check', a + '/register?show=check'], ['admin', '22-repairs', a + '/repairs'], ['admin', '23-report', a + '/report'],
  ['admin', '24-report-asset', a + '/report/' + ids.verified], ['admin', '25-planned', l + '/planned'], ['admin', '26-tags', l + '/tags'], ['admin', '27-bills', a + '/bills'],
  ['finalOfficer', '20-repairs', a + '/repairs'], ['worker', '01-assets', a], ['contractor', '05-bills', a + '/bills'], ['accountant', '02-depreciation', l + '/depreciation'], ['reporter', '03-report', a + '/report'], ['verifier', '02-check', a + '/check'], ['verifier', '03-check-asset', a + '/check?asset=' + ids.unverified], ['finalOfficer', '21-item', a + '/items/' + ids.verified], ['finalOfficer', '22-order-repaired', a + '/work-orders/' + ids.repaired], ['accountant', '03-bills', a + '/bills'],
  ['reporter', '04-mine', a + '/mine'], ['reporter', '05-report-asset', a + '/report/' + ids.verified], ['worker', '02-report', a + '/report'],
  ['ministryReviewer', '01-ministry', '/ministry/assets'], ['ministryReviewer', '02-temple', '/ministry/assets/temples/' + temple],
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

// Pictures of the Staff & Governance screens per role from the local preview (dev/browser/governance-preview.ts), at laptop and phone size.
// Reports page errors, anything wider than the screen, non-200 pages and any page that shows a raw id or a permission string.
// Usage: OUT=dir node dev/browser/governance-shots.mjs /tmp/governance-sessions.json [filter]
import { mkdirSync, readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const { port, sessions, ids, temple } = JSON.parse(readFileSync(process.argv[2] ?? '/tmp/governance-sessions.json', 'utf8'));
const base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/governance-shots', only = new RegExp(process.argv[3] ?? '.');
const sizes = [['laptop', 1280, 800], ['phone', 390, 844]].filter(s => !process.env.SIZE || process.env.SIZE === s[0]);
mkdirSync(out, { recursive: true });
const g = '/temple/governance', s = '/temple/staffing', m = '/ministry/governance';
const screens = [
  ['officer', '01-governance', g], ['officer', '01b-committee', g + '/committee'], ['officer', '01c-orders', g + '/orders'], ['officer', '01d-objections', g + '/objections'], ['officer', '02-staffing', s], ['officer', '02b-contract', s + '/contract'], ['officer', '02c-team', s + '/team'], ['officer', '02d-pay', s + '/pay'], ['officer', '02e-history', s + '/history'], ['officer', '03-money-checks', '/temple/governance-automation'],
  ['officer', '04-resolution-new', g + '/resolutions/new'], ['officer', '05-meeting-new', g + '/meetings/new'], ['officer', '06-finding-new', g + '/findings/new'],
  ['officer', '07-resolution-voting', g + '/resolutions/' + ids.resVoting], ['officer', '08-resolution-effective', g + '/resolutions/' + ids.resEffective],
  ['officer', '09-meeting-signed', g + '/meetings/' + ids.meetSigned], ['officer', '10-meeting-today', g + '/meetings/' + ids.meetOpen], ['officer', '11-meeting-noquorum', g + '/meetings/' + ids.meetNoQuorum],
  ['officer', '12-finding-overdue', g + '/findings/' + ids.fOverdue], ['officer', '13-finding-answered', g + '/findings/' + ids.fAnswered], ['officer', '14-direction-open', g + '/directions/' + ids.orderOpenDirection],
  ['officer', '15-direction-paused', g + '/directions/' + ids.orderStayedDirection], ['officer', '16-order-stayed', g + '/orders/' + ids.orderStayedOrder], ['officer', '17-case-decided', g + '/cases/' + ids.caseDecided],
  ['officer', '20-org-new', s + '/org/new'], ['officer', '21-position', s + '/org/' + ids.clerk], ['officer', '22-delegation-new', s + '/delegations/new'], ['officer', '23-delegation-active', s + '/delegations/' + ids.dActive],
  ['officer', '24-delegation-approved', s + '/delegations/' + ids.dApproved], ['officer', '25-worker-new', s + '/workers/new'], ['officer', '26-worker', s + '/workers/' + ids.wVol], ['officer', '27-budget-new', s + '/budgets/new'],
  ['officer', '28-budget-proposed', s + '/budgets/' + ids.bProposed], ['officer', '29-labour-budget-new', s + '/labour/budget-new'], ['officer', '30-labour-engage', s + '/labour/engage'],
  ['supervisor', '01-staffing', s], ['supervisor', '02-shift-new', s + '/shifts/new'], ['supervisor', '03-shift-open', s + '/shifts/' + ids.shOpen], ['supervisor', '04-shift-published', s + '/shifts/' + ids.shPub],
  ['accountant', '01-staffing', s], ['accountant', '02-payroll', s + '/payroll/' + ids.payroll], ['accountant', '03-payroll-new', s + '/payroll/new'], ['accountant', '04-budget-approved', s + '/budgets/' + ids.bApproved], ['accountant', '05-money-checks', '/temple/governance-automation'],
  ['admin', '01-staffing', s], ['admin', '02-budget-proposed', s + '/budgets/' + ids.bProposed], ['admin', '03-payroll', s + '/payroll/' + ids.payroll], ['admin', '05-payroll-issued', s + '/payroll/' + ids.pIssued], ['admin', '04-labour-budget', s + '/labour/' + ids.labourNext],
  ['grant', '01-delegation-proposed', s + '/delegations/' + ids.dProposed], ['chair', '01-governance', g], ['chair', '02-meeting-held', g + '/meetings/' + ids.meetHeld], ['chair', '03-resolution-passed', g + '/resolutions/' + ids.resPassed],
  ['member1', '01-governance', g], ['member1', '02-resolution-voting', g + '/resolutions/' + ids.resVoting], ['trustee', '01-governance', g], ['auditor', '01-governance', g], ['auditor', '02-finding-new', g + '/findings/new'],
  ['secondAuditor', '01-finding-answered', g + '/findings/' + ids.fAnswered],
  ['secretariat', '01-ministry', m], ['secretariat', '02-cases', m + '/cases'], ['secretariat', '03-case-draft', m + '/cases/' + ids.caseDraft], ['secretariat', '04-case-new', m + '/cases/new'], ['secretariat', '05-order-new', m + '/orders/new'],
  ['secretariat', '06-order-stayed', m + '/orders/' + ids.orderStayedOrder], ['secretariat', '07-order-open', m + '/orders/' + ids.orderOpenOrder], ['secretariat', '08-temple', m + '/temples/' + temple],
  ['reviewer', '01-ministry', m], ['reviewer', '02-case-routed', m + '/cases/' + ids.caseRouted], ['reviewer', '03-direction-reported', m + '/directions/' + ids.orderReportedDirection],
  ['commissioner', '01-ministry', m], ['commissioner', '02-case-reviewed', m + '/cases/' + ids.caseReviewed], ['parishat2', '01-case-advice', m + '/cases/' + ids.caseAdvice],
  ['inspector', '01-ministry', m], ['inspector', '02-inspection-new', m + '/inspections/new'], ['deputy', '01-ministry', m], ['stateReader', '01-ministry', m],
].filter(([who, name]) => only.test(who + '-' + name));
const bad = [/\bsyn-[a-z0-9-]+/, /\b[a-z]+\.[a-z]+\.(?:propose|approve|review|record|decide|read|act|sign)\b/, /\b(?:slot|staff|policy|tariff|assignment)\.[a-z]+(?:\.[a-z]+)?\b/, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/, /\bundefined\b|\[object|NaN/];
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const problems = [];
for (const [who, name, path] of screens) for (const [size, width, height] of sizes) {
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  if (sessions[who]) { const [n, ...v] = sessions[who].split('='); await page.setCookie({ name: n, value: v.join('='), url: base, secure: true, httpOnly: true, sameSite: 'Strict' }); }
  page.on('pageerror', e => problems.push(`${who} ${name} ${size}: ${e.message}`));
  const r = await page.goto(base + path, { waitUntil: 'networkidle0' });
  if (r.status() !== 200) problems.push(`${who} ${name} ${size}: status ${r.status()} (${path})`);
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) problems.push(`${who} ${name} ${size}: wider than the screen`);
  if (size === 'laptop') {
    const text = await page.evaluate(() => [...document.querySelectorAll('main, [data-et-page], .drawer, dialog, [role=dialog]')].map(x => x.innerText).join('\n'));
    for (const b of bad) { const x = b.exec(text); if (x) problems.push(`${who} ${name}: shows "${x[0]}"`); }
    const links = await page.$$eval('a[href^="/"]', as => [...new Set(as.map(a => a.getAttribute('href')))].filter(h => /^\/(temple\/(governance|staffing)|ministry\/governance)/.test(h)));
    for (const l of links) { const res = await fetch(base + l.replaceAll('&amp;', '&'), { headers: { cookie: sessions[who] ?? '', accept: 'text/html' }, redirect: 'manual' }); if (res.status >= 400) problems.push(`${who} ${name}: link ${l} answers ${res.status}`); }
  }
  await page.screenshot({ path: `${out}/${who}-${name}-${size}.png`, fullPage: true });
  await page.close();
}
await browser.close();
console.log(screens.length * sizes.length, 'pictures in', out);
for (const x of problems) console.log('PROBLEM', x);

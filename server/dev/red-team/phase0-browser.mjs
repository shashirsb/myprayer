// Red Team Phase 0 browser validation of the Golden DC against the isolated stack (http://localhost:8231).
// Usage: node dev/red-team/phase0-browser.mjs   (puppeteer-core resolvable: `npm i --no-save puppeteer-core`; CHROME_BIN optional)
// Reads the generated password from red-team/.local/login-password (gitignored). Writes screenshots and phase0-browser-report.json to OUT.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const base = process.env.RT_BASE ?? 'http://localhost:8231', out = process.env.OUT ?? '/tmp/redteam/phase0';
const password = readFileSync(new URL('../../../red-team/.local/login-password', import.meta.url), 'utf8').trim();
mkdirSync(out, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [], defects = [], errors = [];
const check = async (name, fn) => { try { const detail = await fn(); results.push({ name, ok: true, ...(detail ? { detail } : {}) }); } catch (e) { results.push({ name, ok: false, error: String(e.message).slice(0, 400) }); } };
const must = (cond, msg) => { if (!cond) throw new Error(msg); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage(); await page.setViewport({ width: 1366, height: 900 });
page.on('pageerror', e => errors.push('pageerror ' + page.url() + ' ' + e));
page.on('response', r => { if (r.status() >= 400 && !/favicon|\/v1\/session$/.test(r.url())) errors.push(r.status() + ' ' + r.url()); });
const text = () => page.evaluate(() => document.querySelector('main')?.innerText ?? document.body.innerText);
const shot = name => page.screenshot({ path: `${out}/${name}.png` });
const signIn = async () => {
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  await page.type('#dev-form [name=login]', 'syn-girish-bhat'); await page.type('#dev-form [name=password]', password);
  await page.click('#dev-form button'); await wait(2500);
};

await check('DC signs in through the UI and lands on the Ministry desk', async () => { await signIn(); must(new URL(page.url()).pathname === '/ministry', 'landed on ' + page.url()); await shot('01-home'); });
await check('Shell names the role and the district', async () => { const t = await text(); must(/District Commissioner/.test(t) && /Mysuru/.test(t), 'role or district missing'); });
await check('Home reports 0 temples', async () => { must(/0 temples/.test(await text()), 'no "0 temples"'); });
await check('Ministry navigation holds the DC modules', async () => {
  const links = await page.$$eval('a', as => as.map(a => a.getAttribute('href')));
  for (const h of ['/ministry/registry', '/ministry/registry/onboard', '/ministry/approvals', '/ministry/first-hires', '/ministry/oversight', '/ministry/reports', '/audit']) must(links.includes(h), 'missing menu link ' + h);
});
await check('Profile: the person name is shown somewhere in the shell', async () => {
  const body = await page.evaluate(() => document.body.innerText);
  if (!/Girish Bhat/.test(body)) { defects.push({ id: 'RT0-D1', severity: 'low', area: 'profile', finding: 'The signed-in person\'s name (Girish Bhat) never appears; the shell shows only the role initials "DC" and "District Commissioner". No profile image or avatar is shown.', proposal: 'Show the person\'s name and an avatar (photo or initials) in the user menu.' }); throw new Error('name not shown'); }
});
await check('Temple registry is empty with a clear message', async () => { await page.goto(base + '/ministry/registry', { waitUntil: 'load' }); await wait(600); const t = await text(); must(/No temples are registered in this scope/.test(t), 'empty message missing'); await shot('02-registry-empty'); });
await check('Onboard a temple is reachable and offers the DC district with an empty registry', async () => {
  await page.goto(base + '/ministry/registry', { waitUntil: 'load' });
  const href = await page.$$eval('a', as => as.find(a => /Onboard a temple/.test(a.textContent))?.getAttribute('href'));
  must(href === '/ministry/registry/onboard', 'link ' + href);
  await page.goto(base + href, { waitUntil: 'load' }); await wait(600);
  const opts = await page.$$eval('select[name=jurisdiction] option', os => os.map(o => o.value));
  must(opts.length === 1 && opts[0] === 'mysuru', 'district options: ' + opts.join(','));
  await shot('03-onboard-form'); return 'district options: ' + opts.join(',');
});
const pages = ['/ministry/approvals', '/ministry/first-hires', '/ministry/districts', '/ministry/reports', '/ministry/catalogue', '/ministry/funds', '/ministry/hospitality', '/ministry/stores', '/ministry/rituals', '/ministry/governance', '/ministry/institutions', '/ministry/oversight', '/ministry/oversight/flags', '/ministry/oversight/exports', '/ministry/tenders', '/ministry/festivals', '/ministry/amenities', '/ministry/sanitation', '/ministry/estate', '/ministry/grievances', '/ministry/assets', '/ministry/access', '/audit'];
const pageNotes = [];
await check('Every Ministry page opens as the DC without an error banner', async () => {
  const bad = [];
  for (const path of pages) {
    const res = await page.goto(base + path, { waitUntil: 'load' }); await wait(700);
    const t = await text();
    const note = { path, status: res.status(), empty: /No .* (yet|registered|in this scope|waiting)|Nothing /i.test(t), bannerError: /Could not load|Something went wrong|forbidden|not allowed/i.exec(t)?.[0] ?? null };
    pageNotes.push(note);
    if (res.status() >= 400 || note.bannerError) bad.push(path + ' ' + res.status() + (note.bannerError ? ' "' + note.bannerError + '"' : ''));
  }
  if (bad.length) throw new Error(bad.join('; '));
});
await check('Ministry home shows its counts without an error banner (empty environment)', async () => {
  await page.goto(base + '/ministry', { waitUntil: 'load' }); await wait(1500); const t = await text(); await shot('05-home-empty');
  const banner = /Could not load[^\n]*/.exec(t)?.[0];
  if (banner) { defects.push({ id: 'RT0-D2', severity: 'medium', area: 'empty state', finding: 'On an empty environment the Ministry home shows "' + banner + '" and its "Start here" card tells the DC to review an approvals list that has nothing in it. The failing count source has not been isolated yet.', proposal: 'Return zero counts for an empty scope instead of an error, and replace "Start here" with "Onboard your first temple" while the registry is empty.' }); throw new Error(banner); }
});
await check('Sign out and sign back in', async () => {
  await page.goto(base + '/staff/sign-in?signout', { waitUntil: 'load' }); await wait(1200);
  await page.goto(base + '/ministry', { waitUntil: 'load' }); await wait(800);
  must(/Please sign in again/.test(await text()), 'still signed in after sign-out: ' + page.url());
  await signIn(); must(new URL(page.url()).pathname === '/ministry', 'did not sign back in: ' + page.url()); await shot('04-signed-back-in');
});
await browser.close();
const report = { base, results, pageNotes, defects, consoleAndNetworkErrors: [...new Set(errors)] };
writeFileSync(`${out}/phase0-browser-report.json`, JSON.stringify(report, null, 1));
for (const r of results) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.error ? ' :: ' + r.error : '') + (r.detail ? ' (' + r.detail + ')' : ''));
console.log('defects: ' + JSON.stringify(defects)); console.log('errors: ' + JSON.stringify(report.consoleAndNetworkErrors));
process.exitCode = results.every(r => r.ok) ? 0 : 1;

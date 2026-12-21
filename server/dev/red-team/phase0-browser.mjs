// Red Team Phase 0 browser validation of the Golden DC against the isolated stack (https://localhost:8232, a TLS front for :8231).
// Usage: node dev/red-team/phase0-browser.mjs   (puppeteer-core resolvable: `npm i --no-save puppeteer-core`; CHROME_BIN optional)
// Reads the generated password from red-team/.local/login-password (gitignored). Writes screenshots and phase0-browser-report.json to OUT.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import puppeteer from 'puppeteer-core';

const base = process.env.RT_BASE ?? 'https://localhost:8232', out = process.env.OUT ?? '/tmp/redteam/phase0';
const password = readFileSync(new URL('../../../red-team/.local/login-password', import.meta.url), 'utf8').trim();
mkdirSync(out, { recursive: true });
const wrong = 'Wrong-password-1';
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [], defects = [], errors = [], pageNotes = [];

const check = async (name, fn) => { try { const detail = await fn(); results.push({ name, ok: true, ...(detail ? { detail } : {}) }); } catch (e) { results.push({ name, ok: false, error: String(e.message).slice(0, 400) }); } };
const must = (cond, msg) => { if (!cond) throw new Error(msg); };

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, ignoreHTTPSErrors: true,
  args: ['--no-sandbox', '--ignore-certificate-errors', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const newPage = async () => { const p = await (await browser.createBrowserContext()).newPage(); await p.setViewport({ width: 1366, height: 900 });
  p.on('pageerror', e => errors.push('pageerror ' + p.url() + ' ' + e));
  p.on('response', r => { if (r.status() >= 400 && !/favicon|\/v1\/session$|\/v1\/password$/.test(r.url())) errors.push(r.status() + ' ' + r.url()); });
  return p; };
let page = await newPage();
const text = () => page.evaluate(() => document.querySelector('main')?.innerText ?? document.body.innerText);
const shot = name => page.screenshot({ path: `${out}/${name}.png` });
// The product's own sign-in: password, then the camera panel (Chrome's synthetic camera; the stack's fixture verifier accepts a live session).
const passwordSignIn = async (p, secret = password) => {
  await p.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  await p.type('#password-form [name=login]', 'syn-girish-bhat'); await p.type('#password-form [name=password]', secret);
  await p.click('#password-form button[type=submit]'); await wait(2500);
  if (!(await p.$('#frame:not([hidden])'))) return false;
  for (let i = 0; i < 3; i++) { await p.click('#frame').catch(() => {}); await wait(i === 0 ? 1800 : 900); }
  await wait(2500); return new URL(p.url()).pathname === '/ministry';
};
const devSignIn = async p => { await p.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  await p.type('#dev-form [name=login]', 'syn-girish-bhat'); await p.type('#dev-form [name=password]', password); await p.click('#dev-form button'); await wait(2500); };
// fetch() strips Sec-Fetch-* headers, so a browser-style navigation is sent with node:http.
const navigate = path => new Promise((resolve, reject) => { const r = httpRequest({ host: '127.0.0.1', port: 8231, path, headers: { accept: 'text/html', 'sec-fetch-mode': 'navigate', 'x-forwarded-proto': 'https' } }, res => { res.resume(); resolve({ status: res.statusCode, location: res.headers.location }); }); r.on('error', reject); r.end(); });
const api = async (path, { headers = {}, ...init } = {}) => fetch('http://127.0.0.1:8231' + path, { redirect: 'manual', ...init, headers: { origin: base, 'x-forwarded-proto': 'https', 'sec-fetch-site': 'same-origin', ...headers } });

await check('R1 Username and password sign-in succeeds (password, then camera) and lands on the Ministry desk', async () => { must(await passwordSignIn(page), 'did not reach /ministry: ' + page.url()); await shot('01-home'); });
await check('R2 Incorrect credentials are rejected', async () => {
  const p = await newPage(); const ok = await passwordSignIn(p, wrong); const t = await p.evaluate(() => document.body.innerText);
  must(!ok && /Sign-in failed/.test(t) && /sign-in/.test(p.url()), 'bad password was not rejected: ' + p.url());
  const r = await api('/v1/password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: 'syn-girish-bhat', password: wrong }) });
  must(r.status === 401, 'API status ' + r.status); await p.close(); });
await check('R3 Name and fictional avatar are shown in the top bar and the jobs card', async () => {
  await page.goto(base + '/ministry', { waitUntil: 'load' }); await wait(800);
  const pill = await page.$eval('.assignment-trigger', e => e.innerText.replace(/\s+/g, ' '));
  must(/Girish Bhat/.test(pill) && /District Commissioner/.test(pill), 'pill: ' + pill);
  const img = await page.$eval('.assignment-trigger .job-avatar img', i => ({ src: i.getAttribute('src'), w: i.naturalWidth, ok: i.complete }));
  must(img.src === '/staff/art/avatar-girish-bhat' && img.ok && img.w > 0, 'avatar image: ' + JSON.stringify(img));
  const card = await page.$eval('#assignment-card .job-who', e => ({ text: e.innerText.replace(/\s+/g, ' '), img: !!e.querySelector('img') }));
  must(/Girish Bhat/.test(card.text) && card.img, 'card: ' + JSON.stringify(card)); await shot('02-avatar-and-name'); });
await check('R4 The avatar does not depend on the camera: it is also shown after the camera-free development sign-in', async () => {
  const p = await newPage(); const saved = page; page = p; await devSignIn(p);
  const has = await p.$('.assignment-trigger .job-avatar img'); page = saved; await p.close(); must(!!has, 'no avatar after dev sign-in'); });
await check('R5 First-time welcome shows the true zeros and the first action; no error banner', async () => {
  await page.goto(base + '/ministry', { waitUntil: 'load' }); await wait(1800); const t = await text();
  must(/Welcome, Girish Bhat/.test(t) && /Onboard your first temple/.test(t), 'welcome card missing');
  must(!/Could not load/.test(t), 'error banner: ' + /Could not load[^\n]*/.exec(t)?.[0]);
  const counts = await page.$$eval('.first-welcome-counts div', ds => ds.map(d => d.innerText.replace(/\s+/g, ' ').trim()));
  must(JSON.stringify(counts) === JSON.stringify(['Registered temples 0', 'Pending approvals 0', 'Active temples 0']), 'counts: ' + counts.join(' | '));
  const link = await page.$eval('.first-welcome-next a', a => a.getAttribute('href')); must(link === '/ministry/registry/onboard', 'action link ' + link);
  await shot('03-first-welcome'); });
await check('R6 The first action is discoverable: the welcome button opens the onboarding form with the DC district', async () => {
  await page.click('.first-welcome-next a'); await wait(1200);
  must(new URL(page.url()).pathname === '/ministry/registry/onboard', 'at ' + page.url());
  const opts = await page.$$eval('select[name=jurisdiction] option', os => os.map(o => o.value)); must(opts.length === 1 && opts[0] === 'mysuru', 'districts ' + opts); await shot('04-onboard-form'); });
await check('R7 Ministry navigation, empty registry message and the module pages (23) all open without errors', async () => {
  await page.goto(base + '/ministry/registry', { waitUntil: 'load' }); await wait(600); must(/No temples are registered in this scope/.test(await text()), 'empty registry message');
  const links = await page.$$eval('a', as => as.map(a => a.getAttribute('href')));
  for (const h of ['/ministry/registry', '/ministry/registry/onboard', '/ministry/approvals', '/ministry/first-hires', '/ministry/oversight', '/ministry/reports', '/audit']) must(links.includes(h), 'missing menu link ' + h);
  const pages = ['/ministry/approvals', '/ministry/first-hires', '/ministry/districts', '/ministry/reports', '/ministry/catalogue', '/ministry/funds', '/ministry/hospitality', '/ministry/stores', '/ministry/rituals', '/ministry/governance', '/ministry/institutions', '/ministry/oversight', '/ministry/oversight/flags', '/ministry/oversight/exports', '/ministry/tenders', '/ministry/festivals', '/ministry/amenities', '/ministry/sanitation', '/ministry/estate', '/ministry/grievances', '/ministry/assets', '/ministry/access', '/audit'];
  const bad = [];
  for (const path of pages) { const res = await page.goto(base + path, { waitUntil: 'load' }); await wait(600); const t = await text();
    const banner = /Could not load|Something went wrong|forbidden|not allowed/i.exec(t)?.[0]; pageNotes.push({ path, status: res.status(), bannerError: banner ?? null });
    if (res.status() >= 400 || banner) bad.push(path + ' ' + res.status() + (banner ? ' "' + banner + '"' : '')); }
  must(!bad.length, bad.join('; ')); return pages.length + ' pages'; });
await check('R8 A failed queue is still told apart from an empty one (unit test in test/workload.test.ts) and empty dashboards show zeros', async () => {
  await page.goto(base + '/ministry/districts', { waitUntil: 'load' }); await wait(600); const t = await text(); must(/0 temples|No temples/i.test(t), 'districts page has no zero/empty message'); });
await check('R9 Unauthenticated users get no protected data: browsers are sent to sign-in, APIs answer 401', async () => {
  const anon = await newPage(); const res = await anon.goto(base + '/ministry/registry', { waitUntil: 'load' });
  must(new URL(anon.url()).pathname === '/staff/sign-in', 'browser ended at ' + anon.url()); await anon.close();
  for (const path of ['/v1/session', '/v1/registry/temples', '/ministry/registry', '/ministry/districts']) { const r = await api(path, { headers: { accept: 'application/json' } }); must(r.status === 401 || r.status === 404, path + ' answered ' + r.status); }
  const r = await navigate('/ministry/registry'); must(r.status === 302 && r.location === '/staff/sign-in', 'navigation answered ' + r.status);
  const body = await (await api('/ministry/districts', { headers: { accept: 'application/json' } })).text(); must(!/Mysuru|syn-girish/i.test(body), 'protected text leaked'); });
await check('R10 Sign-out ends the session: the old cookie no longer works, the browser is sent to sign-in, and signing back in works', async () => {
  const cookies = await page.cookies(); const header = cookies.map(c => c.name + '=' + c.value).join('; ');
  await page.goto(base + '/staff/sign-in?signout', { waitUntil: 'load' }); await wait(1500);
  const old = await api('/v1/session', { headers: { cookie: header, accept: 'application/json' } }); must(old.status === 401, 'old session still answered ' + old.status);
  await page.goto(base + '/ministry', { waitUntil: 'load' }); await wait(800); must(new URL(page.url()).pathname === '/staff/sign-in', 'after sign-out at ' + page.url());
  must(await passwordSignIn(page), 'could not sign back in: ' + page.url()); await shot('05-signed-back-in'); });
await browser.close();
const report = { base, results, pageNotes, defects, consoleAndNetworkErrors: [...new Set(errors)] };
writeFileSync(`${out}/phase0-browser-report.json`, JSON.stringify(report, null, 1));
for (const r of results) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.error ? ' :: ' + r.error : '') + (r.detail ? ' (' + r.detail + ')' : ''));
console.log('errors: ' + JSON.stringify(report.consoleAndNetworkErrors));
process.exitCode = results.every(r => r.ok) ? 0 : 1;

// Browser check for idle session expiry against a local demo started with a short idle limit (isolated development only).
// Usage: node dev/browser/lifecycle-ui.mjs   (starts its own demo on port 8091; puppeteer-core must be resolvable; CHROME_BIN optional)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const port = 8091, base = 'http://localhost:' + port;
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port), MYPRAYER_IDLE_SECONDS: '6' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.message).slice(0, 300) }); } };
await wait(4000);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
try {
  const page = await (await browser.createBrowserContext()).newPage();
  const signIn = async () => {
    await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
    await page.waitForSelector('#dev-form', { visible: true });
    await page.type('#dev-form [name=login]', 'demo'); await page.type('#dev-form [name=password]', 'Demo-Local-Only-2026');
    await Promise.all([page.click('#dev-form button'), page.waitForSelector('#assignment-form select:not([hidden]) option')]);
    await page.select('#assignment-form select', 'temple-executive');
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
  };
  await check('idle: activity inside the window keeps the session; the page keeps working', async () => {
    await signIn(); assert.match(page.url(), /\/temple/);
    for (let i = 0; i < 3; i++) { await wait(3000); const r = await page.goto(base + '/temple', { waitUntil: 'load' }); assert.equal(r.status(), 200, 'still signed in after activity ' + i); }
  });
  await check('idle: after the idle limit the next page load is refused and sign-in is required; reloading again is the same, with no errors', async () => {
    await wait(8000);
    const first = await page.goto(base + '/temple', { waitUntil: 'load' });
    assert.ok([401, 302, 200].includes(first.status()));
    assert.doesNotMatch(await page.content(), /Executive officer/, 'workspace content must not render for an idle session');
    const second = await page.goto(base + '/temple', { waitUntil: 'load' });
    assert.doesNotMatch(await page.content(), /Executive officer/);
    const api = await page.evaluate(async () => (await fetch('/v1/session', { credentials: 'same-origin' })).status);
    assert.equal(api, 401, 'API is refused too'); void second;
  });
  await check('idle: signing in again after expiry works and starts a fresh session', async () => { await signIn(); assert.match(page.url(), /\/temple/); await page.goto(base + '/temple', { waitUntil: 'load' }); assert.match(await page.content(), /Executive officer/); });
} finally { await browser.close(); demo.kill(); }
console.log(JSON.stringify(results, null, 1));
process.exitCode = results.every(r => r.ok) ? 0 : 1;

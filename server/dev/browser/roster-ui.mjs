// Browser coverage of the role selector for the synthetic roster: every assignment of the development-only super test user is chosen through the
// real selector form, and the landing page, session context and workspace boundary are checked. Starts its own launcher on UI_PORT (default 8092)
// (MYPRAYER_DEMO_ROSTER=synthetic). Usage from server/: node dev/browser/roster-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8092), base = 'http://localhost:' + port;
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', MYPRAYER_DEMO_ROSTER: 'synthetic', PORT: String(port) }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
// The demo must be OURS and healthy: it must still be running, answer /healthz, and survive a moment longer. Anything else (port taken, crash) fails the check outright.
{
  let healthy = false;
  for (let i = 0; i < 60 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(250); }
  await wait(750);
  if (!healthy || demo.exitCode !== null) { demo.kill(); throw new Error('own demo did not start on port ' + port + (demo.exitCode !== null ? ' (exited ' + demo.exitCode + ')' : ' (never healthy)')); }
}
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const results = []; const failures = [];
try {
  for (const [label, viewport] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 780, isMobile: true }]]) {
    const page = await (await browser.createBrowserContext()).newPage(); await page.setViewport(viewport);
    const errors = []; page.on('pageerror', e => errors.push(String(e)));
    await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
    await page.waitForSelector('#dev-form', { visible: true });
    await page.type('#dev-form [name=login]', 'demo'); await page.type('#dev-form [name=password]', 'Demo-Local-Only-2026');
    await Promise.all([page.click('#dev-form button'), page.waitForSelector('#assignment-form select:not([hidden]) option')]);
    // Before any selection only the selector is available; portal routes stay closed.
    const closed = await page.evaluate(async () => Promise.all(['/temple', '/ministry', '/audit'].map(async p => (await fetch(p)).status)));
    assert.deepEqual(closed, [403, 403, 403]);
    const options = await page.$$eval('#assignment-form select option', o => o.map(x => ({ value: x.value, text: x.textContent })));
    const expected = await page.evaluate(async () => (await (await fetch('/v1/session')).json()).assignments);
    assert.equal(options.length, expected.length); assert.ok(options.length >= 140, 'options ' + options.length);
    assert.equal(new Set(options.map(o => o.text)).size, options.length, 'every option is distinguishable (' + label + ')');
    // The selector groups assignments by workspace, temple first, keeping server order within each group (assets/staff/sign-in.js).
    assert.deepEqual(options.map(o => o.value), ['temple', 'ministry'].flatMap(w => expected.filter(a => a.workspace === w)).map(a => a.id));
    const byWorkspace = { ministry: 0, temple: 0 }; const roles = new Set(); let done = 0;
    // Mobile covers the first assignment of each role (all role types); desktop covers every assignment.
    const targets = label === 'desktop' ? expected : expected.filter((a, i) => expected.findIndex(b => b.role === a.role) === i);
    for (const a of targets) {
      try {
        if (done) {
          await page.goto(base + '/staff/sign-in?manage', { waitUntil: 'load' });
          await page.waitForSelector('#assignment-form select:not([hidden]) option');
        }
        await page.select('#assignment-form select', a.id);
        await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
        await wait(150);
        const path = new URL(page.url()).pathname;
        assert.equal(path, a.workspace === 'ministry' ? '/ministry' : '/temple', a.id + ' landing ' + path);
        const state = await page.evaluate(async other => ({
          session: (await (await fetch('/v1/session')).json()).active,
          other: (await fetch(other)).status,
          images: [...document.images].every(i => i.complete && i.naturalWidth > 0),
          overflow: document.documentElement.scrollWidth > innerWidth + 1,
          title: document.body.innerText.length > 0,
        }), a.workspace === 'ministry' ? '/temple' : '/ministry');
        assert.equal(state.session.id, a.id); assert.equal(state.session.role, a.role); assert.equal(state.session.workspace, a.workspace);
        assert.equal(state.other, 403, a.id + ' must not open the other workspace');
        assert.ok(state.images && state.title, a.id + ' page content/imagery'); assert.equal(state.overflow, false, a.id + ' horizontal overflow');
        byWorkspace[a.workspace]++; roles.add(a.role); done++;
      } catch (e) { failures.push(label + ' ' + a.id + ': ' + String(e.message).split('\n')[0]); }
    }
    assert.deepEqual(errors, [], 'uncaught page errors');
    results.push({ viewport: label, options: options.length, assignmentsChosen: done, workspaces: byWorkspace, roleTypes: roles.size });
  }
} finally { await browser.close(); demo.kill(); }
console.log(JSON.stringify({ results, failures }, null, 1));
if (failures.length) process.exitCode = 1;

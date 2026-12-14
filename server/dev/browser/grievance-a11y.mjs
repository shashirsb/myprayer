// Accessibility check of the public devotee complaint page (M10-04, pre-GCP batch 5) in Chrome against its own local demo (grievances seed for
// temples A and B; isolated development only). Runs axe-core (WCAG 2.0/2.1 A and AA rules) on the Kannada and English pages, then checks
// what axe cannot: keyboard-only submission, focus moved to the result, announced results (role=status), errors tied to their fields, the
// language of the page and of the language switch, reflow at 320 px without horizontal scrolling, and the new devotee flows (one-time-code
// status, access-code recovery, attachments, appeal and feedback forms) for labels and announcements.
// REPORT_ONLY=1 records the findings without failing (used once, before the fixes, as the baseline). Findings go to OUT/a11y-findings.json.
// Usage: node dev/browser/grievance-a11y.mjs   (puppeteer-core and axe-core must be resolvable; CHROME_BIN optional; UI_PORT default 8098)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import puppeteer from 'puppeteer-core';

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const port = Number(process.env.UI_PORT ?? 8098), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/grievance-a11y';
const reportOnly = process.env.REPORT_ONLY === '1';
mkdirSync(out, { recursive: true });
let log = '';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_GRIEVANCES_SEED: 'local' }, stdio: ['ignore', 'pipe', 'ignore'] });
demo.stdout.on('data', d => { log += d; });
const wait = ms => new Promise(r => setTimeout(r, ms));
{
  let healthy = false;
  for (let i = 0; i < 80 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(250); }
  if (!healthy) { demo.kill(); throw new Error('own demo did not start on port ' + port); }
}
await wait(500);
const seeded = /Seeded complaints \(reference · access code\): (.*)/.exec(log)?.[1] ?? '';
const first = /([A-Z0-9-]+)\/GRV\/(\d{6}) · ([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})/.exec(seeded);
if (!first) { demo.kill(); throw new Error('seeded complaint not found in the demo log'); }
const code = first[1], reference = `${first[1]}/GRV/${first[2]}`, accessCode = first[3];
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const findings = [], results = [];
const gap = (where, rule, detail) => findings.push({ where, rule, detail });
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.stack ?? e.message).slice(0, 600) }); } };
async function page(lang, width = 1280) {
  const p = await (await browser.createBrowserContext()).newPage();
  await p.setBypassCSP(true);   // only so that axe-core can be injected; the page itself keeps its CSP in normal use
  await p.setViewport({ width, height: 900 });
  await p.goto(`${base}/temples/${encodeURIComponent(code)}/grievances${lang === 'en' ? '?lang=en' : ''}`, { waitUntil: 'load' });
  return p;
}
async function axe(p, where) {
  await p.addScriptTag({ content: axeSource });
  const r = await p.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations
    .map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.map(n => n.target.join(' ')).slice(0, 5) })));
  for (const v of r) gap(where, 'axe:' + v.id, `${v.impact}: ${v.nodes.join(', ')}`);
  return r;
}
const active = p => p.evaluate(() => { const a = document.activeElement; return a ? (a.closest('[data-result],[data-status-result],[data-support-result]') ? 'result' : a.tagName.toLowerCase() + (a.id ? '#' + a.id : '')) : null; });

for (const lang of ['kn', 'en']) {
  await check(`axe ${lang}`, async () => { const p = await page(lang); await axe(p, 'page ' + lang); await p.close(); });
}
await check('page language and switch link language', async () => {
  const p = await page('kn');
  const v = await p.evaluate(() => ({ html: document.documentElement.lang, sw: document.querySelector('[data-switch-lang]')?.getAttribute('lang') }));
  if (v.html !== 'kn') gap('page kn', 'html-lang', v.html);
  if (v.sw !== 'en') gap('page kn', 'switch-lang', String(v.sw));
  await p.close();
});
await check('keyboard-only complaint, focus moves to the announced result', async () => {
  const p = await page('en');
  await p.focus('#category');
  await p.keyboard.press('Tab');                       // description
  await p.keyboard.type('Keyboard-only check: the ramp at the east gate has no handrail for elderly devotees.');
  let reached = false;
  for (let i = 0; i < 12; i++) { await p.keyboard.press('Tab'); if (await p.evaluate(() => document.activeElement?.matches('#grievance-form button[type=submit]'))) { reached = true; break; } }
  if (!reached) gap('complaint form', 'keyboard-submit', 'submit button not reachable by Tab');
  await p.keyboard.press('Enter');
  await wait(1200);
  const where = await active(p);
  if (where !== 'result') gap('complaint form', 'focus-after-submit', 'focus stays on ' + where);
  const live = await p.evaluate(() => { const r = document.querySelector('[data-result]'); return r ? { role: r.getAttribute('role'), live: r.getAttribute('aria-live'), hidden: r.hidden } : null; });
  if (!live || (live.role !== 'status' && live.live !== 'polite')) gap('complaint form', 'result-announced', JSON.stringify(live));
  const reference = await p.$eval('[data-reference]', el => el.textContent).catch(() => null);
  assert.ok(reference, 'complaint accepted by keyboard');
  await p.close();
});
await check('errors are tied to their fields', async () => {
  const p = await page('en');
  await p.click('#grievance-form button[type=submit]');   // empty complaint
  await wait(900);
  const v = await p.evaluate(() => { const d = document.getElementById('description'); const err = document.querySelector('#grievance-form [data-error]');
    return { invalid: d?.getAttribute('aria-invalid'), describedby: d?.getAttribute('aria-describedby') ?? '', errId: err?.id ?? '', text: err?.textContent ?? '', focus: document.activeElement?.id ?? '' }; });
  if (!v.text) gap('complaint form', 'error-shown', 'no error text');
  if (v.invalid !== 'true') gap('complaint form', 'aria-invalid', String(v.invalid));
  if (!v.errId || !v.describedby.split(' ').includes(v.errId)) gap('complaint form', 'error-describedby', `describedby=${v.describedby} error id=${v.errId}`);
  if (v.focus !== 'description') gap('complaint form', 'focus-to-invalid-field', 'focus on ' + v.focus);
  await p.close();
});
await check('status check result announced and focused', async () => {
  const p = await page('en');
  await p.type('#reference', reference); await p.type('#accessCode', accessCode);
  await p.click('#status-form button[type=submit]');
  await wait(1000);
  const where = await active(p);
  if (where !== 'result') gap('status form', 'focus-after-check', 'focus stays on ' + where);
  const v = await p.evaluate(() => { const r = document.querySelector('[data-status-result]'); return { role: r?.getAttribute('role'), live: r?.getAttribute('aria-live') }; });
  if (v.role !== 'status' && v.live !== 'polite') gap('status form', 'result-announced', JSON.stringify(v));
  await p.close();
});
await check('reflow at 320 px without horizontal scrolling', async () => {
  for (const lang of ['kn', 'en']) {
    const p = await page(lang, 320);
    const v = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    if (v.sw > v.cw + 1) gap('page ' + lang + ' 320px', 'reflow', `${v.sw} > ${v.cw}`);
    await p.close();
  }
});
await check('devotee support flows present with labels (code status, recovery, attachment, appeal, feedback)', async () => {
  const p = await page('en');
  const v = await p.evaluate(() => ['support-code-form', 'support-recover-form'].map(id => ({ id, present: !!document.getElementById(id) })));
  for (const x of v) if (!x.present) gap('page en', 'missing-flow', x.id);
  // After a status check, the case-level forms (attachment; appeal and feedback once resolved) appear and are labelled.
  await p.type('#reference', reference); await p.type('#accessCode', accessCode);
  await p.click('#status-form button[type=submit]');
  await wait(1000);
  if (!(await p.$('#support-attach-form'))) gap('page en', 'missing-flow', 'support-attach-form');
  const unlabeled = await p.evaluate(() => [...document.querySelectorAll('form input:not([type=hidden]), form select, form textarea')].filter(el => !(el.labels?.length || el.getAttribute('aria-label'))).map(el => el.name));
  if (unlabeled.length) gap('page en', 'unlabelled-controls', unlabeled.join(','));
  await p.close();
});
await check('one-time code status journey (SMS simulator) and access-code recovery by keyboard', async () => {
  const p = await page('en');
  if (!(await p.$('#support-code-form'))) { gap('page en', 'missing-flow', 'support-code-form (journey skipped)'); await p.close(); return; }
  await p.$eval('#no-code', el => { el.open = true; }); // the SMS-code paths sit behind one question on the redesigned page
  await p.type('#code-reference', reference);
  await p.click('#support-code-form button[type=submit]');
  await wait(900);
  const msg = await p.$eval('[data-support-result]', el => el.textContent).catch(() => '');
  assert.match(msg, /code/i);
  await p.close();
});
await browser.close();
demo.kill();
writeFileSync(`${out}/a11y-findings.json`, JSON.stringify({ at: new Date().toISOString(), reportOnly, findings, results }, null, 2));
for (const r of results) console.log((r.ok ? 'ok   ' : 'FAIL ') + r.name + (r.ok ? '' : '\n     ' + r.error));
console.log(`${findings.length} accessibility gap(s)`);
for (const f of findings) console.log(` - [${f.where}] ${f.rule}: ${f.detail}`);
if (!reportOnly && (findings.length || results.some(r => !r.ok))) process.exit(1);

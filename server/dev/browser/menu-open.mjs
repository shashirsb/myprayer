// The side menu at laptop size: a group opened low in the menu shows its links, and keyboard focus is never left behind the red block.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const puppeteer = createRequire(import.meta.url)('puppeteer-core'), base = process.env.DEMO_URL ?? 'http://localhost:8206';
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN, headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 800 });
await page.goto(base + '/staff/sign-in');
const post = (p, b) => page.evaluate(async (p, b) => (await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).status, p, b);
assert.equal(await post('/v1/dev/sign-in', { login: process.env.DEMO_LOGIN ?? 'demo', password: process.env.DEMO_PASSWORD ?? 'Demo-Local-Only-2026' }), 200);
assert.equal(await post('/v1/assignment', { assignment: 'temple-executive' }), 200);
await page.goto(base + '/temple', { waitUntil: 'networkidle0' });
const groups = await page.$$eval('#sidebar details.nav-group', g => g.length); let wrong = 0;
const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
for (let i = 0; i < groups; i++) {
  // Scroll only until the group's name is just above the red block, then press it.
  const at = await page.evaluate(i => { const s = document.querySelector('#sidebar'), d = s.querySelectorAll('details.nav-group')[i], y = d.querySelector('summary'); d.open = false; s.scrollTop = 0;
    const foot = s.querySelector('.side-foot').getBoundingClientRect().top, b = y.getBoundingClientRect().bottom; if (b > foot - 4) s.scrollTop += b - foot + 4; const r = y.getBoundingClientRect(); return { x: r.x + 40, y: r.y + r.height / 2 }; }, i);
  await page.mouse.click(at.x, at.y); await settle();
  const r = await page.evaluate(i => { const s = document.querySelector('#sidebar'), d = s.querySelectorAll('details.nav-group')[i], top = s.getBoundingClientRect().top, foot = s.querySelector('.side-foot').getBoundingClientRect().top;
    const first = d.querySelector('ul a:not([data-how])') ?? d.querySelector('ul a'), f = first.getBoundingClientRect(), y = d.querySelector('summary').getBoundingClientRect(); const name = d.querySelector('summary').textContent.trim(); const ok = d.open && f.bottom <= foot && y.top >= top; d.open = false; return { name, ok }; }, i);
  if (!r.ok) wrong++; console.log(r.ok ? 'ok  ' : 'BAD ', r.name);
}
await page.evaluate(() => { document.querySelector('#sidebar').scrollTop = 0; document.querySelector('#sidebar .nav-list a, #sidebar .nav-list summary').focus(); });
let seen = 0, hidden = 0;
for (let i = 0; i < 40; i++) { await page.keyboard.press('Tab'); await settle(); const b = await page.evaluate(() => { const a = document.activeElement, s = document.querySelector('#sidebar'); return a.closest('#sidebar .nav-list') ? a.getBoundingClientRect().bottom <= s.querySelector('.side-foot').getBoundingClientRect().top + 1 : null; }); if (b === null) break; seen++; if (!b) hidden++; }
console.log('groups wrong', wrong, 'of', groups, '| keyboard stops', seen, 'hidden', hidden);
await browser.close(); process.exit(wrong || hidden || !seen ? 1 : 0);

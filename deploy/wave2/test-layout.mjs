// Responsive and keyboard matrix for the redesigned shell (local stack, synthetic data only).
// For every main journey page at 320/390/768/1024/1440/1920: no horizontal overflow, exactly one h1,
// the skip link is the first Tab stop and moves focus to main, the sidebar is visible on desktop and
// off-canvas (menu button) below the breakpoint, art cards keep a 5:2 image, and tables scroll inside their wrapper.
// Usage: BASE=http://localhost:8092 PASSWORD=… IDS='{"hold":…,"item":…,"slot":…,"receipt":…}' node test-layout.mjs  (puppeteer-core must be resolvable)
import puppeteer from 'puppeteer-core';

const base = process.env.BASE ?? 'http://localhost:8092', password = process.env.PASSWORD;
const ids = JSON.parse(process.env.IDS ?? '{}');
const enc = encodeURIComponent;
const pages = [
  ['sign-in', null, null, '/staff/sign-in'],
  ['temple-overview', 'demo', 'temple-executive', '/temple'],
  ['catalogue', 'demo', 'temple-executive', '/temple/catalogue'],
  ['catalogue-item', 'demo', 'temple-executive', '/temple/catalogue/items/' + ids.item],
  ['slots', 'demo', 'temple-executive', '/temple/catalogue/items/' + ids.item + '/slots'],
  ['slot-drawer', 'demo', 'temple-executive', '/temple/slots/' + ids.slot],
  ['settings', 'demo', 'temple-executive', '/temple/settings'],
  ['counter-hold', 'demo', 'counter', '/temple/counter/holds/' + ids.hold],
  ['gate', 'demo', 'gate', '/temple/gate'],
  ['gate-exceptions', 'demo-ticketing-supervisor', 'demo-t1', '/temple/gate/exceptions'],
  ['reprints', 'demo-ticketing-supervisor', 'demo-t1', '/temple/reprints'],
  ['refunds', 'demo-finance-approver', 'demo-t1', '/temple/refunds'],
  ['settlement', 'demo', 'accounts', '/temple/finance'],
  ['devices', 'demo', 'device-support', '/temple/devices'],
  ['access-area', 'demo', 'counter', '/temple/access/ticket'],
  ['audit', 'demo', 'auditor-temple', '/audit'],
  ['audit-event', 'demo', 'auditor-temple', '/audit?event=143'],
  ['lineage', 'demo', 'auditor-temple', '/audit/lineage?receipt=' + enc(ids.receipt)],
  ['ministry-overview', 'demo', 'ministry-district', '/ministry'],
  ['districts', 'demo', 'ministry-district', '/ministry/districts'],
  ['registry', 'demo-registry-approver', 'registry-approver@ka-state-demo@ka-dist-demo', '/ministry/registry'],
  ['registry-temple', 'demo-registry-approver', 'registry-approver@ka-state-demo@ka-dist-demo', '/ministry/registry/temples/kabbalamma-demo'],
  ['ministry-catalogue', 'demo-catalogue-publisher', 'catalogue-publisher@ka-state-demo', '/ministry/catalogue'],
  // Integrated wave pages.
  ['counter-board', 'demo', 'counter', '/temple/counter'],
  ['staff-roster', 'demo-access-admin', 'demo-t1', '/temple/staff'],
  ['staff-handover', 'demo-ticketing-supervisor', 'demo-t1', '/temple/staff'],
  ['policies', 'demo', 'temple-executive', '/temple/policies'],
  ['policies-approver', 'demo-tariff-approver', 'demo-t1', '/temple/policies'],
];
const widths = [320, 390, 768, 1024, 1440, 1920];
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const sessions = new Map();
async function pageFor(login) {
  if (sessions.has(login)) return sessions.get(login);
  const page = await (await browser.createBrowserContext()).newPage();
  await page.evaluateOnNewDocument(() => { try { localStorage.removeItem('myp-nav'); } catch {} });
  if (login) {
    await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
    const s = await page.evaluate(async (l, p) => (await fetch('/v1/dev/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: l, password: p }) })).status, login, password);
    if (s !== 200) throw new Error('sign-in ' + login + ' ' + s);
  }
  sessions.set(login, page);
  return page;
}
const rows = [];
for (const [name, login, assignment, url] of pages) {
  const page = await pageFor(login);
  if (assignment) await page.evaluate(async a => (await fetch('/v1/assignment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assignment: a }) })).status, assignment);
  for (const width of widths) {
    await page.setViewport({ width, height: 900, isMobile: width < 1024, hasTouch: width < 1024 });
    // Each cell starts from the default sidebar (the desktop collapse preference persists per browser).
    const response = await page.goto(base + url, { waitUntil: 'load' }).catch(() => page.goto(base + url, { waitUntil: 'load' }));
    await new Promise(r => setTimeout(r, 250));
    const m = await page.evaluate(() => {
      const visible = el => !!el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
      const sidebar = document.querySelector('#sidebar');
      const inView = el => { const r = el.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth; };
      const cards = [...document.querySelectorAll('main .card img, main a.card img')].filter(visible).map(i => { const r = i.getBoundingClientRect(); return +(r.width / r.height).toFixed(2); });
      const tables = [...document.querySelectorAll('main table')].map(t => ({ wrapped: !!t.closest('.table-wrap'), escapes: t.closest('.table-wrap') ? t.closest('.table-wrap').getBoundingClientRect().right > innerWidth + 1 : t.getBoundingClientRect().right > innerWidth + 1 }));
      return {
        overflowX: document.documentElement.scrollWidth - innerWidth,
        h1: document.querySelectorAll('h1').length,
        sidebar: sidebar ? (visible(sidebar) && inView(sidebar) ? 'shown' : 'hidden') : 'none',
        menuButton: visible(document.querySelector('[data-menu-button]')),
        cardRatios: [...new Set(cards)],
        tables: tables.length, tableEscapes: tables.filter(t => t.escapes).length, tableUnwrapped: tables.filter(t => !t.wrapped).length,
        drawer: !!document.querySelector('dialog[open]'),
      };
    });
    // Keyboard: first Tab lands on the skip link; activating it moves focus into main (sign-in: into its main).
    let skip = 'n/a';
    if (!m.drawer) {
      await page.keyboard.press('Tab');
      const first = await page.evaluate(() => document.activeElement?.matches('a.skip-link, a[href="#main"]') ?? false);
      if (first) { await page.keyboard.press('Enter'); await new Promise(r => setTimeout(r, 100)); }
      skip = first ? await page.evaluate(() => !!document.activeElement?.closest('main') || document.activeElement?.id === 'main' ? 'ok' : 'no-focus-move') : 'not-first';
    } else {
      skip = await page.evaluate(() => document.activeElement?.closest('dialog') ? 'drawer-focused' : 'drawer-not-focused');
    }
    // Narrow: the menu button opens the off-canvas sidebar; Escape closes it and returns focus to the button.
    // Wide: the same button collapses the sidebar and a second press restores it; focus stays on the button.
    let menu = 'n/a';
    if (m.menuButton && !m.drawer) {
      await page.focus('[data-menu-button]'); await page.keyboard.press('Enter'); await new Promise(r => setTimeout(r, 300));
      if (width < 1024) {
        const opened = await page.evaluate(() => { const s = document.querySelector('#sidebar').getBoundingClientRect(); return s.left >= 0 && s.width > 0 && document.body.classList.contains('nav-open'); });
        await page.keyboard.press('Escape'); await new Promise(r => setTimeout(r, 300));
        const back = await page.evaluate(() => document.activeElement?.matches('[data-menu-button]') && !document.body.classList.contains('nav-open'));
        menu = opened && back ? 'ok' : `opened=${opened} back=${back}`;
      } else {
        const collapsed = await page.evaluate(() => document.body.classList.contains('nav-collapsed') && document.querySelector('[data-menu-button]').getAttribute('aria-expanded') === 'false');
        await page.keyboard.press('Enter'); await new Promise(r => setTimeout(r, 300));
        const restored = await page.evaluate(() => !document.body.classList.contains('nav-collapsed') && document.activeElement?.matches('[data-menu-button]') && document.querySelector('[data-menu-button]').getAttribute('aria-expanded') === 'true');
        menu = collapsed && restored ? 'ok' : `collapsed=${collapsed} restored=${restored}`;
      }
    }
    rows.push({ name, width, status: response.status(), ...m, skip, menu });
  }
}
await browser.close();
const problems = rows.filter(r => r.status !== 200 || r.overflowX > 0 || r.h1 !== 1 || r.tableEscapes || r.tableUnwrapped
  || !['ok', 'drawer-focused'].includes(r.skip) || (r.menu !== 'n/a' && r.menu !== 'ok')
  || (r.width >= 1024 && r.name !== 'sign-in' && r.sidebar !== 'shown') || (r.width < 1024 && r.name !== 'sign-in' && !r.menuButton)
  || r.cardRatios.some(x => Math.abs(x - 2.5) > 0.05));
console.log(JSON.stringify({ cells: rows.length, problems: problems.length, problemRows: problems, rows }, null, 1));

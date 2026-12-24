// Red Team Phase 4 final validation, journey 20 (browser, golden temple): first-time-user walkthrough of Fund Collection, role by role. For each role the walk starts at the home page,
// follows every link of that role's own menu that belongs to donations, hundi, funds or reports (a newcomer's route, not a typed address), and on each page looks for what a first-time
// user trips on: a bare "Not found" or error word, raw field names or codes, undefined/null/NaN, a page with no heading or no next step, text running off a phone screen,
// colours outside black, white, red and yellow shades, a missing explanation of who to ask. Then the public giving page as an online donor on a phone, in English and in Kannada.
// This is a scripted walk with fixed rules; it does not replace a person's judgement, and says so in the report. Usage (golden, after the other journeys): node dev/red-team/phase4/journey20.mjs
import { launch, as, wait, base, shot as shot0, makeCheck, go, finish } from './lib4.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = []; const check = makeCheck(results); const shot = (p, n) => shot0(p, 'j20-' + n);
const b = await launch();
const ROLES = { cashier: 'lakshmi', 'hundi custodian and counting employee': 'lakshmi', 'accountant and fund administrator': 'arjun', 'witness and verifier': 'arjun', 'Executive Officer': 'eo', 'District Commissioner': 'dc' };
const MENU = /^\/(temple\/(donations|hundi|fund-reports|reports|modules)|ministry\/(funds|reports|modules))/;
const JARGON = [/\b(undefined|NaN|\[object|null)\b/, /\b[a-z]+_[a-z_]+\b(?=[^a-z])/, /\bTypeError|ReferenceError|Unhandled|stack trace|ECONN|ObjectId|\$[a-z]+\b/i, /^Not found$|^Forbidden$|^Bad request$/i, /\b(HTTP|error|status|code)\s*:?\s*(40[0-9]|50[0-9])\b/i];
const ALLOW_SNAKE = /\b(data_[a-z_]+|tr_[a-z]+)\b/i;
const rows = [];
// The page's own measurements: heading, links, sideways overflow at phone width, text and background colours outside the palette.
const measure = p => p.evaluate(() => {
  const txt = document.body.innerText.replace(/\s+/g, ' ');
  const main = document.querySelector('main') ?? document.body; const heads = [...main.querySelectorAll('h1,h2,[role=heading]')].map(h => h.innerText.trim()).filter(Boolean);
  const actions = [...main.querySelectorAll('a[href],button,summary,form')].filter(e => e.offsetParent !== null).length;
  const rgb = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, bl, a = 1] = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return a === 0 ? null : [r, g, bl]; };
  const hue = ([r, g, bl]) => { r /= 255; g /= 255; bl /= 255; const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl), d = mx - mn; if (!d) return { h: 0, s: 0, l: mx }; const l = (mx + mn) / 2, s = d / (1 - Math.abs(2 * l - 1)); let h = mx === r ? ((g - bl) / d) % 6 : mx === g ? (bl - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; return { h, s, l }; };
  const bad = new Map(); for (const e of document.querySelectorAll('body *')) { if (e.offsetParent === null && getComputedStyle(e).position !== 'fixed') continue; const cs = getComputedStyle(e); for (const prop of ['color', 'backgroundColor', 'borderTopColor']) { if (prop === 'borderTopColor' && parseFloat(cs.borderTopWidth) === 0) continue; const c = rgb(cs[prop]); if (!c) continue; const { h, s, l } = hue(c); const warm = h <= 70 || h >= 335; if (s > 0.2 && l > 0.08 && l < 0.97 && !warm) bad.set(cs[prop], (e.tagName + '.' + (e.className?.toString?.().slice(0, 30) ?? ''))); } }
  const wide = document.documentElement.scrollWidth > window.innerWidth + 2;
  return { txt, heads, actions, wide, off: [...bad.entries()].slice(0, 4), title: document.title };
});
const walk = async (role, login, page) => {
  await go(page, login === 'dc' ? '/ministry' : '/temple'); const hrefs = await page.evaluate(re => [...new Set([...document.querySelectorAll('nav a[href], aside a[href], [data-menu] a[href], a[href]')].map(a => a.getAttribute('href')).filter(h => h && new RegExp(re).test(h) && !/\.(png|css|js|csv)|format=|\/new$/.test(h)))].slice(0, 28), MENU.source);
  const seen = []; for (const h of hrefs) {
    const r = await page.goto(base + h, { waitUntil: 'load' }).catch(() => null); await wait(700); const m = await measure(page); const status = r?.status() ?? 0; const issues = [];
    if (status >= 400) issues.push('status ' + status);
    for (const j of JARGON) { const x = m.txt.match(j); if (x && !ALLOW_SNAKE.test(x[0])) issues.push('wording: ' + x[0].slice(0, 40)); }
    if (!m.heads.length) issues.push('no heading'); if (m.actions < 2) issues.push('dead end (nothing to do or follow)');
    if (m.off.length) issues.push('colour outside palette: ' + JSON.stringify(m.off[0])); if (m.txt.length < 60) issues.push('nearly empty page');
    seen.push({ role, login, path: h, status, heading: m.heads[0] ?? '', issues });
  }
  return seen;
};
try {
  const pages = {}; for (const [role, login] of Object.entries(ROLES)) { if (!pages[login]) pages[login] = await as(b, login, errs); }
  for (const [role, login] of Object.entries(ROLES)) { const s = await walk(role, login, pages[login]); rows.push(...s); const bad = s.filter(x => x.issues.length);
    check(`W-${role.replace(/[^a-z]+/gi, '-')} the ${role} follows ${s.length} menu pages; none has a bare error, raw code, dead end or off-palette colour`, s.length >= 3 && bad.length === 0, JSON.stringify(bad.slice(0, 6)).slice(0, 700)); }
  // a newcomer who has no seat for a page is told who to ask, not shown a bare error
  const ravi = await as(b, 'ravi', errs); await go(ravi, '/temple/donations/reconcile'); const rt = await ravi.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  check('W-refused a gate worker who opens the bank-deposit page is told in words whose job it is (no bare Forbidden)', !/^Forbidden$|^Not found$/i.test(rt.trim()) && /(Executive Officer|administrator|accountant|not (part of|allowed|available)|ask)/i.test(rt), rt.slice(0, 260));
  // the online donor on a phone, both languages
  const dv = await b.newPage(); await dv.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); const giving = '/temples/TR-KARNATAKA-000001/giving';
  await dv.goto(base + giving, { waitUntil: 'load' }); await wait(900); const en = await measure(dv); await shot(dv, 'donor-en');
  await dv.goto(base + giving + '?lang=kn', { waitUntil: 'load' }); await wait(1500); const knm = await measure(dv); await shot(dv, 'donor-kn');
  check('W-donor-en the online donor page in English fits a phone, has a heading and a way to give, and uses only palette colours', !en.wide && en.heads.length > 0 && en.actions >= 2 && !en.off.length, JSON.stringify([en.wide, en.heads, en.actions, en.off]));
  check('W-donor-kn the Kannada version shows Kannada headings, labels and buttons (the main giving form is in Kannada) and fits the phone', /[\u0C80-\u0CFF]{4,}/.test(knm.heads.join(' ')) && /ನೀಡಿ/.test(knm.txt) && !knm.wide && !knm.off.length, JSON.stringify([knm.heads, knm.txt.slice(0, 160), knm.wide, knm.off]));
  writeFileSync(new URL('../../../../red-team/phase4/journey20-pages.json', import.meta.url), JSON.stringify(rows, null, 1));
  console.log('PAGES', rows.length, 'with issues', rows.filter(r => r.issues.length).length);
} catch (e) { check('ERR journey crashed', false, e.stack); }
await finish(b, results, errs, 'journey20-report.json', [/^40[0139] /, /^404 .*reconcile/, /Failed to load resource/]);

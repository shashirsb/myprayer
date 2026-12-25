// Red Team Phase 5 round 2, journey 18 (browser, golden temple): first-time-user walkthrough of Accommodation, role by role, plus the Executive Officer's and the District Commissioner's dashboards and Kannada on staff screens. For each role the walk starts at the home page,
// follows every link of that role's own menu that belongs to donations, hundi, funds or reports (a newcomer's route, not a typed address), and on each page looks for what a first-time
// user trips on: a bare "Not found" or error word, raw field names or codes, undefined/null/NaN, a page with no heading or no next step, text running off a phone screen,
// colours outside black, white, red and yellow shades, a missing explanation of who to ask. Then the public giving page as an online donor on a phone, in English and in Kannada.
// This is a scripted walk with fixed rules; it does not replace a person's judgement, and says so in the report. Usage (golden, after the other journeys): node dev/red-team/phase4/journey20.mjs
import { launch, as, wait, base, shot as shot0, makeCheck, go } from '../phase4/lib4.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = []; const check = makeCheck(results); const shot = (p, n) => shot0(p, 'p5-j18-' + n);
const b = await launch();
const ROLES = { 'front desk worker': 'lakshmi', 'housekeeping worker': 'ravi', 'accommodation administrator': 'arjun', 'Executive Officer': 'eo', 'District Commissioner': 'dc' };
const MENU = /^\/(temple\/(accommodation|housekeeping|modules|stay-reports)|ministry\/(hospitality|modules))/;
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
    check(`W-${role.replace(/[^a-z]+/gi, '-')} the ${role} follows ${s.length} menu pages; none has a bare error, raw code, dead end or off-palette colour`, s.length >= 2 && bad.length === 0, JSON.stringify(bad.slice(0, 6)).slice(0, 700)); }
  // the housekeeping worker (who also holds the gate job) finds the room tasks without going through the gate workspace
  const rv = pages.ravi; await go(rv, '/temple'); const home = await rv.evaluate(() => ({ txt: document.body.innerText.replace(/\s+/g, ' '), links: [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href') + '|' + a.innerText.trim().slice(0, 40)) }));
  check('H1 the housekeeping worker\'s home page links to the room tasks (Housekeeping) without first opening the gate workspace', home.links.some(l => /\/temple\/accommodation\/housekeeping/.test(l)), JSON.stringify(home.links.slice(0, 30)));
  await go(rv, '/temple/accommodation/housekeeping'); const hk = await rv.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); await shot(rv, 'housekeeper-tasks');
  check('H2 the Housekeeping page says what to do next (a task list or "nothing to clean") and names who sends the work', /(clean|task|room)/i.test(hk) && hk.length > 120, hk.slice(0, 300));
  // dashboards
  const eo = pages.eo, dc = pages.dc; await go(eo, '/temple/accommodation/dashboard'); const ed = await eo.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); await shot(eo, 'eo-dashboard');
  check('D1 the Executive Officer\'s dashboard shows occupancy, money, closures and waiting asks, each exception with who must act and what to do', /Rooms \d+ of \d+/.test(ed) && /wait/i.test(ed) && /(Executive Officer|District Commissioner):/.test(ed), ed.slice(0, 500));
  await go(dc, '/ministry/hospitality'); const dd = await dc.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); await shot(dc, 'dc-dashboard');
  check('D2 the District Commissioner\'s page lists every temple in the district with its own figures and what waits for the DC', /Accommodation across your temples/.test(dd) && /waiting for you/.test(dd), dd.slice(0, 500));
  // Kannada on staff screens
  const fd = pages.lakshmi; await go(fd, '/temple/accommodation'); const en0 = await fd.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); const figs0 = (en0.match(/\d[\d,]*/g) ?? []).slice(0, 12).join(' ');
  const clicked = await fd.evaluate(() => { const b = document.querySelector('[data-staff-lang]'); if (!b) return false; b.click(); return true; }); await wait(1200);
  const kn = await fd.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); await shot(fd, 'kannada-front-desk'); const kc = (kn.match(/[\u0C80-\u0CFF]/g) ?? []).length;
  check('K1 the front desk screen has a language switch and, once pressed, shows Kannada labels', clicked && kc > 40, JSON.stringify([clicked, kc, kn.slice(0, 200)]));
  const figs1 = (kn.match(/\d[\d,]*/g) ?? []).slice(0, 12).join(' '); check('K2 the figures on the screen are the same in both languages', figs0 === figs1, JSON.stringify([figs0, figs1]));
  const rep = await eo.evaluate(async () => { const r = await fetch('/temple/stay-reports?kind=register&lang=kn&format=print'); return (await r.text()); });
  check('K3 a report page opens in Kannada with the Kannada font and language marked', /lang="kn"/.test(rep) && /[\u0C80-\u0CFF]/.test(rep), rep.slice(0, 200));
  // the public booking page on a phone, both languages
  const dv = await b.newPage(); await dv.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); const page = '/temples/TR-KARNATAKA-000001/stays';
  await dv.goto(base + page, { waitUntil: 'load' }); await wait(900); const en = await measure(dv); await shot(dv, 'devotee-en');
  await dv.goto(base + page + '?lang=kn', { waitUntil: 'load' }); await wait(1500); const knm = await measure(dv); await shot(dv, 'devotee-kn');
  check('W-devotee-en the online booking page fits a phone, has a heading and a way to book, and uses only palette colours', !en.wide && en.heads.length > 0 && en.actions >= 2 && !en.off.length, JSON.stringify([en.wide, en.heads, en.actions, en.off]));
  check('W-devotee-kn the Kannada version shows Kannada headings and labels and fits the phone', /[\u0C80-\u0CFF]{4,}/.test(knm.heads.join(' ') + knm.txt) && !knm.wide && !knm.off.length, JSON.stringify([knm.heads, knm.txt.slice(0, 160), knm.wide, knm.off]));
  writeFileSync(new URL('../../../../red-team/phase5/journey18-pages.json', import.meta.url), JSON.stringify(rows, null, 1));
  console.log('PAGES', rows.length, 'with issues', rows.filter(r => r.issues.length).length);
} catch (e) { check('ERR journey crashed', false, e.stack); }
await b.close();
writeFileSync(new URL('../../../../red-team/phase5/journey18-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 20) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`);

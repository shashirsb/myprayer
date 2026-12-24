// Red Team Phase 3, journey 10 (browser only, golden temple, after journeys 1-9 data exist): FIRST-TIME USER WALKTHROUGH, one uninterrupted pass.
// Each of the five people signs in on a clean browser profile and uses only what is on screen: the landing page, then every link of the menu, one click each.
// For every page it records: how it loaded, its heading, the words that talk to a first-time user, dead ends (no way forward), colours outside black/white/red/yellow,
// text that is hard to read, the fonts in use, hard words, and links that fail. The findings are written for a person to read (red-team/phase3/journey10-report.json).
import { launch, newPage, signIn, text, wait, base, shot as shot0, pw, logins } from './lib3.mjs';
import { look } from './palette-look.mjs';
import { writeFileSync } from 'node:fs';
const errs = [], report = {}, results = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 700) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const hard = /\b(instrument|jurisdiction|idempot|workflow verifier|serial series|quorum|tenant|provision(?:al)?|fingerprint|epoch|payload|webhook|reconcil(?:e|iation)|SKU|ledger)\b/gi;
const b = await launch();
const people = [['arjun', 'E-ticket administrator'], ['lakshmi', 'Cashier'], ['ravi', 'Gate worker'], ['meera', 'Executive Officer'], ['dc', 'District Commissioner']];
const L = { ...logins, meera: logins.eo }, P = { ...pw, meera: pw.eo };
for (const [who, label] of people) {
  const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 1366, height: 800 }); p.on('pageerror', e => errs.push(who + ' ' + e.message));
  const t0 = Date.now(); const s = await signIn(p, L[who], P[who]);
  if (!/\/temple|\/ministry/.test(p.url())) { const picker = await p.evaluate(() => /Open workspace/.test(document.body.innerText)); if (picker) { await p.evaluate(() => { const c = [...document.querySelectorAll('button, a, label, li, div')].filter(e => /Sri Vishnu Saraswathy/.test(e.innerText || '') && !/Open workspace/.test(e.innerText)); c.sort((a, b) => a.innerText.length - b.innerText.length); c[0]?.click(); }); await wait(500); await p.evaluate(() => [...document.querySelectorAll('button')].find(e => /Open workspace/.test(e.innerText))?.click()); await wait(2500); } }
  const landing = p.url().replace(base, ''); const lt = (await text(p)).replace(/\n+/g, ' | ');
  const menu = await p.evaluate(() => [...new Set([...document.querySelectorAll('#sidebar a[href], nav a[href], aside a[href]')].map(a => a.getAttribute('href')).filter(h => h && h.startsWith('/') && !/sign-?out|logout|\.(png|svg|css|js)$/.test(h)))]);
  const wordPages = {}; const pages = []; let fonts = new Set(), off = {}, faint = {}, words = new Set(), dead = [], bad = [];
  for (const href of [landing, ...menu].filter((x, i, a) => a.indexOf(x) === i).slice(0, 40)) {
    const r = await p.goto(base + href, { waitUntil: 'load' }).catch(e => null); await wait(500); const status = r?.status() ?? 0; const t = (await text(p)).replace(/\n+/g, ' | ');
    const info = await p.evaluate(look).catch(() => ({})); for (const [k, v] of Object.entries(info)) (k.startsWith('OFF') ? off : faint)[href + ' ' + k] = v;
    const f = await p.evaluate(() => [...new Set([...document.querySelectorAll('h1,h2,p,a,button,td,label,li')].filter(e => e.innerText && e.getClientRects().length).map(e => getComputedStyle(e).fontFamily.split(',')[0].replace(/["']/g, '').trim()))]); f.forEach(x => fonts.add(x));
    for (const w of t.match(hard) ?? []) { words.add(w.toLowerCase()); (wordPages[w.toLowerCase()] ??= new Set()).add(href); }
    const next = await p.evaluate(() => [...document.querySelectorAll('main a[href], main button, [role=main] a[href], [role=main] button, .et-card a[href], .et-card button')].filter(e => e.getClientRects().length && !/sign out/i.test(e.innerText)).length);
    const h1 = await p.evaluate(() => document.querySelector('h1')?.innerText ?? '');
    if (status >= 400 || /\{"error"|Something went wrong|Unexpected error/.test(t)) bad.push(href + ' → ' + status);
    if (!next && status < 400) dead.push(href);
    pages.push({ href, status, heading: h1.slice(0, 80), things_to_do: next });
    if (pages.length <= 3) await shot0(p, 'j10-' + who + '-' + pages.length);
  }
  const offN = Object.keys(off).length, faintN = Object.keys(faint).length;
  report[who] = { label, signedInInSeconds: Math.round((Date.now() - t0) / 1000), landing, landingWords: lt.slice(0, 600), menuLinks: menu.length, pages, dead, bad, fonts: [...fonts], hardWords: [...words], hardWordPages: Object.fromEntries(Object.entries(wordPages).map(([k, v]) => [k, [...v].slice(0, 6)])), offPalette: Object.entries(off).slice(0, 10), hardToRead: Object.entries(faint).slice(0, 10) };
  check(`${label}: signs in without help and lands on a page that is theirs (${landing})`, s.camera && /\/temple|\/ministry/.test(landing), landing);
  check(`${label}: the landing page says what to do (${lt.slice(0, 70)}…)`, lt.length > 60 && /(next|today|waiting|start|ready|sell|check|approve|open|set up|to do)/i.test(lt), lt.slice(0, 300));
  check(`${label}: every menu link opens (${menu.length} links)`, bad.length === 0, bad.join('; '));
  check(`${label}: no page is a dead end`, dead.length === 0, dead.join('; '));
  check(`${label}: only black, white, red, yellow and shades (${offN} off)`, offN === 0, JSON.stringify(Object.entries(off).slice(0, 5)));
  check(`${label}: text is readable (${faintN} faint)`, faintN === 0, JSON.stringify(Object.entries(faint).slice(0, 5)));
  check(`${label}: one type family across pages (${[...fonts].join(', ')})`, fonts.size <= 2, [...fonts].join(', '));
  console.log('NOTE', label, 'hard words (listed in the report, department vocabulary is not renamed here):', [...words].join(', ') || 'none');
  await ctx.close();
}
writeFileSync(new URL('../../../../red-team/phase3/journey10-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, report, errors: errs.slice(0, 20) }, null, 1));
console.log(`${results.filter(r => r.ok).length}/${results.length} passed`); await b.close();

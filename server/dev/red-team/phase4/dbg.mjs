import { launch, as, go } from './lib4.mjs';
const b = await launch(); const p = await as(b, 'eo', []); await go(p, '/temple/hundi');
const ops = await p.evaluate(() => [...new Set([...document.querySelectorAll('a[href*="/openings/"]')].map(a => a.getAttribute('href')))]);
for (const h of ops) { await go(p, h); const t = await p.evaluate(() => document.body.innerText); const i = t.search(/Witnesses \(/); if (/GOSH-01U/.test(t) && /Witnesses/.test(t)) { console.log(h, t.slice(i - 900, i + 900)); break; } }
await b.close();

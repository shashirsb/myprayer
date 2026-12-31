import { launch, as, go, errs, text } from './lib9.mjs';
const b = await launch(); const p = await as(b, 'eo', errs); await go(p, '/temple/users');
const href = await p.evaluate(() => [...document.querySelectorAll('a[href^="/temple/users/"]')].map(a => a.getAttribute('href')).filter(h => !/new$/.test(h)).map(h => h)[0]);
const hrefs = await p.evaluate(() => { const rows = [...document.querySelectorAll('tr,li,article')].filter(r => r.innerText.includes('Shankar')); return rows.flatMap(r => [...r.querySelectorAll('a')].map(a => a.getAttribute('href'))); });
console.log(hrefs.join(' '));
const h = hrefs.find(x => /users\//.test(x)); await go(p, h);
console.log((await text(p)).slice(0, 1500));
console.log(await p.evaluate(() => [...document.querySelectorAll('form[data-form]')].map(f => f.getAttribute('data-form') + '[' + [...f.elements].map(e => e.name).filter(Boolean).join(',') + ']').join('\n')));
await b.close(); process.exit(0);

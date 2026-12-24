import { launch, as, go } from './lib4.mjs';
const b = await launch(); const forms = async p => JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('form[data-form]')].map(f => f.getAttribute('data-form') + ' {' + [...f.querySelectorAll('input,select,textarea')].filter(i => i.type !== 'hidden').map(i => i.name + (i.required?'*':'') + ':' + i.type + (i.type === 'radio' ? '=' + i.value : '')).join(',') + '}')));
for (const w of ['lakshmi', 'arjun', 'eo']) { const p = await as(b, w, []); await go(p, '/temple/donations'); const l = await p.evaluate(() => [...document.querySelectorAll('a[href*="/receipts/"]')].map(a => a.getAttribute('href'))[0]); console.log(w, l); if (l) { await go(p, l); console.log(await forms(p)); } }
await b.close();

import { launch, as, wait, base, go, submit, watchPosts, faceCheck } from './lib4.mjs';
const b = await launch(), errs = [], posts = []; const lak = await as(b, 'lakshmi', errs); watchPosts(posts)(lak);
const forms = async p => JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('form[data-form]')].map(f => f.getAttribute('data-form') + ' {' + [...f.querySelectorAll('input,select,textarea')].filter(i => i.type !== 'hidden').map(i => i.name + (i.required ? '*' : '') + ':' + i.type).join(',') + '}')));
const op = process.argv[2];
await go(lak, `/temple/hundi/openings/${op}`); console.log(await forms(lak));
console.log(await lak.evaluate(() => [...document.querySelectorAll('a,button,summary')].map(a => a.innerText.trim() + '|' + (a.getAttribute('href') ?? '')).filter(x => /seal|final|remit|deposit/i.test(x)).join(' ; ')));
await b.close();

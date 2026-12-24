import { launch, as, wait, base, go, submit, watchPosts } from './lib4.mjs';
const b = await launch(), errs = [], posts = []; const lak = await as(b, 'lakshmi', errs), eo = await as(b, 'eo', errs), ar = await as(b, 'arjun', errs); for (const p of [lak, eo, ar]) watchPosts(posts)(p);
const forms = async p => JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('form[data-form]')].map(f => f.getAttribute('data-form') + ' {' + [...f.querySelectorAll('input,select,textarea')].filter(i => i.type !== 'hidden').map(i => i.name + (i.required ? '*' : '') + ':' + i.type).join(',') + '}')));
const op = process.argv[2];
await go(lak, `/temple/hundi/openings/${op}`);
const r = await submit(lak, posts, 'form[data-form=hundi-finalize]', { newSeal: 'SL-100002' }); console.log(JSON.stringify(r).slice(0, 300));
for (const [n, p] of [['lak', lak], ['eo', eo], ['arjun', ar]]) { await go(p, `/temple/hundi/openings/${op}`); console.log(n, await forms(p)); console.log((await p.evaluate(() => document.querySelector('main').innerText)).split('Need help?')[1]?.slice(0, 500)); }
await b.close();

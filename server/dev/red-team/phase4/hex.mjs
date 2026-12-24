import { launch, as, wait, base, go, submit, watchPosts } from './lib4.mjs';
const b = await launch(), errs = [], posts = []; const lak = await as(b, 'lakshmi', errs); watchPosts(posts)(lak);
await go(lak, '/temple/hundi/boxes/new');
const r = await submit(lak, posts, 'form[data-form=box-register]', { code: 'MAIN-01', location: 'Main sanctum corridor', fund: 'general', seal: 'SL-100001' });
console.log(JSON.stringify(r)); console.log(lak.url().replace(base, ''));
await go(lak, '/temple/hundi'); console.log((await lak.evaluate(() => document.querySelector('main').innerText)).slice(0, 1500));
console.log(JSON.stringify(await lak.evaluate(() => [...document.querySelectorAll('form[data-form]')].map(f => f.getAttribute('data-form') + ' {' + [...f.querySelectorAll('input,select,textarea')].filter(i => i.type !== 'hidden' || i.name).map(i => i.name + (i.required ? '*' : '') + ':' + i.type).join(',') + '}'))));
console.log(JSON.stringify(await lak.evaluate(() => [...document.querySelectorAll('a')].map(a => a.getAttribute('href')).filter(h => /hundi/.test(h)))));
await b.close();

import { launch, as, wait, base, go, submit, watchPosts } from './lib4.mjs';
const b = await launch(), errs = [], posts = []; const lak = await as(b, 'lakshmi', errs); watchPosts(posts)(lak);
const dump = async () => { console.log('URL', lak.url().replace(base, '')); console.log((await lak.evaluate(() => document.querySelector('main').innerText)).slice(300, 2600));
 console.log(JSON.stringify(await lak.evaluate(() => [...document.querySelectorAll('form[data-form]')].map(f => f.getAttribute('data-form') + ' {' + [...f.querySelectorAll('input,select,textarea')].filter(i => i.type !== 'hidden').map(i => i.name + (i.required ? '*' : '') + ':' + i.type).join(',') + '}')))); };
const id = process.argv[2];
await go(lak, `/temple/hundi/boxes/${id}/open`);
const r = await submit(lak, posts, 'form[data-form=box-open]', { sealFound: 'SL-100001', sealIntact: 'yes' }); console.log(JSON.stringify(r).slice(0, 900));
await dump(); await b.close();

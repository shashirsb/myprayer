import { launch, as, wait, base, go, submit, watchPosts, faceCheck } from './lib4.mjs';
const b = await launch(), errs = [], posts = []; const eo = await as(b, 'eo', errs); watchPosts(posts)(eo);
const forms = async p => JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('form[data-form]')].map(f => f.getAttribute('data-form') + ' {' + [...f.querySelectorAll('input,select,textarea')].filter(i => i.type !== 'hidden').map(i => i.name + (i.required ? '*' : '') + ':' + i.type).join(',') + '}')));
const op = process.argv[2];
await go(eo, `/temple/hundi/openings/${op}`);
console.log('step-up', await faceCheck(eo));
let r = await submit(eo, posts, 'form[data-form=hundi-witness]', { observedTotal: '2720', decision: 'attest' }); console.log(JSON.stringify(r).slice(0, 300));
await go(eo, `/temple/hundi/openings/${op}`); console.log(await forms(eo)); console.log((await eo.evaluate(() => document.querySelector('main').innerText)).slice(250, 1800));
await b.close();

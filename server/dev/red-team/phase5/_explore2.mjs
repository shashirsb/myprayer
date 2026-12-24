import { launch, as, text, wait, base, logins, shot } from './lib5.mjs';
const b = await launch(); const errs=[];
const p = await as(b, process.argv[2]||'arjun', errs);
for (const u of process.argv.slice(3)) { await p.goto(base + u, { waitUntil: 'load' }); await wait(1200);
 console.log('==', u, p.url().replace(base,''));
 console.log((await text(p)).replace(/\n+/g,' | ').slice(0,1500));
 console.log(await p.evaluate(() => [...document.querySelectorAll('form')].map(f=>(f.getAttribute('data-form')||'')+' '+f.getAttribute('action')+' ['+[...f.elements].map(e=>e.name).filter(Boolean).join(',')+']')));
 console.log(await p.evaluate(() => [...document.querySelectorAll('a[href^="/temple"]')].map(a=>a.getAttribute('href')).filter((x,i,a)=>a.indexOf(x)===i).join(' ')));
 await shot(p, 'x-'+u.replace(/\W+/g,'_')); }
await b.close();

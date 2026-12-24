import { launch, as, text, wait, base, fill } from './lib5.mjs';
const b = await launch(); const errs=[]; const p = await as(b, 'arjun', errs);
const dump = async () => { console.log((await text(p)).replace(/\n+/g,' | ').slice(0,1800)); console.log(await p.evaluate(() => [...document.querySelectorAll('form')].map(f=>(f.getAttribute('data-form')||'')+' '+f.getAttribute('action')+' ['+[...f.elements].map(e=>e.name+(e.tagName==='SELECT'?'<'+[...e.options].map(o=>o.value).join('/')+'>':'')).filter(Boolean).join(',')+']'))); };
await p.goto(base+'/temple/accommodation/setup',{waitUntil:'load'}); await wait(1000);

await p.goto(base+'/temple/accommodation/setup',{waitUntil:'load'}); await wait(800);
await fill(p,'form[data-form=roomtype-create] input[name=name]','Standard'); await fill(p,'form[data-form=roomtype-create] input[name=units]','4'); await fill(p,'form[data-form=roomtype-create] input[name=maxGuests]','2');
await p.$eval('form[data-form=roomtype-create] button[type=submit]', e=>e.click()); await wait(2500); await dump(); await b.close();

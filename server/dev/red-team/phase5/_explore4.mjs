import { launch, as, text, wait, base } from './lib5.mjs';
const b = await launch(); const errs=[]; const p = await as(b, 'arjun', errs);
await p.goto(base+'/temple/accommodation/setup',{waitUntil:'load'}); await wait(1000);
const t=await text(p); const i=t.indexOf('2. Kinds of room'); console.log(t.slice(i,i+900).replace(/\n+/g,' | '));
await b.close();
